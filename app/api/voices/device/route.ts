import { usesVoiceEngine, voiceDevice, voiceTools } from "@/src/server";

export const dynamic = "force-dynamic";

/** What cloned voices run on, off the Mac (VoiceDevice). A new graphics card is checked first. */
export async function GET(request: Request) {
	if (!usesVoiceEngine() || voiceTools() !== "ready") return Response.json({ error: "Not found." }, { status: 404 });
	const { name, slower } = await voiceDevice(request.signal);
	return Response.json({ name, slower });
}
