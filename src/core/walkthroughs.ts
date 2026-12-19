// A walkthrough is a narrated, animated explainer in chapters, described as data: chapters,
// lines of narration (or multiple-choice predict pauses), and the actions each line runs.
// Ported from the math tutor's lesson spec (math-tutor-plugin src/math_tutor/lessons/spec.py),
// without its number lines and SymPy checks. See docs/plans/2026-12-07-walkthroughs.md.
//
// The player draws it on two panes. The board (right) sets headings, prose, lists, tables and
// equations in LaTeX that write on and transform part by part. The art pane (left) draws graphs,
// plots, points and shapes that move as animation variables change; it is 480 units wide and
// 360 tall with (0, 0) at the top left. Expressions use calculator notation (`expressionNames`).
import type { ExtractionRunUsage } from "./contracts/chat.ts";
import type { JobUsage } from "./contracts/jobs.ts";
import type { PracticeFile, PracticeTopic, StepTime } from "./practice.ts";

// --- The walkthrough -------------------------------------------------------------------

/** red is the accent; the others are muted, for second series and diagrams. */
export type WtColor = "red" | "ink" | "muted" | "blue" | "green" | "gold" | "purple" | "teal";
export const WT_COLORS: readonly WtColor[] = ["red", "ink", "muted", "blue", "green", "gold", "purple", "teal"];

/** Every action may wait for a cue: it runs when the narration reaches {AT} in its line's `say`. */
type Cued = { at?: string };

// Board
export type WtHeading = Cued & { op: "heading"; text: string };
export type WtText = Cued & { op: "text"; text: string; id?: string; style?: "normal" | "key" | "aside" };
/** LaTeX split into parts that can change separately. */
export type WtMath = Cued & { op: "math"; id: string; parts: string[] };
/** `map[i]`: the 0-based old part new part i comes from; null writes it in fresh. */
export type WtTransform = Cued & { op: "transform"; id: string; to: string[]; map?: (number | null)[] };
/** Highlights an equation part or a table row. */
export type WtMark = Cued & { op: "mark"; id: string; part?: number };
export type WtItem = Cued & { op: "item"; text: string };
export type WtTable = Cued & { op: "table"; id: string; header: string[]; rows: string[][] };
export type WtClear = Cued & { op: "clear" };

// Art
export type WtGraph = Cued & { op: "graph"; id: string; x: [number, number]; y: [number, number]; x_label?: string; y_label?: string; ticks?: boolean };
export type WtPlot = Cued & { op: "plot"; graph: string; id: string; expr: string; color?: WtColor; trace?: number; domain?: [number, number] };
export type WtPoint = Cued & { op: "point"; graph: string; id: string; x: string; y?: string; on?: string; label?: string; color?: WtColor };
export type WtTangent = Cued & { op: "tangent"; graph: string; curve: string; x: string; label?: string };
export type WtShade = Cued & { op: "shade"; graph: string; curve: string; a: string; b: string; color?: WtColor };
export type WtGuide = Cued & { op: "guide"; graph: string; x?: string; y?: string; label?: string };
/** Tweens an animation variable: one lowercase letter other than x and e. */
export type WtParam = Cued & { op: "param"; name: string; to: number; start?: number; seconds?: number; loop?: boolean };
/** A value computed from animation variables that follows them. */
export type WtLet = Cued & { op: "let"; name: string; expr: string };
export type WtShapeKind = "rect" | "polygon" | "line" | "arrow" | "circle" | "label";
export type WtShape = Cued & {
	op: "shape"; id: string; kind: WtShapeKind; points: string[][]; r?: string; text?: string; graph?: string;
	style?: "solid" | "outline" | "dashed" | "soft"; color?: WtColor;
};
export type WtClearArt = Cued & { op: "clear_art" };
/** Only when no action fits: self-contained HTML/JS in a sandbox with no network. */
export type WtCustom = Cued & { op: "custom"; html: string; height?: number };

export type WtAction =
	| WtHeading | WtText | WtMath | WtTransform | WtMark | WtItem | WtTable | WtClear
	| WtGraph | WtPlot | WtPoint | WtTangent | WtShade | WtGuide | WtParam | WtLet | WtShape | WtClearArt
	| WtCustom;
export type WtOp = WtAction["op"];

/** A multiple-choice predict pause: the prompt is spoken, then the player waits for an answer. */
export interface WtPause {
	prompt: string;
	choices: string[];
	/** 0-based index of the right choice. */
	answer: number;
	/** One line shown after the learner answers. */
	explain: string;
}

