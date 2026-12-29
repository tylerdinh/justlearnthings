// A deck of flashcards written from claims in the graph. Card text is math text (see practice.ts).
import type { JobUsage } from "./contracts/jobs.ts";
import { mathRanges } from "./practice.ts";

/** Which cards a deck may hold. */
export type CardTypes = "both" | "basic" | "cloze";
export const CARD_TYPES: readonly CardTypes[] = ["both", "basic", "cloze"];
export const CARD_TYPES_LABEL: Record<CardTypes, string> = { both: "Both", basic: "Front/back", cloze: "Cloze" };

type CardBase = {
	/** `c_<hex>`. Also the note's guid in Anki, so exporting again updates it. */
	id: string;
	/** The claims it came from; none on a card the learner added. */
	claims: string[];
	keywords: string[];
	/** ISO. When it was written or last edited here: Anki keeps the newer version. */
	editedAt: string;
};
export type BasicContent = { kind: "basic"; front: string; back: string };
/** `blank` is copied from `text`, where it appears exactly once. */
export type ClozeContent = { kind: "cloze"; text: string; blank: string; hint?: string };
export type CardContent = BasicContent | ClozeContent;
export type Flashcard = CardBase & CardContent;

/** What a deck was made from. Its claims are looked up again to find new ones. */
export type DeckOrigin =
	| { kind: "lesson" | "notes" | "walkthrough"; id: string; label: string }
	| { kind: "field"; path: string[]; label: string }
	| { kind: "claims"; ids: string[]; label: string };

export type DeckConfig = { origins: DeckOrigin[]; types: CardTypes; instructions: string };
export type DeckStatus = "writing" | "ready" | "failed";

export interface DeckRecord {
	version: 1;
	/** `fc_<base36>_<hex>` */
	id: string;
	title: string;
	createdAt: string;
	updatedAt: string;
	config: DeckConfig;
	status: DeckStatus;
	/** Claims still to write cards for. */
	pending: string[];
	/** Claims already written for, including any whose cards were deleted. */
	written: string[];
	/** The current run's start, for its clock. */
	startedAt: string;
	cards: Flashcard[];
	error?: { message: string };
	usage?: JobUsage;
	/** provider:id */
	model?: string;
}

export interface DeckSummary { id: string; title: string; updatedAt: string; status: DeckStatus; cards: number }

export const deckSummary = (d: DeckRecord): DeckSummary => ({ id: d.id, title: d.title, updatedAt: d.updatedAt, status: d.status, cards: d.cards.length });

/** Claims written for in one model call. */
export const CARD_BATCH = 40;
export const FLASHCARD_LIMITS = { side: 4000, hint: 200, title: 200, origins: 30, instructions: 2000 } as const;

const count = (text: string, part: string): number => {
	let n = 0;
	for (let i = text.indexOf(part); i >= 0; i = text.indexOf(part, i + 1)) n++;
	return n;
};

/** Why a cloze card's blank can't be used, or null. */
export function clozeProblem(text: string, blank: string): string | null {
	if (!text.trim()) return "Write the sentence.";
	if (!blank.trim()) return "Choose the words to blank.";
	const found = count(text, blank);
	if (found === 0) return "The blank has to be copied exactly from the sentence.";
	if (found > 1) return "The blank appears more than once in the sentence, so the rest gives it away.";
	if (blank.trim() === text.trim().replace(/[.!?]$/, "") || blank.trim() === text.trim()) return "The blank can't be the whole sentence.";
	const start = text.indexOf(blank);
	const end = start + blank.length;
	const math = mathRanges(text);
	if (math.some((m) => m.start < end && start < m.end && !(start <= m.start && m.end <= end))) return "The blank can't cut through math. Blank the whole expression, dollar signs included.";
	const inside = math.filter((m) => m.start >= start && m.end <= end);
	const prose = inside.reduceRight((s, m) => s.slice(0, m.start - start) + s.slice(m.end - start), blank);
	const marks = prose.match(/\*+/g) ?? [];
	if (marks.filter((m) => m.length === 2).length % 2 || marks.filter((m) => m.length === 1).length % 2) return "The blank can't cut through bold or italic text.";
	return null;
}

