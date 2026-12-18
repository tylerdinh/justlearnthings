"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon } from "lucide-react";
import { choiceLetter, pauseKey, plainProse, type RuntimeStatus, type Walkthrough } from "@/src/core";
import { MathInline } from "@/components/practice/math-text";
import { button } from "@/components/flow/styles";
import { setupShown, useRequestFeature, useRuntimeStatus } from "@/components/runtime-status";
import { useSettingsDialog } from "@/components/settings/settings-dialog";
import type { Engine } from "./player/engine";
import "./player/walkthrough.css";

type Snapshot = { chapter: number; line: number; state: Engine["player"]["state"]; caption: string; voiceOn: boolean };

const RATES = [0.85, 1, 1.15, 1.3] as const;

/**
 * Plays a walkthrough: the art and board panes, captions, controls, the chapter list, and a
 * multiple-choice card at each predict pause. The engine (and MathJax) loads on mount.
 */
export function WalkthroughPlayer({ id, walkthrough, answers: savedAnswers, onAnswer, onChapterEnd, voiceLabel, end }: {
	id: string;
	walkthrough: Walkthrough;
	/** Choices already made, keyed by `pauseKey`. */
	answers: Record<string, number>;
	onAnswer?: (chapter: number, line: number, choice: number) => void;
	/** A chapter was played through to its end (0-based). */
	onChapterEnd?: (chapter: number) => void;
	/** "af_heart", a cloned voice's name, …; the browser's voice is named when it's used instead. */
	voiceLabel?: string;
	/** Shown over the stage when the walkthrough ends; `replay` starts it again. */
	end?: (replay: () => void) => ReactNode;
}) {
	const rootRef = useRef<HTMLDivElement>(null);
	const stageRef = useRef<HTMLDivElement>(null);
	const artRef = useRef<HTMLDivElement>(null);
	const boardRef = useRef<HTMLDivElement>(null);
	const engineRef = useRef<Engine | null>(null);
	const [engine, setEngine] = useState<Engine | null>(null);
	const unlockRef = useRef<(() => void) | null>(null);
	const [snap, setSnap] = useState<Snapshot | null>(null);
	const [failed, setFailed] = useState(false);
	const [started, setStarted] = useState(false);
	const [rate, setRate] = useState<number>(1);
	const [answers, setAnswers] = useState(savedAnswers);
	// A walkthrough's content never changes once it's ready; the record around it does (saved answers),
	// and a new object must not restart the engine mid-play.
	const [mounted] = useState(walkthrough);
	// The engine outlives renders, so it reads the latest callback through a ref.
	const chapterEndRef = useRef(onChapterEnd);
	useEffect(() => { chapterEndRef.current = onChapterEnd; }, [onChapterEnd]);

	const refresh = useCallback(() => {
		const p = engineRef.current?.player;
		if (p) setSnap({ chapter: p.chapter, line: p.line, state: p.state, caption: p.caption, voiceOn: p.voiceOn });
	}, []);

	useEffect(() => {
		let cancelled = false;
		import("./player/engine")
			.then((m) => {
				if (cancelled || !stageRef.current || !artRef.current || !boardRef.current) return;
				unlockRef.current = m.unlockAudio;
				const next = m.createEngine(id, mounted, { stage: stageRef.current, art: artRef.current, board: boardRef.current }, refresh, (chapter) => chapterEndRef.current?.(chapter));
				engineRef.current = next;
				setEngine(next);
				refresh();
			})
			.catch((err: unknown) => {
				console.error("The walkthrough player couldn't load", err);
				if (!cancelled) setFailed(true);
			});
		return () => {
			cancelled = true;
			engineRef.current?.destroy();
			engineRef.current = null;
			setEngine(null);
			// The engine filled these panes itself; React only owns the empty containers.
			artRef.current?.replaceChildren();
			boardRef.current?.replaceChildren();
		};
	}, [id, mounted, refresh]);

	const player = engine?.player ?? null;

	// Once the video tools are in, the chapters still to come ask for their narration again.
	const runtime = useRuntimeStatus();
	const narratorReady = runtime?.ready.videos ?? false;
	useEffect(() => {
		if (narratorReady && engine) engine.retryNarration(engine.player.chapter);
	}, [narratorReady, engine]);

	const start = () => {
		if (!player) return;
		unlockRef.current?.();
		setStarted(true);
		player.play();
		rootRef.current?.focus({ preventScroll: true });
	};

	const goto = (chapter: number) => {
		if (!player) return;
		if (!started) {
			unlockRef.current?.();
			setStarted(true);
			player.goto(chapter);
			player.play();
		} else player.goto(chapter);
	};

	const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
		if (!player || (e.target as HTMLElement).closest("input, select, textarea, button")) return;
		if (e.key === " " || e.key === "k") {
			e.preventDefault();
			if (!started) start();
			else player.toggle();
		} else if (e.key === "ArrowRight") player.next();
		else if (e.key === "ArrowLeft") player.back();
	};

	const chapters = walkthrough.chapters;
	const chapter = snap ? chapters[snap.chapter] : undefined;
	const line = snap ? chapter?.lines[snap.line] : undefined;
	const pause = snap?.state === "waiting" ? line?.pause : undefined;
	const key = snap ? pauseKey(snap.chapter, snap.line) : "";
	const picked = pause ? answers[key] : undefined;
	const playing = snap?.state === "playing" || snap?.state === "loading" || snap?.state === "waiting";
	const browserVoice = snap && engine ? engine.browserVoice(snap.chapter) : false;
	const voice = browserVoice || !voiceLabel ? "your browser's voice" : voiceLabel;

	const choose = (choice: number) => {
		if (!snap || picked !== undefined) return;
		setAnswers((a) => ({ ...a, [key]: choice }));
		onAnswer?.(snap.chapter, snap.line, choice);
	};

	const caption = !snap ? "" : snap.state === "loading" ? "Preparing the narration…" : started ? snap.caption : walkthrough.summary ?? "Press play to start.";

	return (
		<div ref={rootRef} tabIndex={-1} onKeyDown={onKeyDown} data-testid="walkthrough-player" className="wt-player flex flex-col gap-3 outline-none">
			<p className="font-ui text-[13px] text-jlt-mute">
				{`${chapters.length} ${chapters.length === 1 ? "chapter" : "chapters"} · narrated by ${voice}`}
				{browserVoice && <NarrationSetup status={runtime} />}
			</p>

			<div className={`wt-main ${pause ? "is-predicting" : ""}`}>
				<div ref={stageRef} className="wt-stage" data-layout={chapters[0]?.layout ?? "split"}>
					<div ref={artRef} className="art-pane" />
					<div ref={boardRef} className="board" aria-live="off" />
					{!started && (
						<div className="wt-overlay">
							<button type="button" data-testid="walkthrough-start" onClick={start} disabled={!player} className={`${button.primary} h-10 px-5 text-[15px]`}>
								<PlayIcon className="size-4" />{player ? "Play the walkthrough" : failed ? "The player couldn't load" : "Loading…"}
							</button>
							<small className="max-w-[34ch] text-center font-ui text-[12px] text-jlt-mute">Turn your sound on. Captions run underneath.</small>
						</div>
					)}
					{started && snap?.state === "done" && end && <div className="wt-overlay">{end(() => player?.play())}</div>}
				</div>

				{pause && (
					<aside data-testid="walkthrough-pause" className="flex min-w-0 flex-col gap-3 rounded-md border border-border bg-card p-4">
						<p className="font-ui text-xs font-medium uppercase tracking-wide text-jlt-mute">Your turn</p>
						<p className="font-prose text-[16px] leading-6 text-foreground">{pause.prompt}</p>
						<div role="radiogroup" aria-label="Your prediction" className="flex flex-col gap-1.5">
							{pause.choices.map((c, i) => {
								const right = picked !== undefined && i === pause.answer;
								const wrong = picked === i && i !== pause.answer;
								return (
									<button key={i} type="button" role="radio" aria-checked={picked === i} disabled={picked !== undefined} onClick={() => choose(i)}
										className={`flex items-baseline gap-2.5 rounded-sm border px-3 py-2 text-left transition-colors ${right ? "border-ok text-foreground" : wrong ? "border-bad text-foreground" : picked !== undefined ? "border-border text-jlt-mute" : "border-border bg-jlt-sunk text-foreground hover:border-jlt-faint"}`}>
										<span className="font-mono text-xs text-jlt-mute">{choiceLetter(i)}</span>
										<MathInline text={plainProse(c)} className="font-prose text-[15px]" />
									</button>
								);
							})}
						</div>
						{picked !== undefined && (
							<p data-testid="walkthrough-feedback" className="font-ui text-[13px] leading-5 text-jlt-strong">
								<span className={picked === pause.answer ? "text-ok" : "text-bad"}>{picked === pause.answer ? "Right. " : "Not quite. "}</span>
								<MathInline text={plainProse(pause.explain)} />
							</p>
						)}
						<button type="button" data-testid="walkthrough-continue" className={`${button.primary} mt-auto self-end`} disabled={picked === undefined} onClick={() => player?.continue()}>Continue</button>
					</aside>
				)}
			</div>

			<p className="min-h-[3em] text-center font-prose text-[16px] leading-6 text-foreground" aria-live="polite">{caption}</p>

			<div className="flex flex-wrap items-center gap-2">
				<button type="button" aria-label="Back one line" onClick={() => player?.back()} disabled={!player} className="wt-icon-btn"><SkipBackIcon className="size-4" /></button>
				<button type="button" aria-label={playing ? "Pause" : snap?.state === "done" ? "Replay" : "Play"} onClick={() => (started ? player?.toggle() : start())} disabled={!player} className="wt-icon-btn wt-icon-btn--main">
					{playing ? <PauseIcon className="size-4" /> : <PlayIcon className="size-4" />}
				</button>
				<button type="button" aria-label="Skip to the next line" onClick={() => player?.next()} disabled={!player} className="wt-icon-btn"><SkipForwardIcon className="size-4" /></button>
				{snap && chapter && <span className="ml-1 font-ui text-[13px] text-jlt-mute">{`${snap.chapter + 1}/${chapters.length} · ${chapter.title}`}</span>}
				<span className="flex-1" />
				<label className="flex items-center gap-1.5 font-ui text-[13px] text-jlt-mute">Speed
					<select value={rate} aria-label="Narration speed" onChange={(e) => { const r = Number(e.target.value); setRate(r); player?.setRate(r); }}
						className="rounded-sm border border-border bg-jlt-sunk px-1.5 py-1 font-ui text-[13px] text-foreground">
						{RATES.map((r) => <option key={r} value={r}>{`${r}×`}</option>)}
					</select>
				</label>
				<button type="button" aria-pressed={snap?.voiceOn ?? true} onClick={() => { player?.setVoice(!player.voiceOn); refresh(); }} disabled={!player} className={button.quiet}>
					{snap?.voiceOn === false ? "Narration off" : "Narration on"}
				</button>
			</div>

			<nav aria-label="Chapters">
				<ol className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-1.5">
					{chapters.map((c, i) => {
						const current = snap?.chapter === i;
						const done = snap ? i < snap.chapter : false;
						return (
							<li key={i}>
								<button type="button" aria-current={current ? "step" : undefined} onClick={() => goto(i)} disabled={!player}
									className={`flex w-full items-center gap-2 rounded-sm border px-2.5 py-1.5 text-left font-ui text-[13px] transition-colors ${current ? "border-jlt-mute bg-jlt-active text-foreground" : "border-border text-jlt-strong hover:bg-jlt-hover"}`}>
									<span className={`inline-grid size-[22px] shrink-0 place-items-center rounded-full font-mono text-[11px] ${current ? "bg-foreground text-background" : done ? "bg-jlt-track text-ok" : "bg-jlt-track text-jlt-mute"}`}>{i + 1}</span>
									<span className="min-w-0 truncate">{c.title}</span>
								</button>
							</li>
						);
					})}
				</ol>
			</nav>
		</div>
	);
}

/** After "narrated by your browser's voice": the video tools' download, its progress, or its failure. */
function NarrationSetup({ status }: { status: RuntimeStatus | null }) {
	const { pending, request } = useRequestFeature("videos");
	const { open } = useSettingsDialog();
	if (!setupShown(status) || !status.supports.videos) return null;
	switch (status.stage.videos) {
		case "needs-choice":
			return <>{" · "}<button type="button" data-testid="walkthrough-narration-setup" onClick={request} disabled={pending} className="text-foreground underline-offset-2 hover:underline disabled:opacity-50">Set up natural narration</button></>;
		case "setting-up":
			return <span data-testid="walkthrough-narration-progress">{` · Setting up narration (${status.percent.videos}%)`}</span>;
		case "failed":
			return <>{" · "}<button type="button" onClick={() => open("tools")} className="text-foreground underline-offset-2 hover:underline">Narration setup failed</button></>;
		default:
			return null;
	}
}
