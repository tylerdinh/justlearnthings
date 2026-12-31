"use client";

import { PageNotice } from "@/components/flow/page-layout";
import { useState } from "react";
import Link from "next/link";
import { formatClock, scriptWords, wordTarget } from "@/src/core";
import { Button } from "@/components/ui/button";
import { PageBar } from "@/components/flow/page-bar";
import { StatsBar } from "@/components/stats-bar";
import { useVideo, videoActions, type VideoAct, type VideoResponse } from "./video-api";
import { isLive, reviewLength } from "./video-view-model";
import { ScriptReview } from "./script-review";
import { MakingView } from "./making-view";
import { WatchView } from "./watch-view";
import { costLabel, shortModel } from "@/components/flow/facts";

/** /videos/[id]: review, making or watch, by status. */
export function VideoScreen({ id, initial }: { id: string; initial?: VideoResponse | null }) {
	const { data, setData, missing } = useVideo(id, initial);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const v = data?.video;
	const merge = (next: Partial<VideoResponse> & { video: VideoResponse["video"] }) => setData((prev) => (prev ? { ...prev, ...next } : { cost: null, frames: [], transcript: [], ...next }));
	const act: VideoAct = async (fn) => {
		setBusy(true); setError(null);
		let ok = true;
		try { merge(await fn()); } catch (e) { ok = false; setError(e instanceof Error ? e.message : "That didn't work."); }
		setBusy(false);
		return ok;
	};
	const made = v?.steps.script?.startedAt && v.steps.captions?.endedAt ? Date.parse(v.steps.captions.endedAt) - Date.parse(v.steps.script.startedAt) : null;
	const total = v?.status === "review" && v.script ? reviewLength(scriptWords(v.script), wordTarget(v.settings)) : null;
	return (
		<div className="flex h-dvh flex-col">
			<PageBar section={{ label: "Videos", href: "/videos/new" }} title={v?.title ?? (missing ? "Not found" : "")} titleTestId="video-title" actions={v && <>
				{total && <>
					<span className={`font-mono text-xs tabular-nums ${total.state === "ok" ? "text-jlt-faint" : "text-foreground"}`}>
						{`${total.words.toLocaleString()} words · ~${formatClock(total.seconds * 1000)}`}{total.state === "over" ? " · long" : total.state === "under" ? " · short" : ""}
					</span>
					<Button variant="main" type="button" data-testid="video-render" disabled={busy} onClick={() => void act(() => videoActions.approve(v.id))}>Render</Button>
				</>}
				{isLive(v) && <Button variant="quiet" type="button" onClick={() => void act(() => videoActions.stop(v.id))}>Stop</Button>}
			</>} />
			<div className="relative flex min-h-0 flex-1 flex-col">
				{missing && <PageNotice>That video is gone. <Link href="/videos/new" className="text-foreground underline-offset-2 hover:underline">Make a new one</Link></PageNotice>}
				{v?.status === "review" && v.script && <ScriptReview video={v} act={act} busy={busy} error={error} />}
				{data && v && v.status !== "review" && v.status !== "ready" && <MakingView data={data} error={error} retry={(v.status === "failed" || v.status === "stopped") && <Button type="button" disabled={busy} onClick={() => void act(() => videoActions.retry(v.id))}>Try again</Button>} />}
				{data && v?.status === "ready" && <WatchView data={data} />}
			</div>
			<StatsBar turns={[]} facts={[
				v?.status === "ready" && made !== null && made > 0 && `Made in ${formatClock(made)}`,
				shortModel(v?.models?.coder ?? v?.models?.writer),
				costLabel(data?.cost ?? null),
			]} />
		</div>
	);
}