/** Exactly one of `say` (narration, with {CUE} markers) and `pause`. */
export interface WtLine {
	say?: string;
	pause?: WtPause;
	do?: WtAction[];
}

export type WtLayout = "split" | "board" | "art";

export interface WtChapter {
	title: string;
	/** split: drawing left, board right; or one pane only. Default split. */
	layout?: WtLayout;
	lines: WtLine[];
}

export interface Walkthrough {
	title: string;
	summary?: string;
	chapters: WtChapter[];
}

// --- Limits ----------------------------------------------------------------------------

export const WT_LIMITS = {
	title: 80, summary: 300, chapters: 12, chapterTitle: 60, lines: 30, totalLines: 150,
	say: 900, prompt: 300, choice: 200, explain: 300, choices: [2, 4] as const, actions: 24,
	heading: 120, text: 400, item: 200, parts: 12, tableColumns: 5, tableRows: 8, expr: 200,
	traceSeconds: 20, paramSeconds: 60, shapePoints: 12, customHtml: 60_000, customHeight: [120, 720] as const,
} as const;

export type WalkthroughLength = "short" | "standard" | "long";
export const WALKTHROUGH_LENGTHS: Record<WalkthroughLength, { label: string; chapters: readonly [number, number]; minutes: number }> = {
	short: { label: "Short", chapters: [2, 3], minutes: 3 },
	standard: { label: "Standard", chapters: [4, 6], minutes: 8 },
	long: { label: "Long", chapters: [7, 10], minutes: 15 },
};
export const DEFAULT_WALKTHROUGH_LENGTH: WalkthroughLength = "standard";

// --- Expressions -----------------------------------------------------------------------

// Names the player's expression parser knows (the math tutor's answer-check.ts FUNCTIONS and CONSTANTS).
const FUNCTIONS = ["sqrt", "ln", "log", "exp", "abs", "sin", "cos", "tan", "sec", "csc", "cot", "arcsin", "arccos", "arctan", "asin", "acos", "atan"];
const CONSTANTS = ["pi", "e"];
const WORDS = [...FUNCTIONS, ...CONSTANTS].sort((a, b) => b.length - a.length);
const ALLOWED_CHARS = /^[0-9a-z.+\-*/^() ]*$/;

/**
 * The single-letter variables in a calculator expression, read the way the player's tokenizer
 * does (longest function name first, otherwise one letter at a time). Throws for anything the
 * player can't evaluate.
 */
export function expressionNames(expr: string): Set<string> {
	if (!ALLOWED_CHARS.test(expr)) {
		const bad = [...new Set([...expr].filter((ch) => !ALLOWED_CHARS.test(ch)))].sort();
		throw new Error(`can't use ${bad.join(" ")} in "${expr}": use lowercase letters, numbers, + - * / ^ ( ), and functions like sqrt(x), abs(x), sin(x), ln(x)`);
	}
	const names = new Set<string>();
	for (let i = 0; i < expr.length;) {
		if (/[a-z]/.test(expr[i]!)) {
			const word = WORDS.find((w) => expr.startsWith(w, i));
			if (word) { i += word.length; continue; }
			names.add(expr[i]!);
		}
		i += 1;
	}
	return names;
}

/** `[[expr]]` or `[[expr:digits]]` in a label shows a live value. */
export const READOUT = /\[\[(.+?)(?::([0-3]))?\]\]/g;
const CUE = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const URL_LIKE = /(https?:|wss?:|\/\/[a-z0-9-]+\.)/i;
const VARIABLE = /^[a-df-wyz]$/;
/** The narrator (python/video_utils/tts_phonon.py) reads {PAUSE} as 3 seconds of silence. */
const RESERVED_CUE = "PAUSE";

/** Prose (board text, table cells, choices, explanations, titles) is plain text with $...$ for math. */
export const PROSE_RULE =
	"Outside $...$, text is plain: write _ % & # as they are, with no backslash (a backslash there is shown literally). " +
	"Backslashes belong only inside $...$, where x_1 is a subscript and \\_ is a literal underscore, used only when one is displayed.";

/** $$...$$ or $...$ (not \$). */
const INLINE_MATH = /\$\$[\s\S]+?\$\$|(?<!\\)\$(?:\\.|[^$\\])+\$/g;

