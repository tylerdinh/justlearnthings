import { walkthroughFileResponse } from "@/src/server";

export const dynamic = "force-dynamic";

/** Narration clips: audio/ch<N>/l<M>.mp3. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; path: string[] }> }) {
	const { id, path } = await params;
	return walkthroughFileResponse(id, path);
}
