// Narration for one line, from the best source available:
//
// 1. The app's clip (Kokoro or a cloned voice), played by an <audio> element, which keeps pitch
//    when the speed changes.
// 2. The same clip through the Web Audio API, if the element can't play it.
// 3. The browser's own speech voice (the most natural one installed).
// 4. Silence, timed by length, when narration is off or nothing else works.
//
// Every narration reports `time()` in clip seconds (estimated for speech and silence), so the
// player can fire {CUE} actions at the right words. Ported from the math tutor
// (math-tutor-plugin web/src/lesson/narration.ts); clips come by URL instead of base64.
import type { WtLineAudio as LineAudio } from "@/src/core";

export interface Narration {
	/** Seconds into the line, in clip time. */
	time(): number;
	readonly ended: boolean;
	/** Which source is speaking, for the status line. */
	readonly source: "voice" | "browser" | "silent";
	pause(): void;
	resume(): void;
	stop(): void;
	setRate(rate: number): void;
}

/** Speaking pace used to estimate times when there's no clip (characters per second). */
export const CHARS_PER_SECOND = 14.5;

export function estimateSeconds(text: string): number {
	return text.length / CHARS_PER_SECOND + 0.4;
}

/** Cue times for a line: exact from the clip, else estimated from character positions. */
export function cueTimes(say: string, clip: LineAudio | null): Record<string, number> {
	if (clip) return clip.cues;
	const out: Record<string, number> = {};
	let clean = 0;
	const re = /\{([A-Za-z_][A-Za-z0-9_]*)\}\s*/g;
	let last = 0;
	for (const m of say.matchAll(re)) {
		clean += m.index! - last;
		last = m.index! + m[0].length;
		out[m[1]!] = clean / CHARS_PER_SECOND;
	}
	return out;
}

/** The line as spoken and captioned: cue markers removed. */
export function spoken(text: string): string {
	return text.replace(/\{[A-Za-z_][A-Za-z0-9_]*\}\s*/g, "").trim();
}

// --- Clock-based (silence and speech share it) ---------------------------------------------

class Clock {
	private elapsed = 0;
	private since: number | null = performance.now();
	constructor(private rate: number) {}
	time(): number {
		return (this.elapsed + (this.since === null ? 0 : (performance.now() - this.since) / 1000)) * this.rate;
	}
	pause(): void {
		if (this.since === null) return;
		this.elapsed += (performance.now() - this.since) / 1000;
		this.since = null;
	}
	resume(): void {
		if (this.since === null) this.since = performance.now();
	}
	setRate(rate: number): void {
		const t = this.time();
		this.rate = rate;
		this.elapsed = t / rate;
		if (this.since !== null) this.since = performance.now();
	}
}

export class SilentNarration implements Narration {
	readonly source = "silent" as const;
	private clock: Clock;
	private stopped = false;
	constructor(
		private seconds: number,
		rate: number,
	) {
		this.clock = new Clock(rate);
	}
	time(): number {
		return this.clock.time();
	}
	get ended(): boolean {
		return this.stopped || this.clock.time() >= this.seconds;
	}
	pause(): void {
		this.clock.pause();
	}
	resume(): void {
		this.clock.resume();
	}
	stop(): void {
		this.stopped = true;
	}
	setRate(rate: number): void {
		this.clock.setRate(rate);
	}
}

/** The most natural-sounding installed English voice. */
export function bestVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
	const score = (v: SpeechSynthesisVoice) => {
		let s = 0;
		if (/^en[-_]US/i.test(v.lang)) s += 3;
		else if (/^en/i.test(v.lang)) s += 2;
		else return -1;
		if (/natural/i.test(v.name)) s += 6;
		if (/neural|online/i.test(v.name)) s += 5;
		if (/premium|enhanced/i.test(v.name)) s += 4;
		if (/google/i.test(v.name)) s += 2;
		if (/\b(ava|samantha|allison|aria|jenny|guy|andrew|emma|zoe|evan)\b/i.test(v.name)) s += 1;
		return s;
	};
	let best: SpeechSynthesisVoice | null = null;
	for (const v of voices) if (score(v) >= 0 && (!best || score(v) > score(best))) best = v;
	return best;
}

export class SpeechNarration implements Narration {
	readonly source = "browser" as const;
	private clock: Clock;
	private done = false;
	private failed = false;
	private estimate: number;

	constructor(text: string, rate: number) {
		this.clock = new Clock(rate);
		this.estimate = estimateSeconds(text);
		const synth = window.speechSynthesis;
		const u = new SpeechSynthesisUtterance(text);
		const voice = bestVoice(synth.getVoices());
		if (voice) {
			u.voice = voice;
			u.lang = voice.lang;
		}
		u.rate = rate;
		u.onend = () => (this.done = true);
		// Interrupted, unsupported, or no voice: keep time by the estimate instead.
		u.onerror = () => (this.failed = true);
		if (synth.speaking || synth.pending) synth.cancel();
		synth.speak(u);
	}
	time(): number {
		return this.clock.time();
	}
	get ended(): boolean {
		// Some browsers report the end of a cut-off utterance at once; never end a line
		// in under a third of its expected length.
		const t = this.clock.time();
		if (this.failed) return t >= this.estimate;
		return this.done && t >= this.estimate * 0.35;
	}
	pause(): void {
		this.clock.pause();
		window.speechSynthesis.pause();
	}
	resume(): void {
		this.clock.resume();
		window.speechSynthesis.resume();
	}
	stop(): void {
		this.done = true;
		window.speechSynthesis.cancel();
	}
	setRate(rate: number): void {
		this.clock.setRate(rate);
	}
}

