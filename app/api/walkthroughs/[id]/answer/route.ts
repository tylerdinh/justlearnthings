import { WalkthroughInputError, answerWalkthroughPause, walkthroughCost } from "@/src/server";

export const dynamic = "force-dynamic";

/** { chapter, line, choice }: the learner's choice at a predict pause (0-based). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const id = (await params).id;
	let body: { chapter?: unknown; line?: unknown; choice?: unknown } = {};
	try { body = await request.json(); } catch { /* empty */ }
	try {
		const walkthrough = answerWalkthroughPause(id, body.chapter, body.line, body.choice);
		return Response.json({ walkthrough, cost: walkthroughCost(walkthrough) });
	} catch (error) {
		if (error instanceof WalkthroughInputError) return Response.json({ error: error.message }, { status: 400 });
		throw error;
	}
}
