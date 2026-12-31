// What was read from the notes a learner added: shared by every feature that writes from notes.

import type { PracticeFile } from "./practice.ts";

/** First and last page to use, both included. */
export type PageRange = [number, number];

/**
 * typed: the page's own text was enough. read: the model read it. blank: nothing on it.
 * part: its text was used, but not its pictures or handwriting. unread: nothing came from it.
 * out: read, but it didn't fit the model.
 */
export type NotesPageState = "typed" | "read" | "blank" | "part" | "unread" | "out";
/** Why a page is `part` or `unread`. */
export type NotesReason = "failed" | "model" | "libreoffice";

export interface NotesPage {
	page: number;
	text: string;
	state: NotesPageState;
	reason?: NotesReason;
	/** An `out` text file whose start was used. */
	cut?: boolean;
}

export interface NotesFile {
	id: string;
	name: string;
	kind: PracticeFile["kind"];
	pages: NotesPage[];
}

/** A valid range inside the file, or undefined for all of it. */
export function pageRange(raw: unknown, pages: number): PageRange | undefined {
	if (!Array.isArray(raw) || raw.length !== 2) return undefined;
	const [from, to] = raw as [unknown, unknown];
	if (!Number.isInteger(from) || !Number.isInteger(to)) return undefined;
	const a = Math.max(1, from as number), b = Math.min(pages, to as number);
	return a > b || (a === 1 && b === pages) ? undefined : [a, b];
}

/** "61 pages", or "pages 1 to 24 of 61". */
export function pagesText(file: Pick<PracticeFile, "kind" | "pages" | "use">): string {
	const unit = file.kind === "pptx" ? "slide" : "page";
	if (!file.use) return `${file.pages} ${unit}${file.pages === 1 ? "" : "s"}`;
	const [a, b] = file.use;
	return a === b ? `${unit} ${a} of ${file.pages}` : `${unit}s ${a} to ${b} of ${file.pages}`;
}

/** "3", "3 and 7", "3 to 9 and 12". */
export function numberList(numbers: readonly number[]): string {
	const runs: [number, number][] = [];
	for (const n of [...numbers].sort((a, b) => a - b)) {
		const last = runs.at(-1);
		if (last && n <= last[1] + 1) last[1] = n;
		else runs.push([n, n]);
	}
	const parts = runs.flatMap(([a, b]) => (b - a >= 2 ? [`${a} to ${b}`] : a === b ? [`${a}`] : [`${a}`, `${b}`]));
	return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** One line for each thing in the notes that was not used. */
export function notesProblems(files: readonly NotesFile[]): string[] {
	const lines: string[] = [];
	for (const f of files) {
		const unit = f.kind === "pptx" ? "slide" : "page";
		const single = f.kind === "image" || f.kind === "text";
		const where = (state: NotesPageState, reason?: NotesReason) => f.pages.filter((p) => p.state === state && (!reason || p.reason === reason)).map((p) => p.page);
		const say = (list: number[], line: (at: string, were: string) => string) => {
			if (list.length === 0) return;
			const at = single ? f.name : `${unit}${list.length === 1 ? "" : "s"} ${numberList(list)} of ${f.name}`;
			lines.push(line(at, single || list.length === 1 ? "wasn't" : "weren't"));
		};
		say(where("unread", "failed"), (at) => `Couldn't read ${at}. Try a clearer copy.`);
		say(where("part", "failed"), (at) => `Couldn't read the pictures or handwriting on ${at}. Try a clearer copy.`);
		say(where("unread", "model"), (at, were) => `Your model can't read images, so ${at} ${were} read.`);
		say(where("part", "model"), (at) => `Your model can't read images, so the pictures on ${at} weren't read.`);
		say([...where("unread", "libreoffice"), ...where("part", "libreoffice")], (at) => `The drawings on ${at} weren't read. That needs LibreOffice.`);
		say(where("out"), (at) => (f.pages[0]?.cut ? `The end of ${f.name} didn't fit your model.` : `${single ? at : at[0]!.toUpperCase() + at.slice(1)} didn't fit your model.`));
	}
	return lines;
}
