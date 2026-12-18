"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StatsBar } from "@/components/stats-bar";
import { PageBar } from "@/components/flow/page-bar";
import { ProgressScreen, StepList, spanMs, useNow, type FlowStep } from "@/components/flow/step-list";
import { button } from "@/components/flow/styles";
import { costLabel, shortModel } from "@/components/flow/facts";
import { buildGraphModel } from "@/components/graph/graph-model";
import { useGraphSnapshot } from "@/components/graph/use-graph-snapshot";
import { seedPractice } from "@/components/practice/practice-seed";
import { useLessonStart, type LessonClaim } from "@/components/practice/use-lesson-start";
import {
	VOICE_LABEL, WALKTHROUGH_LENGTHS, WALKTHROUGH_STEPS, WALKTHROUGH_STEP_LABEL, predictionScore,
	type KokoroVoice, type WalkthroughRecord, type WalkthroughStep,
} from "@/src/core";
import { WalkthroughPlayer } from "./walkthrough-player";
import { useWalkthrough, walkthroughActions, type WalkthroughResponse } from "./walkthrough-api";

/** The writing run's steps: the one started and not ended (or the one that failed), done before it. */
function runSteps(r: WalkthroughRecord, now: number): FlowStep[] {
	const open = WALKTHROUGH_STEPS.find((k) => r.steps?.[k] && !r.steps[k]!.endedAt);
	const started = WALKTHROUGH_STEPS.filter((k) => r.steps?.[k]);
	const current: WalkthroughStep = open ?? started.at(-1) ?? "sources";
	const at = WALKTHROUGH_STEPS.indexOf(current);
	const failed = r.status === "failed";
	return WALKTHROUGH_STEPS.map((key, i) => {
		const time = r.steps?.[key];
		const state: FlowStep["state"] = i < at ? "done" : i > at ? "todo" : failed ? "failed" : "now";
		const end = time?.endedAt ?? (state === "failed" ? r.updatedAt : undefined);
		const ms = !time || state === "todo" ? null : state === "now" ? spanMs(time, now) : end ? spanMs({ startedAt: time.startedAt, endedAt: end }, now) : null;
		const note = state === "failed" ? r.error?.message ?? "Something went wrong." : undefined;
		return { key, label: WALKTHROUGH_STEP_LABEL[key], state, note, ms };
	});
}

function voiceName(r: WalkthroughRecord): string {
	return VOICE_LABEL[r.config.voice as KokoroVoice] ?? r.config.voiceName ?? "Your voice";
}

function WritingScreen({ r, retryError }: { r: WalkthroughRecord; retryError: string | null }) {
	const now = useNow(r.status === "writing");
	const len = WALKTHROUGH_LENGTHS[r.config.length];
	const start = r.steps?.sources?.startedAt ?? r.createdAt;
	const elapsed = r.status === "writing" ? spanMs({ startedAt: start }, now) : r.steps ? spanMs({ startedAt: start, endedAt: r.updatedAt }, now) : null;
	return (
		<ProgressScreen
			title={r.status === "failed" ? "The walkthrough wasn't written" : "Writing the walkthrough"}
			facts={[`${len.label}, ${len.chapters.join("–")} chapters`, voiceName(r), r.config.sources.length > 0 && `${r.config.sources.length} ${r.config.sources.length === 1 ? "file" : "files"} of notes`]}
			elapsedMs={elapsed}
		>
			<StepList testid="walkthrough-progress" steps={runSteps(r, now)} />
			{retryError && <p role="alert" className="mt-4 font-ui text-[13px] text-error">{retryError}</p>}
		</ProgressScreen>
	);
}

/** The graph's claims behind the walkthrough's topics, for "Discuss in a lesson". */
function useTopicClaims(r: WalkthroughRecord | null): LessonClaim[] {
	const { snapshot } = useGraphSnapshot();
	return useMemo(() => {
		if (!r || !snapshot) return [];
		const ids = new Set(r.config.topics.flatMap((t) => t.claimIds));
		return buildGraphModel(snapshot).claims.filter((c) => ids.has(c.id)).map((c) => ({ id: c.id, name: c.name, statement: c.statement }));
	}, [r, snapshot]);
}

