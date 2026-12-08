import { isTourId } from "@/src/core";
import { markTourSeen, toursSeen, turnToursOff } from "@/src/server";

export const dynamic = "force-dynamic";

export async function GET() {
	return Response.json(toursSeen());
}

/** { tour } marks one as seen; { off: true } keeps them all from showing by themselves. */
export async function PUT(request: Request) {
	const body = await request.json().catch(() => null) as { tour?: unknown; off?: unknown } | null;
	if (body?.off === true) return Response.json(turnToursOff());
	if (isTourId(body?.tour)) return Response.json(markTourSeen(body.tour));
	return Response.json({ error: "Send { tour } or { off: true }." }, { status: 400 });
}
