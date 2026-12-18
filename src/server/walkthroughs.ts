import * as fs from "node:fs";
import * as path from "node:path";
import type { Usage } from "@earendil-works/pi-ai";
import type { PracticeFile } from "../core/practice.ts";
import {
	chapterGraphText, pauseKey, spokenText, validateWalkthrough, walkthroughSummary,
	type WalkthroughConfig, type WalkthroughRecord, type WalkthroughStep, type WalkthroughSummary, type WtChapterAudio, type WtLineAudio,
} from "../core/walkthroughs.ts";
import { pronunciationsForText } from "../core/pronunciations.ts";
import { accumulateJobUsage, piUsageToStep } from "../core/contracts/jobs.ts";
import { extractionEnabled, resolveRoleSpec } from "../core/settings-resolution.ts";
import { ModelsNotConfiguredError, ProviderKeyMissingError } from "../core/settings.ts";
import { deleteSourcesTraces, type ChatDeleteMode } from "../core/graph-deletion.ts";
import { abortExtraction } from "../agent/subagents/extraction.ts";
import { piEngineForSpec, type PiEngine } from "../agent/models.ts";
import { writeWalkthrough, type WriterClaim, type WriterSource } from "../agent/walkthrough/writer.ts";
import { openPdfBytes, pdfExtract } from "../agent/subagents/pdf-ops.ts";
import { MAX_UPLOAD_BYTES, sniffFileKind } from "../store/practice.ts";
import {
	chapterAudioDir, claimWalkthroughFiles, deleteWalkthroughRecord, listWalkthroughRecords, newWalkthroughId, readWalkthrough,
	stageWalkthroughUpload, sweepStagedWalkthroughUploads, walkthroughDir, walkthroughFilePath, writeWalkthrough as saveRecord,
} from "../store/walkthroughs.ts";
import { extractPptx } from "./video-sources.ts";
import { narrateScenes } from "./video-media.ts";
import { refreshRuntimeStatus, runtimeStatus } from "./runtime/setup.ts";
import { jobCost } from "./pricing.ts";
import { effectiveSettings, stores } from "./stores.ts";
import { extraction } from "./chat-handler.ts";

export const WALKTHROUGH_SOURCE_CAP = 60_000;
const MAX_LINKED_CLAIMS = 200;
/** Long enough for a cloned voice (ZONOS) on a long chapter. */
const CHAPTER_NARRATION_TIMEOUT_MS = 20 * 60_000;
const NO_MAIN = "Set a Main model in Settings → Models.";

export class WalkthroughInputError extends Error {}

// globalThis: Next dev gives each route its own module copy.
/** graph: each walkthrough's queue of played chapters waiting to be extracted. */
type WalkthroughGlobal = { running: Map<string, AbortController>; audio: Map<string, Promise<WtChapterAudio>>; graph: Map<string, Promise<void>> };
const g = globalThis as typeof globalThis & { __jltWalkthroughs?: WalkthroughGlobal };
const W = (g.__jltWalkthroughs ??= { running: new Map(), audio: new Map(), graph: new Map() });
W.graph ??= new Map(); // a dev server's global from before the queue existed

const read = (id: string) => readWalkthrough(id);
const save = (r: WalkthroughRecord) => saveRecord(r);

function update(id: string, change: (r: WalkthroughRecord) => WalkthroughRecord): WalkthroughRecord | null {
	const current = read(id);
	return current ? save(change(current)) : null;
}

function run(id: string, work: (signal: AbortSignal) => Promise<void>): void {
	if (W.running.has(id)) return;
	const stop = new AbortController();
	W.running.set(id, stop);
	void work(stop.signal).finally(() => { if (W.running.get(id) === stop) W.running.delete(id); });
}

/** A run that died with the server shows as failed, so it can be tried again. */
function reconcile(r: WalkthroughRecord): WalkthroughRecord {
	if (r.status === "writing" && !W.running.has(r.id)) return save({ ...r, status: "failed", progress: undefined, error: { message: "Interrupted. Try again." } });
	return r;
}

function engineFor(role: "teacher"): PiEngine | undefined {
	const spec = resolveRoleSpec(role, stores.settingsStore.readSettings());
	return spec ? piEngineForSpec(spec, true) : undefined;
}

/** Ends `from` and starts `to`: the step times the progress screen shows. */
function moveStep(steps: WalkthroughRecord["steps"], from: WalkthroughStep | null, to: WalkthroughStep | null): WalkthroughRecord["steps"] {
	const now = new Date().toISOString();
	return {
		...steps,
		...(from ? { [from]: { startedAt: steps?.[from]?.startedAt ?? now, endedAt: now } } : {}),
		...(to ? { [to]: { startedAt: now } } : {}),
	};
}

// --- Reading ---------------------------------------------------------------------------