function EndCard({ r, replay, onPractice, onDiscuss }: { r: WalkthroughRecord; replay: () => void; onPractice: () => void; onDiscuss: () => void }) {
	const { right, total } = predictionScore(r);
	return (
		<div data-testid="walkthrough-end" className="flex w-[min(28rem,90%)] flex-col items-center gap-4 rounded-md border border-border bg-card px-6 py-6 text-center">
			<p className="font-ui text-[13px] text-jlt-mute">End of the walkthrough</p>
			{total > 0 && (
				<p data-testid="walkthrough-score" className="font-prose text-[22px] text-foreground">
					{`${right} of ${total} ${total === 1 ? "prediction" : "predictions"} right`}
				</p>
			)}
			<div className="flex flex-wrap justify-center gap-2">
				<button type="button" data-testid="walkthrough-practice" onClick={onPractice} className={button.primary}>Practice this</button>
				<button type="button" data-testid="walkthrough-discuss" onClick={onDiscuss} className={button.quiet}>Discuss in a lesson</button>
				<button type="button" onClick={replay} className={button.quiet}>Replay</button>
			</div>
		</div>
	);
}

export function WalkthroughScreen({ id, initial }: { id: string; initial?: WalkthroughResponse | null }) {
	const router = useRouter();
	const { data, setData, missing, error, reload } = useWalkthrough(id, initial);
	const r = data?.walkthrough ?? null;
	const [retrying, setRetrying] = useState(false);
	const [retryError, setRetryError] = useState<string | null>(null);
	const lesson = useLessonStart();
	const claims = useTopicClaims(r);

	const retry = async () => {
		if (retrying) return;
		setRetrying(true);
		setRetryError(null);
		try { setData(await walkthroughActions.retry(id)); } catch (e) { setRetryError(e instanceof Error ? e.message : "Couldn't start it again."); }
		setRetrying(false);
	};

	const practice = () => {
		if (!r) return;
		seedPractice({ topics: r.config.topics.length ? r.config.topics : [{ label: r.title, claimIds: [] }] });
		router.push("/practice/new");
	};
	const discuss = () => {
		if (!r) return;
		const { right, total } = predictionScore(r);
		const score = total > 0 ? ` I got ${right} of ${total} predictions right.` : "";
		void lesson.start(`I just watched a walkthrough, "${r.title}".${score} Help me check that I understand it.`, claims);
	};

	const actions = r?.status === "failed" ? <button type="button" className={button.primary} onClick={() => void retry()} disabled={retrying}>Try again</button> : null;
	const model = shortModel(r?.models?.write);
	const cost = costLabel(data?.cost ?? null);

	return (
		<div className="flex h-dvh flex-col">
			<PageBar section={{ label: "Walkthroughs", href: "/walkthroughs/new" }} title={r?.title ?? (missing ? "Not found" : "")} titleTestId="walkthrough-title" actions={actions} />
			<div className="relative flex min-h-0 flex-1 flex-col">
				{missing && <Centered>That walkthrough is gone. <Link href="/walkthroughs/new" className="text-foreground underline-offset-2 hover:underline">Make a new one</Link></Centered>}
				{!r && !missing && error && <Centered>{error} <button type="button" onClick={() => void reload()} className="text-foreground underline-offset-2 hover:underline">Retry</button></Centered>}
				{r && r.status !== "ready" && <WritingScreen r={r} retryError={retryError} />}
				{r?.status === "ready" && r.walkthrough && (
					<div className="min-h-0 flex-1 overflow-auto">
						<div className="mx-auto w-full max-w-[68rem] px-8 py-6">
							<WalkthroughPlayer
								id={r.id}
								walkthrough={r.walkthrough}
								answers={r.answers}
								voiceLabel={voiceName(r)}
								onAnswer={(chapter, line, choice) => { void walkthroughActions.answer(r.id, chapter, line, choice).then(setData).catch(() => {}); }}
								onChapterEnd={(chapter) => { void walkthroughActions.chapterPlayed(r.id, chapter).catch(() => {}); }}
								end={(replay) => <EndCard r={r} replay={replay} onPractice={practice} onDiscuss={discuss} />}
							/>
							{lesson.failed && <p role="alert" className="mt-3 font-ui text-[13px] text-error">Couldn&apos;t open the lesson. Try again.</p>}
						</div>
					</div>
				)}
			</div>
			<StatsBar turns={[]} facts={[model, cost]} />
			{lesson.dialog}
		</div>
	);
}

function Centered({ children }: { children: React.ReactNode }) {
	return <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 font-ui text-sm text-jlt-mute">{children}</div>;
}
