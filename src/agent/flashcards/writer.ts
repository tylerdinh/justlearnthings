import { Type, type Static } from "typebox";
import type { Usage } from "@earendil-works/pi-ai";
import type { PiEngine } from "../models.ts";
import { runSubmitAgent } from "../subagents/submit-agent.ts";
import { cardProblem, type CardContent, type CardTypes } from "../../core/flashcards.ts";

/** The rules a blank is written by, and graded by in scripts/eval-cloze.ts. */
export const CLOZE_RULES = {
	subject: "Blank the term the sentence is about: a keyword, a named result, a defined word. Never filler (\"The ___ theorem states…\" with \"following\" blanked teaches nothing).",
	single: "One blank per card. A sentence with two key terms becomes two cards, each blanking one of them.",
	hidden: "Never blank something the rest of the sentence gives away, by repeating it, abbreviating it or leaving only one word that could fit.",
	math: "Math stays whole: blank a whole $…$ expression, dollar signs included, or a named quantity. Never part of a LaTeX expression.",
	hint: "Add a short hint when the blank could otherwise be filled in several right ways, saying what kind of thing it is (\"mathematician\", \"year\"). The hint never gives the answer. Leave it out when the blank is already clear.",
} as const;

const BASIC_RULES = [
	"Front/back (basic): the front asks one question that has one answer and makes sense without seeing the back. The back answers it in as few words as it can.",
	"Ask for the reason, the condition, the consequence or the difference, not only the name. No yes/no questions, and no lists to recite.",
];

export function writerSystem(types: CardTypes): string {
	return [
		"You write flashcards for one learner, who will review them in Anki for months. Each card comes from a claim in their knowledge graph: something they were taught.",
		"One idea per card. Write at least one card for every claim, and more only when a claim holds more than one idea. Don't repeat a card. Stay within what the claims say: add no facts of your own.",
		"Each card stands alone: it names its subject, so it can be answered months later without the other cards or the lesson.",
		...(types === "cloze" ? [] : BASIC_RULES),
		...(types === "basic" ? [] : [
			"Cloze (cloze): text is one full, true sentence with nothing left out. blank is the words to hide, copied exactly from text, where they appear only once.",
			...Object.values(CLOZE_RULES),
		]),
		...(types === "both" ? ["Choose the better type for each idea. Use cloze for definitions, theorem statements and formulas; use front/back for reasons, comparisons and consequences."] : []),
		"claims: the ids, from THE CLAIMS, that the card came from. At least one.",
		"keywords: 1 to 3 short topic keywords (1–3 words each, lowercase unless a proper noun). Use the exact same keyword for cards on the same topic.",
		"TEXT: plain prose with inline math in $…$ and display math in $$…$$. You may use **bold** and *italic*. No other LaTeX outside math, and no HTML. Write a literal dollar sign as \\$.",
		"Submit every card with one submit_cards call.",
	].join("\n\n");
}

const schema = Type.Object({
	cards: Type.Array(Type.Object({
		type: Type.Union([Type.Literal("basic"), Type.Literal("cloze")]),
		front: Type.Optional(Type.String({ description: "basic only: the question." })),
		back: Type.Optional(Type.String({ description: "basic only: the answer." })),
		text: Type.Optional(Type.String({ description: "cloze only: the full sentence." })),
		blank: Type.Optional(Type.String({ description: "cloze only: the words to hide, copied exactly from text." })),
		hint: Type.Optional(Type.String({ description: "cloze only: what kind of thing the blank is, when unclear." })),
		claims: Type.Array(Type.String(), { description: "Ids from THE CLAIMS." }),
		keywords: Type.Array(Type.String(), { description: "1 to 3 short topic keywords." }),
	})),
});
type Raw = Static<typeof schema>;

export type CardClaim = { id: string; name: string; statement: string };
export type WrittenCard = CardContent & { claims: string[]; keywords: string[] };
export type CardWriterInput = {
	claims: CardClaim[];
	types: CardTypes;
	instructions: string;
	/** Keywords the deck already uses. */
	keywords: string[];
};

function unique(raw: readonly string[]): string[] {
	const seen = new Map<string, string>();
	for (const k of raw.map((x) => x.trim())) if (k && !seen.has(k.toLowerCase())) seen.set(k.toLowerCase(), k);
	return [...seen.values()];
}

export function toCards(raw: Raw): WrittenCard[] {
	return raw.cards.map((c) => {
		const hint = c.hint?.trim();
		const content: CardContent = c.type === "basic"
			? { kind: "basic", front: c.front?.trim() ?? "", back: c.back?.trim() ?? "" }
			: { kind: "cloze", text: c.text?.trim() ?? "", blank: c.blank?.trim() ?? "", ...(hint ? { hint } : {}) };
		return { ...content, claims: [...new Set(c.claims)], keywords: unique(c.keywords).slice(0, 3) };
	});
}

/** What the writer has to fix, or null. */
export function cardsProblem(cards: readonly WrittenCard[], input: Pick<CardWriterInput, "claims" | "types">): string | null {
	const known = new Set(input.claims.map((c) => c.id));
	const problems = cards.flatMap((c, i) => {
		const at = `Card ${i + 1}`;
		if (input.types !== "both" && c.kind !== input.types) return [`${at}: only ${input.types} cards were asked for.`];
		const unknown = c.claims.filter((id) => !known.has(id));
		if (unknown.length) return [`${at}: ${unknown.join(", ")} isn't in THE CLAIMS.`];
		if (c.claims.length === 0) return [`${at}: give the claims it came from.`];
		if (c.keywords.length === 0) return [`${at}: give 1 to 3 keywords.`];
		const problem = cardProblem(c);
		return problem ? [`${at}: ${problem}`] : [];
	});
	const covered = new Set(cards.flatMap((c) => c.claims));
	const missed = input.claims.filter((c) => !covered.has(c.id));
	if (missed.length) problems.push(`These claims have no card yet: ${missed.map((c) => c.id).join(", ")}. Submit all the cards again, with at least one for each.`);
	return problems.length ? problems.slice(0, 12).join("\n") : null;
}

export function writerPrompt(input: CardWriterInput): string {
	return [
		`Write flashcards for ${input.claims.length === 1 ? "this claim" : `these ${input.claims.length} claims`}.${input.types === "both" ? "" : ` Write only ${input.types} cards.`}`,
		`THE CLAIMS\n${input.claims.map((c) => `[${c.id}] ${c.name}: ${c.statement}`).join("\n")}`,
		...(input.keywords.length ? [`KEYWORDS ALREADY IN THE DECK (reuse them where they fit)\n${input.keywords.join(", ")}`] : []),
		...(input.instructions ? [`THE LEARNER'S INSTRUCTIONS\n${input.instructions}`] : []),
	].join("\n\n");
}

export async function writeCards(opts: CardWriterInput & {
	engine: PiEngine;
	signal?: AbortSignal;
	onStep?: (usage: Usage, model: string) => void;
}): Promise<WrittenCard[]> {
	return toCards(await runSubmitAgent<Raw>({
		role: "teacher",
		toolName: "submit_cards",
		toolDescription: "Submit every card for these claims.",
		parameters: schema,
		fill: (raw: Raw) => raw,
		validate: (raw) => cardsProblem(toCards(raw), opts),
		systemPrompt: writerSystem(opts.types),
		prompt: writerPrompt(opts),
		engine: opts.engine,
		signal: opts.signal,
		onStep: (usage, model) => opts.onStep?.(usage, model),
		neverSubmitted: "The writer never submitted the cards.",
		maxTurns: 6,
	}));
}
