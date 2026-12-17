import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { ROOT } from "../../../../config.ts";
import { toolPaths } from "../../own-tools.ts";
import type { Piece } from "../manifest.ts";
import type { RuntimePaths } from "../paths.ts";
import { exe } from "../platform.ts";
import { moveIntoPlace, output } from "./common.ts";

// Our own build of ZONOS3-Mini's C++ engine (scripts/build-voice-engine.sh), which ships with the app.
export type VoiceEnginePin = { archive: string; sha256: string; bytes: number };

export const voiceEngineDir = (p: RuntimePaths) => path.join(p.root, "voice-engine");
export const voiceEngineProgram = (p: RuntimePaths) => path.join(voiceEngineDir(p), exe("voice-engine"));

// With the Python that narrates, which reads .xz on every system.
const UNPACK_PY = "import sys, tarfile; tarfile.open(sys.argv[1]).extractall(sys.argv[2], filter='data')";

export function voiceEnginePiece(pin: VoiceEnginePin): Piece {
	return {
		id: "voice-engine",
		label: "Voice clone engine",
		version: pin.sha256.slice(0, 12),
		bytes: pin.bytes,
		needs: ["whisper-env"],
		async install(ctx) {
			const archive = path.join(/* turbopackIgnore: true */ ROOT, "voice-engine", pin.archive);
			if (createHash("sha256").update(fs.readFileSync(archive)).digest("hex") !== pin.sha256) throw new Error(`checksum mismatch for ${pin.archive}`);
			const out = path.join(ctx.stage, "voice-engine");
			fs.mkdirSync(out, { recursive: true });
			await ctx.run(toolPaths(ctx.paths).zonosPython, ["-I", "-c", UNPACK_PY, archive, out]);
			ctx.progress(pin.bytes);
			moveIntoPlace(out, voiceEngineDir(ctx.paths));
		},
		// Loads everything but a graphics driver.
		async verify(p) {
			return (await output(voiceEngineProgram(p), ["version"], p)) !== null;
		},
	};
}
