import { numericInputIssue } from "../core/numeric.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Usage } from "@earendil-works/pi-ai";
import {
	PRACTICE_STEP_LABEL, downloadName, practiceSummary, practiceTex, totalPoints,
	type InAppAnswer, type PracticeConfig, type PracticeFile, type PracticeResults, type PracticeSet, type PracticeStep, type PracticeSummary, type QuestionResult, type WorkLocation,
} from "../core/practice.ts";
import { notesProblems, type NotesFile } from "../core/notes.ts";
import { accumulateJobUsage, piUsageToStep, type JobUsage } from "../core/contracts/jobs.ts";
import { writePractice, type WriterClaim, type WriterSource } from "../agent/practice/writer.ts";
import type { readNotesPage } from "../agent/notes/page-reader.ts";
import { gradeWork, readPage, type PageItem } from "../agent/practice/grader.ts";
import { getHeadless } from "../agent/subagents/headless.ts";
import { openPdfBytes } from "../agent/subagents/pdf-ops.ts";
import {
	MAX_UPLOAD_BYTES, claimFiles, deletePracticeSet, listPracticeSets, newPracticeId, practiceDir, practiceFilePath,
	readPracticeSet, sniffFileKind, stageUpload, sweepStagedUploads, writePracticeSet,
} from "../store/practice.ts";
import { contentHash, dropUnusedReadings } from "../store/readings.ts";
import { appEngine, NO_IMAGES_MESSAGE, readsImages } from "./engine.ts";
import { gradeInApp, gradeScans, UnclearScanError, type ScannedItem } from "./practice-grading.ts";
import { compileTex } from "./latex.ts";
import { mapLimit } from "./map-limit.ts";
import { fitNotes, notesRoom, pdfHasText, readNotes, type NotesSource } from "./notes-reader.ts";
import type { extractSlides } from "./video-sources.ts";
import { recheckOwnCopies } from "./own-tools.ts";
import { runtimeStatus, type FeatureStage } from "./runtime/setup.ts";
import { jobCost } from "./pricing.ts";
import { stores } from "./stores.ts";

export const MAX_WORK_PAGES = 30;
export const MAX_LINKED_CLAIMS = 200;

type Box = { x: number; y: number; width: number; height: number };

function paddedBox(box: Box, pad = 0.015): Box {
	const x = Math.max(0, box.x - pad), y = Math.max(0, box.y - pad);
	return { x, y, width: Math.min(1 - x, box.width + 2 * pad), height: Math.min(1 - y, box.height + 2 * pad) };
}

function setupStatus(): { stage: FeatureStage; percent: number; failure: string | null } {
	const s = runtimeStatus();
	return { stage: s.stage.practice, percent: s.percent.practice, failure: s.failure.practice };
}

async function renderPage(pdfPath: string, page: number, crop?: Box): Promise<Buffer> {
	const [out] = await getHeadless().renderPdfPages(pdfPath, [page], crop ? { dpi: 200, crop } : { dpi: 200, fitLongSide: 1700 });
	if (!out) throw new Error(`Couldn't render page ${page}.`);
	return out.png;
}

async function cropImage(bytes: Buffer, crop: Box): Promise<Buffer> {
	const { createCanvas, loadImage } = await import("@napi-rs/canvas");
	const img = await loadImage(bytes);
	const sx = Math.round(crop.x * img.width), sy = Math.round(crop.y * img.height);
	const sw = Math.max(1, Math.round(crop.width * img.width)), sh = Math.max(1, Math.round(crop.height * img.height));
	const scale = Math.min(1, 2400 / Math.max(sw, sh));
	const canvas = createCanvas(Math.max(1, Math.round(sw * scale)), Math.max(1, Math.round(sh * scale)));
	canvas.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
	return canvas.toBuffer("image/png");
}

async function pdfPageCount(bytes: Uint8Array): Promise<number> {
	const { doc, task } = await openPdfBytes(new Uint8Array(bytes));
	try { return doc.numPages; } finally { await task.destroy(); }
}

function linkedClaims(ids: readonly string[]): WriterClaim[] {
	const want = new Set(ids);
	const out = new Map<string, WriterClaim>();
	for (const n of stores.graphStore.readNodes()) if (want.has(n.id) && !out.has(n.id)) out.set(n.id, { id: n.id, name: n.name, statement: n.statement });
	return [...out.values()];
}

