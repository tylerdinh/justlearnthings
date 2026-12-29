import { FlashcardInputError, exportDeck } from "@/src/server";

export const dynamic = "force-dynamic";

/** The deck as an Anki package. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	try {
		const file = await exportDeck((await params).id);
		if (!file) return Response.json({ error: "Not found." }, { status: 404 });
		return new Response(new Uint8Array(file.bytes), { headers: {
			"content-type": "application/octet-stream",
			"content-disposition": `attachment; filename="flashcards.apkg"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}.apkg`,
			"cache-control": "no-store",
		} });
	} catch (error) {
		if (error instanceof FlashcardInputError) return Response.json({ error: error.message }, { status: 409 });
		throw error;
	}
}
