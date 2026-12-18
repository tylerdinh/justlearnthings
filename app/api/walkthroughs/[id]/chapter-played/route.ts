import { WalkthroughInputError, walkthroughChapterPlayed } from "@/src/server";

export const dynamic = "force-dynamic";

/** { chapter } (0-based): the learner played that chapter through to its end, so it's added to the
 *  knowledge graph in the background. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const id = (await params).id;
	let body: { chapter?: unknown } = {};
	try { body = await request.json(); } catch { /* empty */ }
	try {
		walkthroughChapterPlayed(id, body.chapter);
		return new Response(null, { status: 202 });
	} catch (error) {
		if (error instanceof WalkthroughInputError) return Response.json({ error: error.message }, { status: 400 });
		throw error;
	}
}
