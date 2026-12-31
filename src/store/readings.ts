import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { READINGS_DIR } from "../../config.ts";
import { writeFileAtomicSync } from "./atomic-write.ts";

// What the model read on each page of a file, kept by the file's contents: the same notes in another
// practice set are never read twice.

export interface SavedReading { version: 1; blank: boolean; text: string }

const HASH = /^[0-9a-f]{64}$/;
/** A page ("3"), or one picture on a slide ("3-2"). */
const PART = /^[0-9]+(-[0-9]+)?$/;
const readingFile = (hash: string, part: string) => path.join(/* turbopackIgnore: true */ READINGS_DIR, hash, `${part}.json`);

export const contentHash = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

export function readReading(hash: string, part: string): SavedReading | null {
	if (!HASH.test(hash) || !PART.test(part)) return null;
	try {
		const raw = JSON.parse(fs.readFileSync(readingFile(hash, part), "utf8")) as SavedReading;
		return raw?.version === 1 && typeof raw.text === "string" && typeof raw.blank === "boolean" ? raw : null;
	} catch {
		return null;
	}
}

export function writeReading(hash: string, part: string, reading: { blank: boolean; text: string }): void {
	if (!HASH.test(hash) || !PART.test(part)) throw new Error("Invalid reading key.");
	const target = readingFile(hash, part);
	fs.mkdirSync(path.dirname(target), { recursive: true });
	writeFileAtomicSync(target, JSON.stringify({ version: 1, blank: reading.blank, text: reading.text } satisfies SavedReading));
}

/** Deletes the readings of files nothing uses any more. */
export function dropUnusedReadings(inUse: ReadonlySet<string>): void {
	let names: string[] = [];
	try { names = fs.readdirSync(READINGS_DIR); } catch { return; }
	for (const n of names) {
		if (HASH.test(n) && !inUse.has(n)) fs.rmSync(path.join(/* turbopackIgnore: true */ READINGS_DIR, n), { recursive: true, force: true });
	}
}
