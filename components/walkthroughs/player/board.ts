// The board (right pane): headings, prose, equations, numbered lists and tables, all set in LaTeX
// and written on. Equations are split into parts so `transform` can move matching parts to their
// new places (like Manim's TransformMatchingTex) and `mark` can highlight one part.
// Ported from the math tutor (math-tutor-plugin web/src/lesson/board.ts), without number lines.
import type { WtClear as ClearBoard, WtHeading as Heading, WtItem as Item, WtMark as Mark, WtMath as MathAction, WtTable as Table, WtText as Text, WtTransform as Transform } from "@/src/core";
import { reducedMotion, setProse, texSvg, write, writeSeconds } from "./tex";

export type BoardAction = Heading | Text | MathAction | Transform | Mark | Item | Table | ClearBoard;

export const BOARD_OPS = new Set(["heading", "text", "math", "transform", "mark", "item", "table", "clear"]);

/**
 * Which old part each new part comes from: the given map, else identical TeX
 * (each old part used once, left to right). null: it's new and gets written on.
 */
export function partSources(from: string[], to: string[], map?: (number | null)[] | null): (number | null)[] {
	if (map) return to.map((_, i) => (map[i] != null && map[i]! >= 0 && map[i]! < from.length ? map[i]! : null));
	const used = new Set<number>();
	const norm = (s: string) => s.replace(/\s+/g, "");
	return to.map((part) => {
		const j = from.findIndex((old, k) => !used.has(k) && norm(old) === norm(part));
		if (j < 0) return null;
		used.add(j);
		return j;
	});
}

interface Equation {
	el: HTMLElement;
	parts: string[];
}

export class Board {
	private equations = new Map<string, Equation>();
	private marks = new Map<string, HTMLElement>();
	/** When each named item finishes animating (ms), so a mark waits for its write. */
	private busy = new Map<string, number>();

	constructor(readonly el: HTMLElement) {}

	reset(): void {
		this.el.replaceChildren();
		this.equations.clear();
		this.marks.clear();
		this.busy.clear();
	}

	private settleAt(id: string | null | undefined, seconds: number): void {
		if (id) this.busy.set(id, performance.now() + seconds * 1000);
	}

	run(action: BoardAction, instant: boolean): void {
		switch (action.op) {
			case "heading":
				this.prose("h3", "board-heading", action.text, instant);
				return;
			case "text": {
				const el = this.prose("p", `board-text board-text--${action.style ?? "normal"}`, action.text, instant, action.id);
				if (action.id) this.marks.set(action.id, el);
				return;
			}
			case "item":
				return this.item(action, instant);
			case "math":
				return this.math(action, instant);
			case "transform":
				return this.transform(action, instant);
			case "mark":
				return this.mark(action, instant);
			case "table":
				return this.table(action, instant);
			case "clear":
				this.reset();
		}
	}

	private add<T extends HTMLElement>(el: T): T {
		this.el.append(el);
		this.scroll();
		return el;
	}

	private scroll(): void {
		const el = this.el;
		requestAnimationFrame(() => el.scrollTo({ top: el.scrollHeight, behavior: reducedMotion() ? "auto" : "smooth" }));
	}

	private prose(tag: string, className: string, text: string, instant: boolean, id?: string | null): HTMLElement {
		const el = this.add(document.createElement(tag));
		el.className = className;
		const svgs = setProse(el, text);
		if (!instant) {
			const seconds = writeSeconds(svgs);
			void write(svgs, seconds);
			this.settleAt(id, seconds);
		}
		return el;
	}

	private item(action: Item, instant: boolean): void {
		let list = this.el.lastElementChild;
		if (!(list instanceof HTMLOListElement)) {
			list = this.add(document.createElement("ol"));
			list.className = "board-list";
		}
		const li = document.createElement("li");
		list.append(li);
		this.scroll();
		const svgs = setProse(li, action.text);
		if (!instant) {
			li.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
			void write(svgs, writeSeconds(svgs));
		}
	}

	private partEl(tex: string): HTMLElement {
		const span = document.createElement("span");
		span.className = "eq-part";
		span.append(texSvg(tex));
		return span;
	}

	private math(action: MathAction, instant: boolean): void {
		const el = this.add(document.createElement("div"));
		el.className = "board-eq";
		el.setAttribute("role", "math");
		el.setAttribute("aria-label", action.parts.join(" "));
		el.append(...action.parts.map((p) => this.partEl(p)));
		this.equations.set(action.id, { el, parts: [...action.parts] });
		this.marks.set(action.id, el);
		if (!instant) {
			const svgs = Array.from(el.querySelectorAll("svg"));
			const seconds = writeSeconds(svgs) * 1.15;
			void write(svgs, seconds);
			this.settleAt(action.id, seconds);
		}
	}

