import { displayFieldPath } from "../core/fields.ts";
import {
	CARD_BATCH, FLASHCARD_LIMITS, deckSummary, newClaims, originClaims,
	type CardContent, type DeckConfig, type DeckOrigin, type DeckRecord, type DeckSummary, type Flashcard,
} from "../core/flashcards.ts";
import { ankiFields, ankiTags } from "../core/anki-text.ts";
import { accumulateJobUsage, piUsageToStep } from "../core/contracts/jobs.ts";
import type { GraphSnapshot } from "../core/contracts.ts";
import { resolveRoleSpec } from "../core/settings-resolution.ts";
import { piEngineForSpec } from "../agent/models.ts";
import { writeCards, type CardWriterInput, type WrittenCard } from "../agent/flashcards/writer.ts";
import { deleteDeckRecord, listDeckRecords, newCardId, newDeckId, readDeck, writeDeck } from "../store/flashcards.ts";
import { ankiPackage } from "./anki-package.ts";
import { fieldsView } from "./fields.ts";
import { graphView } from "./graph.ts";
import { jobCost } from "./pricing.ts";
import { stores } from "./stores.ts";

export class FlashcardInputError extends Error {}

type WriteOptions = CardWriterInput & { signal: AbortSignal; onStep: NonNullable<Parameters<typeof writeCards>[0]["onStep"]> };

/** Replaced in tests, which have no model. */
export const flashcardDeps = {
	graph: (): Pick<GraphSnapshot, "propositions" | "nodeSessions" | "sessions" | "fileSources" | "walkthroughs"> => graphView(),
	write: async (opts: WriteOptions): Promise<WrittenCard[]> => {
		const spec = resolveRoleSpec("teacher", stores.settingsStore.readSettings());
		if (!spec) throw new Error("Set a Main model in Settings → Models.");
		return writeCards({ ...opts, engine: piEngineForSpec(spec, true) });
	},
};

// globalThis: Next dev gives each route its own module copy.
const g = globalThis as typeof globalThis & { __jltFlashcards?: Map<string, AbortController> };
const running = (g.__jltFlashcards ??= new Map());

function update(id: string, change: (d: DeckRecord) => DeckRecord): DeckRecord | null {
	const current = readDeck(id);
	return current ? writeDeck(change(current)) : null;
}

/** A run that died with the server shows as failed, so it can be continued. */
function reconcile(d: DeckRecord): DeckRecord {
	return d.status === "writing" && !running.has(d.id) ? writeDeck({ ...d, status: "failed", error: { message: "Interrupted. Try again." } }) : d;
}

function claimsOf(origins: readonly DeckOrigin[]): string[] {
	const graph = flashcardDeps.graph();
	const fields = origins.some((o) => o.kind === "field") ? fieldsView() : null;
	return originClaims(origins, graph.propositions.map((p) => {
		const path = fields?.tags[p.id];
		const shown = path && fields ? displayFieldPath(path, fields.groupingLayers) : null;
		return { id: p.id, sources: graph.nodeSessions[p.id] ?? [], field: shown ? [shown.discipline, ...(shown.subdiscipline ? [shown.subdiscipline] : [])] : [] };
	}));
}

// --- Reading ---------------------------------------------------------------------------

export function getDeck(id: string): DeckRecord | null {
	const d = readDeck(id);
	return d && reconcile(d);
}

export type DeckView = { deck: DeckRecord; /** Claims its origins gained since it was written. */ fresh: number; cost: number | null };

export function deckView(deck: DeckRecord): DeckView {
	return {
		deck,
		fresh: deck.status === "ready" ? newClaims(deck, claimsOf(deck.config.origins)).length : 0,
		cost: deck.usage ? jobCost({ usage: deck.usage }) : null,
	};
}

export const listDecks = (): DeckSummary[] => listDeckRecords().map((d) => deckSummary(reconcile(d)));

export function deleteDeck(id: string): boolean {
	running.get(id)?.abort();
	running.delete(id);
	return deleteDeckRecord(id);
}

export function renameDeck(id: string, title: string): DeckRecord | null {
	const next = title.trim().slice(0, FLASHCARD_LIMITS.title);
	return next ? update(id, (d) => ({ ...d, title: next })) : getDeck(id);
}

// --- Writing ---------------------------------------------------------------------------

export function createDeck(config: DeckConfig): DeckRecord {
	const pending = claimsOf(config.origins);
	if (pending.length === 0) throw new FlashcardInputError("There's nothing in your graph from that yet. A lesson's ideas are added as you pass its steps.");
	const id = newDeckId(), now = new Date().toISOString();
	const [first, ...more] = config.origins;
	const deck = writeDeck({
		version: 1, id, title: `${first!.label}${more.length ? ` + ${more.length} more` : ""}`, createdAt: now, updatedAt: now, startedAt: now,
		config, status: "writing", pending, written: [], cards: [],
	});
	run(id);
	return deck;
}