// --- Clips ---------------------------------------------------------------------------------

let element: HTMLAudioElement | null = null;
let context: AudioContext | null = null;
/** "element" until it fails to play a clip, then "webaudio" for the rest. */
let mode: "element" | "webaudio" | "none" = "element";

/** Silences any clip or speech still playing (the player is going away). */
export function stopAllAudio(): void {
	if (element) {
		element.onended = null;
		element.onerror = null;
		element.pause();
	}
	void context?.suspend();
	if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}

/** Call from the Play click: browsers only start audio after a user gesture. */
export function unlockAudio(): void {
	element ??= new Audio();
	element.preload = "auto";
	try {
		const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
		context ??= new Ctx();
		void context.resume();
	} catch {
		context = null;
	}
}

export class ClipNarration implements Narration {
	private inner: Narration | null = null;
	private paused = false;
	private stopped = false;
	private ended_ = false;
	private started = 0;
	private offset = 0;
	private sourceNode: AudioBufferSourceNode | null = null;
	private current: "voice" | "browser" | "silent" = "voice";

	constructor(
		private text: string,
		private clip: LineAudio,
		private rate: number,
	) {
		if (mode === "element" && element) this.playElement();
		else if (mode !== "none" && context) void this.playWebAudio();
		else this.fallBack();
	}

	get source() {
		return this.inner?.source ?? this.current;
	}

	private playElement(): void {
		const audio = element!;
		audio.onended = () => (this.ended_ = true);
		audio.onerror = () => {
			if (this.stopped) return;
			mode = "webaudio";
			void this.playWebAudio();
		};
		audio.src = this.clip.url;
		audio.playbackRate = this.rate;
		audio.play().catch((err: DOMException) => {
			if (this.stopped || err?.name === "AbortError") return;
			if (err?.name === "NotAllowedError") return this.fallBack(); // no gesture yet
			mode = "webaudio";
			void this.playWebAudio();
		});
	}

	private async playWebAudio(): Promise<void> {
		if (!context) return this.fallBack();
		try {
			const bytes = await (await fetch(this.clip.url)).arrayBuffer();
			if (this.stopped) return;
			const buffer = await context.decodeAudioData(bytes);
			if (this.stopped) return;
			const node = context.createBufferSource();
			node.buffer = buffer;
			node.playbackRate.value = this.rate; // Web Audio changes pitch with speed; acceptable
			node.connect(context.destination);
			node.onended = () => {
				if (!this.paused) this.ended_ = true;
			};
			this.sourceNode = node;
			this.started = context.currentTime;
			node.start(0, this.offset);
			if (this.paused) void context.suspend();
		} catch {
			mode = "none";
			this.fallBack();
		}
	}

	private fallBack(): void {
		if (this.stopped || this.inner) return;
		this.inner = "speechSynthesis" in window ? new SpeechNarration(this.text, this.rate) : new SilentNarration(this.clip.duration || estimateSeconds(this.text), this.rate);
		if (this.paused) this.inner.pause();
	}

	time(): number {
		if (this.inner) return this.inner.time();
		if (this.sourceNode && context) return this.offset + (context.currentTime - this.started) * this.rate;
		return element && mode === "element" ? element.currentTime : 0;
	}

	get ended(): boolean {
		return this.inner ? this.inner.ended : this.ended_;
	}

	pause(): void {
		this.paused = true;
		if (this.inner) return this.inner.pause();
		if (this.sourceNode) void context?.suspend();
		else element?.pause();
	}

	resume(): void {
		this.paused = false;
		if (this.inner) return this.inner.resume();
		if (this.sourceNode) void context?.resume();
		else if (element && mode === "element") void element.play().catch(() => this.fallBack());
	}

	stop(): void {
		this.stopped = true;
		this.inner?.stop();
		if (this.sourceNode) {
			try {
				this.sourceNode.onended = null;
				this.sourceNode.stop();
			} catch {
				/* already stopped */
			}
			void context?.resume();
		}
		if (element && mode === "element") {
			element.onended = null;
			element.onerror = null;
			element.pause();
		}
	}

	setRate(rate: number): void {
		this.rate = rate;
		this.inner?.setRate(rate);
		if (element && mode === "element" && !this.inner) element.playbackRate = rate;
	}
}

/** Narrate one line. `voiceOn` false: captions only, timed silently. */
export function narrate(text: string, clip: LineAudio | null, rate: number, voiceOn: boolean): Narration {
	const words = spoken(text);
	if (!voiceOn || !words) return new SilentNarration(clip?.duration || estimateSeconds(words), rate);
	if (clip) return new ClipNarration(words, clip, rate);
	if ("speechSynthesis" in window) return new SpeechNarration(words, rate);
	return new SilentNarration(estimateSeconds(words), rate);
}
