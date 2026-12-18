// Plays a walkthrough: runs each line's actions (at once, or at their {CUE}), narrates it, moves to
// the next line and chapter, and stops at predict pauses until the learner answers and continues.
// Seeking replays earlier lines' actions instantly, so jumping to any chapter or line shows the
// right picture. DOM-free apart from what it's given. Ported from the math tutor
// (math-tutor-plugin web/src/lesson/player.ts).
import { spokenText, type Walkthrough as Lesson, type WtAction, type WtLineAudio as LineAudio } from "@/src/core";
import { cueTimes, type Narration } from "./narration";

export type Action = WtAction;

export interface Stage {
	/** A new chapter: clear both panes. */
	reset(chapter: number): void;
	run(action: Action, instant: boolean): void;
	/** After a seek, redraw what moves; set the art clock running or not. */
	settle(): void;
	setRunning(running: boolean): void;
	/** Tell custom scenes where the narration is. */
	cue(line: number, cue: string | null): void;
}

export type State = "idle" | "loading" | "playing" | "paused" | "waiting" | "done";

export interface PlayerOptions {
	stage: Stage;
	narrate: (text: string, clip: LineAudio | null, rate: number, voiceOn: boolean) => Narration;
	/** A chapter's clips if they've arrived, else undefined (still coming) or null (none). */
	clips: (chapter: number) => (LineAudio | null)[] | null | undefined;
	onChange: () => void;
	/** The learner played a chapter through to its end: its last line finished, or they continued past
	 *  a pause that ends it. Jumping between chapters or lines never counts. */
	onChapterEnd?: (chapter: number) => void;
	/** Schedules the next tick while playing; tests call `tick` themselves. */
	frame?: (cb: () => void) => void;
	now?: () => number;
	/** Seconds to wait for a chapter's narration before falling back to the browser voice. */
	audioWait?: number;
}

const LINE_GAP = 0.35;
const CHAPTER_GAP = 1.0;

export class Player {
	chapter = 0;
	line = 0;
	state: State = "idle";
	rate = 1;
	voiceOn = true;
	private narration: Narration | null = null;
	private pending: { at: number; action: Action; cue: string }[] = [];
	private gapUntil: number | null = null;
	private loadingSince = 0;
	private lineStarted = false;
	private looping = false;
	private readonly frame: (cb: () => void) => void;
	private readonly now: () => number;

	constructor(
		readonly lesson: Lesson,
		private opts: PlayerOptions,
	) {
		// A timer, not requestAnimationFrame: hosts stop animation frames in offscreen
		// frames, and the narration should still move on to the next line.
		this.frame = opts.frame ?? ((cb) => window.setTimeout(cb, 40));
		this.now = opts.now ?? (() => performance.now() / 1000);
	}

	get current() {
		return this.lesson.chapters[this.chapter]!.lines[this.line];
	}

	get caption(): string {
		const l = this.current;
		return l ? spokenText(l) : "";
	}

	get narrationSource(): Narration["source"] | null {
		return this.narration?.source ?? null;
	}

	/** Show a chapter's opening picture without playing (the first frame). */
	show(chapter = 0, line = 0): void {
		this.seek(chapter, line);
		this.state = "idle";
		this.opts.onChange();
	}

	play(): void {
		if (this.state === "playing" || this.state === "loading") return;
		if (this.state === "done") this.seek(0, 0);
		if (this.state === "paused" && this.narration) {
			this.narration.resume();
			this.state = "playing";
		} else if (this.state === "waiting") {
			return;
		} else {
			this.startLine();
		}
		this.opts.stage.setRunning(true);
		this.loop();
		this.opts.onChange();
	}

	pause(): void {
		if (this.state !== "playing" && this.state !== "loading") return;
		this.narration?.pause();
		this.state = "paused";
		this.opts.stage.setRunning(false);
		this.opts.onChange();
	}

	toggle(): void {
		if (this.state === "playing" || this.state === "loading") this.pause();
		else this.play();
	}

	/** Leave a predict pause (once it's answered). */
	continue(): void {
		if (this.state !== "waiting") return;
		this.state = "playing";
		this.advance();
	}

	/** Jump to a chapter (and line), playing from there if the lesson was playing. */
	goto(chapter: number, line = 0): void {
		const wasActive = this.state === "playing" || this.state === "loading" || this.state === "waiting";
		this.seek(chapter, line);
		if (wasActive) {
			this.startLine();
			this.opts.stage.setRunning(true);
			this.loop();
		} else {
			this.state = "paused";
			this.lineStarted = false;
		}
		this.opts.onChange();
	}