/** The first backslash outside math, with a little context; null if there's none. An escaped dollar (\$, a literal $) is allowed. */
export function strayBackslash(text: string): string | null {
	const outside = text.replace(INLINE_MATH, " ");
	const m = /\\(?!\$)/.exec(outside);
	return m ? outside.slice(Math.max(0, m.index - 12), m.index + 12).trim() : null;
}

/** Prose as meant: a LaTeX-style escape outside math (\_ \% \& \# \{ \}) is the character itself. \$ stays, a literal dollar. */
export function plainProse(text: string): string {
	return text.replace(new RegExp(`(${INLINE_MATH.source})|\\\\([_%&#{}])`, "g"), (_, math: string | undefined, ch: string | undefined) => math ?? ch ?? "");
}

const proseProblem = (text: unknown, where: string): string[] => {
	const near = isStr(text) ? strayBackslash(text) : null;
	return near === null ? [] : [`${where}: a backslash outside $...$ (near ${JSON.stringify(near)}). ${PROSE_RULE}`];
};

const spokenProblem = (text: unknown, where: string): string[] =>
	isStr(text) && text.includes("\\") ? [`${where}: narration and pause prompts are spoken plain text: no backslashes or LaTeX (say math in words, and write _ as it is)`] : [];

/** The {CUE} names in a line's narration. */
export function cueNames(say: string): Set<string> {
	return new Set([...say.matchAll(CUE)].map((m) => m[1]!));
}

/** The narration as spoken and captioned: cue markers removed. */
export function spokenText(line: WtLine): string {
	return (line.say ?? line.pause?.prompt ?? "").replace(CUE, "").replace(/\s{2,}/g, " ").trim();
}

/** [label, expression, allowed variables] for every expression in an action. */
function expressions(a: WtAction, params: ReadonlySet<string>): [string, string, ReadonlySet<string>][] {
	const withX = new Set(["x", ...params]);
	const out: [string, string, ReadonlySet<string>][] = [];
	switch (a.op) {
		case "let": out.push(["expr", a.expr, params]); break;
		case "plot": out.push(["expr", a.expr, withX]); break;
		case "point": out.push(["x", a.x, params]); if (a.y !== undefined) out.push(["y", a.y, params]); break;
		case "tangent": out.push(["x", a.x, params]); break;
		case "shade": out.push(["a", a.a, params], ["b", a.b, params]); break;
		case "guide": if (a.x !== undefined) out.push(["x", a.x, params]); if (a.y !== undefined) out.push(["y", a.y, params]); break;
		case "shape":
			a.points.forEach((p, i) => p.forEach((c) => out.push([`point ${i + 1}`, c, params])));
			if (a.r !== undefined) out.push(["r", a.r, params]);
			break;
	}
	for (const label of ["label" in a ? a.label : undefined, "text" in a ? a.text : undefined]) {
		if (label) for (const m of label.matchAll(READOUT)) out.push(["readout", m[1]!, params]);
	}
	return out;
}

// --- Validation ------------------------------------------------------------------------

const BOARD_OPS = new Set<WtOp>(["heading", "text", "math", "item", "table"]);
const DRAWN_OPS = new Set<WtOp>(["graph", "plot", "point", "tangent", "shade", "guide", "shape", "custom"]);
const ON_GRAPH = new Set<WtOp>(["plot", "point", "tangent", "shade", "guide"]);
const OPS = new Set<WtOp>([...BOARD_OPS, "transform", "mark", "clear", ...DRAWN_OPS, "param", "let", "clear_art"]);
const SHAPE_POINTS: Partial<Record<WtShapeKind, number>> = { rect: 2, line: 2, arrow: 2, circle: 1, label: 1 };

const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const tooLong = (v: string | undefined, max: number) => v !== undefined && v.length > max;
const isPair = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(isNum);

