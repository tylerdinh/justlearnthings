import { practiceNotes } from "@/src/server";

export const dynamic = "force-dynamic";

/** What was read on each page of the set's notes. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	const files = practiceNotes((await params).id);
	return files ? Response.json({ files }) : Response.json({ error: "Not found." }, { status: 404 });
}
