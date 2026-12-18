import { deleteWalkthrough, getWalkthrough, walkthroughCost } from "@/src/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
	const walkthrough = getWalkthrough((await params).id);
	return walkthrough ? Response.json({ walkthrough, cost: walkthroughCost(walkthrough) }) : Response.json({ error: "Not found." }, { status: 404 });
}

// The mode has no default, as for lessons: preserve-graph keeps what its chapters added to the
// graph; delete-nodes also removes it (knowledge other sources support stays).
export async function DELETE(request: Request, { params }: Ctx) {
	const mode = new URL(request.url).searchParams.get("mode");
	if (mode !== "preserve-graph" && mode !== "delete-nodes") {
		return Response.json({ error: 'mode is required and must be "preserve-graph" or "delete-nodes"', code: "bad_mode" }, { status: 400 });
	}
	return deleteWalkthrough((await params).id, mode) ? new Response(null, { status: 204 }) : Response.json({ error: "Not found." }, { status: 404 });
}
