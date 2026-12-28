// The art pane (left): graphs, traced curves, points, tangents, shading, guides and parametric
// diagrams. Anything whose coordinates use an animation variable (`param`, or a `let` computed from
// params) moves when the variable changes, so a dot slides along a curve or a box folds. Time runs
// on the art's own clock, which stops while the walkthrough is paused. The pane is 480 x 360 units;
// (0, 0) is the top left. Ported from the math tutor (math-tutor-plugin web/src/lesson/art.ts).
import type {
	WtClearArt as ClearArt,
	WtCustom as Custom,
	WtGraph as GraphAxes,
	WtGuide as Guide,
	WtLet as Let,
	WtParam as Param,
	WtPlot as Plot,
	WtPoint as Point,
	WtShade as Shade,
	WtShape as Shape,
	WtTangent as Tangent,
} from "@/src/core";
import { compileExpression, type CompiledExpression } from "./expression";
import { Scale, niceTicks, sampleCurve, tickLabel } from "./plot";
import { placeTex } from "./board";
import { CustomScene } from "./custom";
import { reducedMotion, texSvg, write } from "./tex";

export type ArtAction = GraphAxes | Plot | Point | Tangent | Shade | Guide | Param | Let | Shape | ClearArt | Custom;
export const ART_OPS = new Set(["graph", "plot", "point", "tangent", "shade", "guide", "param", "let", "shape", "clear_art", "custom"]);

export const W = 480;
export const H = 360;
const NS = "http://www.w3.org/2000/svg";
type Vars = Record<string, number>;

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element): SVGElementTagNameMap[K] {
	const e = document.createElementNS(NS, tag);
	for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
	parent?.append(e);
	return e;
}

const compiled = new Map<string, CompiledExpression | null>();
export function compile(expr: string): CompiledExpression | null {
	if (!compiled.has(expr)) compiled.set(expr, compileExpression(expr));
	return compiled.get(expr)!;
}

export function evaluate(expr: string, vars: Vars): number {
	return compile(expr)?.evaluate(vars) ?? NaN;
}

/** Manim's "smooth": ease in and out. */
export const smooth = (t: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, t)))) / 2;

export interface Tween {
	from: number;
	to: number;
	start: number; // clock seconds
	seconds: number;
	loop: boolean;
}

/** A param's value at clock time `now`. Loops swing back and forth smoothly. */
export function tweenValue(t: Tween, now: number): number {
	if (t.seconds <= 0) return t.to;
	const p = (now - t.start) / t.seconds;
	if (t.loop) return t.from + (t.to - t.from) * (1 - Math.cos(Math.PI * Math.max(0, p))) / 2;
	return t.from + (t.to - t.from) * smooth(p);
}

const READOUT = /\[\[(.+?)(?::([0-3]))?\]\]/g;

/** Fill [[expr:digits]] readouts in label TeX with current values. */
export function fillReadouts(tex: string, vars: Vars): string {
	return tex.replace(READOUT, (_, expr: string, digits?: string) => {
		const v = evaluate(expr, vars);
		if (!Number.isFinite(v)) return "?";
		const d = digits === undefined ? 2 : Number(digits);
		const s = v.toFixed(d);
		return (Number(s) === 0 ? (0).toFixed(d) : s).replace("-", "-");
	});
}

function usesVars(exprs: (string | null | undefined)[], names: Set<string>, extra: string[] = []): boolean {
	for (const expr of exprs) {
		if (!expr) continue;
		for (const v of compile(expr)?.variables ?? []) if (v !== "x" && names.has(v)) return true;
	}
	return extra.some((t) => [...t.matchAll(READOUT)].length > 0);
}

interface Item {
	dynamic: boolean;
	update(vars: Vars, now: number): void;
}

interface GraphInfo {
	scale: Scale;
	layer: SVGGElement;
	clip: string;
}

interface PlotInfo {
	graph: string;
	expr: string;
	dynamic: boolean;
}

let uid = 0;

