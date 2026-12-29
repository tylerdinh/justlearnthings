import { FlashcardInputError, createDeck, listDecks } from "@/src/server";
import { parseDeckConfig } from "@/src/core";

export const dynamic = "force-dynamic";

export function GET() {
	return Response.json({ decks: listDecks() });
}

export async function POST(request: Request) {
	const parsed = parseDeckConfig(await request.json().catch(() => null));
	if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
	try {
		return Response.json({ deck: createDeck(parsed.config) }, { status: 201 });
	} catch (error) {
		if (error instanceof FlashcardInputError) return Response.json({ error: error.message }, { status: 409 });
		throw error;
	}
}
