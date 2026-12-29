import { DeckScreen } from "@/components/flashcards/deck-screen";
import { deckView, getDeck } from "@/src/server";

// Read per request: the deck changes as its cards are written and edited.
export const dynamic = "force-dynamic";

export default async function DeckPage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const deck = getDeck(id);
	return <DeckScreen key={id} id={id} initial={deck ? deckView(deck) : null} />;
}