export class Art {
	readonly svg: SVGSVGElement;
	private layer!: SVGGElement;
	private items: Item[] = [];
	private graphs = new Map<string, GraphInfo>();
	private plots = new Map<string, PlotInfo>();
	private tweens = new Map<string, Tween>();
	private lets: { name: string; expr: string }[] = [];
	private custom: CustomScene | null = null;
	private clock = 0;
	private last = 0;
	private running = false;
	private frame = 0;

	constructor(readonly host: HTMLElement) {
		this.svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "art", role: "img" });
		host.append(this.svg);
		this.reset();
	}

	/** Start or stop the clock (the lesson's play/pause). */
	setRunning(running: boolean): void {
		if (running === this.running) return;
		this.running = running;
		this.custom?.setRunning(running);
		if (running) {
			this.last = performance.now();
			this.frame = requestAnimationFrame(this.tick);
		} else {
			cancelAnimationFrame(this.frame);
		}
	}

	private tick = (t: number): void => {
		this.clock += Math.min(0.1, (t - this.last) / 1000);
		this.last = t;
		this.refresh(false);
		if (this.running) this.frame = requestAnimationFrame(this.tick);
	};

	/** Clear the pane and forget variables (a new chapter). */
	reset(): void {
		this.clear();
		this.tweens.clear();
		this.lets = [];
	}

	private clear(): void {
		this.svg.replaceChildren();
		el("defs", {}, this.svg);
		this.layer = el("g", {}, this.svg);
		this.items = [];
		this.graphs.clear();
		this.plots.clear();
		this.custom?.remove();
		this.custom = null;
		this.svg.style.visibility = "";
	}

	get names(): Set<string> {
		return new Set([...this.tweens.keys(), ...this.lets.map((l) => l.name)]);
	}

	vars(): Vars {
		const vars: Vars = {};
		for (const [name, t] of this.tweens) vars[name] = tweenValue(t, this.clock);
		for (const l of this.lets) vars[l.name] = evaluate(l.expr, vars);
		return vars;
	}

	/** Redraw everything that moves (or everything, after a seek). */
	refresh(all: boolean): void {
		const vars = this.vars();
		for (const item of this.items) if (all || item.dynamic) item.update(vars, this.clock);
	}

	/** Line context for custom scenes. */
	cue(line: number, cue: string | null): void {
		this.custom?.cue(line, cue);
	}

	run(action: ArtAction, instant: boolean): void {
		switch (action.op) {
			case "param":
				return this.param(action, instant);
			case "let":
				this.lets = this.lets.filter((l) => l.name !== action.name).concat({ name: action.name, expr: action.expr });
				return this.refresh(true);
			case "clear_art":
				return this.clear();
			case "custom":
				this.clear();
				this.svg.style.visibility = "hidden";
				this.custom = new CustomScene(this.host, action);
				this.custom.setRunning(this.running);
				return;
			case "graph":
				return this.graph(action, instant);
			case "plot":
				return this.plot(action, instant);
			case "point":
				return this.point(action, instant);
			case "tangent":
				return this.tangent(action, instant);
			case "shade":
				return this.shade(action, instant);
			case "guide":
				return this.guide(action, instant);
			case "shape":
				return this.shape(action, instant);
		}
	}

	private add(item: Item): void {
		this.items.push(item);
		item.update(this.vars(), this.clock);
	}

	private param(action: Param, instant: boolean): void {
		const current = this.tweens.get(action.name);
		const from = action.start ?? (current ? tweenValue(current, this.clock) : action.to);
		const loop = Boolean(action.loop);
		const seconds = instant && !loop ? 0 : action.seconds ?? 1.5;
		this.tweens.set(action.name, { from, to: action.to, start: this.clock, seconds, loop });
		this.refresh(true);
	}

	// --- Graphs --------------------------------------------------------------------------

	private graph(action: GraphAxes, instant: boolean): void {
		const [x0, x1] = action.x as [number, number];
		const [y0, y1] = action.y as [number, number];
		const scale = new Scale([x0, x1], [y0, y1], W, H, { left: 58, right: 26, top: 26, bottom: 44 });
		const layer = el("g", { class: "graph" }, this.layer);
		const clip = `clip${++uid}`;
		const cp = el("clipPath", { id: clip }, this.svg.querySelector("defs")!);
		el("rect", { x: scale.sx(x0), y: scale.sy(y1) - 8, width: scale.sx(x1) - scale.sx(x0), height: scale.sy(y0) - scale.sy(y1) + 16 }, cp);
		const axes = el("g", { class: "axes" }, layer);
		const ax = Math.min(Math.max(0, x0), x1);
		const ay = Math.min(Math.max(0, y0), y1);
		const xAxis = el("line", { x1: scale.sx(x0), x2: scale.sx(x1) + 10, y1: scale.sy(ay), y2: scale.sy(ay), class: "axis", pathLength: 1 }, axes);
		const yAxis = el("line", { x1: scale.sx(ax), x2: scale.sx(ax), y1: scale.sy(y0), y2: scale.sy(y1) - 10, class: "axis", pathLength: 1 }, axes);
		const labels: SVGSVGElement[] = [];
		if (action.ticks ?? true) {
			for (const t of niceTicks(x0, x1, 7)) {
				if (Math.abs(t - ax) < 1e-9 && ay === 0 && t !== x0) continue;
				el("line", { x1: scale.sx(t), x2: scale.sx(t), y1: scale.sy(ay), y2: scale.sy(ay) + 5, class: "tick" }, axes);
				labels.push(this.tex(axes, tickLabel(t), scale.sx(t), scale.sy(ay) + 9, "top", 6.2));
			}
			for (const t of niceTicks(y0, y1, 6)) {
				if (Math.abs(t - ay) < 1e-9) continue;
				el("line", { x1: scale.sx(ax) - 5, x2: scale.sx(ax), y1: scale.sy(t), y2: scale.sy(t), class: "tick" }, axes);
				labels.push(this.tex(axes, tickLabel(t), scale.sx(ax) - 9, scale.sy(t), "right", 6.2));
			}
		}
		if (action.x_label) labels.push(this.tex(axes, action.x_label, scale.sx(x1) + 10, scale.sy(ay) - 14, "right", 6.8));
		if (action.y_label) labels.push(this.tex(axes, action.y_label, scale.sx(ax) + 10, scale.sy(y1) - 18, "left", 6.8));
		this.graphs.set(action.id, { scale, layer, clip });
		if (!instant && !reducedMotion()) {
			for (const line of [xAxis, yAxis]) {
				line.style.strokeDasharray = "1";
				line.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 700, easing: "ease-out", fill: "backwards" });
			}
			void write(labels, 0.9, 0.3);
		}
	}

	private tex(parent: Element, tex: string, x: number, y: number, anchor: Parameters<typeof placeTex>[3], exUnits = 7.6): SVGSVGElement {
		const t = texSvg(tex);
		parent.append(t);
		placeTex(t, x, y, anchor, exUnits);
		return t;
	}

	private curveFn(plot: string, vars: Vars): (x: number) => number {
		const info = this.plots.get(plot);
		if (!info) return () => NaN;
		const c = compile(info.expr);
		const v = { ...vars };
		return (x) => {
			v.x = x;
			return c?.evaluate(v) ?? NaN;
		};
	}

	private plot(action: Plot, instant: boolean): void {
		const g = this.graphs.get(action.graph);
		if (!g) return;
		const dynamic = usesVars([action.expr], this.names);
		this.plots.set(action.id, { graph: action.graph, expr: action.expr, dynamic });
		const path = el("path", { class: `curve c-${action.color ?? "blue"}`, "clip-path": `url(#${g.clip})` }, g.layer);
		const [x0, x1] = g.scale.x;
		const a = Math.max(x0, action.domain?.[0] ?? x0);
		const b = Math.min(x1, action.domain?.[1] ?? x1);
		const trace = instant || reducedMotion() ? 0 : action.trace ?? 0;
		const start = this.clock;
		let done = false;
		const item: Item = {
			dynamic: dynamic || trace > 0,
			update: (vars, now) => {
				const p = trace > 0 ? smooth((now - start) / trace) : 1;
				const end = a + (b - a) * p;
				const [y0, y1] = g.scale.y;
				const span = y1 - y0;
				const pieces = end > a ? sampleCurve(this.curveFn(action.id, vars), a, end, y0 - span, y1 + span, Math.max(40, Math.round(360 * p))) : [];
				path.setAttribute("d", pieces.map((pc) => g.scale.path(pc)).join(""));
				if (p >= 1 && !done) {
					done = true;
					item.dynamic = dynamic;
				}
			},
		};
		this.add(item);
	}

	private pop(e: SVGElement, instant: boolean, delay = 0): void {
		if (instant || reducedMotion()) return;
		e.style.transformBox = "fill-box";
		e.style.transformOrigin = "center";
		e.animate([{ transform: "scale(0)", opacity: 0 }, { transform: "scale(1.25)", opacity: 1, offset: 0.7 }, { transform: "scale(1)" }], {
			duration: 450,
			delay,
			easing: "ease-out",
			fill: "backwards",
		});
	}

	/** A label whose TeX may include live [[readouts]]; re-set only when its text changes. */
	private liveLabel(parent: Element, tex: string, className: string, instant: boolean) {
		const g = el("g", { class: className }, parent);
		let shown = "";
		let first = true;
		return (vars: Vars, x: number, y: number, anchor: Parameters<typeof placeTex>[3]) => {
			const text = fillReadouts(tex, vars);
			if (text !== shown) {
				shown = text;
				g.replaceChildren();
				const t = texSvg(text);
				g.append(t);
				placeTex(t, 0, 0, anchor, 7.6);
				if (first && !instant) void write([t], 0.8, 0.15);
				first = false;
			}
			g.setAttribute("transform", `translate(${x.toFixed(2)}, ${y.toFixed(2)})`);
		};
	}

	private point(action: Point, instant: boolean): void {
		const g = this.graphs.get(action.graph);
		if (!g) return;
		const plotDynamic = action.on ? this.plots.get(action.on)?.dynamic : false;
		const dynamic = Boolean(plotDynamic) || usesVars([action.x, action.y], this.names, action.label ? [action.label] : []);
		const group = el("g", { class: `point c-${action.color ?? "ink"}` }, g.layer);
		const dot = el("circle", { r: 6, class: "dot" }, group);
		const label = action.label ? this.liveLabel(group, action.label, "point-label", instant) : null;
		this.pop(dot, instant);
		this.add({
			dynamic,
			update: (vars) => {
				const x = evaluate(action.x, vars);
				const y = action.y ? evaluate(action.y, vars) : this.curveFn(action.on!, vars)(x);
				const ok = Number.isFinite(x) && Number.isFinite(y);
				group.style.display = ok ? "" : "none";
				if (!ok) return;
				const px = g.scale.sx(x);
				const py = g.scale.sy(y);
				dot.setAttribute("cx", px.toFixed(2));
				dot.setAttribute("cy", py.toFixed(2));
				// Keep labels inside the pane.
				const right = px > W - 70;
				const left = px < 90;
				label?.(vars, right ? px - 10 : left ? px + 10 : px, py - 14, right ? "right" : left ? "left" : "bottom");
			},
		});
	}

	private tangent(action: Tangent, instant: boolean): void {
		const g = this.graphs.get(action.graph);
		if (!g) return;
		const plotDynamic = this.plots.get(action.curve)?.dynamic;
		const group = el("g", { class: "tangent c-ink" }, g.layer);
		const line = el("line", { class: "tangent-line", pathLength: 1 }, group);
		const label = action.label ? this.liveLabel(group, action.label, "tangent-label", instant) : null;
		if (!instant && !reducedMotion()) {
			line.style.strokeDasharray = "1";
			line.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 600, easing: "ease-out", fill: "backwards" });
		}
		this.add({
			dynamic: Boolean(plotDynamic) || usesVars([action.x], this.names, action.label ? [action.label] : []),
			update: (vars) => {
				const f = this.curveFn(action.curve, vars);
				const x = evaluate(action.x, vars);
				const h = (g.scale.x[1] - g.scale.x[0]) * 1e-4;
				const y = f(x);
				const slope = (f(x + h) - f(x - h)) / (2 * h);
				if (![x, y, slope].every(Number.isFinite)) {
					group.style.display = "none";
					return;
				}
				group.style.display = "";
				const px = g.scale.sx(x);
				const py = g.scale.sy(y);
				let dx = g.scale.sx(x + h) - px;
				let dy = g.scale.sy(y + slope * h) - py;
				const len = Math.hypot(dx, dy) || 1;
				dx = (dx / len) * 80;
				dy = (dy / len) * 80;
				line.setAttribute("x1", (px - dx).toFixed(2));
				line.setAttribute("y1", (py - dy).toFixed(2));
				line.setAttribute("x2", (px + dx).toFixed(2));
				line.setAttribute("y2", (py + dy).toFixed(2));
				label?.(vars, px + dx * 0.5 + 6, py + dy * 0.5 - 12, "left");
			},
		});
	}

	private shade(action: Shade, instant: boolean): void {
		const g = this.graphs.get(action.graph);
		if (!g) return;
		const path = el("path", { class: `shade c-${action.color ?? "blue"}`, "clip-path": `url(#${g.clip})` }, g.layer);
		g.layer.insertBefore(path, g.layer.firstChild?.nextSibling ?? null);
		if (!instant && !reducedMotion()) path.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600 });
		this.add({
			dynamic: Boolean(this.plots.get(action.curve)?.dynamic) || usesVars([action.a, action.b], this.names),
			update: (vars) => {
				const a = evaluate(action.a, vars);
				const b = evaluate(action.b, vars);
				if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return path.setAttribute("d", "");
				const f = this.curveFn(action.curve, vars);
				const base = Math.min(Math.max(0, g.scale.y[0]), g.scale.y[1]);
				const pts: [number, number][] = [[a, base]];
				for (let i = 0; i <= 120; i++) {
					const x = a + ((b - a) * i) / 120;
					const y = f(x);
					pts.push([x, Number.isFinite(y) ? y : base]);
				}
				pts.push([b, base]);
				path.setAttribute("d", g.scale.path(pts) + "Z");
			},
		});
	}

	private guide(action: Guide, instant: boolean): void {
		const g = this.graphs.get(action.graph);
		if (!g) return;
		const group = el("g", { class: "guide c-muted" }, g.layer);
		const line = el("line", { class: "guide-line" }, group);
		const label = action.label ? this.liveLabel(group, action.label, "guide-label", instant) : null;
		if (!instant && !reducedMotion()) group.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500 });
		const [x0, x1] = g.scale.x;
		const [y0, y1] = g.scale.y;
		this.add({
			dynamic: usesVars([action.x, action.y], this.names, action.label ? [action.label] : []),
			update: (vars) => {
				if (action.y) {
					const y = g.scale.sy(evaluate(action.y, vars));
					line.setAttribute("x1", String(g.scale.sx(x0)));
					line.setAttribute("x2", String(g.scale.sx(x1)));
					line.setAttribute("y1", y.toFixed(2));
					line.setAttribute("y2", y.toFixed(2));
					label?.(vars, g.scale.sx(Math.min(Math.max(0, x0), x1)) + 8, y - 10, "left");
				} else if (action.x) {
					const x = g.scale.sx(evaluate(action.x, vars));
					line.setAttribute("x1", x.toFixed(2));
					line.setAttribute("x2", x.toFixed(2));
					line.setAttribute("y1", String(g.scale.sy(y0)));
					line.setAttribute("y2", String(g.scale.sy(y1)));
					label?.(vars, x, g.scale.sy(y1) - 4, "bottom");
				}
			},
		});
	}

	// --- Diagrams ------------------------------------------------------------------------

	private shape(action: Shape, instant: boolean): void {
		const g = action.graph ? this.graphs.get(action.graph) : null;
		if (action.graph && !g) return;
		const sx = (v: number) => (g ? g.scale.sx(v) : v);
		const sy = (v: number) => (g ? g.scale.sy(v) : v);
		const parent = g ? g.layer : this.layer;
		const cls = `shape shape--${action.style ?? "outline"} c-${action.color ?? "ink"}`;
		const kind = action.kind;
		const exprs = [...action.points.flat(), action.r];
		const dynamic = usesVars(exprs, this.names, action.text ? [action.text] : []);
		const tag = kind === "rect" ? "rect" : kind === "polygon" ? "polygon" : kind === "circle" ? "circle" : kind === "label" ? "g" : "line";
		const shape = el(tag, { class: cls }, parent);
		const head = kind === "arrow" ? el("path", { class: `${cls} arrow-head` }, parent) : null;
		const label = kind === "label" ? this.liveLabel(shape, action.text ?? "", "shape-label", instant) : null;
		const pts = (vars: Vars) => action.points.map(([x, y]) => [sx(evaluate(x!, vars)), sy(evaluate(y!, vars))] as [number, number]);

		if (!instant && !reducedMotion() && kind !== "label") {
			const outlined = (action.style ?? "outline") === "outline" || action.style === "dashed";
			if (outlined && (kind === "line" || kind === "arrow")) {
				shape.setAttribute("pathLength", "1");
				shape.style.strokeDasharray = "1";
				shape.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 600, easing: "ease-out", fill: "backwards" });
				head?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 500, fill: "backwards" });
			} else {
				shape.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, fill: "backwards" });
			}
		}

		this.add({
			dynamic,
			update: (vars) => {
				const p = pts(vars);
				if (!p.flat().every(Number.isFinite)) {
					shape.style.display = "none";
					return;
				}
				shape.style.display = "";
				if (kind === "rect") {
					const [[ax, ay], [bx, by]] = p as [[number, number], [number, number]];
					shape.setAttribute("x", Math.min(ax, bx).toFixed(2));
					shape.setAttribute("y", Math.min(ay, by).toFixed(2));
					shape.setAttribute("width", Math.abs(bx - ax).toFixed(2));
					shape.setAttribute("height", Math.abs(by - ay).toFixed(2));
				} else if (kind === "polygon") {
					shape.setAttribute("points", p.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" "));
				} else if (kind === "circle") {
					const r = evaluate(action.r ?? "0", vars);
					shape.setAttribute("cx", p[0]![0].toFixed(2));
					shape.setAttribute("cy", p[0]![1].toFixed(2));
					shape.setAttribute("r", Math.abs(g ? g.scale.sx(r) - g.scale.sx(0) : r).toFixed(2));
				} else if (kind === "label") {
					label!(vars, p[0]![0], p[0]![1], "center");
				} else {
					const [[ax, ay], [bx, by]] = p as [[number, number], [number, number]];
					let ex = bx;
					let ey = by;
					if (head) {
						const len = Math.hypot(bx - ax, by - ay) || 1;
						const ux = (bx - ax) / len;
						const uy = (by - ay) / len;
						ex = bx - ux * 8;
						ey = by - uy * 8;
						head.setAttribute(
							"d",
							`M${bx},${by} L${bx - ux * 12 - uy * 6},${by - uy * 12 + ux * 6} L${bx - ux * 12 + uy * 6},${by - uy * 12 - ux * 6}Z`,
						);
					}
					shape.setAttribute("x1", ax.toFixed(2));
					shape.setAttribute("y1", ay.toFixed(2));
					shape.setAttribute("x2", ex.toFixed(2));
					shape.setAttribute("y2", ey.toFixed(2));
				}
			},
		});
	}
}
