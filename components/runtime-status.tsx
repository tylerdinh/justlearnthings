"use client";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNotifyHub } from "@/components/server-events";
import { BrailleSpinner } from "@/components/braille-spinner";
import { Button } from "@/components/ui/button";
import { useSettingsDialog } from "@/components/settings/settings-dialog";
import { platformNeeds, type Feature, type RuntimeStatus } from "@/src/core";

/** The status, refetched when the server says it changed and after a reconnect. */
export function useRuntimeStatus(): RuntimeStatus | null {
	const hub = useNotifyHub();
	const [status, setStatus] = useState<RuntimeStatus | null>(null);
	const seq = useRef(0);
	const load = useCallback(() => {
		const mine = ++seq.current;
		fetch("/api/runtime", { cache: "no-store" })
			.then((r) => (r.ok ? (r.json() as Promise<RuntimeStatus>) : null))
			.then((s) => { if (s && mine === seq.current) setStatus(s); })
			.catch(() => { /* keep the last good status */ });
	}, []);
	useEffect(() => {
		load();
		if (!hub) return;
		const offEvent = hub.subscribe("runtime-changed", load);
		const offResync = hub.onResync(load);
		return () => { offEvent(); offResync(); };
	}, [hub, load]);
	return status;
}

let retrying: Promise<void> | null = null;
/** One retry POST at a time, however many buttons are clicked. */
export function retryRuntimeSetup(): Promise<void> {
	retrying ??= fetch("/api/runtime/retry", { method: "POST" }).then(() => {}, () => { /* the next status shows it */ }).finally(() => { retrying = null; });
	return retrying;
}

const requesting = new Map<Feature, Promise<void>>();
/** One request POST per feature at a time, however many buttons are clicked. */
export function requestRuntimeFeature(feature: Feature): Promise<void> {
	let pending = requesting.get(feature);
	if (!pending) {
		pending = fetch("/api/runtime/request", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ feature }) })
			.then(() => {}, () => { /* the next status shows it */ })
			.finally(() => requesting.delete(feature));
		requesting.set(feature, pending);
	}
	return pending;
}

function useGuarded(send: () => Promise<void>): { pending: boolean; run: () => void } {
	const [pending, setPending] = useState(false);
	const live = useRef(true);
	useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
	const run = useCallback(() => {
		if (pending) return;
		setPending(true);
		void send().finally(() => { if (live.current) setPending(false); });
	}, [pending, send]);
	return { pending, run };
}

export function useRetry(): { pending: boolean; retry: () => void } {
	const { pending, run } = useGuarded(retryRuntimeSetup);
	return { pending, retry: run };
}

export function useRequestFeature(feature: Feature): { pending: boolean; request: () => void } {
	const send = useCallback(() => requestRuntimeFeature(feature), [feature]);
	const { pending, run } = useGuarded(send);
	return { pending, request: run };
}

const gb = (bytes: number) => (bytes / 1e9).toFixed(1);
const FEATURES: Feature[] = ["practice", "videos", "dictation"];

/** Whether anything about setup is shown: nothing until every piece is known, nor where setup never runs. */
export const setupShown = (status: RuntimeStatus | null): status is RuntimeStatus => !!status && status.checked && !status.skipped;

export function RetryButton({ className }: { className?: string }) {
	const { pending, retry } = useRetry();
	return <button type="button" onClick={retry} disabled={pending} className={className ?? "underline underline-offset-2 hover:text-foreground disabled:opacity-50"}>Retry</button>;
}

export function ReasonLine({ reason, className = "" }: { reason: string | null | undefined; className?: string }) {
	return reason ? <span data-testid="setup-reason" className={`block font-ui text-xs text-jlt-mute ${className}`}>{reason}</span> : null;
}

export function SetupFailed({ reason }: { reason: string | null | undefined }) {
	return <><span className="block">Setup failed · <RetryButton /></span><ReasonLine reason={reason} /></>;
}

export function RuntimeSetupView({ status }: { status: RuntimeStatus | null }) {
	if (!setupShown(status)) return null;
	const failed = FEATURES.find((f) => status.stage[f] === "failed");
	if (failed) {
		return <div data-testid="runtime-setup" className="px-3 pb-1 font-ui text-xs text-jlt-mute"><SetupFailed reason={status.failure[failed]} /></div>;
	}
	if (!FEATURES.some((f) => status.stage[f] === "setting-up")) return null;
	return (
		<p data-testid="runtime-setup" className="flex items-center gap-1.5 px-3 pb-1 font-ui text-xs text-jlt-mute">
			<BrailleSpinner label="Setting up" className="text-jlt-mute" />
			{`Setting up · ${gb(status.doneBytes)} of ${gb(status.totalBytes)} GB`}
		</p>
	);
}

