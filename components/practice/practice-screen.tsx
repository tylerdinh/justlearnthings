"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StatsBar } from "@/components/stats-bar";
import { PageBar } from "@/components/flow/page-bar";
import { ProgressScreen, StepList, spanMs, useNow, type FlowStep } from "@/components/flow/step-list";
import { button } from "@/components/flow/styles";
import {
	PRACTICE_STEP_LABEL, QUESTION_TYPE_LABEL, formatClock, timeLeftMs,
	type PracticeSet, type PracticeStep,
} from "@/src/core";
import { practiceActions, usePracticeSet, type SetResponse } from "./practice-api";
import { WorkView } from "./work-view";
import { ResultsView } from "./results-view";
import { ModeChooser, type WorkMode } from "./mode-chooser";
import { costLabel, shortModel } from "@/components/flow/facts";

function Countdown({ set }: { set: PracticeSet }) {
	const now = useNow(true);
	const left = timeLeftMs(set, now);
	if (left === null) return null;
	return <span data-testid="exam-timer" className="font-mono text-[13px] text-foreground tabular-nums">{left > 0 ? `${formatClock(left)} left` : "Time's up"}</span>;
}

const listInWords = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/**
 * Which step a run is on: the one started and not ended (on a failed set, the one that failed), else the last
 * one started, or for old records without step times, what `progress` says.
 */
function currentStep(set: PracticeSet, order: PracticeStep[], fallback: PracticeStep): PracticeStep {
	const open = order.find((k) => set.steps?.[k] && !set.steps[k]!.endedAt);
	if (open) return open;
	const started = order.filter((k) => set.steps?.[k]);
	if (started.length) return started.at(-1)!;
	const progress = set.progress?.toLowerCase() ?? "";
	return order.find((k) => progress.startsWith(PRACTICE_STEP_LABEL[k].toLowerCase()) || (k === "typeset" && progress.includes("typesetting"))) ?? fallback;
}

/** A run's time: ticking while it runs, stopped at the failure; none for old records, whose updatedAt isn't the failure. */
function runMs(set: PracticeSet, start: string | undefined, now: number): number | null {
	if (!start) return null;
	if (set.status !== "failed") return spanMs({ startedAt: start }, now);
	return set.steps ? spanMs({ startedAt: start, endedAt: set.updatedAt }, now) : null;
}

function runSteps(set: PracticeSet, order: PracticeStep[], fallback: PracticeStep, now: number): FlowStep[] {
	const at = order.indexOf(currentStep(set, order, fallback));
	const failed = set.status === "failed";
	return order.map((key, i) => {
		const label = PRACTICE_STEP_LABEL[key];
		const time = set.steps?.[key];
		const state: FlowStep["state"] = i < at ? "done" : i > at ? "todo" : failed ? "failed" : "now";
		const end = time?.endedAt ?? (state === "done" ? set.steps?.[order[i + 1]!]?.startedAt : state === "failed" ? set.updatedAt : undefined);
		const ms = !time || state === "todo" ? null : state === "now" ? spanMs(time, now) : end ? spanMs({ startedAt: time.startedAt, endedAt: end }, now) : null;
		// "Reading your work: 3 of 5 pages read" reads as "3 of 5 pages read" under its label.
		const progress = set.progress?.replace(new RegExp(`^${label}:?\\s*`, "i"), "");
		const note = state === "failed" ? set.error?.message ?? "Something went wrong." : state === "now" ? progress || undefined : undefined;
		return { key, label, state, note, ms };
	});
}

function RetryError({ message }: { message: string | null }) {
	return message ? <p role="alert" className="mt-4 font-ui text-[13px] text-error">{message}</p> : null;
}

function WritingScreen({ set, retryError }: { set: PracticeSet; retryError: string | null }) {
	const now = useNow(set.status === "generating");
	const { problems, types, timeLimitMin } = set.config;
	const start = set.steps?.write?.startedAt ?? set.createdAt;
	const fallback: PracticeStep = set.problems.length > 0 ? "typeset" : "write";
	return (
		<ProgressScreen
			title="Writing the practice set"
			facts={[
				`${problems} ${problems === 1 ? "problem" : "problems"}`,
				listInWords(types.map((t) => QUESTION_TYPE_LABEL[t].toLowerCase())),
				timeLimitMin ? `${timeLimitMin} min time limit` : "no time limit",
			]}
			elapsedMs={runMs(set, start, now)}
		>
			<StepList testid="practice-progress" steps={runSteps(set, ["write", "typeset"], fallback, now)} />
			<RetryError message={retryError} />
		</ProgressScreen>
	);
}

