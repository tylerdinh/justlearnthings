// The player's engine: the board and art panes on the page, the Player driving them, and each
// chapter's narration fetched from the app. Loaded with a dynamic import, so MathJax only loads
// where a walkthrough plays. Replaces the math tutor's widget shell (web/src/lesson/main.ts).
import type { Walkthrough, WtChapterAudio, WtLineAudio } from "@/src/core";
import { ART_OPS, Art, type ArtAction } from "./art";
import { BOARD_OPS, Board, type BoardAction } from "./board";
import { narrate, stopAllAudio, unlockAudio } from "./narration";
import { Player, type Stage } from "./player";

export { unlockAudio };
export type { Player };

/** Seconds to wait for a chapter's narration before the browser's voice reads it instead. */
const AUDIO_WAIT_SECONDS = 30;

export interface EngineElements {
	/** Gets `wt-stage--<layout>` for each chapter. */
	stage: HTMLElement;
	art: HTMLElement;
	board: HTMLElement;
}

export interface Engine {
	player: Player;
	/** Whether a chapter's narration has come back as "use the browser's voice". */
	browserVoice(chapter: number): boolean;
	/** Forgets "use the browser's voice" for the chapters after `chapter`, so they ask again (the tools just got installed). */
	retryNarration(chapter: number): void;
	destroy(): void;
}

export function createEngine(id: string, walkthrough: Walkthrough, els: EngineElements, onChange: () => void, onChapterEnd?: (chapter: number) => void): Engine {
	const board = new Board(els.board);
	const art = new Art(els.art);
	const audio = new Map<number, (WtLineAudio | null)[] | null | "loading">();
	const browser = new Set<number>();
	let destroyed = false;

	async function fetchChapter(chapter: number): Promise<void> {
		if (audio.has(chapter) || chapter >= walkthrough.chapters.length) return;
		audio.set(chapter, "loading");
		try {
			const res = await fetch(`/api/walkthroughs/${encodeURIComponent(id)}/audio/${chapter}`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const data = (await res.json()) as WtChapterAudio;
			if (data.browserVoice) browser.add(chapter);
			audio.set(chapter, data.browserVoice ? null : data.lines);
		} catch (err) {
			console.warn("Narration unavailable; using the browser voice", err);
			browser.add(chapter);
			audio.set(chapter, null);
		}
		if (!destroyed) onChange();
	}

	function clips(chapter: number): (WtLineAudio | null)[] | null | undefined {
		const a = audio.get(chapter);
		if (a === "loading" || a === undefined) {
			void fetchChapter(chapter);
			return undefined;
		}
		return a;
	}

	const stage: Stage = {
		reset(chapter) {
			board.reset();
			art.reset();
			els.stage.dataset.layout = walkthrough.chapters[chapter]?.layout ?? "split";
		},
		run(action, instant) {
			if (BOARD_OPS.has(action.op)) board.run(action as BoardAction, instant);
			else if (ART_OPS.has(action.op)) art.run(action as ArtAction, instant);
		},
		settle() {
			art.refresh(true);
		},
		setRunning(running) {
			art.setRunning(running);
		},
		cue(line, cue) {
			art.cue(line, cue);
		},
	};

	const player = new Player(walkthrough, {
		stage,
		narrate,
		clips,
		audioWait: AUDIO_WAIT_SECONDS,
		onChapterEnd: (chapter) => { if (!destroyed) onChapterEnd?.(chapter); },
		onChange: () => {
			if (destroyed) return;
			onChange();
			void fetchChapter(player.chapter + 1);
		},
	});
	player.show(0, 0);
	void fetchChapter(0);

	return {
		player,
		browserVoice: (chapter) => browser.has(chapter),
		retryNarration(chapter) {
			for (const ch of [...browser]) {
				if (ch <= chapter) continue;
				browser.delete(ch);
				audio.delete(ch);
			}
			void fetchChapter(chapter + 1);
		},
		destroy() {
			destroyed = true;
			player.pause();
			art.setRunning(false);
			stopAllAudio();
		},
	};
}