// globalThis: Next dev gives each route its own module copy.
type PracticeGlobal = { running: Map<string, Promise<void>> };
const g = globalThis as typeof globalThis & { __jltPractice?: PracticeGlobal };
const P = (g.__jltPractice ??= { running: new Map() });

const read = (id: string) => readPracticeSet(id);
const save = (set: PracticeSet) => writePracticeSet(set);

function update(id: string, change: (set: PracticeSet) => PracticeSet): PracticeSet | null {
	const current = read(id);
	return current ? save(change(current)) : null;
}

function run(id: string, work: () => Promise<void>): void {
	if (P.running.has(id)) return;
	const p = work().finally(() => P.running.delete(id));
	P.running.set(id, p);
}

function reconcile(set: PracticeSet): PracticeSet {
	if ((set.status === "generating" || set.status === "grading") && !P.running.has(set.id)) {
		return save({ ...set, status: "failed", progress: undefined, error: { message: "Interrupted. Try again.", during: set.status } });
	}
	return set;
}

export function getPractice(id: string): PracticeSet | null {
	const set = read(id);
	return set ? reconcile(set) : null;
}

export function listPractice(): PracticeSummary[] {
	sweepStagedUploads();
	return listPracticeSets().map((s) => practiceSummary(reconcile(s)));
}

export function practiceCost(set: Pick<PracticeSet, "usage">): number | null {
	let total: number | null = null;
	for (const usage of Object.values(set.usage)) {
		if (!usage) continue;
		const c = jobCost({ usage });
		if (c !== null) total = (total ?? 0) + c;
	}
	return total;
}

export class PracticeInputError extends Error {}
export class PracticeSetupError extends Error {}

function setupProblem(): string | null {
	const { stage, percent, failure } = setupStatus();
	if (stage === "ready" || stage === "unavailable") return null;
	return stage === "failed" && failure ? failure : `LaTeX is still being set up (${Math.min(99, percent)}%). Try again in a minute.`;
}

/** How many slides a deck has, from the file list at the end of its zip. */
function slideCount(bytes: Uint8Array): number {
	const names = Buffer.from(bytes).toString("latin1").match(/PK\x01\x02[\s\S]{42}ppt\/slides\/slide\d+\.xml/g);
	return Math.max(1, names?.length ?? 1);
}

/** `notes`: the file is something to write from, not work to grade, so it's refused when nothing in it could be used. */
export async function stagePracticeUpload(name: string, bytes: Uint8Array, notes = false): Promise<PracticeFile> {
	if (bytes.byteLength === 0) throw new PracticeInputError("That file is empty.");
	if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new PracticeInputError("That file is over 40 MB.");
	const kind = sniffFileKind(name, bytes);
	if (!kind) throw new PracticeInputError("Use a PDF, slides (.pptx), a PNG or JPEG photo, or a text file (.txt, .md, .tex).");
	if (kind === "pptx" && !runtimeStatus().ready.videos) throw new PracticeInputError("Reading slides needs the video tools. Open New video to set them up.");
	let pages = 1;
	if (kind === "pdf") {
		try { pages = await pdfPageCount(bytes); } catch { throw new PracticeInputError("That PDF couldn't be opened."); }
	} else if (kind === "pptx") pages = slideCount(bytes);
	if (notes && cannotLook() && (kind === "image" || (kind === "pdf" && !(await pdfHasText(bytes))))) throw new PracticeInputError(NO_IMAGES_MESSAGE);
	return stageUpload(name, bytes, kind, pages);
}

/** A model is chosen and it can't read images. With none chosen, setup comes first. */
function cannotLook(): boolean {
	try { return !readsImages(appEngine()); } catch { return false; }
}

function provisionalTitle(config: PracticeConfig): string {
	return config.topics[0]?.label ?? config.scope[0]?.name.replace(/\.[a-z]+$/i, "") ?? "Practice set";
}

/** Ends `from` and starts `to`: the step times the progress screens show. */
function moveStep(steps: PracticeSet["steps"], from: PracticeStep | null, to: PracticeStep | null): PracticeSet["steps"] {
	const now = new Date().toISOString();
	return {
		...steps,
		...(from ? { [from]: { startedAt: steps?.[from]?.startedAt ?? now, endedAt: now } } : {}),
		...(to ? { [to]: { startedAt: now } } : {}),
	};
}

