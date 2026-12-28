import { deckView, deleteCard, editCard } from "@/src/server";
import { parseCardContent } from "@/src/core";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string; cardId: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
	const parsed = parseCardContent(await request.json().catch(() => null));
	if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
	const { id, cardId } = await params;
	const deck = editCard(id, cardId, parsed.content);
	return deck ? Response.json(deckView(deck)) : Response.json({ error: "Not found." }, { status: 404 });
}

export async function DELETE(_request: Request, { params }: Ctx) {
	const { id, cardId } = await params;
	const deck = deleteCard(id, cardId);
	return deck ? Response.json(deckView(deck)) : Response.json({ error: "Not found." }, { status: 404 });
}
