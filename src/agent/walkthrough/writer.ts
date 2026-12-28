import { Type, type TSchema } from "typebox";
import type { Usage } from "@earendil-works/pi-ai";
import type { PiEngine } from "../models.ts";
import { runSubmitAgent } from "../subagents/submit-agent.ts";
import {
	PROSE_RULE,
	WALKTHROUGH_LENGTHS, WT_COLORS, WT_LIMITS, validateWalkthrough,
	type Walkthrough, type WalkthroughConfig, type WtAction, type WtChapter, type WtLine,
} from "../../core/walkthroughs.ts";

// A walkthrough is written in one submit_walkthrough call by a one-shot submit agent; the
// validator's problems go back to the model until it passes. The guidance is adapted from the
// math tutor's lessons skill (math-tutor-plugin skills/lessons/SKILL.md), made subject-general
// and with multiple-choice pauses.

export type WriterClaim = { id: string; name: string; statement: string };
export type WriterSource = { name: string; text: string };

export interface WalkthroughWriterInput {
	config: WalkthroughConfig;
	claims: WriterClaim[];
	/** Text of the notes, slides or readings (already capped). */
	sources: WriterSource[];
}

// --- The tool's schema -----------------------------------------------------------------

const L = WT_LIMITS;
/** Expressions and coordinates: calculator notation; a bare number is accepted and turned into text. */
const Expr = (description?: string) => Type.Union([Type.String(), Type.Number()], description ? { description } : {});
const Color = Type.Union(WT_COLORS.map((c) => Type.Literal(c)));
const at = { at: Type.Optional(Type.String({ description: "Run when the narration reaches {AT} in this line's say (default: at once)." })) };
const op = <K extends string>(name: K, fields: Record<string, TSchema>, description?: string) =>
	Type.Object({ op: Type.Literal(name), ...fields, ...at }, description ? { description } : {});