/** A grading run keeps the writing run's times and starts afresh: reading first for uploaded work. */
function gradingSteps(set: PracticeSet): PracticeSet["steps"] {
	const { notes, write, typeset } = set.steps ?? {};
	const first: PracticeStep = set.submission && "files" in set.submission ? "read" : "grade";
	return { ...(notes ? { notes } : {}), ...(write ? { write } : {}), ...(typeset ? { typeset } : {}), [first]: { startedAt: new Date().toISOString() } };
}

/** Where a writing run starts: with the notes when there are any. */
function firstStep(hasNotes: boolean, now: string): Pick<PracticeSet, "progress" | "steps"> {
	const step: PracticeStep = hasNotes ? "notes" : "write";
	return { progress: PRACTICE_STEP_LABEL[step], steps: { [step]: { startedAt: now } } };
}

export function createPractice(config: PracticeConfig): PracticeSet {
	const problem = practiceDeps.setup();
	if (problem) throw new PracticeSetupError(problem);
	const id = newPracticeId();
	const now = new Date().toISOString();
	const scope = claimFiles(id, config.scope);
	const style = config.style ? claimFiles(id, [config.style])[0] ?? null : null;
	const set = save({
		version: 1, id, title: provisionalTitle(config), createdAt: now, updatedAt: now,
		config: { ...config, scope, style }, status: "generating", ...firstStep(scope.length > 0 || style !== null, now), problems: [], usage: {},
	});
	run(id, () => generate(id));
	return set;
}

export function retakePractice(id: string): PracticeSet | null {
	const set = read(id);
	if (!set) return null;
	const avoid = [...(set.config.avoid ?? []), ...set.problems.map((p) => p.title)].slice(-60);
	const files = (list: PracticeFile[]) => list.map((f) => copyFileTo(set.id, f)).filter((f): f is PracticeFile => f !== null);
	const { kind: _kind, totalPoints: _points, ...config } = set.config;
	return createPractice({ ...config, avoid, scope: files(set.config.scope), style: set.config.style ? files([set.config.style])[0] ?? null : null });
}

function copyFileTo(fromSet: string, file: PracticeFile): PracticeFile | null {
	const from = practiceFilePath(file, fromSet);
	if (!from) return null;
	const copy = stageUpload(file.name, fs.readFileSync(from), file.kind, file.pages);
	return file.use ? { ...copy, use: file.use } : copy;
}

const onUsage = (id: string, phase: keyof PracticeSet["usage"]) => (usage: Usage, model: string) => {
	update(id, (s) => ({
		...s,
		usage: { ...s.usage, [phase]: accumulateJobUsage(s.usage[phase] as JobUsage | undefined, model, piUsageToStep(usage)) },
		models: { ...s.models, [phase]: model },
	}));
};

const NOTES_FILE = "notes.json";

/** Reads the notes and the past paper, saves what came of it for the learner to see, and returns the writer's text. */
async function gatherNotes(id: string, claims: readonly WriterClaim[]): Promise<{ scope: WriterSource[]; style: WriterSource | null } | null> {
	const { config } = read(id)!;
	const wanted = [...(config.style ? [config.style] : []), ...config.scope];
	if (wanted.length === 0) return { scope: [], style: null };
	const sources = wanted.flatMap((file): NotesSource[] => {
		const from = practiceFilePath(file, id);
		return from ? [{ file, path: from, slidesDir: path.join(/* turbopackIgnore: true */ practiceDir(id), "slides", file.id) }] : [];
	});
	// Named before anything is read, so deleting another set meanwhile keeps these readings.
	const hashes = [...new Set(sources.map((s) => contentHash(fs.readFileSync(s.path))))];
	if (!update(id, (s) => ({ ...s, notes: { hashes, problems: [], pages: 0 } }))) return null;
	const stop = new AbortController();
	const engine = appEngine();
	const { files, error } = await readNotes(sources, {
		engine, signal: stop.signal, onStep: onUsage(id, "notes"), look: practiceDeps.look, slides: practiceDeps.slides,
		onProgress: (done, total) => {
			// The set was deleted: stop reading for it.
			if (!update(id, (s) => ({ ...s, progress: `${PRACTICE_STEP_LABEL.notes}: ${done} of ${total} ${total === 1 ? "page" : "pages"}` }))) stop.abort();
		},
	}).catch((e: unknown) => { if (stop.signal.aborted) return { files: null, error: null }; throw e; });
	if (!files) return null;
	const other = claims.reduce((n, c) => n + c.id.length + c.name.length + c.statement.length + 6, 0) + config.instructions.length;
	const room = notesRoom(engine, other);
	// The past paper goes first but takes a quarter at most, so it never crowds out the notes.
	const paper = fitNotes(files.filter((f) => f.id === config.style?.id), room === null ? null : Math.floor(room / 4));
	const taken = paper.texts.reduce((n, t) => n + t.text.length, 0);
	const notes = fitNotes(files.filter((f) => f.id !== config.style?.id), room === null ? null : room - taken);
	const all = [...notes.files, ...paper.files];
	const problems = notesProblems(all);
	const shown = all.filter((f) => f.kind !== "text").reduce((n, f) => n + f.pages.length, 0);
	fs.writeFileSync(path.join(/* turbopackIgnore: true */ practiceDir(id), NOTES_FILE), JSON.stringify(all));
	if (!update(id, (s) => ({ ...s, notes: { hashes, problems, pages: shown } }))) return null;
	if (config.scope.length > 0 && !notes.texts.some((t) => t.text)) throw new Error(error ?? problems[0] ?? "There's nothing to read in your notes.");
	const style = paper.texts[0]?.text ? paper.texts[0] : null;
	return { scope: notes.texts.filter((t) => t.text), style };
}

