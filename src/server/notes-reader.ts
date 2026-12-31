import * as fs from "node:fs";
import * as path from "node:path";
import type { Usage } from "@earendil-works/pi-ai";
import { CUSTOM_PROVIDER } from "../core/auth-keys.ts";
import { CLAUDE_CODE_PROVIDER } from "../core/contracts/claude-code.ts";
import type { NotesFile, NotesPage, NotesReason } from "../core/notes.ts";
import type { PracticeFile } from "../core/practice.ts";
import type { PiEngine } from "../agent/models.ts";
import { detectSupportedImageMimeType, maxImageSide, processImage } from "../agent/image-processing/index.ts";
import { readNotesPage, type PageReading } from "../agent/notes/page-reader.ts";
import { surveyPdf } from "../agent/notes/pdf-survey.ts";
import { renderOpenPdfPage } from "../agent/subagents/headless.ts";
import { openPdfBytes } from "../agent/subagents/pdf-ops.ts";
import { contentHash, readReading, writeReading } from "../store/readings.ts";
import { readsImages } from "./engine.ts";
import { mapLimit } from "./map-limit.ts";
import { stores } from "./stores.ts";
import { extractSlides } from "./video-sources.ts";

const PAGES_AT_ONCE = 4;
/** When this many pages fail and none has worked, the rest aren't tried: the model or its key is the problem. */
const GIVE_UP_AFTER = 8;
const LOOK_HEADING = "Handwriting and pictures on this page:";

export interface NotesSource {
	file: PracticeFile;
	path: string;
	/** Where a deck's pictures are written. */
	slidesDir: string;
}

type PageImage = { data: string; mimeType: string };
/** One look the model takes. `part` names its saved reading: a page, or one picture on a slide. */
interface Look { part: string; image: () => Promise<PageImage> }
interface Planned { page: number; typed: string; looks: Look[]; /** Something on the page can't be shown to a model here. */ missing?: NotesReason }
interface PlannedFile { source: NotesSource; hash: string; pages: Planned[]; close?: () => Promise<void> }

export interface ReadNotesOptions {
	engine: PiEngine;
	signal: AbortSignal;
	/** Pages the model has read, of the pages it has to. */
	onProgress?: (done: number, total: number) => void;
	onStep?: (usage: Usage, model: string) => void;
	/** Replaced in tests, which have no model. */
	look?: typeof readNotesPage;
	slides?: typeof extractSlides;
}

async function sized(bytes: Uint8Array, engine: PiEngine): Promise<PageImage> {
	const mimeType = detectSupportedImageMimeType(bytes);
	if (!mimeType) throw new Error("That picture's format can't be read.");
	const image = await processImage(bytes, mimeType, { resizeOptions: engine.model.inputLimits?.images?.resize });
	if (!image.ok) throw new Error(image.message);
	return { data: image.data, mimeType: image.mimeType };
}

const inRange = (file: PracticeFile, pages: number): number[] => {
	const [from, to] = file.use ?? [1, pages];
	return Array.from({ length: Math.max(0, Math.min(to, pages) - from + 1) }, (_, i) => from + i);
};

async function planPdf(source: NotesSource, bytes: Uint8Array, engine: PiEngine, signal: AbortSignal): Promise<Pick<PlannedFile, "pages" | "close">> {
	// pdfjs may take the bytes it's given.
	const { doc, task } = await openPdfBytes(new Uint8Array(bytes));
	const close = () => task.destroy();
	try {
		const fitLongSide = maxImageSide(engine.model.inputLimits?.images?.resize);
		const pages = (await surveyPdf(doc, inRange(source.file, doc.numPages), signal)).map((p): Planned => ({
			page: p.page,
			typed: p.typed,
			looks: p.look ? [{ part: String(p.page), image: async () => sized(await renderOpenPdfPage(await doc.getPage(p.page), { dpi: 200, fitLongSide }, signal), engine) }] : [],
		}));
		return { pages, close };
	} catch (error) {
		await close();
		throw error;
	}
}

/** A picture on this many slides, and on at least half of them, belongs to the template. */
const TEMPLATE_SLIDES = 3;