const actionSchema = Type.Union([
	// Board (right pane)
	op("heading", { text: Type.String({ description: `Chapter heading; $...$ for math. ${PROSE_RULE}` }) }),
	op("text", {
		text: Type.String({ description: `A sentence or two of plain text; $...$ for math, **bold**. ${PROSE_RULE}` }),
		id: Type.Optional(Type.String({ description: "Name it to mark it later." })),
		style: Type.Optional(Type.Union([Type.Literal("normal"), Type.Literal("key"), Type.Literal("aside")], { description: "key: emphasized; aside: a muted margin note." })),
	}),
	op("math", { id: Type.String(), parts: Type.Array(Type.String(), { description: "LaTeX split into parts that can change separately: [\"3x\", \"+ 5\", \"=\", \"20\"]. Each part is valid LaTeX on its own." }) }),
	op("transform", {
		id: Type.String({ description: "A math id written earlier in this chapter." }),
		to: Type.Array(Type.String(), { description: "The new parts, in LaTeX." }),
		map: Type.Optional(Type.Array(Type.Union([Type.Integer(), Type.Null()]), { description: "For each new part, the 0-based old part it comes from; null writes it fresh. Default: identical parts move." })),
	}),
	op("mark", { id: Type.String({ description: "A math, text or table id." }), part: Type.Optional(Type.Integer({ description: "Equation part or table row." })) }),
	op("item", { text: Type.String({ description: `The next numbered-list item; $...$ for math. ${PROSE_RULE}` }) }),
	op("table", { id: Type.String(), header: Type.Array(Type.String(), { description: `Cells: plain text, $...$ for math. ${PROSE_RULE}` }), rows: Type.Array(Type.Array(Type.String()), { description: "Cells, as in header." }) }),
	op("clear", {}, "Clear the board."),
	// Art (left pane: 480 wide, 360 tall, (0, 0) top left, unless on a graph)
	op("graph", {
		id: Type.String(), x: Type.Array(Type.Number(), { description: "[smallest x, largest x]" }), y: Type.Array(Type.Number(), { description: "[smallest y, largest y]" }),
		x_label: Type.Optional(Type.String({ description: "LaTeX." })), y_label: Type.Optional(Type.String({ description: "LaTeX." })),
		ticks: Type.Optional(Type.Boolean({ description: "false: bare axes, for a schematic graph." })),
	}),
	op("plot", {
		graph: Type.String(), id: Type.String(), expr: Expr("y in terms of x and animation variables, e.g. \"x*(12-2x)^2\"."),
		color: Type.Optional(Color), trace: Type.Optional(Type.Number({ description: "Seconds to draw it left to right." })),
		domain: Type.Optional(Type.Array(Type.Number(), { description: "Only draw for x in [a, b]." })),
	}),
	op("point", {
		graph: Type.String(), id: Type.String(), x: Expr(), y: Type.Optional(Expr("Leave out to sit on the plot `on`.")),
		on: Type.Optional(Type.String({ description: "Id of the plot it lies on." })),
		label: Type.Optional(Type.String({ description: "LaTeX; [[expr:1]] shows a live value to 1 place." })), color: Type.Optional(Color),
	}),
	op("tangent", { graph: Type.String(), curve: Type.String(), x: Expr(), label: Type.Optional(Type.String()) }),
	op("shade", { graph: Type.String(), curve: Type.String(), a: Expr(), b: Expr(), color: Type.Optional(Color) }),
	op("guide", { graph: Type.String(), x: Type.Optional(Expr("A vertical dashed line here.")), y: Type.Optional(Expr("A horizontal dashed line here.")), label: Type.Optional(Type.String()) }),
	op("param", {
		name: Type.String({ description: "One lowercase letter other than x and e." }), to: Type.Number(), start: Type.Optional(Type.Number()),
		seconds: Type.Optional(Type.Number({ description: "Default 1.5; 0 sets it at once." })), loop: Type.Optional(Type.Boolean({ description: "Swing back and forth until changed." })),
	}, "Animates a variable; anything that uses it moves."),
	op("let", { name: Type.String({ description: "One lowercase letter other than x and e." }), expr: Expr("Computed from animation variables, e.g. \"12 - 2c\".") }),
	op("shape", {
		id: Type.String(),
		kind: Type.Union(["rect", "polygon", "line", "arrow", "circle", "label"].map((k) => Type.Literal(k))),
		points: Type.Array(Type.Array(Expr()), { description: "[[x, y], ...]. rect: top-left and bottom-right; line/arrow: two ends; polygon: 3+ corners; circle/label: center." }),
		r: Type.Optional(Expr("Circle radius.")), text: Type.Optional(Type.String({ description: "LaTeX for a label." })),
		graph: Type.Optional(Type.String({ description: "Use this graph's coordinates." })),
		style: Type.Optional(Type.Union(["solid", "outline", "dashed", "soft"].map((s) => Type.Literal(s)))), color: Type.Optional(Color),
	}),
	op("clear_art", {}, "Clear the drawing."),
	op("custom", {
		html: Type.String({ description: "Self-contained HTML/JS (canvas or SVG), no URLs or libraries. Follow the narration with lesson.on((line, cue) => ...)." }),
		height: Type.Optional(Type.Integer({ description: `${L.customHeight[0]} to ${L.customHeight[1]}; default 360.` })),
	}, "Only when nothing else can draw the idea."),
]);

const pauseSchema = Type.Object({
	prompt: Type.String({ description: "The question, spoken aloud: write it for the ear. Plain text: no backslashes or LaTeX." }),
	choices: Type.Array(Type.String(), { description: `${L.choices[0]} to ${L.choices[1]} options, plain text with $...$ for math. ${PROSE_RULE}` }),
	answer: Type.Integer({ description: "0-based index of the right option." }),
	explain: Type.String({ description: `One line shown after the learner answers: why the right option is right; $...$ for math. ${PROSE_RULE}` }),
});

const lineSchema = Type.Object({
	say: Type.Optional(Type.String({ description: "Narration, spoken and captioned. {CUE} just before a word times an action. Say math in words: no backslashes or LaTeX, and write _ as it is." })),
	pause: Type.Optional(pauseSchema),
	do: Type.Optional(Type.Array(actionSchema)),
}, { description: "Exactly one of say and pause." });

export const WALKTHROUGH_TOOL_SCHEMA = Type.Object({
	title: Type.String({ description: `Under ${L.title} characters. ${PROSE_RULE}` }),
	summary: Type.Optional(Type.String({ description: `One sentence. ${PROSE_RULE}` })),
	chapters: Type.Array(Type.Object({
		title: Type.String({ description: `Like a table of contents entry. ${PROSE_RULE}` }),
		layout: Type.Optional(Type.Union([Type.Literal("split"), Type.Literal("board"), Type.Literal("art")], { description: "split (default): drawing left, board right; or one pane only." })),
		lines: Type.Array(lineSchema),
	})),
});

// --- Turning the tool input into a walkthrough -----------------------------------------

type Raw = { title: string; summary?: string; chapters: { title: string; layout?: WtChapter["layout"]; lines: (Omit<WtLine, "do"> & { do?: unknown[] })[] }[] };

