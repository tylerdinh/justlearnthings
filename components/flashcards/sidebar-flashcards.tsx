"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { MenuShell } from "@/components/menu-shell";
import { HostDialog } from "@/components/host-dialog";
import { RenameInput } from "@/components/practice/sidebar-practice";
import { useServerResync } from "@/components/server-events";
import type { DeckSummary } from "@/src/core";
import { FLASHCARDS_CHANGED, deckActions, listDecks } from "./flashcard-api";

export const deckRowMeta = (d: Pick<DeckSummary, "status" | "cards">): string =>
	d.status === "ready" ? `${d.cards}` : d.status;

/** Decks, kept fresh: refetched when one changes here, and polled while any is being written. */
export function useDeckSummaries(enabled: boolean): DeckSummary[] | null {
	const [list, setList] = useState<DeckSummary[] | null>(null);
	const refresh = useCallback(() => { listDecks().then(setList).catch(() => setList((prev) => prev ?? [])); }, []);
	useEffect(() => { if (enabled) refresh(); }, [enabled, refresh]);
	useEffect(() => {
		window.addEventListener(FLASHCARDS_CHANGED, refresh);
		return () => window.removeEventListener(FLASHCARDS_CHANGED, refresh);
	}, [refresh]);
	useServerResync(refresh);
	const writing = list?.some((d) => d.status === "writing") ?? false;
	useEffect(() => {
		if (!writing || !enabled) return;
		const t = window.setInterval(refresh, 3000);
		return () => window.clearInterval(t);
	}, [writing, enabled, refresh]);
	return list;
}

export function DeckRows({ decks }: { decks: DeckSummary[] }) {
	const pathname = usePathname();
	const router = useRouter();
	const [menuFor, setMenuFor] = useState<string | null>(null);
	const [renaming, setRenaming] = useState<string | null>(null);
	const [deleting, setDeleting] = useState<DeckSummary | null>(null);
	const anchor = useRef<HTMLElement | null>(null);

	return (
		<>
			{decks.map((d) => renaming === d.id ? (
				<RenameInput key={d.id} title={d.title} label="Rename deck" onDone={(title) => {
					setRenaming(null);
					if (title && title !== d.title) void deckActions.rename(d.id, title).catch(() => {});
				}} />
			) : (
				<button key={d.id} type="button" data-testid="deck-row" data-deck-id={d.id}
					onClick={() => router.push(`/flashcards/${d.id}`)}
					onContextMenu={(e) => { e.preventDefault(); anchor.current = e.currentTarget; setMenuFor(d.id); }}
					className={`flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm transition-colors duration-100 hover:bg-jlt-hover ${pathname === `/flashcards/${d.id}` ? "bg-jlt-active text-foreground" : "text-jlt-strong"}`}>
					<span className="min-w-0 flex-1 truncate">{d.title}</span>
					<span className="shrink-0 font-mono text-[11px] text-jlt-faint">{deckRowMeta(d)}</span>
				</button>
			))}
			{menuFor && (
				<MenuShell onClose={() => { setMenuFor(null); return "closed"; }} anchorRef={anchor} testid="deck-context-menu" preferredSide="down"
					menuClass="lh-pop flex w-44 flex-col gap-0.5 rounded-lg border bg-card p-1.5 text-sm">
					<button type="button" onClick={() => { setRenaming(menuFor); setMenuFor(null); }}
						className="flex items-center rounded-sm px-2.5 py-1.5 text-left text-foreground transition-colors hover:bg-jlt-hover">Rename</button>
					<button type="button" onClick={() => { setDeleting(decks.find((x) => x.id === menuFor) ?? null); setMenuFor(null); }}
						className="flex items-center rounded-sm px-2.5 py-1.5 text-left text-foreground transition-colors hover:bg-jlt-hover">Delete</button>
				</MenuShell>
			)}
			<HostDialog open={deleting !== null} onClose={() => { setDeleting(null); return "closed"; }} aria-label="Delete deck"
				backdropProps={{ className: "fixed inset-0 z-50 flex items-center justify-center bg-background/80" }}
				frame={<div className="w-[400px] max-w-[90vw] rounded-lg border border-border bg-background p-5" onClick={(e) => e.stopPropagation()} />}>
				<h2 className="mb-1.5 font-ui text-[15px] font-medium text-foreground">{`Delete "${deleting?.title ?? ""}"?`}</h2>
				<p className="mb-5 font-ui text-sm text-jlt-mute">Its cards go with it. Your graph, and any copy in Anki, stay as they are.</p>
				<div className="flex justify-end gap-2">
					<button type="button" onClick={() => setDeleting(null)} className="rounded-sm border border-border px-3 py-1.5 font-ui text-[13px] text-foreground hover:bg-jlt-hover">Cancel</button>
					<button type="button" data-testid="deck-delete-confirm" onClick={() => {
						const target = deleting;
						setDeleting(null);
						if (!target) return;
						void deckActions.remove(target.id).then(() => { if (pathname === `/flashcards/${target.id}`) router.push("/"); });
					}} className="rounded-sm bg-foreground px-3 py-1.5 font-ui text-[13px] font-medium text-background hover:opacity-90">Delete</button>
				</div>
			</HostDialog>
		</>
	);
}
