"use client";

import { Card } from "@/components/ui/card";
import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StatsBar } from "@/components/stats-bar";
import { PageBar } from "@/components/flow/page-bar";
import { ProgressScreen, StepList, spanMs, useNow } from "@/components/flow/step-list";
import { costLabel, shortModel } from "@/components/flow/facts";
import { useGraphSnapshot } from "@/components/graph/use-graph-snapshot";
import { CARD_TYPES_LABEL, type CardContent, type DeckRecord } from "@/src/core";
import { CardForm, CardItem, type ClaimRef } from "./card-view";
import { DeckPractice } from "./deck-practice";
import { deckActions, exportUrl, useDeck, type DeckResponse } from "./flashcard-api";

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The deck before it has any cards: being written, or failed. */
function WritingScreen({ deck, error }: { deck: DeckRecord; error: string | null }) {
	const writing = deck.status === "writing";
	const now = useNow(writing);
	const ms = spanMs({ startedAt: deck.startedAt, ...(writing ? {} : { endedAt: deck.updatedAt }) }, now);
	return (
		<ProgressScreen title={writing ? "Writing the cards" : "The cards weren't written"} facts={[plural(deck.pending.length, "claim"), deck.config.types !== "both" && CARD_TYPES_LABEL[deck.config.types]]} elapsedMs={ms}>
			<StepList testid="deck-progress" steps={[{ key: "write", label: "Write the cards", state: writing ? "now" : "failed", note: writing ? undefined : deck.error?.message ?? "Something went wrong.", ms }]} />
			{error && <p role="alert" className="mt-4 font-ui text-[13px] text-error">{error}</p>}
		</ProgressScreen>
	);
}

/** A line above the cards with something to do about the deck. */
function Notice({ testid, children, action }: { testid: string; children: ReactNode; action?: ReactNode }) {
	return (
		<Card data-testid={testid} className="mb-5 flex items-center gap-4 py-2.5 font-ui text-ui text-jlt-strong">
			<span className="min-w-0 flex-1">{children}</span>
			{action}
		</Card>
	);
}

export function DeckScreen({ id, initial }: { id: string; initial?: DeckResponse | null }) {
	const { data, accept, missing, error, reload } = useDeck(id, initial);
	const { snapshot } = useGraphSnapshot();
	const names = useMemo(() => new Map(snapshot?.propositions.map((p) => [p.id, p.name])), [snapshot]);
	const [practice, setPractice] = useState<DeckRecord | null>(null);
	const [adding, setAdding] = useState(false);
	const [starting, setStarting] = useState(false);
	const [startError, setStartError] = useState<string | null>(null);
	const deck = data?.deck ?? null;
	const fresh = data?.fresh ?? 0;

	const start = async (run: (id: string) => Promise<DeckResponse>) => {
		if (starting) return;
		setStarting(true);
		setStartError(null);
		try { accept(await run(id)); } catch (e) { setStartError(e instanceof Error ? e.message : "Couldn't start it."); }
		setStarting(false);
	};
	const add = async (content: CardContent) => { accept(await deckActions.addCard(id, content)); setAdding(false); };
	const claimsOf = (ids: string[]): ClaimRef[] => ids.flatMap((c) => { const name = names.get(c); return name === undefined ? [] : [{ id: c, name }]; });

	const retry = <Button variant="main" type="button" onClick={() => void start(deckActions.retry)} disabled={starting}>Try again</Button>;
	const waiting = deck !== null && deck.cards.length === 0 && deck.status !== "ready";
	const actions = waiting && deck.status === "failed" ? retry
		: deck && deck.cards.length > 0 ? (
			<>
				<Button asChild variant="quiet"><a href={exportUrl(id)} download data-testid="deck-export">Export to Anki</a></Button>
				<Button variant="main" type="button" onClick={() => setPractice(deck)}>Practice this deck</Button>
			</>
		) : null;

	return (
		<div className="flex h-dvh flex-col">
			{practice && !missing && <DeckPractice deck={practice} onExit={() => setPractice(null)} />}
			<PageBar section={{ label: "Flashcards", href: "/flashcards/new" }} title={missing ? "Not found" : waiting ? deck.title : undefined} titleTestId="deck-title" actions={actions} />
			<div className="relative flex min-h-0 flex-1 flex-col">
				{missing && <Centered>That deck is gone. <Link href="/flashcards/new" className="text-foreground underline-offset-2 hover:underline">Make a new one</Link></Centered>}
				{!deck && !missing && error && <Centered>{error} <button type="button" onClick={() => void reload()} className="text-foreground underline-offset-2 hover:underline">Retry</button></Centered>}
				{waiting && !missing && <WritingScreen deck={deck} error={startError} />}
				{deck && !waiting && !missing && (
					<div className="min-h-0 flex-1 overflow-auto">
						<div className="mx-auto w-full max-w-[44rem] px-8 pt-8 pb-16">
							<h1 data-testid="deck-title" className="mb-1.5 font-ui text-title font-medium tracking-[-0.5px] text-foreground">{deck.title}</h1>
							<p data-testid="deck-count" className="mb-6 font-ui text-meta text-jlt-mute">{plural(deck.cards.length, "card")}</p>
							{deck.status === "writing" && <Notice testid="deck-writing">{`Writing cards, ${plural(deck.pending.length, "claim")} to go`}</Notice>}
							{deck.status === "failed" && <Notice testid="deck-failed" action={retry}><span className="text-error">{deck.error?.message ?? "Something went wrong."}</span>{` ${plural(deck.pending.length, "claim")} still to write for.`}</Notice>}
							{deck.status === "ready" && fresh > 0 && (
								<Notice testid="deck-fresh" action={<Button variant="quiet" type="button" onClick={() => void start(deckActions.extend)} disabled={starting}>Write cards</Button>}>
									{`${plural(fresh, "new claim")} in your graph since these cards were written`}
								</Notice>
							)}
							{startError && <p role="alert" className="mb-5 font-ui text-[13px] text-error">{startError}</p>}
							<ul className="flex flex-col gap-3">
								{deck.cards.map((card) => (
									<CardItem key={card.id} card={card} claims={claimsOf(card.claims)}
										onSave={async (content) => accept(await deckActions.editCard(id, card.id, content))}
										onDelete={async () => accept(await deckActions.deleteCard(id, card.id))} />
								))}
							</ul>
							<div className="mt-3">
								{adding
									? <CardForm kind={deck.config.types === "cloze" ? "cloze" : "basic"} onSave={add} onCancel={() => setAdding(false)} />
									: <Button variant="quiet" type="button" data-testid="deck-add-card" onClick={() => setAdding(true)}>Add card</Button>}
							</div>
						</div>
					</div>
				)}
			</div>
			<StatsBar turns={[]} facts={[shortModel(deck?.model), costLabel(data?.cost ?? null)]} />
		</div>
	);
}

function Centered({ children }: { children: ReactNode }) {
	return <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 font-ui text-sm text-jlt-mute">{children}</div>;
}