const EXPR_KEYS = new Set(["expr", "x", "y", "a", "b", "r"]);
const NUMERIC_EXPR_OPS = new Set(["plot", "point", "tangent", "shade", "guide", "let", "shape"]);

/** Trims text, and turns numbers given for expressions into text. Graph ranges stay numbers. */
function normalizeAction(a: Record<string, unknown>): WtAction {
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(a)) {
		if (typeof v === "string") out[k] = v.trim();
		else if (typeof v === "number" && NUMERIC_EXPR_OPS.has(String(a.op)) && EXPR_KEYS.has(k)) out[k] = String(v);
		else if (k === "points" && Array.isArray(v)) out[k] = v.map((p) => (Array.isArray(p) ? p.map((c) => (typeof c === "number" ? String(c) : typeof c === "string" ? c.trim() : c)) : p));
		else out[k] = v;
	}
	return out as WtAction;
}

export function toWalkthrough(raw: Raw): Walkthrough {
	return {
		title: raw.title.trim(),
		...(raw.summary?.trim() ? { summary: raw.summary.trim() } : {}),
		chapters: raw.chapters.map((ch) => ({
			title: ch.title.trim(),
			...(ch.layout ? { layout: ch.layout } : {}),
			lines: ch.lines.map((l) => ({
				...(l.say !== undefined ? { say: l.say.trim() } : {}),
				...(l.pause ? { pause: { prompt: l.pause.prompt.trim(), choices: l.pause.choices.map((c) => c.trim()), answer: l.pause.answer, explain: l.pause.explain.trim() } } : {}),
				do: (l.do ?? []).map((a) => normalizeAction(a as Record<string, unknown>)),
			})),
		})),
	};
}

// --- Prompts ---------------------------------------------------------------------------

const EXAMPLE = {
	title: "Solving linear equations",
	summary: "Keep the balance: undo what was done to x, in reverse order.",
	chapters: [
		{
			title: "An equation is a balance",
			lines: [
				{
					say: "Here's an equation: three x plus five equals twenty. {BALANCE}Think of it as a balance scale. The left side and the right side weigh exactly the same.",
					do: [
						{ op: "heading", text: "An equation is a balance" },
						{ op: "math", id: "eq", parts: ["3x + 5", "=", "20"] },
						{ op: "shape", id: "post", kind: "line", points: [["240", "120"], ["240", "300"]], style: "solid", color: "muted", at: "BALANCE" },
						{ op: "shape", id: "beam", kind: "line", points: [["90", "120"], ["390", "120"]], style: "solid", color: "ink", at: "BALANCE" },
						{ op: "shape", id: "left", kind: "label", points: [["90", "100"]], text: "3x + 5", color: "blue", at: "BALANCE" },
						{ op: "shape", id: "right", kind: "label", points: [["390", "100"]], text: "20", color: "orange", at: "BALANCE" },
					],
				},
				{
					say: "Solving means finding the x that keeps it balanced. {RULE}There's just one rule: whatever you do to one side, do to the other.",
					do: [
						{ op: "text", id: "rule", style: "key", text: "Whatever you do to one side, do to the other.", at: "RULE" },
						{ op: "mark", id: "rule", at: "RULE" },
					],
				},
			],
		},
		{
			title: "Two steps",
			layout: "board",
			lines: [
				{
					say: "Five is added to three x, {SUB}so subtract five from both sides. {RESULT}Twenty minus five is fifteen, so three x equals fifteen.",
					do: [
						{ op: "heading", text: "Two steps" },
						{ op: "math", id: "s", parts: ["3x", "+ 5", "=", "20"] },
						{ op: "transform", id: "s", to: ["3x", "+ 5", "- 5", "=", "20", "- 5"], map: [0, 1, null, 2, 3, null], at: "SUB" },
						{ op: "transform", id: "s", to: ["3x", "=", "15"], map: [0, 3, null], at: "RESULT" },
					],
				},
				{
					pause: {
						prompt: "What's the next step to get x on its own?",
						choices: ["Divide both sides by 3", "Subtract 3 from both sides", "Multiply both sides by 3"],
						answer: 0,
						explain: "x is multiplied by 3, so dividing both sides by 3 undoes it.",
					},
				},
				{
					say: "x is multiplied by three, {DIV}so divide both sides by three, {SOLVED}and x equals five.",
					do: [
						{ op: "transform", id: "s", to: ["\\dfrac{3x}{3}", "=", "\\dfrac{15}{3}"], map: [0, 1, 2], at: "DIV" },
						{ op: "transform", id: "s", to: ["x", "=", "5"], map: [0, 1, 2], at: "SOLVED" },
						{ op: "mark", id: "s", at: "SOLVED" },
					],
				},
			],
		},
	],
};

