import { strict as assert } from "node:assert";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { inflateRawSync } from "node:zlib";
import type { WrittenCard } from "../src/agent/flashcards/writer.ts";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "jlt-flashcards-"));
process.env.LH_DATA_DIR = data; // before config.ts loads
const S = await import("../src/server/flashcards.ts");
const store = await import("../src/store/flashcards.ts");
after(() => fs.rmSync(data, { recursive: true, force: true }));

const node = (id: string) => ({ id, name: id, statement: `Statement ${id}.`, aliases: [], createdAt: "", provenance: [] });
let claims: string[] = [];
let calls: string[][] = [];
let failOn = -1;
S.flashcardDeps.graph = () => ({
	propositions: claims.map(node), nodeSessions: Object.fromEntries(claims.map((c) => [c, ["chat1"]])),
	sessions: { chat1: "Chain rule basics" }, fileSources: {}, walkthroughs: {},
});
S.flashcardDeps.write = async (o) => {
	calls.push(o.claims.map((c) => c.id));
	await new Promise((r) => setTimeout(r, 1));
	if (calls.length === failOn) throw new Error("model down");
	return o.claims.map((c): WrittenCard => ({ kind: "basic", front: `${c.id}?`, back: "Yes, $x$", claims: [c.id], keywords: ["chain rule"] }));
};
const reset = (n: number) => { claims = Array.from({ length: n }, (_, i) => `n${i}`); calls = []; failOn = -1; };
const config = { origins: [{ kind: "lesson" as const, id: "chat1", label: "Chain rule basics" }], types: "both" as const, instructions: "" };
async function settled(id: string) {
	for (let i = 0; i < 500; i++) { const d = S.getDeck(id)!; if (d.status !== "writing") return d; await new Promise((r) => setTimeout(r, 5)); }
	throw new Error("still writing");
}

function unzip(zip: Buffer): Record<string, Buffer> {
	const out: Record<string, Buffer> = {};
	for (let at = 0; zip.readUInt32LE(at) === 0x04034b50;) {
		const size = zip.readUInt32LE(at + 18), name = zip.readUInt16LE(at + 26), from = at + 30 + name;
		out[zip.toString("utf8", at + 30, from)] = inflateRawSync(zip.subarray(from, from + size));
		at = from + size;
	}
	return out;
}
async function notes(id: string) {
	const file = path.join(data, "out.anki2");
	fs.writeFileSync(file, unzip((await S.exportDeck(id))!.bytes)["collection.anki2"]!);
	const db = new DatabaseSync(file, { readOnly: true });
	try { return db.prepare("SELECT guid, mod, tags, flds FROM notes ORDER BY id").all() as { guid: string; mod: number; tags: string; flds: string }[]; } finally { db.close(); }
}

test("a large deck is written in batches without dropping a claim", async () => {
	reset(95);
	const deck = await settled(S.createDeck(config).id);
	assert.equal(deck.status, "ready");
	assert.deepEqual(calls.map((c) => c.length), [40, 40, 15]);
	assert.equal(new Set(deck.cards.flatMap((c) => c.claims)).size, 95);
});

test("a failed batch keeps earlier cards, and trying again continues from it", async () => {
	reset(60);
	failOn = 2;
	const failed = await settled(S.createDeck(config).id);
	assert.equal(failed.status, "failed");
	assert.equal(failed.error?.message, "model down");
	assert.equal(failed.cards.length, 40);
	S.retryDeck(failed.id);
	const done = await settled(failed.id);
	assert.equal(done.status, "ready");
	assert.deepEqual(done.cards.slice(0, 40), failed.cards);
	assert.deepEqual(calls.map((c) => c.length), [40, 20, 20]);
});

test("new claims are counted and written alone; a deleted card isn't offered again", async () => {
	reset(2);
	const first = await settled(S.createDeck(config).id);
	S.deleteCard(first.id, first.cards[0]!.id);
	assert.equal(S.deckView(S.getDeck(first.id)!).fresh, 0);
	claims.push("n2");
	assert.equal(S.deckView(S.getDeck(first.id)!).fresh, 1);
	S.extendDeck(first.id);
	const grown = await settled(first.id);
	assert.deepEqual(calls.at(-1), ["n2"]);
	assert.deepEqual(grown.cards.map((c) => c.claims[0]), ["n1", "n2"]);
	assert.deepEqual(grown.cards[0], first.cards[1]);
});

test("a lesson with nothing in the graph makes no deck", () => {
	reset(0);
	const before = S.listDecks().length;
	assert.throws(() => S.createDeck(config), S.FlashcardInputError);
	assert.equal(S.listDecks().length, before);
});

test("exports keep ids, and only an edited card gets a newer time", async () => {
	reset(2);
	const { id, cards } = await settled(S.createDeck(config).id);
	const old = "2026-01-01T00:00:00.000Z";
	store.writeDeck({ ...store.readDeck(id)!, cards: cards.map((c) => ({ ...c, editedAt: old })) });
	const before = await notes(id);
	assert.deepEqual(before.map((n) => n.guid), cards.map((c) => c.id));
	assert.equal(before[0]!.tags, " chain-rule Chain-rule-basics ");
	assert.equal(before[0]!.flds, "n0?\x1fYes, \\(x\\)");
	S.editCard(id, cards[0]!.id, { kind: "basic", front: "n0?", back: "Yes, $x$" }); // unchanged
	assert.deepEqual(await notes(id), before);
	S.editCard(id, cards[0]!.id, { kind: "cloze", text: "A limit exists.", blank: "limit" });
	const later = await notes(id);
	assert.equal(later[0]!.guid, before[0]!.guid);
	assert.ok(later[0]!.mod > before[0]!.mod);
	assert.deepEqual(later[1], before[1]);
	claims = []; // deleted from the graph: the card stays, without its source's tag
	assert.equal((await notes(id))[1]!.tags, " chain-rule ");
});

test("an interrupted run and a damaged file don't break the list", async () => {
	reset(1);
	const { id } = await settled(S.createDeck(config).id);
	store.writeDeck({ ...store.readDeck(id)!, status: "writing", pending: ["n0"] });
	assert.equal(S.getDeck(id)!.status, "failed");
	const broken = store.newDeckId();
	fs.mkdirSync(path.join(data, "flashcards", broken));
	fs.writeFileSync(path.join(data, "flashcards", broken, "deck.json"), '{"version":1');
	assert.equal(S.getDeck(broken), null);
	assert.ok(S.listDecks().some((d) => d.id === id));
	assert.equal(S.getDeck("../../etc"), null);
	assert.equal(S.deleteDeck(id), true);
	assert.equal(S.getDeck(id), null);
});
