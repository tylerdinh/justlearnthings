// LaTeX as SVG paths (MathJax), so text and equations can be *written* stroke by stroke like
// Manim's Write, then filled in. Every glyph is a real <path> in Computer Modern. Prose is set word
// by word (each word its own small SVG) so it wraps like text; `$...$` is math and `**...**` bold.
// Ported from the math tutor (math-tutor-plugin web/src/lesson/tex.ts). Browser only.
import { mathjax } from "mathjax-full/js/mathjax.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { HTMLHandler } from "mathjax-full/js/handlers/html/HTMLHandler.js";
import { SafeHandler } from "mathjax-full/js/ui/safe/SafeHandler.js";
import "mathjax-full/js/input/tex/base/BaseConfiguration.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
// \text{} reads \_ \% \& \# as the characters; without it MathJax shows them with their backslash.
import "mathjax-full/js/input/tex/textmacros/TextMacrosConfiguration.js";

const adaptor = liteAdaptor();
// \mmlToken (part of base, and behind \bmod and \pmod) can attach a javascript: link, a style, a class
// or an id to math: an XSS in the app's origin. The safe filter drops all four.
// See docs/plans/2026-12-18-walkthrough-xss.md.
mathjax.handlers.register(SafeHandler(new HTMLHandler(adaptor)));
const doc = mathjax.document("", {
	InputJax: new TeX({ packages: ["base", "ams", "textmacros"] }),
	OutputJax: new SVG({ fontCache: "none" }),
	safeOptions: { allow: { URLs: "none", classes: "none", cssIDs: "none", styles: "none" } },
});

const cache = new Map<string, string>();

/** SVG markup for one TeX string (inline style). Cached. */
export function texMarkup(tex: string, display = false): string {
	const key = `${display ? "D" : "I"}${tex}`;
	let svg = cache.get(key);
	if (svg === undefined) {
		try {
			const node = doc.convert(tex, { display });
			const html = adaptor.outerHTML(node);
			svg = html.slice(html.indexOf("<svg"), html.lastIndexOf("</svg>") + 6);
		} catch {
			svg = "";
		}
		if (!svg) svg = `<svg><text>${escapeXml(tex)}</text></svg>`;
		if (cache.size > 4000) cache.clear();
		cache.set(key, svg);
	}
	return svg;
}

let parser: DOMParser | null = null;

// What MathJax's SVG output uses; anything else (a link, a script, an event handler) is dropped, in
// case something gets past the safe filter.
const SVG_TAGS = new Set(["svg", "g", "path", "rect", "text"]);
const SVG_ATTRS = new Set(["fill", "stroke", "stroke-width", "transform", "d", "x", "y", "width", "height", "viewBox", "xmlns", "focusable", "role", "font-family", "font-size", "style"]);
const STYLE_PROPS = new Set(["vertical-align", "font-family"]);

function safeStyle(style: string): boolean {
	return style.split(";").every((d) => !d.trim() || STYLE_PROPS.has(d.slice(0, d.indexOf(":")).trim().toLowerCase()));
}

/** Keeps only MathJax's own elements and attributes; a link is unwrapped to its contents. */
export function cleanSvg(el: Element): void {
	for (const attr of [...el.attributes]) {
		const ok = attr.name.startsWith("data-") || (SVG_ATTRS.has(attr.name) && (attr.name !== "style" || safeStyle(attr.value)));
		if (!ok) el.removeAttribute(attr.name);
	}
	for (const child of [...el.children]) cleanChild(child);
}

function cleanChild(el: Element): void {
	if (el.localName === "a") {
		const kids = [...el.childNodes];
		el.replaceWith(...kids);
		for (const k of kids) if (k.nodeType === Node.ELEMENT_NODE) cleanChild(k as Element);
	} else if (!SVG_TAGS.has(el.localName)) el.remove();
	else cleanSvg(el);
}

/** A fresh SVG element for a TeX string. */
export function texSvg(tex: string, display = false): SVGSVGElement {
	parser ??= new DOMParser();
	let svg = parser.parseFromString(texMarkup(tex, display), "image/svg+xml").documentElement as unknown as SVGSVGElement;
	if (svg.localName !== "svg") svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	cleanSvg(svg);
	svg.classList.add("tex");
	svg.setAttribute("aria-hidden", "true");
	return document.importNode(svg, true);
}

function escapeXml(s: string): string {
	return s.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!);
}

// textmacros has no \textbackslash, \textasciitilde or \textasciicircum; a bit of math draws them.
const TEXT_SPECIAL: Record<string, string> = { "\\": "$\\backslash$", "~": "$\\sim$", "^": "$\\hat{}$" };