export const WALKTHROUGH_WRITER_SYSTEM = [
	"You write walkthroughs: short narrated, animated explainers in chapters, like a 3Blue1Brown video, for one learner who is studying hard material on their own. A player speaks each line in a natural voice with captions, writes text and LaTeX on a board as it's said, animates diagrams and graphs on an art pane, and stops at multiple-choice predict pauses until the learner answers.",
	"TEACH: build understanding of the idea, not trivia. Use a worked example the learner can follow step by step. Be correct; follow the notation of THE SOURCES and THE CLAIMS when given. Teach only what the topics and material cover.",
	"SHAPE: chapters of one idea each, titled like a table of contents. Lines of 1 to 3 spoken sentences (about 15 to 60 words). Write `say` for the ear: \"x squared\", \"f prime of x\", \"twelve minus two x\". No LaTeX, symbols or markdown in `say`.",
	"NEVER A BLANK SCREEN: every chapter's first line writes its `heading` (and, in split layout, starts a picture), and whatever the narration introduces appears as it's said. When you state goals (usually chapter 1), write each goal as an `item`, timed with a cue: \"By the end you'll be able to {G1}define it, {G2}compute it, and {G3}use it.\" with three item actions at G1, G2, G3. A chapter that never writes on its board (or never draws, for layout art) is refused. Make sure EVERY chapter of a walkthrough has some visual element appearing on the canvas, even if it is just written notes and equations.",
	"CUES: actions run when their line starts, or at a cue: put {NAME} in `say` just before the word and give the action \"at\": \"NAME\". Use cues so things appear as they're mentioned. Cue names are letters, digits and underscores; {PAUSE} is reserved. No other braces in `say`.",
	"PAUSES: a line with `pause` instead of `say` stops the player and asks a multiple-choice question. Put one before each key step you want the learner to predict: the next move, the result, which way something changes. The prompt is spoken, so write it for the ear. Give 2 to 4 options with exactly one right; draw the wrong ones from real misconceptions. `answer` is the right option's 0-based index; `explain` is one line on why it's right. The next line reveals the answer. Any walkthrough with more than 2 chapters needs at least one pause.",
	"THE BOARD (right pane): heading {text}; text {text, id?, style normal|key|aside}; math {id, parts}: an equation split into LaTeX parts; transform {id, to, map?}: new parts, map[i] = the old part it comes from, null = written fresh; mark {id, part?}: a highlighter on an equation part, text or table row; item {text}: the next numbered-list item; table {id, header, rows}; clear. Prose fields take $...$ math and **bold**.",
	"PROSE VERSUS MATH: board text, items, table cells, choices, explain and titles are plain text with $...$ for math. Outside $...$ write _, %, & and # as they are, with no backslash: `max_value`, not `max\\_value` (that would show the backslash). Inside $...$ it's LaTeX: `x_1` is a subscript, and `\\_` is only for a literal underscore that should be displayed. Art labels (`label`, `x_label`, `y_label`, shape `text`) are LaTeX throughout. `say` and pause prompts are spoken: no backslashes or LaTeX at all. Never use \\mmlToken, \\href, \\url, \\class, \\cssId, \\style, \\data, \\require or \\unicode: they're refused.",
	"TRANSFORMS ARE THE 3BLUE1BROWN MOVE: keep the parts that survive identical so they glide into place: [\"3x\", \"+ 5\", \"=\", \"20\"] → [\"3x\", \"+ 5\", \"- 5\", \"=\", \"20\", \"- 5\"] (map [0, 1, null, 2, 3, null]) → [\"3x\", \"=\", \"15\"] (map [0, 3, null]). Whenever you will transform an equation, write it split into its terms from the start (not one part for the whole fraction or expression), so each step carries terms over. Every transform must carry at least one part over; one whose map is all null only redraws the equation and is refused. When a step can't be split, such as a fraction that simplifies, keep the old form and add \"=\" and the new form after it: [\"\\\\frac{2h+h^2}{h}\"] → [\"\\\\frac{2h+h^2}{h}\", \"=\", \"2+h\"] (map [0, null, null]). To start a different equation, write a new math instead. A transform or mark needs its math written earlier in the same chapter.",
	"THE ART PANE (left): graph {id, x: [min, max], y: [min, max], x_label?, y_label?, ticks?}; plot {graph, id, expr in x, color?, trace? seconds to draw, domain?}; point {graph, id, x, y or on: a plot id, label?}; tangent {graph, curve, x, label?}; shade {graph, curve, a, b}; guide {graph, x or y: a dashed line, label?}; param {name, to, start?, seconds?, loop?}; let {name, expr}: a value that follows params; shape {id, kind rect|polygon|line|arrow|circle|label, points, r?, text?, graph?, style solid|outline|dashed|soft, color?}; clear_art.",
	"USE THE ART PANE FOR THE SUBJECT: graphs and plots when there are functions or quantities to draw; shapes, arrows and labels for diagrams, processes and structures; layout \"board\" for a chapter that is all derivation or text. Shape coordinates are pane units (480 wide, 360 tall, (0, 0) at the top left) unless `graph` is set.",
	"EXPRESSIONS use calculator notation: numbers, x, animation-variable letters, + - * / ^ ( ), sqrt abs ln log exp sin cos tan, pi. Lowercase only. Anything that uses a param moves when the param changes: a point at x \"d\" slides along its curve as d animates; a plot of \"a*x^2\" morphs as a changes; a polygon whose corners use c folds. Set a param (or let) before an expression uses it. Labels can show live values: [[expr:digits]], e.g. \"V \\\\approx [[c*(12-2c)^2:0]]\".",
	"Each chapter starts with clean panes and no params: set up what it needs; ids must be defined before they are used, within the chapter. Use the video palette. Keep each concept the same color throughout: blue, teal, green, red, pink, orange or purple. Reserve yellow for highlights. Use ink and muted for neutral text and guides.",
	"CUSTOM SCENES, rarely: custom {html, height?} puts your own HTML/JS (canvas or SVG) in the art pane, in a sandbox with no network, only when nothing above can draw the idea. Follow the narration with lesson.on((line, cue) => ...); lesson.playing and lesson.dark are available. Use the same palette via CSS variables like var(--l-blue) and var(--l-ink) on a transparent background. No URLs, no external libraries.",
	`EXAMPLE (a short walkthrough):\n${JSON.stringify(EXAMPLE)}`,
	"Submit the whole walkthrough with one submit_walkthrough call. If it is refused, the error names the chapter, line and field: fix exactly that and submit again.",
].join("\n\n");