async function planSlides(source: NotesSource, engine: PiEngine, slides: typeof extractSlides): Promise<Planned[]> {
	const deck = await slides(source.path, source.slidesDir);
	const wanted = new Set(inRange(source.file, deck.length));
	const at = (name: string) => path.join(/* turbopackIgnore: true */ source.slidesDir, name);
	const hashes = new Map(deck.flatMap((s) => s.pictures.map((p) => [p, contentHash(fs.readFileSync(at(p)))] as const)));
	const uses = new Map<string, number>();
	for (const s of deck) for (const h of new Set(s.pictures.map((p) => hashes.get(p)!))) uses.set(h, (uses.get(h) ?? 0) + 1);
	const template = (p: string) => { const n = uses.get(hashes.get(p)!)!; return n >= TEMPLATE_SLIDES && n >= deck.length / 2; };
	return deck.filter((s) => wanted.has(s.number)).map((s): Planned => {
		const pictures = s.pictures.map((p, i) => ({ p, i })).filter(({ p }) => !template(p));
		const base = { page: s.number, typed: s.text };
		if (!s.drawn && pictures.length === 0) return { ...base, looks: [] };
		if (s.render) return { ...base, looks: [{ part: String(s.number), image: async () => sized(fs.readFileSync(at(s.render!)), engine) }] };
		return {
			...base,
			looks: pictures.map(({ p, i }) => ({ part: `${s.number}-${i + 1}`, image: async () => sized(fs.readFileSync(at(p)), engine) })),
			...(s.drawn ? { missing: "libreoffice" as const } : {}),
		};
	});
}

async function planFile(source: NotesSource, opts: ReadNotesOptions): Promise<PlannedFile> {
	const bytes = fs.readFileSync(source.path);
	const hash = contentHash(bytes);
	switch (source.file.kind) {
		case "text": return { source, hash, pages: [{ page: 1, typed: bytes.toString("utf8").trim(), looks: [] }] };
		case "image": return { source, hash, pages: [{ page: 1, typed: "", looks: [{ part: "1", image: () => sized(bytes, opts.engine) }] }] };
		case "pptx": return { source, hash, pages: await planSlides(source, opts.engine, opts.slides ?? extractSlides) };
		case "pdf": return { source, hash, ...(await planPdf(source, bytes, opts.engine, opts.signal)) };
	}
}

function finishPage(p: Planned, looks: readonly (PageReading | NotesReason)[]): NotesPage {
	const read = looks.filter((l): l is PageReading => typeof l !== "string");
	const added = read.map((r) => r.text).filter(Boolean).join("\n\n");
	const text = [p.typed, added && (p.typed ? `${LOOK_HEADING}\n${added}` : added)].filter(Boolean).join("\n\n");
	const reason = looks.find((l): l is NotesReason => typeof l === "string") ?? p.missing;
	if (reason) return { page: p.page, text, state: text ? "part" : "unread", reason };
	return { page: p.page, text, state: added ? "read" : p.typed ? "typed" : "blank" };
}

/** Reads every page of the notes: its own text where that's enough, the model where it isn't. A page that can't be
 *  read is reported in the result, never thrown. `error` is the first failure, for when nothing could be read. */