export function getWalkthrough(id: string): WalkthroughRecord | null {
	const r = read(id);
	return r ? reconcile(r) : null;
}

export function listWalkthroughs(): WalkthroughSummary[] {
	sweepStagedWalkthroughUploads();
	return listWalkthroughRecords().map((r) => walkthroughSummary(reconcile(r)));
}

/** null when nothing was priced (Claude Code bills to your plan). */
export function walkthroughCost(r: Pick<WalkthroughRecord, "usage">): number | null {
	return r.usage.write ? jobCost({ usage: r.usage.write }) : null;
}

/** preserve-graph keeps what its chapters added to the graph; delete-nodes also removes it, keeping
 *  knowledge other sources support. Either way its coverage goes. */
export function deleteWalkthrough(id: string, mode: ChatDeleteMode): boolean {
	W.running.get(id)?.abort();
	W.running.delete(id);
	abortExtraction(id);
	if (!deleteWalkthroughRecord(id)) return false;
	deleteSourcesTraces(stores.graphStore, new Set([id]), mode);
	return true;
}

// --- Uploads ---------------------------------------------------------------------------

export async function stageWalkthroughNotes(name: string, bytes: Uint8Array): Promise<PracticeFile> {
	if (bytes.byteLength === 0) throw new WalkthroughInputError("That file is empty.");
	if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new WalkthroughInputError("That file is over 40 MB.");
	const kind = sniffFileKind(name, bytes);
	if (!kind || kind === "image") throw new WalkthroughInputError("Use a PDF, slides (.pptx) or a text file (.txt, .md, .tex).");
	if (kind === "pptx" && !runtimeStatus().ready.videos) throw new WalkthroughInputError("Reading slides needs the video tools. Open New video to set them up.");
	let pages = 1;
	if (kind === "pdf") {
		try {
			const { doc, task } = await openPdfBytes(new Uint8Array(bytes));
			try { pages = doc.numPages; } finally { await task.destroy(); }
		} catch { throw new WalkthroughInputError("That PDF couldn't be opened."); }
	}
	return stageWalkthroughUpload(name, bytes, kind, pages);
}

// --- Writing ---------------------------------------------------------------------------

function provisionalTitle(config: WalkthroughConfig): string {
	return config.topics[0]?.label ?? config.sources[0]?.name.replace(/\.[a-z]+$/i, "") ?? "Walkthrough";
}

export function createWalkthrough(config: WalkthroughConfig): WalkthroughRecord {
	const id = newWalkthroughId();
	const now = new Date().toISOString();
	const sources = claimWalkthroughFiles(id, config.sources.filter((f) => f.kind !== "image"));
	const record = save({
		version: 1, id, title: provisionalTitle(config), createdAt: now, updatedAt: now,
		config: { ...config, sources }, status: "writing", progress: "Reading your notes", steps: { sources: { startedAt: now } },
		answers: {}, audio: {}, usage: {},
	});
	run(id, (signal) => generate(id, signal));
	return record;
}

export function retryWalkthrough(id: string): WalkthroughRecord | null {
	const r = getWalkthrough(id);
	if (!r || r.status !== "failed" || W.running.has(id)) return r;
	const next = save({
		...r, status: "writing", progress: "Reading your notes", steps: { sources: { startedAt: new Date().toISOString() } },
		error: undefined, walkthrough: undefined, answers: {}, audio: {}, usage: {},
	});
	fs.rmSync(path.join(/* turbopackIgnore: true */ walkthroughDir(id), "audio"), { recursive: true, force: true });
	run(id, (signal) => generate(id, signal));
	return next;
}

function linkedClaims(ids: readonly string[]): WriterClaim[] {
	const want = new Set(ids);
	const out = new Map<string, WriterClaim>();
	for (const n of stores.graphStore.readNodes()) if (want.has(n.id) && !out.has(n.id)) out.set(n.id, { id: n.id, name: n.name, statement: n.statement });
	return [...out.values()];
}

async function fileText(id: string, file: PracticeFile): Promise<string> {
	const p = walkthroughFilePath(file, id);
	if (!p) return "";
	if (file.kind === "text") return fs.readFileSync(p, "utf8");
	if (file.kind === "pdf") return pdfExtract(p, "all");
	if (file.kind === "pptx") return extractPptx(p, path.join(/* turbopackIgnore: true */ walkthroughDir(id), "slides", file.id));
	return "";
}

function capTexts(sources: WriterSource[], cap: number): WriterSource[] {
	const per = Math.floor(cap / Math.max(1, sources.length));
	return sources.map((s) => ({ name: s.name, text: s.text.length > per ? `${s.text.slice(0, per)}\n[…the rest is cut for length]` : s.text }));
}

