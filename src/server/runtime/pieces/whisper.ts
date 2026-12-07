import * as fs from "node:fs";
import * as path from "node:path";
import { toolPaths } from "../../own-tools.ts";
import type { Piece } from "../manifest.ts";
import { forPlatform, runtimePlatform } from "../platform.ts";
import { buildEnv, type Download, type HfModel, hfModelDir, hfSnapshot, installSnapshot, managedPython, moveIntoPlace, output, PYTHON_DIR, shortDigest } from "./common.ts";

// With `files`, the model is downloaded file by file and each is checked by SHA-256; without, as a Hugging Face snapshot.
export type WhisperPin = { python: string; lock: string; envBytes: number; model: HfModel & { files?: readonly Download[] } };

// What the worker imports. onnxruntime runs the speech detector faster-whisper brings.
const IMPORTS = forPlatform({ "mac-arm64": "mlx_whisper", "linux-x64": "faster_whisper, onnxruntime", "win-x64": "faster_whisper, onnxruntime" });

// CTranslate2 and ONNX Runtime need Microsoft's C++ library, which Windows doesn't come with. The
// msvc-runtime wheel puts it in the env's own folder; Python runs this line when it starts.
function findMsvcRuntime(env: string): void {
	fs.writeFileSync(path.join(env, "Lib", "site-packages", "msvc-runtime.pth"), "import os, sys; os.add_dll_directory(sys.prefix)\n");
}

export function whisperEnvPiece(pin: WhisperPin): Piece {
	const lock = path.join(PYTHON_DIR, pin.lock);
	return {
		id: "whisper-env",
		label: "Dictation Python",
		version: `${pin.python}+${shortDigest(fs.readFileSync(lock))}`,
		bytes: pin.envBytes,
		needs: ["python"],
		async install(ctx) {
			const env = path.join(ctx.stage, "whisper");
			await buildEnv(ctx, { python: managedPython(ctx.paths, pin.python), lock, target: env });
			if (runtimePlatform() === "win-x64") findMsvcRuntime(env);
			ctx.progress(pin.envBytes);
			moveIntoPlace(env, ctx.paths.whisperEnv);
		},
		async verify(p) {
			return (await output(p.whisperPython, ["-I", "-c", `import ${IMPORTS}`], p)) !== null;
		},
	};
}

const fileName = (d: Download) => path.basename(new URL(d.url).pathname);

export function whisperModelPiece(pin: WhisperPin): Piece {
	const { model } = pin;
	const names = model.files?.map(fileName) ?? ["config.json", "weights.safetensors"];
	return {
		id: "whisper-model",
		label: "Dictation model",
		version: model.revision,
		bytes: model.bytes,
		needs: ["whisper-env"],
		async install(ctx) {
			// mlx-whisper brings huggingface_hub.
			if (!model.files) return installSnapshot(ctx, toolPaths(ctx.paths).dictationPython, model);
			const dir = path.join(ctx.stage, "model");
			const snapshot = path.join(dir, "snapshots", model.revision);
			fs.mkdirSync(snapshot, { recursive: true });
			for (const d of model.files) fs.renameSync(await ctx.download(d.url, d.sha256, d.bytes), path.join(snapshot, fileName(d)));
			moveIntoPlace(dir, hfModelDir(path.join(ctx.paths.hfHome, "hub"), model.repo));
		},
		async verify(p) {
			const snapshot = hfSnapshot(p, model);
			return names.every((f) => fs.existsSync(path.join(snapshot, f)));
		},
	};
}