/** What was read on each page of the set's notes, for "Read from notes". */
export function practiceNotes(id: string): NotesFile[] | null {
	const set = read(id);
	if (!set) return null;
	try { return JSON.parse(fs.readFileSync(path.join(/* turbopackIgnore: true */ practiceDir(id), NOTES_FILE), "utf8")) as NotesFile[]; } catch { return []; }
}

/** One page of the notes as a picture, or null when there is none (a slide without LibreOffice or pictures). */
export async function practiceNotesImage(id: string, fileId: string, page: number): Promise<{ bytes: Buffer; mimeType: string } | null> {
	const set = read(id);
	const file = set && [...set.config.scope, ...(set.config.style ? [set.config.style] : [])].find((f) => f.id === fileId);
	const source = file && practiceFilePath(file, id);
	if (!source || !Number.isInteger(page) || page < 1 || page > file.pages) return null;
	if (file.kind === "image") {
		const bytes = fs.readFileSync(source);
		return { bytes, mimeType: bytes[0] === 0x89 ? "image/png" : "image/jpeg" };
	}
	if (file.kind === "pptx") {
		const dir = path.join(/* turbopackIgnore: true */ practiceDir(id), "slides", file.id);
		for (const name of [`renders/slide${page}.png`, `pictures/slide${page}_1.png`, `pictures/slide${page}_1.jpg`]) {
			const at = path.join(/* turbopackIgnore: true */ dir, name);
			if (fs.existsSync(at)) return { bytes: fs.readFileSync(at), mimeType: name.endsWith("png") ? "image/png" : "image/jpeg" };
		}
		return null;
	}
	if (file.kind !== "pdf") return null;
	const cached = path.join(/* turbopackIgnore: true */ practiceDir(id), "note-pages", `${file.id}-${page}.png`);
	if (!fs.existsSync(cached)) {
		const png = await renderPage(source, page);
		fs.mkdirSync(path.dirname(cached), { recursive: true });
		fs.writeFileSync(cached, png);
	}
	return { bytes: fs.readFileSync(cached), mimeType: "image/png" };
}

function fail(id: string, during: "generating" | "grading", error: unknown) {
	const message = error instanceof Error ? error.message : String(error);
	update(id, (s) => ({ ...s, status: "failed", progress: undefined, error: { message, during, ...(error instanceof UnclearScanError ? { needsUpload: true } : {}) } }));
}

/** Replaced in tests, which have no model or LaTeX. */
export const practiceDeps: { write: typeof writePractice; compile: typeof compileTex; setup: typeof setupProblem; look?: typeof readNotesPage; slides?: typeof extractSlides } = { write: writePractice, compile: compileTex, setup: setupProblem };