function GradingScreen({ set, retryError }: { set: PracticeSet; retryError: string | null }) {
	const now = useNow(set.status === "grading");
	const sub = set.submission;
	const uploaded = !!sub && "files" in sub;
	const order: PracticeStep[] = uploaded ? ["read", "grade"] : ["grade"];
	const start = set.steps?.[order[0]!]?.startedAt ?? sub?.at;
	const n = set.problems.length;
	return (
		<ProgressScreen
			title="Grading"
			facts={[`${n} ${n === 1 ? "problem" : "problems"}`, uploaded ? "work on paper" : "answered in the app"]}
			elapsedMs={runMs(set, start, now)}
		>
			<StepList testid="grade-progress" steps={runSteps(set, order, order[0]!, now)} />
			<RetryError message={retryError} />
		</ProgressScreen>
	);
}

export function PracticeScreen({ id, initial }: { id: string; initial?: SetResponse | null }) {
	const router = useRouter();
	const { data, setData, missing, error, reload } = usePracticeSet(id, initial);
	const set = data?.set ?? null;
	const [retaking, setRetaking] = useState(false);
	const [retrying, setRetrying] = useState(false);
	const [retryError, setRetryError] = useState<string | null>(null);
	const [rework, setRework] = useState(false);
	useEffect(() => { if (set?.status === "grading") setRework(false); }, [set?.status]);
	const started = useRef(false);
	// This visit's pick, keyed by set so "Retake similar" asks again. Until one is made, a submitted
	// set opens in the mode it was handed in.
	const [pick, setPick] = useState<{ id: string; mode: WorkMode | null } | null>(null);
	const picked = pick?.id === id ? pick.mode : undefined;
	const setPicked = (next: WorkMode | null) => setPick({ id, mode: next });
	const sub = set?.submission;
	const mode: WorkMode | null = picked !== undefined ? picked : sub ? ("answers" in sub ? "app" : "paper") : null;

	// A timed set's countdown starts the first time a way to take it is picked.
	useEffect(() => {
		if (!set || mode === null || started.current || set.status !== "ready" || !set.config.timeLimitMin || set.startedAt) return;
		started.current = true;
		void practiceActions.start(id).then(setData).catch(() => {});
	}, [set, mode, id, setData]);

	const retake = async () => {
		if (retaking) return;
		setRetaking(true);
		try { router.push(`/practice/${(await practiceActions.retake(id)).id}`); } catch { setRetaking(false); }
	};

	const retry = async () => {
		if (retrying) return;
		setRetrying(true);
		setRetryError(null);
		try { setData(await practiceActions.retry(id)); } catch (e) { setRetryError(e instanceof Error ? e.message : "Couldn't start it again."); }
		setRetrying(false);
	};

	const gradingRun = set?.status === "grading" || (set?.status === "failed" && set.error?.during === "grading");
	const writingRun = set?.status === "generating" || (set?.status === "failed" && !gradingRun);
	const model = shortModel(set?.status === "graded" || gradingRun ? set?.models?.grade ?? set?.models?.read : set?.models?.write);
	const cost = costLabel(data?.cost ?? null);

	const actions = set?.status === "ready" && set.config.timeLimitMin ? <Countdown set={set} />
		: set?.status === "graded" ? <button type="button" className={button.primary} onClick={() => void retake()} disabled={retaking}>Retake similar</button>
		: set?.status === "failed" ? <button type="button" className={button.primary} onClick={() => void retry()} disabled={retrying}>Try again</button>
		: null;

	return (
		<div className="flex h-dvh flex-col">
			<PageBar section={{ label: "Practice", href: "/practice/new" }} title={set?.title ?? (missing ? "Not found" : "")} titleTestId="practice-title" actions={actions} />
			<div className="relative flex min-h-0 flex-1 flex-col">
				{missing && <Centered>That practice set is gone. <Link href="/practice/new" className="text-foreground underline-offset-2 hover:underline">Start a new one</Link></Centered>}
				{!set && !missing && error && <Centered>{error} <button type="button" onClick={() => void reload()} className="text-foreground underline-offset-2 hover:underline">Retry</button></Centered>}
				{set && writingRun && <WritingScreen set={set} retryError={retryError} />}
				{set && gradingRun && <GradingScreen set={set} retryError={retryError} />}
				{set && (set.status === "ready" || (set.status === "graded" && rework)) && (
					mode === null
						? <ModeChooser set={set} onPick={setPicked} />
						: <WorkView set={set} mode={mode} onMode={setPicked} onChange={setData} />
				)}
				{set?.status === "graded" && !rework && <ResultsView set={set} onRework={() => setRework(true)} />}
			</div>
			<StatsBar turns={[]} facts={[set?.status === "graded" && set.results && `Graded in ${formatClock(set.results.seconds * 1000)}`, model, cost]} />
		</div>
	);
}

function Centered({ children }: { children: React.ReactNode }) {
	return <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 font-ui text-sm text-jlt-mute">{children}</div>;
}
