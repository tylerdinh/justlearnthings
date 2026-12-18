import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import { WALKTHROUGHS_DIR } from "../../config.ts";
import type { PracticeFile, PracticeFileKind } from "../core/practice.ts";
import type { ExtractionRunUsage } from "../core/contracts.ts";
import type { WalkthroughSourceStore } from "../core/ports.ts";
import type { WalkthroughRecord } from "../core/walkthroughs.ts";
import { writeFileAtomicSync } from "./atomic-write.ts";
import { safeFileName } from "./practice.ts";

// <data>/walkthroughs/<id>/walkthrough.json, its notes in files/<file id>/, its narration in
// audio/ch<N>/; staged uploads in uploads/<file id>/ until a walkthrough claims them.

const ID = /^wt_[a-z0-9]+_[a-f0-9]+$/;
const FILE_ID = /^f_[a-f0-9]{12}$/;
export const isWalkthroughId = (id: string) => ID.test(id);

export function newWalkthroughId(): string {
	return `wt_${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;
}

export function walkthroughDir(id: string): string {
	if (!isWalkthroughId(id)) throw new Error("bad walkthrough id");
	return path.join(/* turbopackIgnore: true */ WALKTHROUGHS_DIR, id);
}

const recordFile = (id: string) => path.join(/* turbopackIgnore: true */ walkthroughDir(id), "walkthrough.json");

/** A chapter's narration folder. */
export function chapterAudioDir(id: string, chapter: number): string {
	if (!Number.isInteger(chapter) || chapter < 0) throw new Error("bad chapter");
	return path.join(/* turbopackIgnore: true */ walkthroughDir(id), "audio", `ch${chapter}`);
}

export function readWalkthrough(id: string): WalkthroughRecord | null {
	if (!isWalkthroughId(id)) return null;
	try {
		const parsed = JSON.parse(fs.readFileSync(recordFile(id), "utf8")) as WalkthroughRecord;
		return parsed && parsed.version === 1 && parsed.id === id ? parsed : null;
	} catch {
		return null;
	}
}

export function writeWalkthrough(record: WalkthroughRecord): WalkthroughRecord {
	const next = { ...record, updatedAt: new Date().toISOString() };
	fs.mkdirSync(walkthroughDir(record.id), { recursive: true });
	writeFileAtomicSync(recordFile(record.id), `${JSON.stringify(next, null, "\t")}\n`);
	return next;
}

/** Writes without touching updatedAt, for bookkeeping the learner didn't do. */
function writeQuietly(record: WalkthroughRecord): void {
	writeFileAtomicSync(recordFile(record.id), `${JSON.stringify(record, null, "\t")}\n`);
}

export const walkthroughSourceStore: WalkthroughSourceStore = {
	titleOf: (id) => readWalkthrough(id)?.title ?? null,
	list: () => listWalkthroughRecords().map((r) => ({ id: r.id, title: r.title, createdAt: r.createdAt, updatedAt: r.updatedAt })),
	rename(id, title) {
		const r = readWalkthrough(id);
		if (r) writeWalkthrough({ ...r, title });
	},
	appendExtractionUsage(id: string, entry: ExtractionRunUsage) {
		const r = readWalkthrough(id);
		if (!r || r.extractions?.some((x) => x.startedAt === entry.startedAt)) return;
		writeQuietly({ ...r, extractions: [...(r.extractions ?? []), entry] });
	},
};

export function listWalkthroughRecords(): WalkthroughRecord[] {
	let names: string[] = [];
	try { names = fs.readdirSync(WALKTHROUGHS_DIR); } catch { return []; }
	return names
		.filter(isWalkthroughId)
		.map((n) => readWalkthrough(n))
		.filter((r): r is WalkthroughRecord => r !== null)
		.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function deleteWalkthroughRecord(id: string): boolean {
	if (!isWalkthroughId(id)) return false;
	const dir = walkthroughDir(id);
	if (!fs.existsSync(dir)) return false;
	fs.rmSync(dir, { recursive: true, force: true });
	return true;
}

const uploadsDir = () => path.join(/* turbopackIgnore: true */ WALKTHROUGHS_DIR, "uploads");

export function stageWalkthroughUpload(name: string, bytes: Uint8Array, kind: PracticeFileKind, pages: number): PracticeFile {
	const id = `f_${randomBytes(6).toString("hex")}`;
	const file: PracticeFile = { id, name: safeFileName(name), kind, pages, bytes: bytes.byteLength };
	const dir = path.join(/* turbopackIgnore: true */ uploadsDir(), id);
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, file.name), bytes);
	return file;
}

/** A walkthrough's own copy of a file, else the staged one. */
export function walkthroughFilePath(file: PracticeFile, id: string | null): string | null {
	if (!FILE_ID.test(file.id)) return null;
	const name = safeFileName(file.name);
	const own = id ? path.join(/* turbopackIgnore: true */ walkthroughDir(id), "files", file.id, name) : null;
	if (own && fs.existsSync(own)) return own;
	const staged = path.join(/* turbopackIgnore: true */ uploadsDir(), file.id, name);
	return fs.existsSync(staged) ? staged : null;
}

/** Moves staged files into the walkthrough; one that vanished is dropped from the result. */
export function claimWalkthroughFiles(id: string, files: readonly PracticeFile[]): PracticeFile[] {
	const kept: PracticeFile[] = [];
	for (const file of files) {
		if (!FILE_ID.test(file.id)) continue;
		const name = safeFileName(file.name);
		const target = path.join(/* turbopackIgnore: true */ walkthroughDir(id), "files", file.id, name);
		if (!fs.existsSync(target)) {
			const staged = path.join(/* turbopackIgnore: true */ uploadsDir(), file.id, name);
			if (!fs.existsSync(staged)) continue;
			fs.mkdirSync(path.dirname(target), { recursive: true });
			fs.renameSync(staged, target);
			fs.rmSync(path.dirname(staged), { recursive: true, force: true });
		}
		kept.push({ ...file, name });
	}
	return kept;
}

export function sweepStagedWalkthroughUploads(maxAgeMs = 86_400_000): number {
	const now = Date.now();
	let removed = 0;
	let names: string[] = [];
	try { names = fs.readdirSync(uploadsDir()); } catch { return 0; }
	for (const n of names) {
		const dir = path.join(/* turbopackIgnore: true */ uploadsDir(), n);
		try {
			if (now - fs.statSync(dir).mtimeMs > maxAgeMs) { fs.rmSync(dir, { recursive: true, force: true }); removed++; }
		} catch { /* raced */ }
	}
	return removed;
}
