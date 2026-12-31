import { strict as assert } from "node:assert";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { deflateSync } from "node:zlib";
import { after, beforeEach, test } from "node:test";
import type { NotesFile, PracticeFile, PracticeSet } from "../src/core/index.ts";
import type { Slide } from "../src/server/video-sources.ts";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "jlt-notes-"));
process.env.LH_DATA_DIR = data; // before config.ts loads
process.env.LH_AUTH_FILE = path.join(data, "auth.json");
process.env.ANTHROPIC_API_KEY = "test";
const { defaultPracticeConfig, notesProblems, numberList, pageRange, pagesText, parsePracticeConfig } = await import("../src/core/index.ts");
const { settingsStore } = await import("../src/store/settings.ts");
const { stageUpload } = await import("../src/store/practice.ts");
const { openPdfBytes } = await import("../src/agent/subagents/pdf-ops.ts");
const { surveyPdf } = await import("../src/agent/notes/pdf-survey.ts");
const { appEngine } = await import("../src/server/engine.ts");
const { fitNotes, notesRoom, pdfHasText, readNotes } = await import("../src/server/notes-reader.ts");
const S = await import("../src/server/practice.ts");
after(() => fs.rmSync(data, { recursive: true, force: true }));

const strong = { model: { provider: "anthropic", id: "claude-opus-4-5" } };
beforeEach(() => {
	settingsStore.writeSettings({ version: 1, models: { strong } });
	fs.rmSync(path.join(data, "readings"), { recursive: true, force: true });
});

// --- Small PDFs --------------------------------------------------------------------------

type TestPage = { draw?: string; image?: boolean; ink?: boolean };
const typed = (s: string) => `BT /F1 14 Tf 72 700 Td (${s}) Tj ET\n`;
/** Curvy strokes; `seed` makes each one different, as handwriting is. */
const strokes = (seed: number, n = 6) => `2 w ${Array.from({ length: n }, (_, i) => { const x = 90 + i * 60, w = 11 + ((seed * 7 + i * 5) % 13); return `${x} 400 m ${x + w} ${440 + seed} ${x + w * 2} ${360 - i} ${x + w * 3} 400 c ${x + 5} 380 l ${x + w + 2} 350 l S`; }).join(" ")}\n`;
const picture = (w: number, h: number, x = 100, y = 200) => `q ${w} 0 0 ${h} ${x} ${y} cm /Im1 Do Q\n`;

function pdf(pages: TestPage[]): Uint8Array {
	const objs: string[] = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
		"<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\nA\nendstream"];
	const kids: number[] = [];
	for (const p of pages) {
		const s = p.draw ?? "";
		objs.push(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`);
		const content = objs.length;
		let annots = "";
		if (p.ink) { objs.push("<< /Type /Annot /Subtype /Ink /Rect [90 90 200 200] /InkList [[100 100 150 150 190 110]] /C [0 0 0] >>"); annots = ` /Annots [${objs.length} 0 R]`; }
		objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${content} 0 R /Resources << /Font << /F1 3 0 R >> /XObject << /Im1 4 0 R >> >>${annots} >>`);
		kids.push(objs.length);
	}
	objs[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
	let out = "%PDF-1.4\n";
	const at: number[] = [];
	objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
	const xref = out.length;
	out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
	return Uint8Array.from(Buffer.from(out, "latin1"));
}

