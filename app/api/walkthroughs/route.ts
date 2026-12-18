import { createWalkthrough, listWalkthroughs } from "@/src/server";
import { parseWalkthroughConfig } from "@/src/core";

export const dynamic = "force-dynamic";

export async function GET() {
	return Response.json({ walkthroughs: listWalkthroughs() });
}

export async function POST(request: Request) {
	let body: unknown;
	try { body = await request.json(); } catch { body = null; }
	const parsed = parseWalkthroughConfig(body);
	if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
	return Response.json({ walkthrough: createWalkthrough(parsed.config) }, { status: 201 });
}