const onUsage = (id: string) => (usage: Usage, model: string) => {
	update(id, (r) => ({ ...r, usage: { write: accumulateJobUsage(r.usage.write, model, piUsageToStep(usage)) }, models: { write: model } }));
};

async function generate(id: string, signal: AbortSignal): Promise<void> {
	try {
		const r = read(id);
		if (!r) return;
		const engine = engineFor("teacher");
		if (!engine) throw new Error(NO_MAIN);
		const config = r.config;
		const claims = linkedClaims(config.topics.flatMap((t) => t.claimIds)).slice(0, MAX_LINKED_CLAIMS);
		const sources = capTexts(await Promise.all(config.sources.map(async (f) => ({ name: f.name, text: await fileText(id, f) }))), WALKTHROUGH_SOURCE_CAP);
		if (signal.aborted || !update(id, (s) => ({ ...s, progress: "Writing the walkthrough", steps: moveStep(s.steps, "sources", "write") }))) return;
		const walkthrough = await writeWalkthrough({ config, claims, sources, engine, signal, onStep: onUsage(id) });
		// The writer validates as it goes; this guards against a writer that didn't.
		const problem = validateWalkthrough(walkthrough, config.length);
		if (problem) throw new Error(`The walkthrough didn't come out right: ${problem.split("\n")[0]}`);
		if (signal.aborted) return;
		update(id, (s) => ({ ...s, title: walkthrough.title, walkthrough, status: "ready", progress: undefined, error: undefined, steps: moveStep(s.steps, "write", null) }));
	} catch (error) {
		if (signal.aborted) return;
		const message = error instanceof Error ? error.message : String(error);
		update(id, (s) => ({ ...s, status: "failed", progress: undefined, error: { message } }));
	}
}

// --- Answers ---------------------------------------------------------------------------

/** Saves the learner's choice at a pause; the last choice counts. */
export function answerWalkthroughPause(id: string, chapter: unknown, line: unknown, choice: unknown): WalkthroughRecord {
	const r = read(id);
	if (!r?.walkthrough) throw new WalkthroughInputError("That walkthrough isn't ready.");
	if (!Number.isInteger(chapter) || !Number.isInteger(line) || !Number.isInteger(choice)) throw new WalkthroughInputError("Send chapter, line and choice as numbers.");
	const pause = r.walkthrough.chapters[chapter as number]?.lines[line as number]?.pause;
	if (!pause) throw new WalkthroughInputError("There's no question there.");
	if ((choice as number) < 0 || (choice as number) >= pause.choices.length) throw new WalkthroughInputError("That choice isn't one of the options.");
	return save({ ...r, answers: { ...r.answers, [pauseKey(chapter as number, line as number)]: choice as number } });
}

// --- The knowledge graph ---------------------------------------------------------------

/** The learner played a chapter through to its end: queue its extraction into the graph, unless
 *  automatic extraction is off. Chapters already extracted are skipped by the pipeline. */
export function walkthroughChapterPlayed(id: string, chapter: unknown): void {
	const r = read(id);
	if (!r?.walkthrough || r.status !== "ready") throw new WalkthroughInputError("That walkthrough isn't ready.");
	if (!Number.isInteger(chapter) || (chapter as number) < 0 || (chapter as number) >= r.walkthrough.chapters.length) throw new WalkthroughInputError("There's no chapter there.");
	if (!extractionEnabled(effectiveSettings().graph)) return;
	const n = chapter as number;
	const job = async () => {
		const now = read(id);
		if (!now?.walkthrough) return;
		await extraction.extractWalkthroughChapter({
			id, title: now.title, chapter: n, chapters: now.walkthrough.chapters.length,
			chapterTitle: now.walkthrough.chapters[n]?.title ?? "", text: chapterGraphText(now.walkthrough, n),
		});
	};
	const next = (W.graph.get(id) ?? Promise.resolve()).then(job).catch((err: unknown) => {
		// Without a model or key the chapter stays uncovered, so playing it again retries.
		if (err instanceof ModelsNotConfiguredError || err instanceof ProviderKeyMissingError) {
			console.info(`[walkthrough ${id}] chapter ${n + 1} not extracted — ${err.message}`);
			return;
		}
		console.error(`[walkthrough ${id}] chapter ${n + 1} extraction failed:`, err);
	});
	W.graph.set(id, next);
	void next.finally(() => { if (W.graph.get(id) === next) W.graph.delete(id); });
}

// --- Narration -------------------------------------------------------------------------

const SCENE = "ch";
const segmentKey = (line: number) => `l${line}`;
const clipUrl = (id: string, chapter: number, line: number) => `/api/walkthroughs/${id}/files/audio/ch${chapter}/${segmentKey(line)}.mp3`;

type Durations = Record<string, { segments?: Record<string, { duration?: number; cues?: Record<string, number> }> }>;

