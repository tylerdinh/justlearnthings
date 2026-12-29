"use client";

import { useEffect, useRef, useState } from "react";
import { button } from "@/components/flow/styles";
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
	const dialog = useRef<HTMLDialogElement>(null);
	const flip = useRef<HTMLButtonElement>(null);
	const [cards, setCards] = useState(deck.cards);
	const [index, setIndex] = useState(0);
	const [back, setBack] = useState(false);
	const card = cards[index]!;
	const last = index === cards.length - 1;

	useEffect(() => {
		const el = dialog.current!;
		el.showModal();
		flip.current?.focus();
		return () => el.close();
	}, []);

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

	return (
		<dialog ref={dialog} aria-label={`Practice ${deck.title}`} onCancel={onExit}
			className="m-auto w-full max-w-3xl rounded-xl border border-border bg-background p-5 text-foreground shadow-xl backdrop:bg-black/60 sm:p-8"
			onKeyDown={(e) => {
				if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
				if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
				e.preventDefault();
				go(index + (e.key === "ArrowLeft" ? -1 : 1));
			}}>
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
		</dialog>
	);
}
