import * as fs from "node:fs";
import * as path from "node:path";
import { toolPaths } from "../../own-tools.ts";
import type { Piece } from "../manifest.ts";
import type { RuntimePaths } from "../paths.ts";
import { runtimePlatform } from "../platform.ts";
import { type Download, moveIntoPlace, output, SetupError } from "./common.ts";

// `as`: the file's name in the narrator's folder, when not its URL's.
export type NarratorPin = { revision: string; voiceFile: string; files: readonly (Download & { as?: string })[] };

const fileName = (d: NarratorPin["files"][number]) => d.as ?? path.basename(new URL(d.url).pathname);

// IsProcessorFeaturePresent(PF_AVX2_INSTRUCTIONS_AVAILABLE) on Windows; the CPU's flags on Linux.
const AVX2_PY = [
	"import sys",
	"if sys.platform == 'win32':",
	"    import ctypes; print(int(bool(ctypes.windll.kernel32.IsProcessorFeaturePresent(40))))",
	"else:",
	"    print(int(any('avx2' in line.split() for line in open('/proc/cpuinfo') if line.startswith('flags'))))",
].join("\n");

export const NO_AVX2 = "Videos need a processor with AVX2: most Intel and AMD processors from 2013 on have it.";

// Phonon's Windows and Linux wheels are built for AVX2; without it the narrator stops at its first instruction.
async function assertAvx2(p: RuntimePaths): Promise<void> {
	if (runtimePlatform() === "mac-arm64") return;
	const out = await output(toolPaths(p).dictationPython, ["-I", "-c", AVX2_PY], p);
	if (out?.trim() === "0") throw new SetupError(NO_AVX2);
}

export function narratorPiece(pin: NarratorPin): Piece {
	return {
		id: "narrator",
		label: "Narrator model",
		version: pin.revision,
		bytes: pin.files.reduce((n, f) => n + f.bytes, 0),
		// Its Python is the Speech Python, which also checks the processor.
		needs: ["whisper-env"],
		async install(ctx) {
			await assertAvx2(ctx.paths);
			const out = path.join(ctx.stage, "narrator");
			fs.mkdirSync(out, { recursive: true });
			for (const d of pin.files) fs.renameSync(await ctx.download(d.url, d.sha256, d.bytes), path.join(out, fileName(d)));
			moveIntoPlace(out, ctx.paths.narrator);
		},
		async verify(p) {
			if (!pin.files.every((d) => fs.statSync(path.join(p.narrator, fileName(d)), { throwIfNoEntry: false })?.isFile())) return false;
			return (await output(toolPaths(p).dictationPython, ["-I", "-c", "import ptts"], p)) !== null;
		},
	};
}