/** A plain 2×2 PNG. */
const png = (() => {
	const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
	const chunk = (type: string, body: Buffer) => { const head = Buffer.from(type, "latin1"), len = Buffer.alloc(4), sum = Buffer.alloc(4); len.writeUInt32BE(body.length); sum.writeUInt32BE(crc(Buffer.concat([head, body]))); return Buffer.concat([len, head, body, sum]); };
	return Uint8Array.from(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", Buffer.from([0, 0, 0, 2, 0, 0, 0, 2, 8, 0, 0, 0, 0])), chunk("IDAT", deflateSync(Buffer.from([0, 0, 255, 0, 255, 0]))), chunk("IEND", Buffer.alloc(0))]));
})();

async function looks(pages: TestPage[]): Promise<number[]> {
	const { doc, task } = await openPdfBytes(pdf(pages));
	try { return (await surveyPdf(doc, pages.map((_, i) => i + 1))).filter((p) => p.look).map((p) => p.page); } finally { await task.destroy(); }
}

// --- Which pages the model reads -----------------------------------------------------------

test("only pages with handwriting, a scan or a real picture need the model", async () => {
	const rules = Array.from({ length: 30 }, (_, i) => `72 ${100 + i * 10} m 500 ${100 + i * 10} l S`).join(" ");
	assert.deepEqual(await looks([
		{ draw: typed("Plain typed page") },
		{ draw: typed("Typed with pen strokes") + strokes(1) },
		{ draw: strokes(2) },
		{ draw: "" },
		{ draw: picture(612, 792, 0, 0) },
		{ draw: typed("Typed with a figure") + picture(300, 200) },
		{ draw: typed("Typed with a small icon") + picture(20, 20) },
		{ draw: typed("Typed with a table") + rules },
		{ draw: typed("Typed with a pen annotation"), ink: true },
	]), [2, 3, 5, 6, 9]);
});

test("a template's pictures and shapes don't count, however large", async () => {
	const page = (s: string) => ({ draw: typed(s) + picture(400, 300) + strokes(3) });
	assert.deepEqual(await looks([page("One"), page("Two"), page("Three"), { draw: typed("Four") + strokes(3) + strokes(4) }]), [4]);
});

test("a PDF without any typed text is told apart", async () => {
	assert.equal(await pdfHasText(pdf([{ draw: strokes(1) }, { draw: typed("Hello") }])), true);
	assert.equal(await pdfHasText(pdf([{ draw: strokes(1) }, { draw: "" }])), false);
});

// --- Reading -------------------------------------------------------------------------------

let nextId = 0;
function source(kind: PracticeFile["kind"], bytes: Uint8Array | string, pages = 1, use?: [number, number]) {
	const name = `notes-${++nextId}.${kind === "image" ? "png" : kind === "text" ? "txt" : kind}`;
	const at = path.join(data, name);
	fs.writeFileSync(at, bytes);
	return { file: { id: `file_${nextId}`, name, kind, pages, bytes: 1, ...(use ? { use } : {}) } satisfies PracticeFile, path: at, slidesDir: path.join(data, `slides-${nextId}`) };
}
type Look = NonNullable<Parameters<typeof readNotes>[1]["look"]>;
const reader = (answer: (typedText: string, call: number) => string | Error | null) => {
	const calls: string[] = [];
	const look: Look = async ({ typed: t }) => {
		calls.push(t);
		const a = answer(t, calls.length);
		if (a instanceof Error) throw a;
		return a === null ? { blank: true, text: "" } : { blank: false, text: a };
	};
	return { calls, look };
};
const run = (sources: ReturnType<typeof source>[], look: Look, extra: Partial<Parameters<typeof readNotes>[1]> = {}) => readNotes(sources, { engine: appEngine(), signal: new AbortController().signal, look, ...extra });
const states = (f: NotesFile) => f.pages.map((p) => p.state);

const mixed = pdf([{ draw: typed("Typed only") }, { draw: typed("Typed too") + strokes(1) }, { draw: strokes(2) }, { draw: "" }, { draw: picture(612, 792, 0, 0) }]);

test("typed text is kept word for word, the model adds to it, and blank pages aren't unread", async () => {
	const { calls, look } = reader((t) => (t ? "$x^2$ in the margin" : "Handwritten proof"));
	const { files } = await run([source("pdf", mixed, 5)], look);
	assert.equal(calls.length, 3); // pages 2, 3 and 5
	assert.deepEqual(states(files[0]!), ["typed", "read", "read", "blank", "read"]);
	assert.equal(files[0]!.pages[0]!.text, "Typed only");
	assert.equal(files[0]!.pages[1]!.text, "Typed too\n\nHandwriting and pictures on this page:\n$x^2$ in the margin");
	assert.deepEqual(notesProblems(files), []);
	// Drawn on, but the model says there's nothing there.
	const empty = await run([source("pdf", pdf([{ draw: "1 g 0 0 612 792 re f" }]), 1)], reader(() => null).look);
	assert.deepEqual(states(empty.files[0]!), ["blank"]);
	assert.deepEqual(notesProblems(empty.files), []);
});

test("the same file is read once, whatever it's called", async () => {
	const first = reader(() => "Read");
	await run([source("pdf", mixed, 5)], first.look);
	const second = reader(() => "Read again");
	const progress: number[] = [];
	const { files } = await run([source("pdf", mixed, 5)], second.look, { onProgress: (done) => progress.push(done) });
	assert.equal(first.calls.length, 3);
	assert.equal(second.calls.length, 0);
	assert.deepEqual(progress, []);
	assert.equal(files[0]!.pages[2]!.text, "Read");
});

test("only the chosen pages are read", async () => {
	const { calls, look } = reader(() => "Read");
	const { files } = await run([source("pdf", mixed, 5, [2, 3])], look);
	assert.deepEqual(files[0]!.pages.map((p) => p.page), [2, 3]);
	assert.equal(calls.length, 2);
});

test("a page that fails is tried once more, then named", async () => {
	const flaky = reader((_, n) => (n === 1 ? new Error("dropped") : "Read"));
	const once = await run([source("image", png)], flaky.look);
	assert.deepEqual(states(once.files[0]!), ["read"]);
	fs.rmSync(path.join(data, "readings"), { recursive: true, force: true });

	const { calls, look } = reader((t) => (t ? new Error("bad page") : "Read"));
	const { files, error } = await run([source("pdf", mixed, 5)], look);
	assert.deepEqual(states(files[0]!), ["typed", "part", "read", "blank", "read"]);
	assert.equal(calls.length, 4);
	assert.equal(error, "bad page");
	assert.deepEqual(notesProblems(files), [`Couldn't read the pictures or handwriting on page 2 of ${files[0]!.name}. Try a clearer copy.`]);
});

test("a model or key that fails on everything isn't asked about every page", async () => {
	const { calls, look } = reader(() => new Error("invalid key"));
	const { files, error } = await run([source("pdf", pdf(Array.from({ length: 40 }, (_, i) => ({ draw: strokes(i) }))), 40)], look);
	assert.ok(calls.length <= 12, String(calls.length));
	assert.equal(error, "invalid key");
	assert.deepEqual(new Set(states(files[0]!)), new Set(["unread"]));
});

test("a model that can't read images still gets the typed text", async () => {
	const { calls, look } = reader(() => "Read");
	const engine = appEngine();
	const { files } = await run([source("pdf", mixed, 5)], look, { engine: { ...engine, model: { ...engine.model, input: ["text"] } } });
	assert.equal(calls.length, 0);
	assert.deepEqual(states(files[0]!), ["typed", "part", "unread", "blank", "unread"]);
	assert.deepEqual(notesProblems(files), [
		`Your model can't read images, so pages 3 and 5 of ${files[0]!.name} weren't read.`,
		`Your model can't read images, so the pictures on page 2 of ${files[0]!.name} weren't read.`,
	]);
});

test("slides: whole-slide pictures when there are any, else each picture; charts are named", async () => {
	const deck = async (render: boolean) => {
		const s = source("pptx", `deck ${render}`, 5);
		fs.mkdirSync(path.join(s.slidesDir, "p"), { recursive: true });
		const file = (n: string, extra = "") => { fs.writeFileSync(path.join(s.slidesDir, "p", n), Buffer.concat([png, Buffer.from(extra)])); return `p/${n}`; };
		const slide = (number: number, text: string, pictures: string[], drawn = false): Slide => ({ number, text, pictures: [...pictures, file(`logo${number}.png`)], render: render ? file(`r${number}.png`, "r") : null, drawn });
		return { s, slides: async () => [slide(1, "Title", []), slide(2, "Two pictures", [file("a.png", "a"), file("b.png", "b")]), slide(3, "A chart", [], true), slide(4, "", [], true), slide(5, "", [])] };
	};
	const plain = await deck(false);
	const a = reader((_, n) => `Picture ${n}`);
	const { files } = await run([plain.s], a.look, { slides: plain.slides });
	assert.equal(a.calls.length, 2);
	assert.deepEqual(states(files[0]!), ["typed", "read", "part", "unread", "blank"]);
	assert.deepEqual(notesProblems(files), [`The drawings on slides 3 and 4 of ${files[0]!.name} weren't read. That needs LibreOffice.`]);

	const rendered = await deck(true);
	const b = reader(() => "Slide");
	const full = await run([rendered.s], b.look, { slides: rendered.slides });
	assert.equal(b.calls.length, 3); // slides 2, 3 and 4, one picture each
	assert.deepEqual(states(full.files[0]!), ["typed", "read", "read", "read", "blank"]);
});

// --- Fitting the model ---------------------------------------------------------------------

test("notes that don't fit keep their first pages, in order, and the rest are named", () => {
	const page = (n: number) => ({ page: n, text: "x".repeat(100), state: "typed" as const });
	const book: NotesFile = { id: "a", name: "Book.pdf", kind: "pdf", pages: [1, 2, 3, 4].map(page) };
	const extra: NotesFile = { id: "b", name: "notes.txt", kind: "text", pages: [page(1)] };
	assert.deepEqual(notesProblems(fitNotes([book, extra], null).files), []);
	const cut = fitNotes([book, extra], 250);
	assert.equal(cut.texts[0]!.text.match(/--- Page/g)?.length, 2);
	assert.equal(cut.texts[1]!.text, "");
	assert.deepEqual(notesProblems(cut.files), ["Pages 3 and 4 of Book.pdf didn't fit your model.", "notes.txt didn't fit your model."]);
	const start = fitNotes([extra], 40);
	assert.equal(start.texts[0]!.text.length, 40);
	assert.deepEqual(notesProblems(start.files), ["The end of notes.txt didn't fit your model."]);
});

test("the model's limit is used when it's known, and never guessed", () => {
	const engine = appEngine();
	const as = (model: object) => ({ ...engine, model: { ...engine.model, ...model } });
	assert.ok(notesRoom(engine, 0)! > 300_000); // a 200k model holds far more than the old 60,000 characters
	assert.equal(notesRoom(as({ provider: "claude-code", id: "opus" }), 0), null);
	assert.equal(notesRoom(as({ provider: "custom", id: "local", contextWindow: 8192 }), 0), null);
	settingsStore.writeSettings({ version: 1, models: { strong }, customProvider: { baseUrl: "http://localhost:1/v1", models: [{ id: "local", context: 32_000 }] } });
	assert.ok(notesRoom(as({ provider: "custom", id: "local", contextWindow: 32_000, maxTokens: 4096 }), 0)! > 60_000);
});

test("ranges and lists read plainly", () => {
	assert.deepEqual(pageRange([2, 99], 10), [2, 10]);
	for (const raw of [[1, 10], [5, 2], [1.5, 3], ["1", 2], null, [11, 12]]) assert.equal(pageRange(raw, 10), undefined);
	assert.equal(pagesText({ kind: "pdf", pages: 61 }), "61 pages");
	assert.equal(pagesText({ kind: "pdf", pages: 61, use: [1, 24] }), "pages 1 to 24 of 61");
	assert.equal(pagesText({ kind: "pptx", pages: 9, use: [3, 3] }), "slide 3 of 9");
	assert.equal(numberList([12, 3, 4, 5, 9]), "3 to 5, 9 and 12");
	const file = { id: "file_abc", name: "a.pdf", kind: "pdf", pages: 10, bytes: 1 };
	const parsed = parsePracticeConfig({ ...defaultPracticeConfig(), scope: [{ ...file, use: [2, 4] }, { ...file, id: "file_def", use: ["x"] }] });
	assert.ok(parsed.ok);
	assert.deepEqual(parsed.config.scope.map((f) => f.use), [[2, 4], undefined]);
});

// --- In a practice set ---------------------------------------------------------------------

type Written = Parameters<typeof S.practiceDeps.write>[0];
let wrote: Written[] = [];
S.practiceDeps.write = async (opts) => { wrote.push(opts); return { title: "Set", problems: [{ n: 1, type: "free", title: "P", points: 1, statement: "S", answer: { text: "A" }, solution: ["s"], claims: [] }] }; };
S.practiceDeps.setup = () => null;
S.practiceDeps.compile = async () => ({ ok: true }) as Awaited<ReturnType<typeof S.practiceDeps.compile>>;
async function settled(id: string): Promise<PracticeSet> {
	for (let i = 0; i < 400; i++) { const s = S.getPractice(id)!; if (s.status !== "generating") return s; await new Promise((r) => setTimeout(r, 10)); }
	throw new Error("still running");
}
const config = (scope: PracticeFile[], more = {}) => ({ ...defaultPracticeConfig(), topics: [], types: ["free" as const], scope, ...more });

test("a set is written from everything read, says what wasn't, and frees its readings when deleted", async () => {
	wrote = [];
	const bytes = pdf([{ draw: typed("Typed") }, { draw: strokes(1) }, { draw: strokes(2) }]);
	const { calls, look } = reader((_, n) => (n === 1 ? "Handwritten" : new Error("smudged")));
	S.practiceDeps.look = look;
	const set = await settled(S.createPractice(config([stageUpload("Week 4.pdf", bytes, "pdf", 3)], { style: stageUpload("Old exam.png", png, "image", 1) })).id);
	assert.equal(set.status, "ready", set.error?.message);
	assert.equal(set.title, "Set");
	assert.ok(set.steps?.notes?.endedAt && set.steps.write?.endedAt);
	assert.equal(set.notes?.pages, 4);
	assert.ok(set.notes!.problems.length > 0 && set.notes!.problems.every((l) => l.startsWith("Couldn't read ")), set.notes!.problems.join());
	assert.equal(S.practiceNotes(set.id)?.length, 2);
	assert.match(wrote[0]!.scope.map((s) => s.text).join() + (wrote[0]!.style?.text ?? ""), /Handwritten/);
	assert.ok(calls.length >= 3);

	S.practiceDeps.look = reader(() => "Now clear").look;
	const again = await settled(S.retakePractice(set.id)!.id);
	assert.equal(again.notes?.problems.length, 0);
	const readings = () => fs.readdirSync(path.join(data, "readings")).length;
	assert.equal(readings(), 2);
	S.deletePractice(set.id);
	assert.equal(readings(), 2); // the second set still uses them
	S.deletePractice(again.id);
	assert.equal(readings(), 0);
});

test("a set stops only when nothing in the notes could be read", async () => {
	wrote = [];
	S.practiceDeps.look = reader(() => new Error("The key was refused.")).look;
	const failed = await settled(S.createPractice(config([stageUpload("Scan.png", png, "image", 1)])).id);
	assert.equal(failed.status, "failed");
	assert.equal(failed.error?.message, "The key was refused.");
	const blank = await settled(S.createPractice(config([stageUpload("Blank.pdf", pdf([{ draw: "" }]), "pdf", 1)])).id);
	assert.equal(blank.error?.message, "There's nothing to read in your notes.");
	assert.equal(wrote.length, 0);

	S.practiceDeps.look = reader(() => "Read at last").look;
	S.retryPractice(failed.id);
	assert.equal((await settled(failed.id)).status, "ready");
	assert.equal(wrote[0]!.scope[0]!.text, "Read at last");
});

test("a set without notes, and one saved before this, work as they did", async () => {
	const set = await settled(S.createPractice(config([], { topics: [{ label: "Limits", claimIds: [] }] })).id);
	assert.equal(set.status, "ready");
	assert.equal(set.notes, undefined);
	assert.equal(set.steps?.notes, undefined);
	assert.deepEqual(S.practiceNotes(set.id), []);
	assert.equal(S.practiceNotes("practice_missing"), null);
});

test("uploads: photos count as notes, and a file nothing could be used from is refused", async () => {
	assert.equal((await S.stagePracticeUpload("page.png", png, true)).kind, "image");
	settingsStore.writeSettings({ version: 1, models: { strong }, customProvider: {} });
	const { piModels } = await import("../src/agent/models.ts");
	const textOnly = piModels().getProviders().flatMap((p) => piModels().getModels(p.id)).find((m) => m.provider === "anthropic" && !m.input.includes("image"))
		?? piModels().getProviders().flatMap((p) => piModels().getModels(p.id)).find((m) => !m.input.includes("image"))!;
	settingsStore.writeSettings({ version: 1, models: { strong: { model: { provider: textOnly.provider, id: textOnly.id } } } });
	const refused = { message: "Your model can't read images. Choose another in Settings → Models." };
	await assert.rejects(S.stagePracticeUpload("page.png", png, true), refused);
	await assert.rejects(S.stagePracticeUpload("ink.pdf", pdf([{ draw: strokes(1) }]), true), refused);
	assert.equal((await S.stagePracticeUpload("typed.pdf", pdf([{ draw: typed("Hi") }]), true)).pages, 1);
	assert.equal((await S.stagePracticeUpload("work.png", png)).kind, "image"); // work to grade is checked when it's graded
});
