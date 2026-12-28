import { deckView, deleteDeck, getDeck, renameDeck } from "@/src/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
	const deck = getDeck((await params).id);
	return deck ? Response.json(deckView(deck)) : Response.json({ error: "Not found." }, { status: 404 });
}

/** { title } renames. */
export async function PATCH(request: Request, { params }: Ctx) {
	const body = (await request.json().catch(() => null)) as { title?: unknown } | null;
	if (typeof body?.title !== "string") return Response.json({ error: "Send a title." }, { status: 400 });
	const deck = renameDeck((await params).id, body.title);
	return deck ? Response.json(deckView(deck)) : Response.json({ error: "Not found." }, { status: 404 });
}

/** The graph isn't touched. */
export async function DELETE(_request: Request, { params }: Ctx) {
	return deleteDeck((await params).id) ? new Response(null, { status: 204 }) : Response.json({ error: "Not found." }, { status: 404 });
}
