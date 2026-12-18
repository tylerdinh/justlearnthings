"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatDeleteMode, PracticeFile, WalkthroughConfig, WalkthroughRecord, WalkthroughSummary } from "@/src/core";

export const WALKTHROUGHS_CHANGED = "jlt:walkthroughs-changed";
export const notifyWalkthroughsChanged = () => window.dispatchEvent(new Event(WALKTHROUGHS_CHANGED));

export type WalkthroughResponse = { walkthrough: WalkthroughRecord; cost: number | null };

async function json<T>(res: Response): Promise<T> {
	const body = (await res.json().catch(() => ({}))) as T & { error?: string };
	if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status}).`);
	return body;
}

const post = (url: string, body?: unknown) => fetch(url, {
	method: "POST", headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
});

export async function listWalkthroughs(): Promise<WalkthroughSummary[]> {
	return (await json<{ walkthroughs: WalkthroughSummary[] }>(await fetch("/api/walkthroughs", { cache: "no-store" }))).walkthroughs;
}

export async function createWalkthrough(config: WalkthroughConfig): Promise<WalkthroughRecord> {
	const { walkthrough } = await json<{ walkthrough: WalkthroughRecord }>(await post("/api/walkthroughs", config));
	notifyWalkthroughsChanged();
	return walkthrough;
}

export async function uploadWalkthroughNotes(file: File): Promise<PracticeFile> {
	const form = new FormData();
	form.append("file", file, file.name);
	return (await json<{ file: PracticeFile }>(await fetch("/api/walkthroughs/uploads", { method: "POST", body: form }))).file;
}

export const walkthroughActions = {
	retry: async (id: string) => json<WalkthroughResponse>(await post(`/api/walkthroughs/${id}/retry`)),
	answer: async (id: string, chapter: number, line: number, choice: number) => {
		const out = await json<WalkthroughResponse>(await post(`/api/walkthroughs/${id}/answer`, { chapter, line, choice }));
		notifyWalkthroughsChanged();
		return out;
	},
	/** Adds the chapter to the knowledge graph in the background. */
	chapterPlayed: async (id: string, chapter: number) => {
		const res = await post(`/api/walkthroughs/${id}/chapter-played`, { chapter });
		if (!res.ok) await json(res);
	},
	/** delete-nodes also removes what its chapters added to the graph. */
	remove: async (id: string, mode: ChatDeleteMode) => {
		const res = await fetch(`/api/walkthroughs/${id}?mode=${mode}`, { method: "DELETE" });
		if (!res.ok && res.status !== 404) throw new Error("Couldn't delete it.");
		notifyWalkthroughsChanged();
	},
};

/** One walkthrough, polled while it's being written. */
export function useWalkthrough(id: string, initial?: WalkthroughResponse | null) {
	const [data, setData] = useState<WalkthroughResponse | null>(initial ?? null);
	const [missing, setMissing] = useState(initial === null);
	const [error, setError] = useState<string | null>(null);
	const seq = useRef(0);
	const load = useCallback(async () => {
		const mine = ++seq.current;
		try {
			const res = await fetch(`/api/walkthroughs/${id}`, { cache: "no-store" });
			if (mine !== seq.current) return;
			if (res.status === 404) { setMissing(true); return; }
			const body = await json<WalkthroughResponse>(res);
			setData((prev) => {
				if (prev && prev.walkthrough.status !== body.walkthrough.status) notifyWalkthroughsChanged();
				return body;
			});
			setError(null);
		} catch (e) {
			if (mine === seq.current) setError(e instanceof Error ? e.message : "Couldn't load it.");
		}
	}, [id]);
	useEffect(() => { void load(); }, [load]);
	const writing = data?.walkthrough.status === "writing";
	useEffect(() => {
		if (!writing) return;
		const t = window.setInterval(() => void load(), 1500);
		return () => window.clearInterval(t);
	}, [writing, load]);
	return { data, setData, missing, error, reload: load };
}