/** Problems with one action's own fields, before cross-references. */
function actionShape(a: WtAction): string | null {
	const L = WT_LIMITS;
	switch (a.op) {
		case "heading": return !isStr(a.text) ? "needs text" : tooLong(a.text, L.heading) ? `keep text under ${L.heading} characters` : null;
		case "text": return !isStr(a.text) ? "needs text" : tooLong(a.text, L.text) ? `keep text under ${L.text} characters` : null;
		case "item": return !isStr(a.text) ? "needs text" : tooLong(a.text, L.item) ? `keep text under ${L.item} characters` : null;
		case "math": return !isStr(a.id) ? "needs an id" : !Array.isArray(a.parts) || a.parts.length < 1 || a.parts.length > L.parts ? `needs 1 to ${L.parts} parts` : null;
		case "transform": return !Array.isArray(a.to) || a.to.length < 1 || a.to.length > L.parts ? `needs 1 to ${L.parts} parts in \`to\`` : null;
		case "table":
			if (!Array.isArray(a.header) || a.header.length < 1 || a.header.length > L.tableColumns) return `needs 1 to ${L.tableColumns} header cells`;
			if (!Array.isArray(a.rows) || a.rows.length < 1 || a.rows.length > L.tableRows) return `needs 1 to ${L.tableRows} rows`;
			return null;
		case "graph": return !isPair(a.x) || !isPair(a.y) ? "x and y are [smallest, largest]" : a.x[0] >= a.x[1] || a.y[0] >= a.y[1] ? "each range goes from smallest to largest" : null;
		case "plot":
			if (a.trace !== undefined && (!isNum(a.trace) || a.trace < 0 || a.trace > L.traceSeconds)) return `trace is 0 to ${L.traceSeconds} seconds`;
			if (a.domain !== undefined && !isPair(a.domain)) return "domain is [a, b]";
			return null;
		case "param":
			if (!isNum(a.to)) return "needs a number `to`";
			if (a.seconds !== undefined && (!isNum(a.seconds) || a.seconds < 0 || a.seconds > L.paramSeconds)) return `seconds is 0 to ${L.paramSeconds}`;
			return !VARIABLE.test(a.name) ? "an animation variable is one lowercase letter other than x and e" : null;
		case "let": return !VARIABLE.test(a.name) ? "an animation variable is one lowercase letter other than x and e" : null;
		case "shape": {
			if (!Array.isArray(a.points) || a.points.length < 1 || a.points.length > L.shapePoints) return `needs 1 to ${L.shapePoints} points`;
			if (a.points.some((p) => !Array.isArray(p) || p.length !== 2)) return "each point is [x, y]";
			const need = SHAPE_POINTS[a.kind];
			if (need && a.points.length !== need) return `a ${a.kind} takes ${need} point${need === 1 ? "" : "s"}`;
			if (a.kind === "polygon" && a.points.length < 3) return "a polygon needs 3 or more points";
			if (a.kind === "circle" && a.r === undefined) return "a circle needs r";
			if (a.kind === "label" && !a.text) return "a label needs text";
			return null;
		}
		case "custom":
			if (!isStr(a.html)) return "needs html";
			if (a.html.length > L.customHtml) return `keep html under ${L.customHtml} characters`;
			if (URL_LIKE.test(a.html)) return "custom scenes can't load anything from the network (no URLs)";
			if (a.height !== undefined && (!isNum(a.height) || a.height < L.customHeight[0] || a.height > L.customHeight[1])) return `height is ${L.customHeight[0]} to ${L.customHeight[1]}`;
			return null;
		default: return null;
	}
}

function pauseProblems(p: WtPause, at: string): string[] {
	const L = WT_LIMITS;
	const out: string[] = [];
	if (!isStr(p.prompt) || !p.prompt.trim()) out.push(`${at}: a pause needs a prompt`);
	else if (p.prompt.length > L.prompt) out.push(`${at}: keep the pause prompt under ${L.prompt} characters`);
	else out.push(...spokenProblem(p.prompt, `${at}, pause prompt`));
	if (!Array.isArray(p.choices) || p.choices.length < L.choices[0] || p.choices.length > L.choices[1]) {
		out.push(`${at}: a pause has ${L.choices[0]} to ${L.choices[1]} choices`);
	} else {
		if (p.choices.some((c) => !isStr(c) || !c.trim())) out.push(`${at}: every choice needs text`);
		if (p.choices.some((c) => isStr(c) && c.length > L.choice)) out.push(`${at}: keep each choice under ${L.choice} characters`);
		if (!Number.isInteger(p.answer) || p.answer < 0 || p.answer >= p.choices.length) out.push(`${at}: answer is the 0-based index of the right choice (0 to ${p.choices.length - 1})`);
		p.choices.forEach((c, i) => out.push(...proseProblem(c, `${at}, choice ${i + 1}`)));
	}
	if (!isStr(p.explain) || !p.explain.trim()) out.push(`${at}: a pause needs a one-line explain`);
	else if (p.explain.length > L.explain) out.push(`${at}: keep explain under ${L.explain} characters`);
	else out.push(...proseProblem(p.explain, `${at}, explain`));
	return out;
}

/**
 * A transform moves the parts that survive. One where nothing carries over (every map entry null, or
 * no identical part without a map) only rewrites the equation, losing the move.
 */