async function generate(id: string): Promise<void> {
	try {
		const set = read(id);
		if (!set) return;
		const broken = await recheckOwnCopies(["latex"]);
		if (broken.length) throw new Error(broken.join("\n"));
		const engine = appEngine();
		const config = set.config;
		const claims = linkedClaims(config.topics.flatMap((t) => t.claimIds)).slice(0, MAX_LINKED_CLAIMS);
		const notes = await gatherNotes(id, claims);
		if (!notes) return;
		if (!update(id, (s) => ({ ...s, progress: PRACTICE_STEP_LABEL.write, steps: s.steps?.notes ? moveStep(s.steps, "notes", "write") : s.steps }))) return;
		const input = { config, claims, ...notes };
		let written = await practiceDeps.write({ ...input, engine, onStep: onUsage(id, "write") });
		const dir = practiceDir(id);
		for (let attempt = 0; ; attempt++) {
			// A typesetting repair rewrites the problems but stays in the typeset step.
			if (!update(id, (s) => ({ ...s, title: written.title, problems: written.problems, progress: "Typesetting", steps: attempt === 0 ? moveStep(s.steps, "write", "typeset") : s.steps }))) return;
			fs.writeFileSync(path.join(dir, "set.tex"), practiceTex({ title: written.title, config, problems: written.problems }));
			const compiled = await practiceDeps.compile(dir, "set");
			if (compiled.ok) break;
			if (attempt >= 1 || compiled.log === "") throw new Error(`Couldn't typeset the PDF: ${compiled.error.split("\n")[0]}`);
			update(id, (s) => ({ ...s, progress: "Fixing the typesetting" }));
			written = await practiceDeps.write({ ...input, engine, repair: { title: written.title, problems: written.problems, error: compiled.error }, onStep: onUsage(id, "write") });
		}
		update(id, (s) => ({ ...s, status: "ready", progress: undefined, error: undefined, steps: moveStep(s.steps, "typeset", null) }));
	} catch (error) {
		fail(id, "generating", error);
	}
}

export function startPracticeTimer(id: string): PracticeSet | null {
	return update(id, (s) => (s.config.timeLimitMin && !s.startedAt && s.status === "ready" ? { ...s, startedAt: new Date().toISOString() } : s));
}

export function renamePractice(id: string, title: string): PracticeSet | null {
	const t = title.trim().slice(0, 200);
	return t ? update(id, (s) => ({ ...s, title: t })) : null;
}

export function deletePractice(id: string): boolean {
	if (!deletePracticeSet(id)) return false;
	dropUnusedReadings(new Set(listPracticeSets().flatMap((s) => s.notes?.hashes ?? [])));
	return true;
}

export function submitPracticeWork(id: string, files: readonly PracticeFile[]): PracticeSet {
	const set = read(id);
	if (!set) throw new PracticeInputError("That practice set is gone.");
	if (P.running.has(id)) throw new PracticeInputError("It's still working. Wait for it to finish.");
	if (set.problems.length === 0) throw new PracticeInputError("There are no problems to grade yet.");
	// Slides and text are notes, not work: only PDFs and photos are read.
	const work = files.filter((f) => f.kind === "pdf" || f.kind === "image");
	if (files.length > 0 && work.length === 0) throw new PracticeInputError("Upload your work as a PDF or photos.");
	const claimed = claimFiles(id, work);
	if (claimed.length === 0) throw new PracticeInputError("Add your work first.");
	const pages = claimed.reduce((n, f) => n + (f.kind === "pdf" ? f.pages : 1), 0);
	if (pages > MAX_WORK_PAGES) throw new PracticeInputError(`That's ${pages} pages; the most it reads is ${MAX_WORK_PAGES}.`);
	fs.rmSync(path.join(/* turbopackIgnore: true */ practiceDir(id), "pages"), { recursive: true, force: true });
	const submitted = { ...set, submission: { files: claimed, at: new Date().toISOString() } };
	const next = save({ ...submitted, status: "grading", progress: "Reading your work", steps: gradingSteps(submitted), error: undefined, results: undefined, usage: { notes: set.usage.notes, write: set.usage.write } });
	run(id, () => grade(id));
	return next;
}