/** Escape plain text for \text{...} (with MathJax's textmacros). */
export function textTex(s: string): string {
	return s
		.replace(/[\\#$%&_{}~^]/g, (c) => TEXT_SPECIAL[c] ?? `\\${c}`)
		.replace(/[‘’]/g, "'")
		.replace(/[“”]/g, '"')
		.replace(/−/g, "-")
		.replace(/–/g, "--")
		.replace(/—/g, "---");
}

export interface Token {
	kind: "word" | "math";
	tex: string;
	/** Space before this token in the source. */
	space: boolean;
}

/** Split prose with $math$ and **bold** into words and math spans. */
export function tokenize(prose: string): Token[] {
	const out: Token[] = [];
	let bold = false;
	let space = false;
	// $...$ (not \$), **, whitespace, or a run of other characters.
	const re = /\$((?:\\.|[^$\\])+)\$|\*\*|\s+|(?:\\\$|[^\s$*]|\*(?!\*))+/g;
	for (const m of prose.matchAll(re)) {
		const s = m[0];
		if (m[1] !== undefined) {
			out.push({ kind: "math", tex: m[1], space });
			space = false;
		} else if (s === "**") {
			bold = !bold;
		} else if (/^\s+$/.test(s)) {
			space = true;
		} else {
			// Prose is plain text: a LaTeX-style escape like \_ or \% means the character itself.
			const text = textTex(s.replace(/\\([$_%&#{}])/g, "$1"));
			out.push({ kind: "word", tex: bold ? `\\textbf{${text}}` : `\\text{${text}}`, space });
			space = false;
		}
	}
	return out;
}

/** Prose as inline SVG words in a container element. Returns the SVGs in order. */
export function setProse(el: HTMLElement, prose: string): SVGSVGElement[] {
	const svgs: SVGSVGElement[] = [];
	el.replaceChildren();
	for (const token of tokenize(prose)) {
		if (token.space && el.childNodes.length) el.append(" ");
		const svg = texSvg(token.tex);
		if (token.kind === "math") svg.classList.add("tex-math");
		// Keep punctuation after math (e.g. "$x$,") on the same line.
		const span = document.createElement("span");
		span.className = "tex-word";
		span.append(svg);
		el.append(span);
		svgs.push(svg);
	}
	el.setAttribute("aria-label", prose.replace(/\*\*/g, ""));
	el.setAttribute("role", "text");
	return svgs;
}

// --- Write, like Manim ----------------------------------------------------------------

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The drawable glyph pieces of some SVGs, in reading order. */
function glyphs(svgs: Element[]): SVGGraphicsElement[] {
	return svgs.flatMap((svg) => Array.from(svg.querySelectorAll<SVGGraphicsElement>("path, rect, text")));
}

/**
 * Write the SVGs on: each glyph's outline is traced, then filled, with a small
 * stagger across glyphs. `seconds` is the whole write. Resolves when done.
 */
export function write(svgs: Element[], seconds = 1.2, delay = 0): Promise<void> {
	const parts = glyphs(svgs);
	if (!parts.length) return Promise.resolve();
	if (reducedMotion() || seconds <= 0) {
		for (const svg of svgs) svg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: seconds > 0 ? 250 : 0, delay: delay * 1000, fill: "backwards" });
		return Promise.resolve();
	}
	const total = seconds * 1000;
	const each = Math.min(900, total * 0.55);
	const lag = parts.length > 1 ? (total - each) / (parts.length - 1) : 0;
	const animations: Animation[] = [];
	parts.forEach((part, i) => {
		const start = delay * 1000 + i * lag;
		if (part instanceof SVGPathElement) {
			let length = 0;
			try {
				length = part.getTotalLength();
			} catch {
				length = 0;
			}
			if (length > 0) {
				part.style.strokeDasharray = `${length}`;
				animations.push(
					part.animate(
						[
							{ strokeDashoffset: length, fillOpacity: 0, strokeWidth: 22, stroke: "currentColor" },
							{ strokeDashoffset: 0, fillOpacity: 0, strokeWidth: 22, stroke: "currentColor", offset: 0.6 },
							{ strokeDashoffset: 0, fillOpacity: 1, strokeWidth: 0, stroke: "currentColor" },
						],
						{ duration: each, delay: start, easing: "ease-in-out", fill: "backwards" },
					),
				);
				return;
			}
		}
		if (part instanceof SVGRectElement) {
			animations.push(
				part.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], {
					duration: each * 0.8,
					delay: start,
					easing: "ease-out",
					fill: "backwards",
				}),
			);
			part.style.transformBox = "fill-box";
			part.style.transformOrigin = "left center";
			return;
		}
		animations.push(part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: each, delay: start, fill: "backwards" }));
	});
	return Promise.all(animations.map((a) => a.finished.catch(() => undefined))).then(() => {
		for (const part of parts) if (part instanceof SVGPathElement) part.style.strokeDasharray = "";
	});
}

/** A sensible write time for this many glyph-ish units of content. */
export function writeSeconds(svgs: Element[]): number {
	const n = glyphs(svgs).length;
	return Math.min(2.2, Math.max(0.6, 0.35 + n * 0.045));
}