function linesFromDurations(id: string, chapter: number, lineCount: number): (WtLineAudio | null)[] | null {
	let d: Durations;
	try { d = JSON.parse(fs.readFileSync(path.join(/* turbopackIgnore: true */ chapterAudioDir(id, chapter), "durations.json"), "utf8")) as Durations; } catch { return null; }
	const segments = d[SCENE]?.segments ?? {};
	return Array.from({ length: lineCount }, (_, line) => {
		const seg = segments[segmentKey(line)];
		const file = path.join(/* turbopackIgnore: true */ chapterAudioDir(id, chapter), `${segmentKey(line)}.mp3`);
		if (!seg || typeof seg.duration !== "number" || !fs.existsSync(file)) return null;
		return { url: clipUrl(id, chapter, line), duration: seg.duration, cues: seg.cues ?? {} };
	});
}

async function narrateChapter(id: string, chapter: number): Promise<WtChapterAudio> {
	const r = read(id);
	const ch = r?.walkthrough?.chapters[chapter];
	if (!r || !ch) throw new WalkthroughInputError("There's no such chapter.");
	// Right after a server start every tool reads as missing until the first check ends.
	const tools = runtimeStatus().checked ? runtimeStatus() : await refreshRuntimeStatus();
	if (!tools.ready.videos) return { chapter, browserVoice: true };
	if (r.audio[String(chapter)] === "ready") {
		const lines = linesFromDurations(id, chapter, ch.lines.length);
		if (lines) return { chapter, browserVoice: false, lines };
	}
	// The narration keeps its {CUE} markers so the narrator reports when each is spoken.
	const said = ch.lines.map((l) => l.say ?? l.pause?.prompt ?? "");
	const segments = Object.fromEntries(said.flatMap((text, line) => (spokenText(ch.lines[line]!) ? [[segmentKey(line), text]] : [])));
	try {
		await narrateScenes({
			scenes: { [SCENE]: { segments } }, audioDir: chapterAudioDir(id, chapter), cwd: walkthroughDir(id),
			voice: r.config.voice, voiceName: r.config.voiceName, pronunciations: pronunciationsForText(Object.values(segments)), timeoutMs: CHAPTER_NARRATION_TIMEOUT_MS,
		});
		const lines = linesFromDurations(id, chapter, ch.lines.length);
		if (!lines) throw new Error("The narration came out without timings.");
		update(id, (s) => ({ ...s, audio: { ...s.audio, [String(chapter)]: "ready" } }));
		return { chapter, browserVoice: false, lines };
	} catch (error) {
		console.warn(`[walkthroughs] narration failed for ${id} chapter ${chapter}:`, error instanceof Error ? error.message : error);
		update(id, (s) => ({ ...s, audio: { ...s.audio, [String(chapter)]: "failed" } }));
		// Every line falls back to the browser's voice.
		return { chapter, browserVoice: false, lines: ch.lines.map(() => null) };
	}
}

/** One chapter at a time, never twice at once. */
function chapterAudioOnce(id: string, chapter: number): Promise<WtChapterAudio> {
	const key = `${id}:${chapter}`;
	const running = W.audio.get(key);
	if (running) return running;
	const p = narrateChapter(id, chapter).finally(() => W.audio.delete(key));
	W.audio.set(key, p);
	return p;
}

/** A chapter's narration, made now if needed; the next chapter starts in the background. */
export async function walkthroughChapterAudio(id: string, chapter: number): Promise<WtChapterAudio> {
	const r = read(id);
	if (!r?.walkthrough) throw new WalkthroughInputError("That walkthrough isn't ready.");
	if (!Number.isInteger(chapter) || chapter < 0 || chapter >= r.walkthrough.chapters.length) throw new WalkthroughInputError("There's no such chapter.");
	const audio = await chapterAudioOnce(id, chapter);
	if (!audio.browserVoice && chapter + 1 < r.walkthrough.chapters.length) void chapterAudioOnce(id, chapter + 1).catch(() => {});
	return audio;
}

const CLIP = /^audio\/ch(\d+)\/l(\d+)\.mp3$/;

/** Serves `audio/ch<N>/l<M>.mp3`; nothing else in the folder. */
export function walkthroughFileResponse(id: string, parts: readonly string[]): Response {
	const m = CLIP.exec(parts.join("/"));
	if (!m || !read(id)) return Response.json({ error: "Not found." }, { status: 404 });
	const file = path.join(/* turbopackIgnore: true */ chapterAudioDir(id, Number(m[1])), `l${Number(m[2])}.mp3`);
	if (!fs.existsSync(file)) return Response.json({ error: "Not found." }, { status: 404 });
	const bytes = fs.readFileSync(file);
	return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "audio/mpeg", "Content-Length": String(bytes.byteLength), "Cache-Control": "no-store" } });
}