	next(): void {
		const ch = this.lesson.chapters[this.chapter]!;
		if (this.line + 1 < ch.lines.length) this.goto(this.chapter, this.line + 1);
		else if (this.chapter + 1 < this.lesson.chapters.length) this.goto(this.chapter + 1, 0);
	}

	back(): void {
		if (this.line > 0) this.goto(this.chapter, this.line - 1);
		else if (this.chapter > 0) this.goto(this.chapter - 1, this.lesson.chapters[this.chapter - 1]!.lines.length - 1);
		else this.goto(0, 0);
	}

	setRate(rate: number): void {
		this.rate = rate;
		this.narration?.setRate(rate);
	}

	setVoice(on: boolean): void {
		this.voiceOn = on;
	}

	/** Reset the panes and replay lines before `line` instantly. */
	private seek(chapter: number, line: number): void {
		this.stopNarration();
		this.chapter = Math.max(0, Math.min(chapter, this.lesson.chapters.length - 1));
		const lines = this.lesson.chapters[this.chapter]!.lines;
		this.line = Math.max(0, Math.min(line, lines.length - 1));
		this.pending = [];
		this.gapUntil = null;
		const { stage } = this.opts;
		stage.reset(this.chapter);
		for (const l of lines.slice(0, this.line)) for (const action of l.do ?? []) stage.run(action, true);
		stage.settle();
		stage.cue(this.line, null);
	}

	private stopNarration(): void {
		this.narration?.stop();
		this.narration = null;
	}

	private startLine(): void {
		const clips = this.opts.clips(this.chapter);
		if (clips === undefined && this.voiceOn) {
			// Narration is still being made: wait a little, showing "Preparing narration".
			if (this.state !== "loading") this.loadingSince = this.now();
			if (this.now() - this.loadingSince < (this.opts.audioWait ?? 20)) {
				this.state = "loading";
				return;
			}
		}
		const line = this.current!;
		const clip = clips?.[this.line] ?? null;
		const text = line.say ?? line.pause?.prompt ?? "";
		const { stage } = this.opts;
		this.state = "playing";
		this.lineStarted = true;
		stage.cue(this.line, null);
		const times = line.say ? cueTimes(line.say, clip) : {};
		this.pending = [];
		for (const action of line.do ?? []) {
			if (action.at && times[action.at] !== undefined) this.pending.push({ at: times[action.at]!, action, cue: action.at });
			else stage.run(action, false);
		}
		this.pending.sort((a, b) => a.at - b.at);
		this.narration = this.opts.narrate(text, clip, this.rate, this.voiceOn);
		if (line.pause) this.state = "waiting";
	}

	private firePending(upTo: number): void {
		while (this.pending.length && this.pending[0]!.at <= upTo) {
			const { action, cue } = this.pending.shift()!;
			this.opts.stage.run(action, false);
			this.opts.stage.cue(this.line, cue);
		}
	}

	private loop(): void {
		if (this.looping) return;
		this.looping = true;
		const step = () => {
			if (this.state !== "playing" && this.state !== "loading" && this.state !== "waiting") {
				this.looping = false;
				return;
			}
			this.tick();
			this.frame(step);
		};
		this.frame(step);
	}

	/** One frame of playback. */
	tick(): void {
		if (this.state === "loading") {
			this.startLine();
			if (this.state !== "loading") this.opts.onChange();
			return;
		}
		if (this.state === "waiting") {
			if (this.narration?.ended) this.firePending(Infinity);
			return;
		}
		if (this.state !== "playing" || !this.lineStarted) return;
		const narration = this.narration;
		if (!narration) return;
		this.firePending(narration.time());
		if (!narration.ended) return;
		this.firePending(Infinity);
		if (this.gapUntil === null) {
			const lastLine = this.line + 1 >= this.lesson.chapters[this.chapter]!.lines.length;
			this.gapUntil = this.now() + (lastLine ? CHAPTER_GAP : LINE_GAP) / this.rate;
			return;
		}
		if (this.now() >= this.gapUntil) this.advance();
	}

	private advance(): void {
		this.gapUntil = null;
		this.stopNarration();
		const lines = this.lesson.chapters[this.chapter]!.lines;
		if (this.line + 1 >= lines.length) this.opts.onChapterEnd?.(this.chapter);
		if (this.line + 1 < lines.length) {
			this.line += 1;
			this.startLine();
		} else if (this.chapter + 1 < this.lesson.chapters.length) {
			this.seek(this.chapter + 1, 0);
			this.startLine();
		} else {
			this.state = "done";
			this.opts.stage.setRunning(false);
		}
		this.loop();
		this.opts.onChange();
	}
}
