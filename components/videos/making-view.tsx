"use client";

import type { ReactNode } from "react";
import { ProgressScreen, StepList, spanMs, useNow } from "@/components/flow/step-list";
import { DetailLabel } from "@/components/flow/list-detail";
import { isLive, isWritingScript, makingSince, makingSteps, progressFacts, writingSince } from "./video-view-model";
import { fileUrl, type VideoResponse } from "./video-api";

/** Writing the script and making the video: the steps, a clock, and the layout-check frames as they're made. */
export function MakingView({ data, error, retry }: { data: VideoResponse; error: string | null; retry: ReactNode }) {
	const v = data.video;
	const live = isLive(v);
	const now = useNow(live);
	const writing = isWritingScript(v);
	const since = writing ? { at: writingSince(v) ?? undefined, approved: false } : makingSince(v);
	const elapsed = live && since.at ? spanMs({ startedAt: since.at }, now) : null;
	return (
		<ProgressScreen title={writing ? "Writing the script" : "Making the video"} facts={progressFacts(v)} elapsedMs={elapsed} elapsedLabel={since.approved ? "since you approved" : "so far"}>
			<StepList steps={makingSteps(v, now)} testid="making-steps" retry={retry} />
			{error && <p role="alert" className="mt-4 font-ui text-xs text-error">{error}</p>}
			{data.frames.length > 0 && <>
				<DetailLabel>Latest layout-check frames</DetailLabel>
				<div className="grid grid-cols-4 gap-1.5">
					{data.frames.slice(-8).map((f) => (
						// eslint-disable-next-line @next/next/no-img-element -- a local review frame
						<img key={f} src={fileUrl(v.id, f)} alt={f.replace(/^review__|\.png$/g, "")} className="aspect-video w-full rounded-sm border border-border bg-[#0c0c0f] object-cover" />
					))}
				</div>
			</>}
		</ProgressScreen>
	);
}
