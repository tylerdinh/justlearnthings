import { addCard, deckView } from "@/src/server";
import { parseCardContent } from "@/src/core";

export const dynamic = "force-dynamic";

/** Adds a card the learner wrote. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const parsed = parseCardContent(await request.json().catch(() => null));
	if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
	const deck = addCard((await params).id, parsed.content);
	return deck ? Response.json(deckView(deck), { status: 201 }) : Response.json({ error: "Not found." }, { status: 404 });
}
