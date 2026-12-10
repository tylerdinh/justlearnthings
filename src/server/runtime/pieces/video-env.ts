import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Piece } from "../manifest.ts";
import { forPlatform, runtimePlatform, type RuntimePlatform } from "../platform.ts";
import { buildEnv, managedPython, moveIntoPlace, output, PYTHON_DIR, shortDigest, useOwnMsvcRuntime } from "./common.ts";

export type VideoEnvPin = { python: string; bytes: Record<RuntimePlatform, number> };

const LOCK = path.join(PYTHON_DIR, forPlatform({
	"mac-arm64": "video-requirements.lock",
	"linux-x64": "video-requirements-linux-x64.lock",
	"win-x64": "video-requirements-win-x64.lock",
}));
const ANIM_LOCK = path.join(PYTHON_DIR, forPlatform({
	"mac-arm64": "anim-requirements.lock",
	"linux-x64": "anim-requirements-linux-x64.lock",
	"win-x64": "anim-requirements-win-x64.lock",
}));
const WHEELS = path.join(PYTHON_DIR, "wheels");

// torch's wheels need macOS 14; say so instead of a resolver error. `release` is Darwin's version.
export function assertMacos14(release = os.release()): void {
	if (!(Number.parseInt(release, 10) >= 23)) throw new Error("Videos need macOS 14 or later.");
}

export function videoEnvPiece(pin: VideoEnvPin): Piece {
	const bytes = forPlatform(pin.bytes);
	return {
		id: "video-env",
		label: "Video tools",
		// A new lock (or new wheels, whose hashes it holds) is a new env.
		version: `${pin.python}+${shortDigest(fs.readFileSync(LOCK))}`,
		bytes,
		needs: ["python"],
		async install(ctx) {
			if (runtimePlatform() === "mac-arm64") assertMacos14();
			const target = path.join(ctx.stage, "video");
			await buildEnv(ctx, { python: managedPython(ctx.paths, pin.python), lock: LOCK, target, findLinks: WHEELS });
			if (runtimePlatform() === "win-x64") useOwnMsvcRuntime(target);
			ctx.progress(bytes);
			moveIntoPlace(target, ctx.paths.videoEnv);
		},
		async verify(p) {
			// The first import reads most of the env, which takes minutes on a slow computer that scans every file for viruses.
			return (await output(p.videoPython, ["-I", "-c", "import kokoro, pydub, soundfile, scipy, fitz, pptx, spacy"], p, 600_000)) !== null;
		},
	};
}

/** ManimGX, in a Python of its own: it needs 3.13 or later, which Kokoro doesn't run on. */
export function animEnvPiece(pin: VideoEnvPin): Piece {
	const bytes = forPlatform(pin.bytes);
	return {
		id: "anim-env",
		label: "Animation tools",
		version: `${pin.python}+${shortDigest(fs.readFileSync(ANIM_LOCK))}`,
		bytes,
		needs: ["python"],
		async install(ctx) {
			const target = path.join(ctx.stage, "anim");
			await buildEnv(ctx, { python: managedPython(ctx.paths, pin.python), lock: ANIM_LOCK, target });
			if (runtimePlatform() === "win-x64") useOwnMsvcRuntime(target);
			ctx.progress(bytes);
			moveIntoPlace(target, ctx.paths.animEnv);
		},
		async verify(p) {
			return (await output(p.animPython, ["-I", "-c", "import manimgx"], p, 600_000)) !== null;
		},
	};
}