export function cardProblem(c: CardContent): string | null {
	const long = (s: string) => s.length > FLASHCARD_LIMITS.side;
	if (c.kind === "basic") {
		if (!c.front.trim()) return "Write the front.";
		if (!c.back.trim()) return "Write the back.";
		return long(c.front) || long(c.back) ? "That side is too long." : null;
	}
	if (long(c.text)) return "That sentence is too long.";
	if ((c.hint?.length ?? 0) > FLASHCARD_LIMITS.hint) return "That hint is too long.";
	return clozeProblem(c.text, c.blank);
}

type Parsed<K extends string, T> = ({ ok: true } & Record<K, T>) | { ok: false; error: string };
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** A card the learner added or edited. */
export function parseCardContent(raw: unknown): Parsed<"content", CardContent> {
	const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
	let content: CardContent;
	if (r.kind === "basic") content = { kind: "basic", front: str(r.front), back: str(r.back) };
	else if (r.kind === "cloze") content = { kind: "cloze", text: str(r.text), blank: str(r.blank), ...(str(r.hint) ? { hint: str(r.hint) } : {}) };
	else return { ok: false, error: "Send a front/back or cloze card." };
	const error = cardProblem(content);
	return error ? { ok: false, error } : { ok: true, content };
}

function parseOrigin(raw: unknown): DeckOrigin[] {
	if (!raw || typeof raw !== "object") return [];
	const r = raw as Record<string, unknown>;
	const label = str(r.label).slice(0, FLASHCARD_LIMITS.title);
	const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : []);
	if (!label) return [];
	if (r.kind === "lesson" || r.kind === "notes" || r.kind === "walkthrough") return str(r.id) ? [{ kind: r.kind, id: str(r.id), label }] : [];
	if (r.kind === "field") { const path = strings(r.path); return path.length ? [{ kind: "field", path, label }] : []; }
	if (r.kind === "claims") { const ids = [...new Set(strings(r.ids))]; return ids.length ? [{ kind: "claims", ids, label }] : []; }
	return [];
}

export function parseDeckConfig(raw: unknown): Parsed<"config", DeckConfig> {
	if (!raw || typeof raw !== "object") return { ok: false, error: "Send the deck's settings." };
	const r = raw as Record<string, unknown>;
	const origins = Array.isArray(r.origins) ? r.origins.flatMap(parseOrigin).slice(0, FLASHCARD_LIMITS.origins) : [];
	if (origins.length === 0) return { ok: false, error: "Add something from your graph to make cards from." };
	return { ok: true, config: {
		origins,
		types: CARD_TYPES.includes(r.types as CardTypes) ? (r.types as CardTypes) : "both",
		instructions: str(r.instructions).slice(0, FLASHCARD_LIMITS.instructions),
	} };
}

export type OriginClaim = { id: string; sources: readonly string[]; field: readonly string[] };

/** The ids of the claims the origins cover now, in graph order. */
export function originClaims(origins: readonly DeckOrigin[], claims: readonly OriginClaim[]): string[] {
	const covers = (o: DeckOrigin, c: OriginClaim): boolean =>
		o.kind === "claims" ? o.ids.includes(c.id)
			: o.kind === "field" ? o.path.every((name, i) => c.field[i] === name)
				: c.sources.includes(o.id);
	return claims.filter((c) => origins.some((o) => covers(o, c))).map((c) => c.id);
}

/** Of `current`, the claims the deck has never been asked to write for. */
export function newClaims(deck: Pick<DeckRecord, "pending" | "written">, current: readonly string[]): string[] {
	const known = new Set([...deck.pending, ...deck.written]);
	return current.filter((id) => !known.has(id));
}
