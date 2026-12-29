import { deckView, extendDeck } from "@/src/server";

export const dynamic = "force-dynamic";

/** Writes cards for the claims the deck's origins gained since. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	const deck = extendDeck((await params).id);
	return deck ? Response.json(deckView(deck)) : Response.json({ error: "Not found." }, { status: 404 });
}
