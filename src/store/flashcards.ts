import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import { FLASHCARDS_DIR } from "../../config.ts";
import type { DeckRecord } from "../core/flashcards.ts";
import { writeFileAtomicSync } from "./atomic-write.ts";

// <data>/flashcards/<id>/deck.json

const ID = /^fc_[a-z0-9]+_[a-f0-9]+$/;
export const isDeckId = (id: string) => ID.test(id);
export const newDeckId = () => `fc_${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;
export const newCardId = () => `c_${randomBytes(8).toString("hex")}`;

const deckDir = (id: string): string => {
	if (!isDeckId(id)) throw new Error("bad deck id");
	return path.join(/* turbopackIgnore: true */ FLASHCARDS_DIR, id);
};
const recordFile = (id: string) => path.join(/* turbopackIgnore: true */ deckDir(id), "deck.json");

export function readDeck(id: string): DeckRecord | null {
	if (!isDeckId(id)) return null;
	try {
		const d = JSON.parse(fs.readFileSync(recordFile(id), "utf8")) as DeckRecord;
		return d && d.version === 1 && d.id === id && [d.cards, d.pending, d.written, d.config?.origins].every(Array.isArray) ? d : null;
	} catch {
		return null;
	}
}

export function writeDeck(deck: DeckRecord): DeckRecord {
	const next = { ...deck, updatedAt: new Date().toISOString() };
	fs.mkdirSync(deckDir(deck.id), { recursive: true });
	writeFileAtomicSync(recordFile(deck.id), `${JSON.stringify(next, null, "\t")}\n`);
	return next;
}

/** Newest first. */
export function listDeckRecords(): DeckRecord[] {
	let names: string[] = [];
	try { names = fs.readdirSync(FLASHCARDS_DIR); } catch { return []; }
	return names.filter(isDeckId).map(readDeck).filter((d): d is DeckRecord => d !== null).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function deleteDeckRecord(id: string): boolean {
	if (!isDeckId(id) || !fs.existsSync(deckDir(id))) return false;
	fs.rmSync(deckDir(id), { recursive: true, force: true });
	return true;
}
