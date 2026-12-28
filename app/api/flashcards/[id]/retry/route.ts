import { deckView, retryDeck } from "@/src/server";

export const dynamic = "force-dynamic";

/** Continues a failed run. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	const deck = retryDeck((await params).id);
	return deck ? Response.json(deckView(deck)) : Response.json({ error: "Not found." }, { status: 404 });
}
