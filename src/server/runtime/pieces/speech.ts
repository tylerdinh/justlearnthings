import * as fs from "node:fs";
import * as path from "node:path";
import type { Piece } from "../manifest.ts";
import { runtimePlatform } from "../platform.ts";
import { buildEnv, type Download, managedPython, moveIntoPlace, output, PYTHON_DIR, shortDigest, useOwnMsvcRuntime } from "./common.ts";

export type SpeechPin = { python: string; lock: string; envBytes: number; model: Download & { file: string; revision: string } };

export function speechEnvPiece(pin: SpeechPin): Piece {
	const lock = path.join(PYTHON_DIR, pin.lock);
	return {
		id: "speech-env",
		label: "Speech Python",
		version: `${pin.python}+${shortDigest(fs.readFileSync(lock))}`,
		bytes: pin.envBytes,
		needs: ["python"],
		async install(ctx) {
			const env = path.join(ctx.stage, "speech");
			await buildEnv(ctx, { python: managedPython(ctx.paths, pin.python), lock, target: env });
			if (runtimePlatform() === "win-x64") useOwnMsvcRuntime(env);
			ctx.progress(pin.envBytes);
			moveIntoPlace(env, ctx.paths.speechEnv);
		},
		async verify(p) {
			return (await output(p.speechPython, ["-I", "-c", "import onnxruntime, transcribe_cpp"], p)) !== null;
		},
	};
}

export function speechModelPiece(pin: SpeechPin): Piece {
	const { model } = pin;
	return {
		id: "speech-model",
		label: "Speech model",
		version: model.revision,
		bytes: model.bytes,
		needs: ["speech-env"],
		async install(ctx) {
			const dir = path.join(ctx.stage, "speech-model");
			fs.mkdirSync(dir, { recursive: true });
			fs.renameSync(await ctx.download(model.url, model.sha256, model.bytes), path.join(dir, model.file));
			moveIntoPlace(dir, ctx.paths.speechModel);
		},
		async verify(p) {
			return fs.statSync(path.join(p.speechModel, model.file), { throwIfNoEntry: false })?.isFile() ?? false;
		},
	};
}
