"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { MenuShell } from "@/components/menu-shell";
import { HostDialog } from "@/components/host-dialog";
import { TRACES_COPY } from "@/components/delete-session-dialog";
import { useServerResync } from "@/components/server-events";
import type { WalkthroughSummary } from "@/src/core";
import { WALKTHROUGHS_CHANGED, listWalkthroughs, walkthroughActions } from "./walkthrough-api";

export function walkthroughRowMeta(w: Pick<WalkthroughSummary, "status" | "right" | "pauses">): string {
	if (w.status === "writing") return "writing";
	if (w.status === "failed") return "failed";
	if (w.right !== null && w.pauses > 0) return `${w.right}/${w.pauses}`;
	return "to watch";
}

/** Walkthroughs, kept fresh: refetched when one changes here, and polled while any is being written. */
export function useWalkthroughSummaries(enabled: boolean): WalkthroughSummary[] | null {
	const [list, setList] = useState<WalkthroughSummary[] | null>(null);
	const refresh = useCallback(() => { listWalkthroughs().then(setList).catch(() => setList((prev) => prev ?? [])); }, []);
	useEffect(() => { if (enabled) refresh(); }, [enabled, refresh]);
	useEffect(() => {
		window.addEventListener(WALKTHROUGHS_CHANGED, refresh);
		return () => window.removeEventListener(WALKTHROUGHS_CHANGED, refresh);
	}, [refresh]);
	useServerResync(refresh);
	const writing = list?.some((w) => w.status === "writing") ?? false;
	useEffect(() => {
		if (!writing || !enabled) return;
		const t = window.setInterval(refresh, 3000);
		return () => window.clearInterval(t);
	}, [writing, enabled, refresh]);
	return list;
}

export function WalkthroughRows({ walkthroughs }: { walkthroughs: WalkthroughSummary[] }) {
	const pathname = usePathname();
	const router = useRouter();
	const [menuFor, setMenuFor] = useState<string | null>(null);
	const [deleting, setDeleting] = useState<WalkthroughSummary | null>(null);
	const [traces, setTraces] = useState(false);
	useEffect(() => { if (deleting === null) setTraces(false); }, [deleting]);
	const anchor = useRef<HTMLElement | null>(null);

	return (
		<>
			{walkthroughs.map((w) => (
				<button key={w.id} type="button" data-testid="walkthrough-row" data-walkthrough-id={w.id}
					onClick={() => router.push(`/walkthroughs/${w.id}`)}
					onContextMenu={(e) => { e.preventDefault(); anchor.current = e.currentTarget; setMenuFor(w.id); }}
					className={`flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm transition-colors duration-100 hover:bg-jlt-hover ${pathname === `/walkthroughs/${w.id}` ? "bg-jlt-active text-foreground" : "text-jlt-strong"}`}>
					<span className="min-w-0 flex-1 truncate">{w.title}</span>
					<span className="shrink-0 font-mono text-[11px] text-jlt-faint">{walkthroughRowMeta(w)}</span>
				</button>
			))}
			{menuFor && (
				<MenuShell onClose={() => { setMenuFor(null); return "closed"; }} anchorRef={anchor} testid="walkthrough-context-menu" preferredSide="down"
					menuClass="lh-pop flex w-44 flex-col gap-0.5 rounded-lg border bg-card p-1.5 text-sm">
					<button type="button" onClick={() => { setDeleting(walkthroughs.find((x) => x.id === menuFor) ?? null); setMenuFor(null); }}
						className="flex items-center rounded-sm px-2.5 py-1.5 text-left text-foreground transition-colors hover:bg-jlt-hover">Delete</button>
				</MenuShell>
			)}
			<HostDialog open={deleting !== null} onClose={() => { setDeleting(null); return "closed"; }} aria-label="Delete walkthrough"
				backdropProps={{ className: "fixed inset-0 z-50 flex items-center justify-center bg-background/80" }}
				frame={<div className="w-[400px] max-w-[90vw] rounded-lg border border-border bg-background p-5" onClick={(e) => e.stopPropagation()} />}>
				<h2 className="mb-1.5 font-ui text-[15px] font-medium text-foreground">{`Delete "${deleting?.title ?? ""}"?`}</h2>
				<p className="mb-4 font-ui text-sm text-jlt-mute">Its chapters, narration, your notes and your answers go with it.</p>
				<label data-testid={TRACES_COPY.testid} className="mb-5 flex cursor-pointer items-start gap-2.5 rounded-lg border border-border/60 px-4 py-3">
					<input type="checkbox" data-testid={TRACES_COPY.checkbox} checked={traces} onChange={(e) => setTraces(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-primary" />
					<span className="min-w-0 font-ui text-sm text-foreground">{TRACES_COPY.title}</span>
				</label>
				<div className="flex justify-end gap-2">
					<button type="button" onClick={() => setDeleting(null)} className="rounded-sm border border-border px-3 py-1.5 font-ui text-[13px] text-foreground hover:bg-jlt-hover">Cancel</button>
					<button type="button" data-testid="walkthrough-delete-confirm" onClick={() => {
						const target = deleting;
						setDeleting(null);
						if (!target) return;
						const mode = traces ? "delete-nodes" : "preserve-graph";
						void walkthroughActions.remove(target.id, mode).then(() => {
							if (mode === "delete-nodes") window.dispatchEvent(new CustomEvent("lh:graph-revision", { detail: {} }));
							if (pathname === `/walkthroughs/${target.id}`) router.push("/");
						});
					}} className="rounded-sm bg-foreground px-3 py-1.5 font-ui text-[13px] font-medium text-background hover:opacity-90">Delete</button>
				</div>
			</HostDialog>
		</>
	);
}