function transformProblems(a: WtTransform, from: readonly string[], at: string): string[] {
	if (a.map !== undefined) {
		if (a.map.length !== a.to.length) return [];
		if (a.map.some((m) => m !== null && (!Number.isInteger(m) || m < 0 || m >= from.length))) return [`${at}: each \`map\` entry is null or an old part's 0-based index (0 to ${from.length - 1})`];
		if (a.map.every((m) => m === null)) return [`${at}: nothing carries over: split the equation into parts so the parts that survive move`];
		return [];
	}
	return a.to.some((p) => from.includes(p)) ? [] : [`${at}: nothing carries over: split the equation into parts so the parts that survive move`];
}

/** Names are defined before use within the chapter (the panes reset each chapter), and its panes show something. */
function chapterProblems(ch: WtChapter, c: number): string[] {
	const L = WT_LIMITS;
	const where = `chapter ${c + 1} ("${ch.title}")`;
	const out: string[] = [];
	if (!isStr(ch.title) || !ch.title.trim()) out.push(`chapter ${c + 1}: needs a title`);
	else if (ch.title.length > L.chapterTitle) out.push(`${where}: keep the title under ${L.chapterTitle} characters`);
	else out.push(...proseProblem(ch.title, `${where}, title`));
	if (ch.layout !== undefined && !["split", "board", "art"].includes(ch.layout)) out.push(`${where}: layout is split, board or art`);
	if (!Array.isArray(ch.lines) || ch.lines.length < 1 || ch.lines.length > L.lines) {
		out.push(`${where}: needs 1 to ${L.lines} lines`);
		return out;
	}

	const defined = { graph: new Set<string>(), plot: new Set<string>(), math: new Set<string>(), mark: new Set<string>() };
	/** Each equation's current parts, so a transform can be checked against what it changes. */
	const equations = new Map<string, string[]>();
	const params = new Set<string>();
	const lets = new Set<string>();
	ch.lines.forEach((line, n) => {
		const lineAt = `${where}, line ${n + 1}`;
		const actions = line.do ?? [];
		if ((line.say === undefined) === (line.pause === undefined)) out.push(`${lineAt}: a line has \`say\` (narration) or \`pause\` (a predict question), not both or neither`);
		if (line.say !== undefined) {
			if (!isStr(line.say) || !line.say.trim()) out.push(`${lineAt}: \`say\` is empty`);
			else if (line.say.length > L.say) out.push(`${lineAt}: keep \`say\` under ${L.say} characters`);
			else if (/[{}]/.test(line.say.replace(CUE, ""))) out.push(`${lineAt}: narration can't contain braces except {CUE} markers`);
			else if (cueNames(line.say).has(RESERVED_CUE)) out.push(`${lineAt}: {${RESERVED_CUE}} is reserved by the narrator; name the cue something else`);
			else out.push(...spokenProblem(line.say, lineAt));
		}
		if (line.pause !== undefined) out.push(...pauseProblems(line.pause, lineAt));
		if (actions.length > L.actions) out.push(`${lineAt}: at most ${L.actions} actions per line`);
		const cues = cueNames(isStr(line.say) ? line.say : "");

		for (const a of actions) {
			const at = `${lineAt}, ${a.op}`;
			if (!OPS.has(a.op)) { out.push(`${lineAt}: unknown action "${String(a.op)}"`); continue; }
			if (a.at !== undefined && !cues.has(a.at)) out.push(`${at}: waits for {${a.at}}, which isn't in this line's \`say\``);
			const own = actionShape(a);
			if (own) { out.push(`${at}: ${own}`); continue; }
			if (a.op === "heading" || a.op === "text" || a.op === "item") out.push(...proseProblem(a.text, at));
			if (a.op === "table") [...a.header, ...a.rows.flat()].forEach((cell) => out.push(...proseProblem(cell, at)));

			if (a.op === "graph") defined.graph.add(a.id);
			if (a.op === "param") params.add(a.name);
			if (a.op === "let" && params.has(a.name) && !lets.has(a.name)) out.push(`${at}: ${a.name} is already an animation variable`);
			const graph = ON_GRAPH.has(a.op) || (a.op === "shape" && a.graph) ? (a as { graph?: string }).graph : undefined;
			if (graph !== undefined && !defined.graph.has(graph)) out.push(`${at}: graph "${graph}" isn't drawn yet`);
			if ((a.op === "tangent" || a.op === "shade") && !defined.plot.has(a.curve)) out.push(`${at}: plot "${a.curve}" isn't drawn yet`);
			if (a.op === "point" && a.on && !defined.plot.has(a.on)) out.push(`${at}: plot "${a.on}" isn't drawn yet`);
			if (a.op === "point" && !a.on && a.y === undefined) out.push(`${at}: a point needs y or \`on\``);
			if (a.op === "transform" && !defined.math.has(a.id)) out.push(`${at}: equation "${a.id}" isn't written yet`);
			if (a.op === "transform" && a.map !== undefined && a.map.length !== a.to.length) out.push(`${at}: \`map\` needs one entry per new part`);
			if (a.op === "transform" && equations.has(a.id)) {
				out.push(...transformProblems(a, equations.get(a.id)!, at));
				equations.set(a.id, a.to);
			}
			if (a.op === "mark" && !defined.mark.has(a.id)) out.push(`${at}: nothing named "${a.id}" to mark yet`);
			if (a.op === "plot") defined.plot.add(a.id);
			if (a.op === "math") { defined.math.add(a.id); equations.set(a.id, a.parts); }
			if (a.op === "math" || a.op === "table" || (a.op === "text" && a.id)) defined.mark.add(a.id!);

			for (const [label, expr, allowed] of expressions(a, params)) {
				if (!isStr(expr) || !expr.trim()) { out.push(`${at} ${label}: needs an expression`); continue; }
				if (expr.length > L.expr) { out.push(`${at} ${label}: keep expressions under ${L.expr} characters`); continue; }
				try {
					const unknown = [...expressionNames(expr)].filter((v) => !allowed.has(v)).sort();
					if (unknown.length) out.push(`${at} ${label} uses ${unknown.join(", ")}: set animation variables with a \`param\` action first`);
				} catch (e) {
					out.push(`${at} ${label}: ${(e as Error).message}`);
				}
			}
			if (a.op === "let") { params.add(a.name); lets.add(a.name); }
		}
	});

	// No blank panes: the chapter writes on the board (or draws, for "art"), starting with its first spoken line.
	const ops = ch.lines.map((line) => new Set((line.do ?? []).map((a) => a.op)));
	const visible = ch.layout === "art" ? DRAWN_OPS : BOARD_OPS;
	if (!ops.some((s) => [...s].some((op) => visible.has(op)))) {
		out.push(`${where} ${ch.layout === "art" ? "draws nothing" : "never writes on the board"}: write its heading and key points as they're said (in an opening chapter, the walkthrough's goals as \`item\`s)`);
	}
	const first = ch.lines.findIndex((line) => line.say !== undefined);
	if (first >= 0 && ![...ops[first]!].some((op) => BOARD_OPS.has(op) || DRAWN_OPS.has(op))) {
		out.push(`${where}: its first line shows nothing; start with a \`heading\` (and a picture) so the panes aren't blank while it plays`);
	}
	return out;
}

