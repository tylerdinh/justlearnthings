"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CardContent, DeckConfig, DeckRecord, DeckSummary } from "@/src/core";

export const FLASHCARDS_CHANGED = "jlt:flashcards-changed";
export const notifyFlashcardsChanged = () => window.dispatchEvent(new Event(FLASHCARDS_CHANGED));

/** `fresh` counts the claims the deck's sources gained since its cards were written. */
export type DeckResponse = { deck: DeckRecord; fresh: number; cost: number | null };

async function json<T>(res: Response): Promise<T> {
	const body = (await res.json().catch(() => ({}))) as T & { error?: string };
	if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status}).`);
	return body;
}

const send = (method: string, url: string, body?: unknown) => fetch(url, {
	method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
});

export async function listDecks(): Promise<DeckSummary[]> {
	return (await json<{ decks: DeckSummary[] }>(await fetch("/api/flashcards", { cache: "no-store" }))).decks;
}

export async function createDeck(config: DeckConfig): Promise<DeckRecord> {
	const { deck } = await json<{ deck: DeckRecord }>(await send("POST", "/api/flashcards", config));
	notifyFlashcardsChanged();
	return deck;
}

async function change(res: Promise<Response>): Promise<DeckResponse> {
	const out = await json<DeckResponse>(await res);
	notifyFlashcardsChanged();
	return out;
}

export const exportUrl = (id: string) => `/api/flashcards/${id}/export`;

export const deckActions = {
	rename: (id: string, title: string) => change(send("PATCH", `/api/flashcards/${id}`, { title })),
	retry: (id: string) => change(send("POST", `/api/flashcards/${id}/retry`)),
	extend: (id: string) => change(send("POST", `/api/flashcards/${id}/extend`)),
	addCard: (id: string, content: CardContent) => change(send("POST", `/api/flashcards/${id}/cards`, content)),
	editCard: (id: string, card: string, content: CardContent) => change(send("PATCH", `/api/flashcards/${id}/cards/${card}`, content)),
	deleteCard: (id: string, card: string) => change(send("DELETE", `/api/flashcards/${id}/cards/${card}`)),
	remove: async (id: string) => {
		const res = await fetch(`/api/flashcards/${id}`, { method: "DELETE" });
		if (!res.ok && res.status !== 404) throw new Error("Couldn't delete it.");
		notifyFlashcardsChanged();
	},
};

/** One deck: polled while its cards are being written, and reloaded when it's renamed or the graph changes. */
export function useDeck(id: string, initial?: DeckResponse | null) {
	const [data, setData] = useState<DeckResponse | null>(initial ?? null);
	const [missing, setMissing] = useState(initial === null);
	const [error, setError] = useState<string | null>(null);
	const seq = useRef(0);
	const status = useRef(initial?.deck.status);
	const load = useCallback(async () => {
		const mine = ++seq.current;
		try {
			const res = await fetch(`/api/flashcards/${id}`, { cache: "no-store" });
			if (mine !== seq.current) return;
			if (res.status === 404) { setMissing(true); return; }
			const body = await json<DeckResponse>(res);
			if (mine !== seq.current) return;
			setData(body);
			setError(null);
			const before = status.current;
			status.current = body.deck.status;
			if (before && before !== body.deck.status) notifyFlashcardsChanged();
		} catch (e) {
			if (mine === seq.current) setError(e instanceof Error ? e.message : "Couldn't load it.");
		}
	}, [id]);
	/** A change's answer is newer than any load still on its way. */
	const accept = useCallback((next: DeckResponse) => { seq.current++; status.current = next.deck.status; setData(next); }, []);
	useEffect(() => {
		void load();
		const reload = () => void load();
		window.addEventListener(FLASHCARDS_CHANGED, reload);
		window.addEventListener("lh:graph-revision", reload);
		return () => {
			window.removeEventListener(FLASHCARDS_CHANGED, reload);
			window.removeEventListener("lh:graph-revision", reload);
		};
	}, [load]);
	const writing = data?.deck.status === "writing";
	useEffect(() => {
		if (!writing) return;
		const t = window.setInterval(() => void load(), 1500);
		return () => window.clearInterval(t);
	}, [writing, load]);
	return { data, accept, missing, error, reload: load };
}
