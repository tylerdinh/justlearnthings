import { WalkthroughInputError, walkthroughChapterAudio } from "@/src/server";

export const dynamic = "force-dynamic";

/** A chapter's narration clips and cue times, made on first request (the next chapter starts behind it). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; chapter: string }> }) {
	const { id, chapter } = await params;
	if (!/^\d+$/.test(chapter)) return Response.json({ error: "Not found." }, { status: 404 });
	try {
		return Response.json(await walkthroughChapterAudio(id, Number(chapter)));
	} catch (error) {
		if (error instanceof WalkthroughInputError) return Response.json({ error: error.message }, { status: 404 });
		throw error;
	}
}