	private transform(action: Transform, instant: boolean): void {
		const eq = this.equations.get(action.id);
		if (!eq) return;
		const sources = partSources(eq.parts, action.to, action.map);
		const oldEls = Array.from(eq.el.children) as HTMLElement[];
		const box = eq.el.getBoundingClientRect();
		const oldRects = oldEls.map((e) => e.getBoundingClientRect());
		const newEls = action.to.map((p) => this.partEl(p));
		eq.el.replaceChildren(...newEls);
		eq.el.setAttribute("aria-label", action.to.join(" "));
		eq.parts = [...action.to];
		eq.el.querySelectorAll(".mark-sweep").forEach((m) => m.remove());
		if (instant || reducedMotion()) return;

		const duration = 900;
		this.settleAt(action.id, duration / 1000 + (sources.includes(null) ? 0.5 : 0));
		const easing = "cubic-bezier(.45,.05,.35,1)";
		const used = new Set(sources.filter((s): s is number => s !== null));
		// Parts that go away fade where they were.
		oldEls.forEach((old, j) => {
			if (used.has(j)) return;
			const r = oldRects[j]!;
			const ghost = old.cloneNode(true) as HTMLElement;
			ghost.classList.add("eq-ghost");
			ghost.querySelector(".mark-sweep")?.remove();
			Object.assign(ghost.style, { left: `${r.left - box.left}px`, top: `${r.top - box.top}px` });
			eq.el.append(ghost);
			ghost.animate([{ opacity: 1 }, { opacity: 0, transform: "translateY(-6px)" }], { duration: duration * 0.6, easing }).finished.finally(() => ghost.remove());
		});
		newEls.forEach((el, i) => {
			const j = sources[i];
			if (j === null || j === undefined) {
				void write(Array.from(el.querySelectorAll("svg")), 0.8, duration / 2000);
				return;
			}
			const from = oldRects[j]!;
			const to = el.getBoundingClientRect();
			const dx = from.left - to.left;
			const dy = from.top - to.top;
			const sx = to.width ? from.width / to.width : 1;
			const sy = to.height ? from.height / to.height : 1;
			el.animate(
				[
					{ transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, transformOrigin: "0 0" },
					{ transform: "none", transformOrigin: "0 0" },
				],
				{ duration, easing },
			);
		});
	}

	private mark(action: Mark, instant: boolean): void {
		const target = this.marks.get(action.id);
		if (!target) return;
		let el: Element = target;
		if (action.part != null) {
			el = target.classList.contains("board-eq")
				? target.children[action.part] ?? target
				: target.querySelectorAll("tbody tr")[action.part] ?? target;
		}
		const delay = instant ? 0 : Math.max(0, (this.busy.get(action.id) ?? 0) - performance.now());
		if (el instanceof HTMLTableRowElement) {
			el.classList.add("marked");
			if (!instant) el.animate([{ backgroundSize: "0% 100%" }, { backgroundSize: "100% 100%" }], { duration: 600, delay, easing: "ease-out", fill: "backwards" });
			return;
		}
		const sweep = document.createElement("span");
		sweep.className = "mark-sweep";
		(el as HTMLElement).classList.add("has-mark");
		el.prepend(sweep);
		if (!instant && !reducedMotion()) {
			sweep.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 650, delay, easing: "cubic-bezier(.3,.7,.3,1)", fill: "backwards" });
		}
	}

	private table(action: Table, instant: boolean): void {
		const table = this.add(document.createElement("table"));
		table.className = "board-table";
		const head = table.createTHead().insertRow();
		const svgs: SVGSVGElement[] = [];
		for (const cell of action.header) {
			const th = document.createElement("th");
			head.append(th);
			svgs.push(...setProse(th, cell));
		}
		const body = table.createTBody();
		for (const row of action.rows) {
			const tr = body.insertRow();
			for (const cell of row) svgs.push(...setProse(tr.insertCell(), cell));
		}
		this.marks.set(action.id, table);
		if (!instant) {
			const seconds = Math.min(2.4, 0.4 + svgs.length * 0.12);
			table.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250 });
			void write(svgs, seconds);
			this.settleAt(action.id, seconds);
		}
	}
}

/** Size a nested TeX SVG (ex units) in user units and anchor it at (x, y). */
export function placeTex(t: SVGSVGElement, x: number, y: number, anchor: "center" | "top" | "left" | "right" | "bottom" = "center", exUnits = 7.2): void {
	const w = parseFloat(t.getAttribute("width") ?? "0") * exUnits;
	const h = parseFloat(t.getAttribute("height") ?? "0") * exUnits;
	t.setAttribute("width", String(w));
	t.setAttribute("height", String(h));
	t.removeAttribute("style");
	let left = x - w / 2;
	let top = y - h / 2;
	if (anchor === "top") top = y;
	if (anchor === "bottom") top = y - h;
	if (anchor === "left") left = x;
	if (anchor === "right") left = x - w;
	t.setAttribute("x", String(left));
	t.setAttribute("y", String(top));
}