export async function readNotes(sources: readonly NotesSource[], opts: ReadNotesOptions): Promise<{ files: NotesFile[]; error: string | null }> {
	const look = opts.look ?? readNotesPage;
	const planned: PlannedFile[] = [];
	let error: string | null = null;
	try {
		for (const source of sources) {
			opts.signal.throwIfAborted();
			planned.push(await planFile(source, opts));
		}
		const canLook = readsImages(opts.engine);
		const results = planned.map((f) => f.pages.map((p) => p.looks.map((): PageReading | NotesReason => "model")));
		const jobs = planned.flatMap((f, i) => f.pages.flatMap((p, j) => p.looks.map((l, k) => ({ f, p, l, put: (r: PageReading | NotesReason) => { results[i]![j]![k] = r; } }))))
			.filter((job) => { const saved = readReading(job.f.hash, job.l.part); if (saved) job.put(saved); return !saved && canLook; });
		let done = 0, worked = 0, failed = 0;
		if (jobs.length) opts.onProgress?.(0, jobs.length);
		await mapLimit(jobs, PAGES_AT_ONCE, async ({ f, p, l, put }) => {
			put("failed");
			// One more try: a page is lost for a dropped connection otherwise.
			for (let attempt = 0; attempt < 2 && (worked > 0 || failed < GIVE_UP_AFTER); attempt++) {
				opts.signal.throwIfAborted();
				try {
					const reading = await look({ image: await l.image(), typed: p.typed, engine: opts.engine, signal: opts.signal, onStep: opts.onStep });
					writeReading(f.hash, l.part, reading);
					put(reading);
					worked++;
					break;
				} catch (e) {
					opts.signal.throwIfAborted();
					failed++;
					error ??= e instanceof Error ? e.message : String(e);
				}
			}
			opts.onProgress?.(++done, jobs.length);
		});
		return {
			files: planned.map((f, i) => ({ id: f.source.file.id, name: f.source.file.name, kind: f.source.file.kind, pages: f.pages.map((p, j) => finishPage(p, results[i]![j]!)) })),
			error,
		};
	} finally {
		await Promise.all(planned.map((f) => f.close?.().catch(() => {})));
	}
}

/** Characters of notes the model has room for next to `other` characters of prompt, or null when its limit isn't known. */
export function notesRoom(engine: PiEngine, other: number): number | null {
	const { provider, id, contextWindow, maxTokens } = engine.model;
	const custom = provider === CUSTOM_PROVIDER.id ? stores.settingsStore.readSettings()?.customProvider : undefined;
	// The CLI and custom endpoints carry placeholder limits when they don't say.
	const window = provider === CLAUDE_CODE_PROVIDER ? null
		: provider === CUSTOM_PROVIDER.id ? custom?.overrides?.[id]?.context ?? custom?.models?.find((m) => m.id === id)?.context ?? null
		: contextWindow;
	if (window === null) return null;
	const INSTRUCTIONS = 3_000, CHARS_PER_TOKEN = 3; // math-heavy notes run under the usual 4
	const answer = Math.min(maxTokens, Math.floor(window / 4));
	return Math.max(0, (window - answer - INSTRUCTIONS) * CHARS_PER_TOKEN - other);
}

/** The writer's text for each file, in order, up to `room`. Pages past it are marked `out`. */
export function fitNotes(files: readonly NotesFile[], room: number | null): { files: NotesFile[]; texts: { id: string; name: string; text: string }[] } {
	let left = room ?? Number.POSITIVE_INFINITY;
	let full = false;
	const texts: { id: string; name: string; text: string }[] = [];
	const fitted = files.map((f): NotesFile => {
		const used: string[] = [];
		const pages = f.pages.map((p): NotesPage => {
			if (!p.text) return p;
			const text = f.kind === "text" || f.kind === "image" ? p.text : `--- ${f.kind === "pptx" ? "Slide" : "Page"} ${p.page} ---\n${p.text}`;
			if (!full && text.length <= left) { left -= text.length; used.push(text); return p; }
			// A text file has no pages to leave out, so its start is used.
			const start = !full && f.kind === "text" && left > 0 ? text.slice(0, left) : "";
			full = true;
			if (start) used.push(start);
			return { ...p, state: "out", ...(start ? { cut: true } : {}) };
		});
		texts.push({ id: f.id, name: f.name, text: used.join("\n\n") });
		return { ...f, pages };
	});
	return { files: fitted, texts };
}

/** Whether a PDF has any page with typed text, stopping at the first. */
export async function pdfHasText(bytes: Uint8Array): Promise<boolean> {
	const { doc, task } = await openPdfBytes(new Uint8Array(bytes));
	try {
		for (let n = 1; n <= doc.numPages; n++) {
			const { items } = await (await doc.getPage(n)).getTextContent();
			if (items.some((i) => "str" in i && i.str.trim())) return true;
		}
		return false;
	} finally {
		await task.destroy();
	}
}