export function submitPracticeAnswers(id: string, raw: unknown): PracticeSet {
	const set = read(id);
	if (!set) throw new PracticeInputError("That practice set is gone.");
	if (P.running.has(id)) throw new PracticeInputError("It's still working. Wait for it to finish.");
	const answers: Record<string, InAppAnswer> = {};
	const given = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
	for (const p of set.problems) {
		const a = given[String(p.n)] as InAppAnswer | undefined;
		if (!a || typeof a !== "object") continue;
		const choices = Array.isArray(a.choices) ? a.choices.filter((c) => Number.isInteger(c) && c >= 0 && c < (p.choices?.length ?? 0)) : undefined;
		const text = typeof a.text === "string" ? a.text.slice(0, 20_000) : undefined;
		const unit = p.type === "numeric" && typeof a.unit === "string" ? a.unit.slice(0, 128) : undefined;
		if (p.type === "numeric") {
			const issue = numericInputIssue(text, unit, !!p.answer.numeric?.unit);
			if (issue) throw new PracticeInputError(`Question ${p.n}: ${issue.message}`);
		}
		answers[String(p.n)] = { ...(choices ? { choices } : {}), ...(text ? { text } : {}), ...(unit ? { unit } : {}) };
	}
	const submitted = { ...set, submission: { answers, at: new Date().toISOString() } };
	const next = save({ ...submitted, status: "grading", progress: "Grading", steps: gradingSteps(submitted), error: undefined, results: undefined, usage: { notes: set.usage.notes, write: set.usage.write } });
	run(id, () => grade(id));
	// Local grading finishes before the first await. Return it without a polling delay.
	return read(id) ?? next;
}

export function retryPractice(id: string): PracticeSet | null {
	const set = getPractice(id);
	if (!set || set.status !== "failed" || P.running.has(id)) return set;
	if (set.error?.during === "grading" && set.submission) {
		const next = save({ ...set, status: "grading", progress: "files" in set.submission ? "Reading your work" : "Grading", steps: gradingSteps(set), error: undefined });
		run(id, () => grade(id));
		return next;
	}
	const problem = practiceDeps.setup();
	if (problem) throw new PracticeSetupError(problem);
	const next = save({ ...set, status: "generating", ...firstStep(set.config.scope.length > 0 || set.config.style !== null, new Date().toISOString()), error: undefined, problems: [], usage: {} });
	run(id, () => generate(id));
	return next;
}

const PAGE_CACHE = "pages";
const PAGE_READS_AT_ONCE = 4;

export async function practicePageImage(id: string, fileIndex: number, page: number): Promise<{ bytes: Buffer; mimeType: string } | null> {
	return pageImage(id, fileIndex, page);
}

export async function practiceWorkImage(id: string, n: number): Promise<{ bytes: Buffer; mimeType: string } | null> {
	const where = read(id)?.results?.questions.find((q) => q.n === n)?.where;
	if (!where) return null;
	// The key carries the box, so a regrade that moves it never serves a stale crop.
	const box = where.box ? paddedBox(where.box) : undefined;
	return pageImage(id, where.file, where.page, box, box ? `q${n}-${[box.x, box.y, box.width, box.height].map((v) => Math.round(v * 1000)).join("-")}` : undefined);
}

async function pageImage(id: string, fileIndex: number, page: number, crop?: Box, cropKey?: string): Promise<{ bytes: Buffer; mimeType: string } | null> {
	const set = read(id);
	const sub = set?.submission;
	if (!set || !sub || !("files" in sub)) return null;
	const file = sub.files[fileIndex];
	if (!file || page < 1 || page > file.pages) return null;
	const source = practiceFilePath(file, id);
	if (!source) return null;
	const cached = path.join(/* turbopackIgnore: true */ practiceDir(id), PAGE_CACHE, `${fileIndex}-${page}${cropKey ? `-${cropKey}` : ""}.png`);
	if (fs.existsSync(cached)) return { bytes: fs.readFileSync(cached), mimeType: "image/png" };
	if (file.kind === "image") {
		const bytes = fs.readFileSync(source);
		if (!crop) return { bytes, mimeType: bytes[0] === 0x89 ? "image/png" : "image/jpeg" };
		const png = await cropImage(bytes, crop);
		fs.mkdirSync(path.dirname(cached), { recursive: true });
		fs.writeFileSync(cached, png);
		return { bytes: png, mimeType: "image/png" };
	}
	if (file.kind !== "pdf") return null;
	const png = await renderPage(source, page, crop);
	fs.mkdirSync(path.dirname(cached), { recursive: true });
	fs.writeFileSync(cached, png);
	return { bytes: png, mimeType: "image/png" };
}

