import { estimateSeconds, voiceLabel, type VideoKind, type VideoRecord, type VideoStep, type VideoVoice } from "@/src/core";
import { spanMs, type FlowStep } from "@/components/flow/step-list";

export type TextPiece = { kind: "text" | "cue"; value: string };

/** Narration split into prose and {CUE} tags (shown as small mono tags). */
export function segmentTags(text: string): TextPiece[] {
	const out: TextPiece[] = [];
	let last = 0;
	for (const m of text.matchAll(/\{([A-Za-z0-9_]+)\}/g)) {
		if (m.index! > last) out.push({ kind: "text", value: text.slice(last, m.index) });
		out.push({ kind: "cue", value: m[1]! });
		last = m.index! + m[0].length;
	}
	if (last < text.length) out.push({ kind: "text", value: text.slice(last) });
	return out;
}

/** The sentence playing at `t` seconds; a pause belongs to the sentence before it. -1 before the first. */
export function currentSentence(transcript: readonly { start: number; end: number }[], t: number): number {
	let at = -1;
	for (let i = 0; i < transcript.length; i++) {
		if (transcript[i]!.start <= t) at = i;
		else break;
	}
	return at;
}

export function createButtonLabel(review: boolean, kind: VideoKind): string {
	if (review) return "Write the script";
	return kind === "short" ? "Make short" : "Make video";
}

/** Words and estimated time against the target: over / under past 15 %. */
export function reviewLength(words: number, target: number, voice: VideoVoice): { words: number; seconds: number; state: "ok" | "over" | "under" } {
	const state = words > target * 1.15 ? "over" : words < target * 0.85 ? "under" : "ok";
	return { words, seconds: estimateSeconds(words, voice), state };
}

export const isLive = (r: Pick<VideoRecord, "status">) => r.status === "writing" || r.status === "making" || r.status === "queued";

/** Writing the script, or stopped or failed while writing it. */
export const isWritingScript = (r: Pick<VideoRecord, "status" | "step">) => r.status === "writing" || ((r.status === "failed" || r.status === "stopped") && (r.step === "sources" || r.step === "script"));

/** "Full video · 12 minutes · Kokoro, female", or while writing "… · from <what it's about>". */
export function progressFacts(r: VideoRecord): (string | null)[] {
	const full = r.kind === "full";
	const about = r.settings.sources[0]?.label ?? r.settings.concept;
	return [full ? "Full video" : "Short", full ? `${r.settings.minutes} minutes` : null, isWritingScript(r) ? (about ? `from ${about}` : null) : voiceLabel(r.settings)];
}

const LABELS: [VideoStep, string][] = [
	["script", "Script"], ["narration", "Narration"], ["code", "Animation code"], ["layout", "Layout check"],
	["render", "Rendering"], ["join", "Joining audio and video"], ["captions", "Captions"],
];

type Span = { startedAt: string; endedAt?: string };

// Gathering sources runs straight before a new script is written, so here it is part of the script step.
function scriptSpan(r: VideoRecord): Span | undefined {
	const { sources, script } = r.steps;
	if (r.step === "sources" || !script) return sources;
	const joined = sources?.endedAt && Math.abs(Date.parse(script.startedAt) - Date.parse(sources.endedAt)) < 5000;
	return joined ? { startedAt: sources.startedAt, ...(script.endedAt ? { endedAt: script.endedAt } : {}) } : script;
}

/** When the script being written now started; null just after a rewrite is asked for, before it begins. */
export function writingSince(r: VideoRecord): string | null {
	const s = scriptSpan(r);
	return !s ? r.createdAt : s.endedAt ? null : s.startedAt;
}

/** When making started: the review's approval, or without one, the narration. */
export function makingSince(r: VideoRecord): { at: string | undefined; approved: boolean } {
	const approved = r.steps.review?.endedAt;
	return approved ? { at: approved, approved: true } : { at: r.steps.narration?.startedAt ?? r.steps.script?.endedAt, approved: false };
}

const shownStep = (s: VideoStep): VideoStep => (s === "sources" ? "script" : s);

export function makingSteps(r: VideoRecord, now: number): FlowStep[] {
	const live = isLive(r);
	const at = shownStep(r.step);
	const failedAt = r.status === "failed" ? shownStep(r.error?.step ?? r.step) : null;
	const current = LABELS.findIndex(([s]) => s === at);
	return LABELS.map(([step, label], i): FlowStep => {
		// The layout check runs inside the coder's loop and has no time of its own: Animation code's time covers both.
		const time = step === "script" ? scriptSpan(r) : step === "layout" ? undefined : r.steps[step];
		const running = time && !time.endedAt ? spanMs(time, now) : null;
		if (step === failedAt) return { key: step, label, state: "failed", note: r.error?.message };
		if (r.status === "stopped" && step === at) return { key: step, label, state: "now", note: "Stopped" };
		if (live && step === at) return { key: step, label, state: "now", note: r.progress, ms: running };
		// Animation code is still being fixed while its layout is checked.
		if (live && i < current && running !== null) return { key: step, label, state: "now", ms: running };
		if (r.status === "ready" || time?.endedAt || r.steps[step]?.endedAt) {
			return { key: step, label, state: "done", note: step === "script" && r.steps.review?.endedAt ? "approved" : undefined, ms: spanMs(time, now) };
		}
		return { key: step, label, state: "todo" };
	});
}
