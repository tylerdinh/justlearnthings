import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { documentToMarkdown } from "../subagents/pdf-markdown.ts";

// Which pages of a PDF its own text covers, and which someone has to look at. No model. When it isn't
// clear, the page is looked at: a wasted call costs less than handwriting nobody read.

export interface SurveyedPage {
	page: number;
	/** The page's own text as Markdown; "" when it has none. */
	typed: string;
	/** Handwriting, a scan or a real picture, which the text doesn't hold. */
	look: boolean;
}

/** Pictures smaller than this share of the page, all together, are icons and logos. */
const PICTURE_SHARE = 0.03;
/** Slanted lines and curves on a page. Tables, underlines and boxes have few; pen strokes and plots have many. */
const PEN_SEGMENTS = 16;
/** The same drawing on this many pages, or this often in all, is part of the template. */
const TEMPLATE_PAGES = 3;
const TEMPLATE_USES = 6;
/** Annotations that add something to read. Highlights and links don't. */
const PEN_ANNOTATIONS = new Set(["Ink", "FreeText", "Stamp", "Line", "PolyLine", "Polygon", "Square", "Circle", "Caret"]);

type Matrix = [number, number, number, number, number, number];
const times = (m: Matrix, n: Matrix): Matrix => [
	m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
	m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const area = (m: Matrix) => Math.abs(m[0] * m[3] - m[1] * m[2]);
const toMatrix = (v: unknown): Matrix | null => {
	if (!v || typeof v !== "object" || (v as ArrayLike<number>).length !== 6) return null;
	return Array.from(v as ArrayLike<number>) as Matrix;
};

/** One drawing on a page: `key` is the same wherever the same drawing is used again. */
interface Mark { key: string; share: number; segments: number }

/** Slanted lines and curves in one path, with a key that ignores where it sits. pdfjs packs paths as
 *  0 move, 1 line, 2 curve, 3 quadratic curve, 4 close, each followed by its coordinates. */
function pathMark(data: ArrayLike<number>): { segments: number; key: string } | null {
	const x0 = data[1] ?? 0, y0 = data[2] ?? 0;
	let segments = 0, x = 0, y = 0, key = "";
	const note = (nx: number, ny: number) => { key += `${Math.round((nx - x0) * 4)},${Math.round((ny - y0) * 4)};`; };
	const to = (nx: number, ny: number) => { note(nx, ny); x = nx; y = ny; };
	for (let i = 0; i < data.length;) {
		const op = data[i];
		if (op === 0) { to(data[i + 1]!, data[i + 2]!); i += 3; }
		else if (op === 1) {
			const nx = data[i + 1]!, ny = data[i + 2]!;
			if (Math.abs(nx - x) > 0.3 && Math.abs(ny - y) > 0.3) segments++;
			to(nx, ny); i += 3;
		} else if (op === 2) { segments++; note(data[i + 1]!, data[i + 2]!); note(data[i + 3]!, data[i + 4]!); to(data[i + 5]!, data[i + 6]!); i += 7; }
		else if (op === 3) { segments++; note(data[i + 1]!, data[i + 2]!); to(data[i + 3]!, data[i + 4]!); i += 5; }
		else i += 1;
	}
	return segments ? { segments, key } : null;
}

async function marksOn(page: PDFPageProxy): Promise<{ marks: Mark[]; pen: boolean; draws: boolean }> {
	const { OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
	const [x0, y0, x1, y1] = page.view as [number, number, number, number];
	const whole = Math.max(1, (x1 - x0) * (y1 - y0));
	const pen = (await page.getAnnotations()).some((a: { subtype?: string }) => PEN_ANNOTATIONS.has(a.subtype ?? ""));
	const { fnArray, argsArray } = await page.getOperatorList();
	const marks: Mark[] = [];
	const stack: Matrix[] = [];
	let at: Matrix = [1, 0, 0, 1, 0, 0];
	let draws = false;
	const picture = (m: Matrix, w: unknown, h: unknown) => {
		draws = true;
		marks.push({ key: `image:${String(w)}x${String(h)}:${m.map((v) => Math.round(v)).join(",")}`, share: Math.min(1, area(m) / whole), segments: 0 });
	};
	for (const [i, fn] of fnArray.entries()) {
		const args = (argsArray[i] ?? []) as unknown[];
		switch (fn) {
			case OPS.save: stack.push(at); break;
			case OPS.restore:
			case OPS.paintFormXObjectEnd: at = stack.pop() ?? at; break;
			case OPS.transform: { const m = toMatrix(args); if (m) at = times(at, m); break; }
			case OPS.paintFormXObjectBegin: { stack.push(at); const m = toMatrix(args[0]); if (m) at = times(at, m); break; }
			case OPS.paintImageXObject: picture(at, args[1], args[2]); break;
			case OPS.paintInlineImageXObject:
			case OPS.paintImageMaskXObject: { const img = args[0] as { width?: number; height?: number } | undefined; picture(at, img?.width, img?.height); break; }
			case OPS.paintImageXObjectRepeat: {
				const [, sx, sy, positions] = args as [unknown, number, number, ArrayLike<number>];
				for (let k = 0; k + 1 < positions.length; k += 2) picture(times(at, [sx, 0, 0, sy, positions[k]!, positions[k + 1]!]), sx, sy);
				break;
			}
			case OPS.paintImageMaskXObjectRepeat:
			case OPS.paintImageMaskXObjectGroup:
			case OPS.paintInlineImageXObjectGroup:
				// Usually the separate letters of a scan: count them as a real picture.
				draws = true;
				marks.push({ key: `group:${page.pageNumber}:${i}`, share: 1, segments: 0 });
				break;
			case OPS.constructPath: {
				draws = true;
				const data = (args[1] as (ArrayLike<number> | null)[] | undefined)?.[0];
				const mark = data ? pathMark(data) : null;
				if (mark) marks.push({ key: `path:${mark.key}`, share: 0, segments: mark.segments });
				break;
			}
		}
	}
	return { marks, pen, draws };
}

/** The given pages, in order. */
export async function surveyPdf(doc: PDFDocumentProxy, pages: readonly number[], signal?: AbortSignal): Promise<SurveyedPage[]> {
	const typed = new Map((await documentToMarkdown(doc, pages, signal)).map((p) => [p.number, p.kind === "text" ? p.markdown : ""]));
	const found: ({ page: number } & Awaited<ReturnType<typeof marksOn>>)[] = [];
	for (const n of pages) {
		signal?.throwIfAborted();
		found.push({ page: n, ...(await marksOn(await doc.getPage(n))) });
	}
	const uses = new Map<string, { pages: Set<number>; count: number }>();
	for (const p of found) for (const m of p.marks) {
		const u = uses.get(m.key) ?? { pages: new Set<number>(), count: 0 };
		u.pages.add(p.page);
		u.count++;
		uses.set(m.key, u);
	}
	return found.map((p) => {
		const text = typed.get(p.page) ?? "";
		// Without text, anything drawn may be the page's content. The model says when it's blank after all.
		if (!text) return { page: p.page, typed: "", look: p.draws || p.pen };
		const own = p.marks.filter((m) => { const u = uses.get(m.key)!; return u.pages.size < TEMPLATE_PAGES && u.count < TEMPLATE_USES; });
		const share = own.reduce((sum, m) => sum + m.share, 0), segments = own.reduce((sum, m) => sum + m.segments, 0);
		return { page: p.page, typed: text, look: p.pen || share >= PICTURE_SHARE || segments >= PEN_SEGMENTS };
	});
}
