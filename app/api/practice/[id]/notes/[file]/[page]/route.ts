import { practiceNotesImage } from "@/src/server";

export const dynamic = "force-dynamic";

/** One page of the set's notes, as an image. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; file: string; page: string }> }) {
	const { id, file, page } = await params;
	const image = await practiceNotesImage(id, file, Number(page));
	if (!image) return Response.json({ error: "Not found." }, { status: 404 });
	return new Response(new Uint8Array(image.bytes), { headers: { "Content-Type": image.mimeType, "Cache-Control": "private, max-age=3600" } });
}
