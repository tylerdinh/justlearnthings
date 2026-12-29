// Math text → the HTML an Anki field holds, with `\(…\)` and `\[…\]` for Anki's MathJax.
import type { CardContent } from "./flashcards.ts";
import { splitMathText } from "./practice.ts";

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Same rules as the app's own rendering (components/practice/math-text.tsx). */
function proseHtml(s: string): string {
	return escapeHtml(s)
		.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
		.replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, "$1<i>$2</i>")
		.replace(/\n/g, "<br>");
}

export function ankiHtml(text: string): string {
	return text.replace(/\r\n?/g, "\n").split(/\n{2,}/).filter((p) => p.trim()).map((p) => splitMathText(p.trim()).map((piece) =>
		piece.kind === "text" ? proseHtml(piece.value) : piece.kind === "display" ? `\\[${escapeHtml(piece.value)}\\]` : `\\(${escapeHtml(piece.value)}\\)`,
	).join("")).join("<br><br>");
}

const eachPart = (html: string, prose: (s: string) => string, math: (s: string) => string): string =>
	html.split(/(\\\(.*?\\\)|\\\[.*?\\\])/s).map((part, i) => (i % 2 ? math(part) : prose(part))).join("");

/** Inside a cloze, `::` starts the hint and `}}` ends it, so neither may appear as such. */
const insideCloze = (html: string): string => eachPart(html,
	(s) => s.replace(/:/g, "&#58;").replace(/\}/g, "&#125;"),
	(s) => s.replace(/:(?=:)/g, ":{}").replace(/\}(?=\})/g, "} "));

/** Outside it, `{{` could start another one. */
const outsideCloze = (html: string): string => eachPart(html, (s) => s.replace(/\{/g, "&#123;"), (s) => s.replace(/\{(?=\{)/g, "{ "));

// Private-use characters mark the blank, so formatting around it still converts as a whole.
const OPEN = "\uE000", CLOSE = "\uE001";

export function ankiCloze(text: string, blank: string, hint?: string): string {
	const clean = (s: string) => s.replace(/[\uE000\uE001]/g, "");
	const t = clean(text), b = clean(blank), at = t.indexOf(b);
	if (at < 0 || !b) throw new Error("The blank isn't in the sentence.");
	const html = ankiHtml(`${t.slice(0, at)}${OPEN}${b}${CLOSE}${t.slice(at + b.length)}`);
	const [before, rest] = html.split(OPEN) as [string, string];
	const [inner, after] = rest.split(CLOSE) as [string, string];
	return `${outsideCloze(before)}{{c1::${insideCloze(inner)}${hint?.trim() ? `::${insideCloze(ankiHtml(clean(hint)))}` : ""}}}${outsideCloze(after)}`;
}

/** The note's fields, in its note type's order. */
export function ankiFields(c: CardContent): [string, string] {
	return c.kind === "basic" ? [ankiHtml(c.front), ankiHtml(c.back)] : [ankiCloze(c.text, c.blank, c.hint), ""];
}

/** Anki splits tags at spaces and nests them at `::`. */
export function ankiTags(names: readonly string[]): string[] {
	const seen = new Map<string, string>();
	for (const name of names) {
		const tag = name.normalize("NFC").replace(/[\s\p{Cc}"]+/gu, "-").replace(/:{2,}/g, ":").replace(/^[-:]+|[-:]+$/g, "");
		if (tag && !seen.has(tag.toLowerCase())) seen.set(tag.toLowerCase(), tag);
	}
	return [...seen.values()];
}
