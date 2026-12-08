import { deleteWalkthrough, getWalkthrough, walkthroughCost } from "@/src/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
	const walkthrough = getWalkthrough((await params).id);
	return walkthrough ? Response.json({ walkthrough, cost: walkthroughCost(walkthrough) }) : Response.json({ error: "Not found." }, { status: 404 });
}

export async function DELETE(_request: Request, { params }: Ctx) {
	return deleteWalkthrough((await params).id) ? new Response(null, { status: 204 }) : Response.json({ error: "Not found." }, { status: 404 });
}
