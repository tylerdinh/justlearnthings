// An Anki deck package (.apkg): a zip holding an SQLite collection in Anki's schema 11, which every
// version of Anki imports. Checked against Anki 26.11's importer.
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

/** Never change: Anki matches note types by id. (docs/adr/0004) */
const BASIC_TYPE = 1766880000001;
const CLOZE_TYPE = 1766880000002;
/** The note types' own edit time. Raise it when changing one, so Anki takes the new version. */
const TYPES_MOD = 1766880000;

export type AnkiNote = {
	/** Anki updates the note with the same guid instead of adding a copy. */
	guid: string;
	kind: "basic" | "cloze";
	/** HTML. */
	fields: [string, string];
	tags: string[];
	/** Unix seconds. On import, the newer version of a note wins. */
	mod: number;
};

const CSS = ".card {\n    font-family: arial;\n    font-size: 20px;\n    line-height: 1.5;\n    text-align: center;\n    color: black;\n    background-color: white;\n}\n";
const CLOZE_CSS = `${CSS}.cloze {\n    font-weight: bold;\n    color: blue;\n}\n.nightMode .cloze {\n    color: lightblue;\n}\n`;

const noteType = (id: number, name: string, cloze: boolean, fields: string[], front: string, back: string) => ({
	id, name, type: cloze ? 1 : 0, mod: TYPES_MOD, usn: -1, sortf: 0, did: null,
	tmpls: [{ name: cloze ? "Cloze" : "Card 1", ord: 0, qfmt: front, afmt: back, bqfmt: "", bafmt: "", did: null }],
	flds: fields.map((field, ord) => ({ name: field, ord, sticky: false, rtl: false, font: "Arial", size: 20, media: [] })),
	css: cloze ? CLOZE_CSS : CSS, latexPre: "", latexPost: "", latexsvg: false, req: [[0, "any", [0]]], tags: [], vers: [],
});

const NOTE_TYPES = {
	[BASIC_TYPE]: noteType(BASIC_TYPE, "Just Learn Things", false, ["Front", "Back"], "{{Front}}", "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}"),
	[CLOZE_TYPE]: noteType(CLOZE_TYPE, "Just Learn Things Cloze", true, ["Text", "Back Extra"], "{{cloze:Text}}", "{{cloze:Text}}<br>\n{{Back Extra}}"),
};

const ankiDeck = (id: number, name: string) => ({
	id, name, mod: TYPES_MOD, usn: -1, desc: "", dyn: 0, collapsed: false, browserCollapsed: false, conf: 1, extendNew: 0, extendRev: 0,
	newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0],
});

const DECK_OPTIONS = { 1: {
	id: 1, name: "Default", mod: 0, usn: 0, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false,
	new: { bury: false, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 0], order: 1, perDay: 20 },
	rev: { bury: false, ease4: 1.3, ivlFct: 1, maxIvl: 36500, perDay: 200, hardFactor: 1.2 },
	lapse: { delays: [10], leechAction: 1, leechFails: 8, minInt: 1, mult: 0 },
} };

const SCHEMA = `
CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
CREATE INDEX ix_notes_usn on notes (usn);
CREATE INDEX ix_cards_usn on cards (usn);
CREATE INDEX ix_revlog_usn on revlog (usn);
CREATE INDEX ix_cards_nid on cards (nid);
CREATE INDEX ix_cards_sched on cards (did, queue, due);
CREATE INDEX ix_revlog_cid on revlog (cid);
CREATE INDEX ix_notes_csum on notes (csum);`;

const plain = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");

export type AnkiDeck = { /** Unix milliseconds; the deck's id in the file. */ id: number; name: string; notes: AnkiNote[] };

async function collection(file: string, deck: AnkiDeck): Promise<void> {
	// Loaded on use: Node 22 and 24 warn that it's experimental.
	const { DatabaseSync } = await import("node:sqlite");
	const db = new DatabaseSync(file);
	try {
		db.exec(SCHEMA);
		const now = Date.now();
		const name = deck.name.replace(/:{2,}/g, ":").trim() || "Flashcards"; // `::` would nest it
		db.prepare("INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, '{}')").run(
			Math.floor(deck.id / 1000), now, now,
			JSON.stringify({ nextPos: deck.notes.length + 1, curDeck: 1, activeDecks: [1], sortType: "noteFld", sortBackwards: false, curModel: null }),
			JSON.stringify(NOTE_TYPES), JSON.stringify({ 1: ankiDeck(1, "Default"), [deck.id]: ankiDeck(deck.id, name) }), JSON.stringify(DECK_OPTIONS),
		);
		const addNote = db.prepare("INSERT INTO notes VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, 0, '')");
		const addCard = db.prepare("INSERT INTO cards VALUES (?, ?, ?, 0, ?, -1, 0, 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, '')");
		db.exec("BEGIN");
		deck.notes.forEach((n, i) => {
			const id = deck.id + i, first = plain(n.fields[0]);
			const sum = parseInt(createHash("sha1").update(first).digest("hex").slice(0, 8), 16);
			addNote.run(id, n.guid, n.kind === "cloze" ? CLOZE_TYPE : BASIC_TYPE, n.mod, n.tags.length ? ` ${n.tags.join(" ")} ` : "", n.fields.join("\x1f"), first, sum);
			addCard.run(id, id, deck.id, n.mod, i + 1);
		});
		db.exec("COMMIT");
	} finally {
		db.close();
	}
}

function zip(files: [name: string, data: Uint8Array][]): Buffer {
	const body: Buffer[] = [], directory: Buffer[] = [];
	let offset = 0;
	for (const [name, data] of files) {
		const packed = deflateRawSync(data), label = Buffer.from(name);
		// version 20, no flags, deflate, 1980-01-01
		const common = Buffer.alloc(26);
		common.writeUInt16LE(20, 0);
		common.writeUInt16LE(8, 4);
		common.writeUInt16LE(0x21, 8);
		common.writeUInt32LE(crc32(data), 10);
		common.writeUInt32LE(packed.length, 14);
		common.writeUInt32LE(data.length, 18);
		common.writeUInt16LE(label.length, 22);
		body.push(Buffer.from([0x50, 0x4b, 3, 4]), common, label, packed);
		const tail = Buffer.alloc(14);
		tail.writeUInt32LE(offset, 10);
		directory.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, tail, label);
		offset += 30 + label.length + packed.length;
	}
	const index = Buffer.concat(directory), end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(files.length, 8);
	end.writeUInt16LE(files.length, 10);
	end.writeUInt32LE(index.length, 12);
	end.writeUInt32LE(offset, 16);
	return Buffer.concat([...body, index, end]);
}

export async function ankiPackage(deck: AnkiDeck): Promise<Buffer> {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jlt-anki-"));
	try {
		const file = path.join(/* turbopackIgnore: true */ dir, "collection.anki2");
		await collection(file, deck);
		return zip([["collection.anki2", fs.readFileSync(file)], ["media", Buffer.from("{}")]]);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
}