/** LaTeX commands that can attach links, styles or ids to math, or load code. The player also
 *  filters them out; this keeps the writer from producing them. */
const UNSAFE_TEX = /\\(mmlToken|href|url|class|cssId|style|data|require|unicode)(?![A-Za-z])/;

/** Every string the player shows (a custom scene's html aside), checked for `UNSAFE_TEX`. */
function unsafeTexProblems(w: Walkthrough): string[] {
	const out: string[] = [];
	const check = (value: unknown, where: string): void => {
		if (typeof value === "string") {
			const m = UNSAFE_TEX.exec(value);
			if (m) out.push(`${where}: \\${m[1]} isn't allowed: it can attach links or styles to the math. Use ordinary LaTeX.`);
		} else if (Array.isArray(value)) value.forEach((v) => check(v, where));
		else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) if (k !== "html") check(v, where);
	};
	check(w.title, "title");
	check(w.summary, "summary");
	(Array.isArray(w.chapters) ? w.chapters : []).forEach((ch, c) => {
		check(ch?.title, `chapter ${c + 1} title`);
		(Array.isArray(ch?.lines) ? ch.lines : []).forEach((l, i) => {
			check(l?.do, `chapter ${c + 1}, line ${i + 1}`);
			check(l?.pause, `chapter ${c + 1}, line ${i + 1}, pause`);
		});
	});
	return out;
}

