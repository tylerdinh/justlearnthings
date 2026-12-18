import { retryWalkthrough, walkthroughCost } from "@/src/server";

export const dynamic = "force-dynamic";

/** Writes a failed walkthrough again. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	const walkthrough = retryWalkthrough((await params).id);
	return walkthrough ? Response.json({ walkthrough, cost: walkthroughCost(walkthrough) }) : Response.json({ error: "Not found." }, { status: 404 });
}