async function grade(id: string): Promise<void> {
	const started = Date.now();
	try {
		const set = read(id);
		if (!set?.submission) return;
		const sub = set.submission;
		let partition: ReturnType<typeof gradeInApp>;
		let where: Map<number, WorkLocation> | undefined;
		if ("answers" in sub) {
			partition = gradeInApp(set.problems, sub.answers);
		} else {
			const engine = appEngine();
			if (!readsImages(engine)) throw new Error(NO_IMAGES_MESSAGE);
			const pages = sub.files.flatMap((f, file) => (f.kind === "pdf" || f.kind === "image" ? Array.from({ length: f.pages }, (_, i) => ({ file, page: i + 1 })) : []));
			// Each page is read on its own, so pages run concurrently; results merge in page order below.
			const stop = new AbortController();
			let done = 0;
			const found = await mapLimit(pages, PAGE_READS_AT_ONCE, async (at, i): Promise<PageItem[] | null> => {
				if (stop.signal.aborted || !read(id)) return null;
				const image = await pageImage(id, at.file, at.page);
				if (!image) throw new UnclearScanError(`Could not read page ${i + 1}. Replace the affected upload and try again.`);
				const items = await readPage({
					problems: set.problems, image: { data: image.bytes.toString("base64"), mimeType: image.mimeType },
					label: `page ${i + 1} of ${pages.length}`, engine, signal: stop.signal, onStep: onUsage(id, "read"),
				});
				update(id, (s) => ({ ...s, progress: `Reading your work: ${++done} of ${pages.length} pages read` }));
				return items;
			}).catch((error: unknown) => {
				stop.abort();
				throw error;
			});
			if (found.includes(null)) return;
			const scans: ScannedItem[] = [];
			for (const [i, items] of found.entries()) {
				for (const item of items!) scans.push({ ...item, where: { ...pages[i]!, box: item.box } });
			}
			const scanned = gradeScans(set.problems, scans);
			partition = scanned;
			where = scanned.where;
			if (!update(id, (s) => ({ ...s, steps: moveStep(s.steps, "read", "grade") }))) return;
		}

		const toGrade = partition.pending;
		const grades = new Map<number, { score: number; wrong?: string; missedStep?: number }>();
		if (toGrade.length > 0) {
			if (!update(id, (s) => ({ ...s, progress: "Grading" }))) return;
			const out = await gradeWork({ items: toGrade, engine: appEngine(), onStep: onUsage(id, "grade") });
			for (const g of out) grades.set(g.problem, g);
		}

		const questions: QuestionResult[] = set.problems.map((p) => {
			const local = partition.local.get(p.n);
			if (local) return local;
			const w = toGrade.find((item) => item.problem.n === p.n)?.work;
			const base = { n: p.n, points: p.points, ...(w ? { work: w } : {}), ...(where?.has(p.n) ? { where: where.get(p.n) } : {}) };
			const g = grades.get(p.n);
			return { ...base, score: g?.score ?? 0, ...(g?.wrong ? { wrong: g.wrong } : !g ? { wrong: "No work found for this problem." } : {}), ...(g?.missedStep ? { missedStep: g.missedStep } : {}) };
		});
		const results: PracticeResults = {
			score: questions.reduce((s, q) => s + q.score, 0),
			total: totalPoints(set.problems),
			gradedAt: new Date().toISOString(),
			seconds: Math.round((Date.now() - started) / 1000),
			questions,
		};
		update(id, (s) => ({ ...s, status: "graded", progress: undefined, error: undefined, results, steps: moveStep(s.steps, "grade", null) }));
	} catch (error) {
		fail(id, "grading", error);
	}
}

export function practiceDownload(id: string, ext: "pdf" | "tex", attachment: boolean): Response {
	const set = read(id);
	const file = set ? path.join(/* turbopackIgnore: true */ practiceDir(id), `set.${ext}`) : null;
	if (!set || !file || !fs.existsSync(file)) return Response.json({ error: "Not found." }, { status: 404 });
	const name = downloadName(set.title, ext);
	return new Response(new Uint8Array(fs.readFileSync(file)), {
		headers: {
			"Content-Type": ext === "pdf" ? "application/pdf" : "application/x-tex; charset=utf-8",
			"Content-Disposition": `${attachment ? "attachment" : "inline"}; filename="${name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
			"Cache-Control": "no-store",
		},
	});
}

// cost is null when unpriced.
export function practiceUsage(): { id: string; title: string; at: string; cost: number | null; tokens: number }[] {
	return listPracticeSets().map((s) => {
		let tokens = 0;
		for (const u of Object.values(s.usage)) if (u) tokens += (u.inputTokens ?? 0) + (u.outputTokens ?? 0) + (u.cacheReadTokens ?? 0) + (u.cacheWriteTokens ?? 0);
		return { id: s.id, title: s.title, at: s.updatedAt, cost: practiceCost(s), tokens };
	});
}