/** Writes cards for the claims the deck's origins gained since. */
export function extendDeck(id: string): DeckRecord | null {
	const d = getDeck(id);
	if (!d || d.status !== "ready") return d;
	const fresh = newClaims(d, claimsOf(d.config.origins));
	if (fresh.length === 0) return d;
	const next = writeDeck({ ...d, status: "writing", pending: fresh, startedAt: new Date().toISOString(), error: undefined });
	run(id);
	return next;
}

/** Continues a failed run from the batch that failed. */
export function retryDeck(id: string): DeckRecord | null {
	const d = getDeck(id);
	if (!d || d.status !== "failed") return d;
	const next = writeDeck({ ...d, status: "writing", startedAt: new Date().toISOString(), error: undefined });
	run(id);
	return next;
}

function run(id: string): void {
	if (running.has(id)) return;
	const stop = new AbortController();
	running.set(id, stop);
	void generate(id, stop.signal).finally(() => { if (running.get(id) === stop) running.delete(id); });
}

async function generate(id: string, signal: AbortSignal): Promise<void> {
	try {
		for (;;) {
			const d = readDeck(id);
			if (!d || signal.aborted) return;
			const live = new Map(flashcardDeps.graph().propositions.map((p) => [p.id, p]));
			// A claim deleted since the run started has nothing left to write from.
			const claims = d.pending.flatMap((c) => live.get(c) ?? []).slice(0, CARD_BATCH);
			if (claims.length === 0) {
				if (d.cards.length === 0 && d.written.length === 0) throw new Error("Those claims are no longer in your graph.");
				writeDeck({ ...d, status: "ready", pending: [], error: undefined });
				return;
			}
			const cards = await flashcardDeps.write({
				claims: claims.map((c) => ({ id: c.id, name: c.name, statement: c.statement })),
				types: d.config.types, instructions: d.config.instructions, keywords: [...new Set(d.cards.flatMap((c) => c.keywords))].slice(0, 60),
				signal,
				onStep: (usage, model) => { if (!signal.aborted) update(id, (s) => ({ ...s, model, usage: accumulateJobUsage(s.usage, model, piUsageToStep(usage)) })); },
			});
			if (signal.aborted) return;
			const done = new Set(claims.map((c) => c.id)), editedAt = new Date().toISOString();
			update(id, (s) => ({
				...s, cards: [...s.cards, ...cards.map((c): Flashcard => ({ ...c, id: newCardId(), editedAt }))],
				pending: s.pending.filter((c) => !done.has(c)), written: [...s.written, ...done],
			}));
		}
	} catch (error) {
		if (signal.aborted) return;
		update(id, (s) => ({ ...s, status: "failed", error: { message: error instanceof Error ? error.message : String(error) } }));
	}
}

// --- Cards -----------------------------------------------------------------------------

export function addCard(id: string, content: CardContent): DeckRecord | null {
	return update(id, (d) => ({ ...d, cards: [...d.cards, { ...content, id: newCardId(), claims: [], keywords: [], editedAt: new Date().toISOString() }] }));
}

/** Null when the deck or card is gone. Saving a card unchanged leaves its edit time alone. */
export function editCard(id: string, cardId: string, content: CardContent): DeckRecord | null {
	const d = readDeck(id), card = d?.cards.find((c) => c.id === cardId);
	if (!d || !card) return null;
	const { claims, keywords, editedAt } = card;
	const next: Flashcard = { ...content, id: cardId, claims, keywords, editedAt: new Date().toISOString() };
	const same = JSON.stringify(ankiFields(card)) === JSON.stringify(ankiFields(content)) && card.kind === content.kind;
	return writeDeck({ ...d, cards: d.cards.map((c) => (c.id === cardId ? { ...next, ...(same ? { editedAt } : {}) } : c)) });
}

export function deleteCard(id: string, cardId: string): DeckRecord | null {
	const d = readDeck(id);
	return d?.cards.some((c) => c.id === cardId) ? writeDeck({ ...d, cards: d.cards.filter((c) => c.id !== cardId) }) : null;
}

// --- Export ----------------------------------------------------------------------------

const fileTitle = (p: string) => (p.split(/[\\/]/).filter(Boolean).at(-1) ?? p).replace(/\.[a-z0-9]+$/i, "");

export async function exportDeck(id: string): Promise<{ name: string; bytes: Buffer } | null> {
	const d = getDeck(id);
	if (!d) return null;
	if (d.cards.length === 0) throw new FlashcardInputError("This deck has no cards to export.");
	const graph = flashcardDeps.graph();
	const live = new Set(graph.propositions.map((p) => p.id));
	const sourceTitle = (s: string) => graph.sessions[s] ?? graph.walkthroughs[s] ?? (graph.fileSources[s] ? fileTitle(graph.fileSources[s]) : "");
	const bytes = await ankiPackage({
		id: Date.parse(d.createdAt), name: d.title,
		notes: d.cards.map((c) => ({
			guid: c.id, kind: c.kind, fields: ankiFields(c), mod: Math.floor(Date.parse(c.editedAt) / 1000),
			tags: ankiTags([...c.keywords, ...c.claims.filter((x) => live.has(x)).flatMap((x) => (graph.nodeSessions[x] ?? []).map(sourceTitle))]),
		})),
	});
	return { name: d.title, bytes };
}