/** Every problem at once, each naming its chapter and line, or null when the walkthrough is sound. */
export function validateWalkthrough(w: Walkthrough, length: WalkthroughLength): string | null {
	const L = WT_LIMITS;
	const out: string[] = [...unsafeTexProblems(w)];
	if (!isStr(w.title) || !w.title.trim()) out.push("Give the walkthrough a title.");
	else if (w.title.length > L.title) out.push(`Keep the title under ${L.title} characters.`);
	else out.push(...proseProblem(w.title, "title"));
	if (w.summary !== undefined && tooLong(w.summary, L.summary)) out.push(`Keep the summary under ${L.summary} characters.`);
	else out.push(...proseProblem(w.summary, "summary"));
	if (!Array.isArray(w.chapters) || w.chapters.length === 0) return [...out, "Write at least one chapter."].join("\n");

	const [min, max] = WALKTHROUGH_LENGTHS[length].chapters;
	if (w.chapters.length < min || w.chapters.length > max) out.push(`A ${WALKTHROUGH_LENGTHS[length].label.toLowerCase()} walkthrough has ${min} to ${max} chapters (this has ${w.chapters.length}).`);
	if (w.chapters.length > L.chapters) out.push(`At most ${L.chapters} chapters.`);
	w.chapters.forEach((ch, c) => out.push(...chapterProblems(ch, c)));

	const lines = w.chapters.reduce((n, ch) => n + (Array.isArray(ch.lines) ? ch.lines.length : 0), 0);
	if (lines > L.totalLines) out.push(`Keep a walkthrough under ${L.totalLines} lines (this has ${lines}).`);
	if (w.chapters.length > 2 && walkthroughPauses(w).length === 0) out.push("Add at least one `pause` where the learner predicts the next step.");
	return out.length ? out.join("\n") : null;
}

// --- Pauses and answers ----------------------------------------------------------------

/** "<chapter>:<line>", both 0-based. */
export const pauseKey = (chapter: number, line: number): string => `${chapter}:${line}`;

export function walkthroughPauses(w: Walkthrough): { chapter: number; line: number; pause: WtPause }[] {
	return w.chapters.flatMap((ch, chapter) => (Array.isArray(ch.lines) ? ch.lines : []).flatMap((l, line) => (l.pause ? [{ chapter, line, pause: l.pause }] : [])));
}

/** Predictions right out of pauses in the walkthrough. */
export function predictionScore(record: Pick<WalkthroughRecord, "walkthrough" | "answers">): { right: number; total: number } {
	const pauses = record.walkthrough ? walkthroughPauses(record.walkthrough) : [];
	const right = pauses.filter((p) => record.answers[pauseKey(p.chapter, p.line)] === p.pause.answer).length;
	return { right, total: pauses.length };
}

// --- The knowledge graph ---------------------------------------------------------------

function boardLines(a: WtAction): string[] {
	switch (a.op) {
		case "heading": return [`## ${plainProse(a.text)}`];
		case "text": return [plainProse(a.text)];
		case "item": return [`- ${plainProse(a.text)}`];
		case "math": return [`$$${a.parts.join(" ")}$$`];
		case "transform": return [`$$${a.to.join(" ")}$$`];
		case "table": {
			const row = (cells: string[]) => `| ${cells.map((c) => plainProse(c).replace(/\|/g, "\\|")).join(" | ")} |`;
			return [row(a.header), `|${a.header.map(() => " --- ").join("|")}|`, ...a.rows.map(row)];
		}
		default: return [];
	}
}

/** What the graph's extractor reads of a chapter, in playing order: narration, board writing, and each
 *  pause's question with its right answer and why (wrong choices and art labels left out). */
export function chapterGraphText(w: Walkthrough, chapter: number): string {
	const out: string[] = [];
	for (const line of w.chapters[chapter]?.lines ?? []) {
		if (line.pause) {
			const p = line.pause;
			out.push(`Question: ${spokenText(line)}`, `Answer: ${plainProse(p.choices[p.answer] ?? "")}`, `Why: ${plainProse(p.explain)}`);
		} else if (line.say !== undefined) out.push(spokenText(line));
		for (const a of line.do ?? []) out.push(...boardLines(a));
	}
	return out.filter((l) => l.trim() !== "").join("\n");
}

// --- The record ------------------------------------------------------------------------

export type WalkthroughStatus = "writing" | "ready" | "failed";
/** A writing run: read the notes, then write. */
export type WalkthroughStep = "sources" | "write";
export const WALKTHROUGH_STEPS: readonly WalkthroughStep[] = ["sources", "write"];
export const WALKTHROUGH_STEP_LABEL: Record<WalkthroughStep, string> = { sources: "Read your notes", write: "Write" };