export function RuntimeSetupLine() {
	return <RuntimeSetupView status={useRuntimeStatus()} />;
}

export function videosBlocked(status: RuntimeStatus | null): boolean {
	return status?.stage.videos !== "ready";
}

/** Whether practice's Generate must wait: until TeX is ready (no setup to wait for where it never runs). */
export function practiceBlocked(status: RuntimeStatus | null): boolean {
	return !status || (status.stage.practice !== "ready" && status.stage.practice !== "unavailable");
}

/** Why a form that needs these tools can't start yet, to say beside their status. */
export function toolsMessage(status: RuntimeStatus | null, feature: Feature): string {
	if (!setupShown(status)) return "Still checking the tools. Try again in a moment.";
	const stage = status.stage[feature];
	if (stage === "needs-choice") return "Download the tools first.";
	if (stage === "failed") return "Setup has to work first.";
	return stage === "setting-up" ? "Setup has to finish first." : "";
}

const NOTE = "mt-5 font-ui text-ui text-jlt-mute";

/** Progress or failure above a Create button; nothing while unchecked, ready or unavailable. */
function SetupNote({ status, feature }: { status: RuntimeStatus; feature: Feature }) {
	const stage = status.stage[feature];
	if (stage === "failed") return <div role="alert" className={NOTE}><SetupFailed reason={status.failure[feature]} /></div>;
	if (stage === "setting-up" || stage === "needs-choice") return <p role="status" className={NOTE}>{`Setting up… (${status.percent[feature]}%)`}</p>;
	return null;
}

function VideoSetupCard({ testid = "video-setup-card", className = "mt-5", children }: { testid?: string; className?: string; children: React.ReactNode }) {
	const { pending, request } = useRequestFeature("videos");
	const { open } = useSettingsDialog();
	return (
		<Card data-testid={testid} className={cn("font-ui text-ui text-jlt-strong", className)}>
			<p>{children}</p>
			<Button type="button" size="small" variant="quiet" className="mt-2.5 cursor-pointer" disabled={pending} onClick={request}>Download tools</Button>
			<button type="button" onClick={() => open("tools")} className="mt-2.5 block text-jlt-mute underline underline-offset-2 hover:text-foreground">Use my own tools…</button>
		</Card>
	);
}

export function VideoSetupNote({ status }: { status: RuntimeStatus | null }) {
	if (!setupShown(status)) return null;
	if (!status.supports.videos) return <p role="alert" className={NOTE}>{platformNeeds("Videos", "videos")}</p>;
	if (status.stage.videos === "needs-choice") return <VideoSetupCard>Videos need about 1.1 GB of tools<br />(Python, Manim, ffmpeg, the narrator, the speech model).</VideoSetupCard>;
	return <SetupNote status={status} feature="videos" />;
}

/** Walkthrough narration's setup (the video tools): nothing while unchecked, ready, or where it can't run, since the browser's voice reads it there. */
export function WalkthroughSetupNote({ status }: { status: RuntimeStatus | null }) {
	if (!setupShown(status) || !status.supports.videos) return null;
	if (status.stage.videos === "needs-choice") {
		return (
			<VideoSetupCard testid="walkthrough-setup-card" className="">
				Narration in a natural voice needs the video tools, about 1.1 GB (Python, ffmpeg, the narrator, the speech model). Until they&apos;re in, your browser&apos;s voice reads it.
			</VideoSetupCard>
		);
	}
	return <SetupNote status={status} feature="videos" />;
}

export function PracticeSetupNote({ status }: { status: RuntimeStatus | null }) {
	return setupShown(status) ? <SetupNote status={status} feature="practice" /> : null;
}

/** Dictation's setup, as the button and Settings show it: nothing while unchecked, unavailable or ready. */
export function dictationSetup(status: RuntimeStatus | null):
	| { kind: "needs-choice" }
	| { kind: "progress"; percent: number }
	| { kind: "failed"; reason: string | null }
	| null {
	if (!setupShown(status)) return null;
	switch (status.stage.dictation) {
		case "needs-choice": return { kind: "needs-choice" };
		case "setting-up": return { kind: "progress", percent: status.percent.dictation };
		case "failed": return { kind: "failed", reason: status.failure.dictation };
		default: return null;
	}
}