export function walkthroughWriterPrompt(input: WalkthroughWriterInput): string {
	const c = input.config;
	const len = WALKTHROUGH_LENGTHS[c.length];
	const parts: string[] = [];
	parts.push(`Write a ${len.label.toLowerCase()} walkthrough: ${len.chapters[0]} to ${len.chapters[1]} chapters, about ${len.minutes} minutes spoken.`);
	if (c.topics.length) parts.push(`TOPICS\n${c.topics.map((t) => `- ${t.label}`).join("\n")}`);
	parts.push(input.claims.length
		? `THE CLAIMS (from the learner's knowledge graph; what they are learning)\n${input.claims.map((cl) => `[${cl.id}] ${cl.name}: ${cl.statement}`).join("\n")}`
		: "THE CLAIMS\n(none: the topics are not in the learner's graph yet)");
	if (input.sources.length) {
		parts.push("THE SOURCES: the learner's notes, slides or readings. Teach what they cover, in their notation and conventions.");
		for (const s of input.sources) parts.push(`--- ${s.name} ---\n${s.text}`);
	}
	if (c.instructions) parts.push(`THE LEARNER'S INSTRUCTIONS\n${c.instructions}`);
	return parts.join("\n\n");
}

// --- The writer ------------------------------------------------------------------------

export async function writeWalkthrough(opts: WalkthroughWriterInput & {
	engine: PiEngine;
	signal?: AbortSignal;
	onStep?: (usage: Usage, model: string) => void;
}): Promise<Walkthrough> {
	return runSubmitAgent<Walkthrough>({
		role: "teacher",
		toolName: "submit_walkthrough",
		toolDescription: "Submit the whole walkthrough: its title and every chapter, line, pause and action.",
		parameters: WALKTHROUGH_TOOL_SCHEMA,
		fill: (raw: Raw) => toWalkthrough(raw),
		validate: (w) => validateWalkthrough(w, opts.config.length),
		systemPrompt: WALKTHROUGH_WRITER_SYSTEM,
		prompt: walkthroughWriterPrompt(opts),
		engine: opts.engine,
		signal: opts.signal,
		onStep: (usage, model) => opts.onStep?.(usage, model),
		neverSubmitted: "The writer never submitted the walkthrough.",
		maxTurns: 6,
	});
}