export interface WalkthroughConfig {
	/** Topics, each with the graph claims it covers, as on the Practice form. */
	topics: PracticeTopic[];
	/** Notes, slides or readings to draw from. */
	sources: PracticeFile[];
	length: WalkthroughLength;
	instructions: string;
}

export interface WalkthroughRecord {
	version: 1;
	/** `wt_<base36>_<hex>` */
	id: string;
	title: string;
	createdAt: string;
	updatedAt: string;
	config: WalkthroughConfig;
	status: WalkthroughStatus;
	progress?: string;
	/** When each step of the writing run started and ended. */
	steps?: Partial<Record<WalkthroughStep, StepTime>>;
	error?: { message: string };
	walkthrough?: Walkthrough;
	/** The learner's choice per pause, keyed by `pauseKey`. */
	answers: Record<string, number>;
	/** Narration per chapter (0-based index as the key), made on demand while playing. */
	audio: Record<string, "ready" | "failed">;
	usage: { write?: JobUsage };
	/** provider:id */
	models?: { write?: string };
	/** Knowledge-graph extraction runs of played chapters. Append-only, idempotent per startedAt. */
	extractions?: ExtractionRunUsage[];
}

/** A walkthrough in the sidebar and lists. */
export interface WalkthroughSummary {
	id: string;
	title: string;
	status: WalkthroughStatus;
	length: WalkthroughLength;
	chapters: number;
	/** Predictions right, once any pause is answered. */
	right: number | null;
	pauses: number;
	createdAt: string;
	updatedAt: string;
}

export function walkthroughSummary(r: WalkthroughRecord): WalkthroughSummary {
	const { right, total } = predictionScore(r);
	return {
		id: r.id, title: r.title, status: r.status, length: r.config.length,
		chapters: r.walkthrough?.chapters.length ?? 0,
		right: Object.keys(r.answers).length > 0 ? right : null, pauses: total,
		createdAt: r.createdAt, updatedAt: r.updatedAt,
	};
}

/** One line's narration clip; null for a line that has to be spoken by the browser's voice. */
export interface WtLineAudio {
	url: string;
	/** Seconds. */
	duration: number;
	/** Seconds into the clip at which each {CUE} is spoken. */
	cues: Record<string, number>;
}

/** A chapter's narration, or `browserVoice` when the narrator isn't installed. */
export type WtChapterAudio =
	| { chapter: number; browserVoice: false; lines: (WtLineAudio | null)[] }
	| { chapter: number; browserVoice: true };

// --- Parsing the create form -----------------------------------------------------------

function isFileRef(v: unknown): v is PracticeFile {
	if (!v || typeof v !== "object") return false;
	const f = v as PracticeFile;
	return typeof f.id === "string" && /^[a-z0-9_-]{6,64}$/i.test(f.id) && typeof f.name === "string" && ["pdf", "image", "text", "pptx"].includes(f.kind)
		&& typeof f.pages === "number" && typeof f.bytes === "number";
}

export function parseWalkthroughConfig(raw: unknown): { ok: true; config: WalkthroughConfig } | { ok: false; error: string } {
	if (!raw || typeof raw !== "object") return { ok: false, error: "Send the walkthrough settings." };
	const r = raw as Record<string, unknown>;
	const topics = Array.isArray(r.topics)
		? r.topics.flatMap((t): PracticeTopic[] => {
			if (!t || typeof t !== "object") return [];
			const label = typeof (t as PracticeTopic).label === "string" ? (t as PracticeTopic).label.trim().slice(0, 200) : "";
			const ids = Array.isArray((t as PracticeTopic).claimIds) ? (t as PracticeTopic).claimIds.filter((x): x is string => typeof x === "string").slice(0, 400) : [];
			return label ? [{ label, claimIds: ids }] : [];
		}).slice(0, 30)
		: [];
	const sources = Array.isArray(r.sources) ? r.sources.filter(isFileRef).slice(0, 12) : [];
	if (topics.length === 0 && sources.length === 0) return { ok: false, error: "Add a topic or some notes to draw from." };
	const length = typeof r.length === "string" && r.length in WALKTHROUGH_LENGTHS ? (r.length as WalkthroughLength) : DEFAULT_WALKTHROUGH_LENGTH;
	return {
		ok: true,
		config: {
			topics, sources, length,
			instructions: typeof r.instructions === "string" ? r.instructions.trim().slice(0, 2000) : "",
		},
	};
}
