"use client";

import { pageColumn, pageTop } from "@/components/flow/page-layout";
import { useEffect, useState, type ReactNode } from "react";
import { CheckIcon } from "lucide-react";
import { formatClock } from "@/src/core";

export type StepState = "done" | "now" | "todo" | "failed";

export type FlowStep = {
	key: string;
	label: string;
	state: StepState;
	/** One short line under the label: what it's doing now, what it made, or why it failed. */
	note?: string;
	/** How long it took (done) or has taken so far (now); null when unknown. */
	ms?: number | null;
};

/** Date.now(), ticking every second while `running`. */
export function useNow(running: boolean): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!running) return;
		setNow(Date.now());
		const t = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(t);
	}, [running]);
	return now;
}

/** A step's duration from its start and end (ISO), counting up to `now` while it runs. */
export function spanMs(time: { startedAt: string; endedAt?: string } | undefined, now: number): number | null {
	if (!time) return null;
	const start = Date.parse(time.startedAt);
	const end = time.endedAt ? Date.parse(time.endedAt) : now;
	return Number.isFinite(start) && Number.isFinite(end) && end >= start ? end - start : null;
}

function Marker({ state, n }: { state: StepState; n: number }) {
	if (state === "done") return <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full bg-jlt-active text-jlt-strong"><CheckIcon className="size-3" strokeWidth={2.5} /></span>;
	if (state === "now") return <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full bg-foreground font-mono text-[10.5px] text-background">{n}</span>;
	if (state === "failed") return <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full border border-error font-mono text-[10.5px] text-error">{n}</span>;
	return <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full border border-jlt-track font-mono text-[10.5px] text-jlt-faint">{n}</span>;
}

/** Every long wait: numbered steps, each with its note and time. `retry` sits under the step that failed, or under the list when none did. */
export function StepList({ steps, testid, retry }: { steps: FlowStep[]; testid?: string; retry?: ReactNode }) {
	const failed = steps.findLastIndex((s) => s.state === "failed");
	return (
		<>
		<ol data-testid={testid} className="border-t border-border">
			{steps.map((s, i) => (
				<li key={s.key} data-state={s.state} className="flex gap-3 border-b border-border py-3">
					<Marker state={s.state} n={i + 1} />
					<div className="min-w-0 flex-1">
						<div className={`font-ui text-sm ${s.state === "todo" ? "text-jlt-faint" : "font-medium text-foreground"}`}>{s.label}</div>
						{s.note && s.state !== "todo" && <div className={`mt-0.5 font-ui text-[13px] ${s.state === "failed" ? "text-error" : "text-jlt-mute"}`}>{s.note}</div>}
						{retry && i === failed && <div className="mt-3 mb-1">{retry}</div>}
					</div>
					<span className="shrink-0 pt-0.5 font-mono text-xs text-jlt-mute tabular-nums">{s.state !== "todo" && s.ms != null ? formatClock(s.ms) : ""}</span>
				</li>
			))}
		</ol>
		{retry && failed < 0 && <div className="mt-4">{retry}</div>}
		</>
	);
}

/** A progress screen: its heading, one line of facts ending in the elapsed clock, then the steps and anything below them. */
export function ProgressScreen({ title, facts, elapsedMs, elapsedLabel = "so far", children }: {
	title: string;
	/** Short facts before the clock. */
	facts: (string | null | false | undefined)[];
	elapsedMs: number | null;
	/** What the clock counts: "so far", "since you approved". */
	elapsedLabel?: string;
	children: ReactNode;
}) {
	const shown = facts.filter((f): f is string => !!f);
	return (
		<div className="min-h-0 flex-1 overflow-auto">
			<div className={`${pageColumn} ${pageTop} pb-16`}>
				<h1 className="font-ui text-title font-medium tracking-[-0.5px] text-foreground">{title}</h1>
				<p className="mt-1.5 mb-6 font-ui text-ui text-jlt-mute">
					{shown.join(", ")}
					{elapsedMs !== null && <>{shown.length ? ", " : ""}<span data-testid="step-elapsed" className="text-foreground tabular-nums">{formatClock(elapsedMs)}</span>{` ${elapsedLabel}`}</>}
				</p>
				{children}
			</div>
		</div>
	);
}
