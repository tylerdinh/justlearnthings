"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { button } from "@/components/flow/styles";
import { HostDialog } from "@/components/host-dialog";
import { MathInline, MathText } from "@/components/practice/math-text";
import type { DeckRecord, Flashcard } from "@/src/core";
import { ClozeText } from "./card-view";
import styles from "./deck-practice.module.css";

function Face({ card, back }: { card: Flashcard; back: boolean }) {
	if (card.kind === "basic") return <MathText text={back ? card.back : card.front} />;
	if (back) return <ClozeText card={card} />;
	return (
		<>
			<MathText text={card.text.replace(card.blank, "______")} />
			{card.hint && <p className="mt-5 font-ui text-sm text-jlt-mute">Hint: <MathInline text={card.hint} /></p>}
		</>
	);
}

// Keep the editor mounted so unfinished edits and the scroll position survive practice.
export function DeckPractice({ deck, onExit }: { deck: DeckRecord; onExit: () => void }) {
	const flip = useRef<HTMLButtonElement>(null);
	const [cards, setCards] = useState(deck.cards);
	const [index, setIndex] = useState(0);
	const [back, setBack] = useState(false);
	const card = cards[index]!;
	const last = index === cards.length - 1;

	function go(to: number) {
		if (to < 0 || to >= cards.length) return;
		setIndex(to);
		setBack(false);
		flip.current?.focus();
	}

	function shuffle() {
		const order = [...cards];
		for (let i = order.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[order[i], order[j]] = [order[j]!, order[i]!];
		}
		setCards(order);
		go(0);
	}

	function onKeyDown(e: KeyboardEvent<HTMLElement>) {
		if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		if (e.key === "ArrowLeft") go(index - 1);
		else if (e.key === "ArrowRight") go(index + 1);
		// A focused button already answers Space itself.
		else if (e.key === " " && !(e.target as HTMLElement).closest("button")) setBack(!back);
		else return;
		e.preventDefault();
	}

	return (
		<HostDialog open aria-label={`Practice ${deck.title}`} initialFocusRef={flip}
			onClose={(reason) => {
				// A stray click outside would lose the place and the shuffled order.
				if (reason === "backdrop") { flip.current?.focus(); return "blocked"; }
				onExit();
				return "closed";
			}}
			backdropProps={{ className: "fixed inset-0 flex items-center justify-center bg-black/60 p-4" }}
			// Focusable, so the keys still work after a click on the window's own background.
			frame={<div tabIndex={-1} onKeyDown={onKeyDown}
				className="max-h-full w-full max-w-3xl overflow-y-auto rounded-xl border border-border bg-background p-5 text-foreground shadow-xl outline-none sm:p-8" />}>
			<div className="mb-6 flex items-center justify-between gap-4 font-ui">
				<h2 className="truncate text-lg font-medium">{deck.title}</h2>
				<button type="button" className={button.quiet} onClick={onExit}>Back to deck</button>
			</div>
			<div className="flex items-center justify-between font-ui text-sm text-jlt-mute">
				<span aria-live="polite">Card {index + 1} of {cards.length} · {back ? "Back" : "Front"}</span>
				<button type="button" className={button.link} disabled={cards.length < 2} onClick={shuffle}>Shuffle</button>
			</div>
			<div className="mt-3 mb-5 h-1 overflow-hidden rounded-full bg-jlt-active">
				<div className="h-full bg-foreground motion-safe:transition-[width]" style={{ width: `${100 * (index + 1) / cards.length}%` }} />
			</div>
			<button ref={flip} type="button" aria-keyshortcuts="Space" onClick={() => setBack(!back)}
				className="flex h-[min(48dvh,26rem)] w-full flex-col rounded-xl border border-border bg-card p-5 text-center shadow-md hover:border-jlt-mute focus-visible:outline-offset-4 sm:p-8">
				<div key={card.id + String(back)} className={`${styles.face} flex min-h-0 flex-1 flex-col overflow-auto text-xl leading-relaxed [overflow-wrap:anywhere] sm:text-2xl`}>
					<div className="my-auto"><Face card={card} back={back} /></div>
				</div>
				<span className="mt-4 font-ui text-xs text-jlt-mute">Click or press Space to flip</span>
			</button>
			<div className="mt-6 flex justify-center gap-4">
				<button type="button" className={button.quiet} disabled={!index} onClick={() => go(index - 1)}>← Previous</button>
				<button type="button" className={button.primary} onClick={() => go(last ? 0 : index + 1)}>{last ? "Restart" : "Next →"}</button>
			</div>
		</HostDialog>
	);
}
