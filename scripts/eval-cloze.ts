/**
 * Checks how well the flashcard writer chooses cloze blanks: it writes cloze cards for a fixed set of
 * sentences, then a model grades every blank against the writer's five rules. Costs tokens.
 *
 *   npm run eval:cloze                          the bundled sentences (scripts/eval-cloze/sentences.json)
 *   npm run eval:cloze -- --notes <path>        up to 30 sentences from your own .md or .txt notes
 *   npm run eval:cloze -- [--notes <path>] --list    only print the sentences; calls no model
 *
 * Uses the Main model from the app's settings; LH_DATA_DIR and LH_AUTH_FILE say whose. Nothing is saved.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { Type } from "typebox";
import { ROOT } from "../config.ts";
import { CLOZE_RULES, writeCards, type WrittenCard } from "../src/agent/flashcards/writer.ts";
import { piEngineForSpec, type PiEngine } from "../src/agent/models.ts";
import { runSubmitAgent } from "../src/agent/subagents/submit-agent.ts";
import { resolveRoleSpec } from "../src/core/settings-resolution.ts";
import "../src/server/keys.ts"; // Loads saved keys and the custom endpoint, as the server does.
import { stores } from "../src/server/stores.ts";

type Sentence = { area: string; text: string; article?: string };
type Rule = keyof typeof CLOZE_RULES;
const RULES = Object.keys(CLOZE_RULES) as Rule[];
const NOTES_MAX = 30;

function fail(message: string): never {
	console.error(message);
	process.exit(2);
}

function noteFiles(p: string): string[] {
	if (!fs.existsSync(p)) fail(`There's nothing at ${p}.`);
	if (fs.statSync(p).isFile()) return [p];
	return fs.readdirSync(p, { withFileTypes: true }).filter((e) => !e.name.startsWith(".")).flatMap((e) => {
		const child = path.join(p, e.name);
		return e.isDirectory() ? noteFiles(child) : /\.(md|markdown|txt)$/i.test(e.name) ? [child] : [];
	});
}

/** Full sentences from Markdown prose, spread evenly over the notes. */
function noteSentences(p: string): Sentence[] {
	const all = noteFiles(p).flatMap((file) => fs.readFileSync(file, "utf8")
		.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/```[\s\S]*?```/g, "\n\n")
		.split(/\n\s*\n|\n(?=\s*(?:[-*+#>|]|\d+\.)\s?)/)
		.filter((block) => !/^\s*[#|]/.test(block))
		.flatMap((block) => block.replace(/^\s*(?:[-*+>]|\d+\.)\s+/, "").replace(/\s+/g, " ").split(/(?<=[.!?])\s+(?=[A-Z$])/))
		.map((s) => s.trim()).filter((s) => s.length >= 40 && s.length <= 400 && /[.!?]$/.test(s)));
	const step = Math.max(1, all.length / NOTES_MAX);
	return Array.from({ length: Math.min(all.length, NOTES_MAX) }, (_, i) => ({ area: "your notes", text: all[Math.floor(i * step)]! }));
}

const verdict = Type.Object({ ok: Type.Boolean(), why: Type.String({ description: "A few words; required when ok is false." }) });
const verdictSchema = Type.Object({ cards: Type.Array(Type.Object({ card: Type.Number(), ...Object.fromEntries(RULES.map((r) => [r, verdict])) })) });
type Verdicts = { cards: ({ card: number } & Record<Rule, { ok: boolean; why: string }>)[] };

async function grade(cards: WrittenCard[], sentences: Sentence[], engine: PiEngine): Promise<Verdicts["cards"]> {
	const graded = await runSubmitAgent<Verdicts>({
		role: "teacher", toolName: "submit_verdicts", toolDescription: "Submit a verdict on every rule for every card.", parameters: verdictSchema,
		fill: (raw: Verdicts) => raw,
		validate: (v) => (cards.every((_, i) => v.cards.filter((c) => c.card === i + 1).length === 1) && v.cards.length === cards.length ? null : `Grade each of the ${cards.length} cards once.`),
		systemPrompt: [
			"You check fill-in-the-blank flashcards strictly, as someone who has to study from them. For each card, say whether its blank follows each rule. When unsure, it doesn't.",
			...RULES.map((r) => `${r}: ${CLOZE_RULES[r]}`),
			"For single, look at all the cards from the same sentence: it fails when one blank hides two separate key terms. For hint, both a missing hint that was needed and a hint that gives the answer away fail.",
		].join("\n\n"),
		prompt: cards.map((c, i) => c.kind === "cloze"
			? `Card ${i + 1}\nFrom: ${sentences[Number(c.claims[0]!.slice(1))]!.text}\nSentence: ${c.text}\nBlank: ${c.blank}\nHint: ${c.hint ?? "(none)"}` : "").join("\n\n"),
		engine, signal: undefined, onStep: () => {}, neverSubmitted: "The grader never submitted its verdicts.", maxTurns: 4,
	});
	return graded.cards.sort((a, b) => a.card - b.card);
}

const args = process.argv.slice(2);
const at = args.indexOf("--notes");
if (at >= 0 && !args[at + 1]) fail("Give --notes a file or folder.");
const sentences: Sentence[] = at >= 0
	? noteSentences(path.resolve(args[at + 1]!))
	: (JSON.parse(fs.readFileSync(path.join(ROOT, "scripts", "eval-cloze", "sentences.json"), "utf8")) as { sentences: Sentence[] }).sentences;
if (sentences.length === 0) fail("No full sentences found in those notes.");
if (args.includes("--list")) {
	for (const s of sentences) console.log(`[${s.area}] ${s.text}`);
	process.exit(0);
}

const spec = resolveRoleSpec("teacher", stores.settingsStore.readSettings());
if (!spec) fail("Set a Main model in the app's Settings → Models first, or point LH_DATA_DIR at the app's data folder.");
const engine = piEngineForSpec(spec, true);
const areas = [...new Set(sentences.map((s) => s.area))];
const results = await Promise.all(areas.map(async (area) => {
	const claims = sentences.flatMap((s, i) => (s.area === area ? [{ id: `s${i}`, name: s.article ?? `Sentence ${i + 1}`, statement: s.text }] : []));
	const cards = await writeCards({ claims, types: "cloze", instructions: "", keywords: [], engine });
	return { area, cards, verdicts: await grade(cards, sentences, engine) };
}));

for (const { area, cards, verdicts } of results) {
	console.log(`\n${area.toUpperCase()}`);
	cards.forEach((c, i) => {
		if (c.kind !== "cloze") return;
		const broken = RULES.filter((r) => !verdicts[i]![r].ok);
		console.log(`${broken.length ? "FAIL" : "ok  "}  ${c.text.replace(c.blank, () => `[[${c.blank}${c.hint ? ` | ${c.hint}` : ""}]]`)}`);
		for (const r of broken) console.log(`        ${r}: ${verdicts[i]![r].why}`);
	});
}
console.log("");
console.table(Object.fromEntries(results.map(({ area, verdicts }) => {
	const rate = (n: number) => `${Math.round((100 * n) / verdicts.length)}%`;
	return [area, { cards: verdicts.length, "all rules": rate(verdicts.filter((v) => RULES.every((r) => v[r].ok)).length), ...Object.fromEntries(RULES.map((r) => [r, rate(verdicts.filter((v) => v[r].ok).length)])) }];
})));
process.exit(0);
