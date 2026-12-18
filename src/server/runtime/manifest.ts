import type { PieceId } from "../../core/runtime-status.ts";
export type { PieceId, PieceStatus } from "../../core/runtime-status.ts";
import type { RuntimePaths } from "./paths.ts";
import { PINS, TEX_PACKAGES } from "./pins.ts";
import { ffmpegPiece } from "./pieces/ffmpeg.ts";
import { narratorPiece } from "./pieces/narrator.ts";
import { pythonPiece } from "./pieces/python.ts";
import { texPiece } from "./pieces/tex.ts";
import { uvPiece } from "./pieces/uv.ts";
import { videoEnvPiece } from "./pieces/video-env.ts";
import { whisperEnvPiece, whisperModelPiece } from "./pieces/whisper.ts";

// `path`: folders to look in before PATH.
export type RunIn = { cwd?: string; path?: string[]; env?: Record<string, string> };

export type InstallCtx = {
	paths: RuntimePaths;
	// The piece builds here and moves its result into place as its last step.
	stage: string;
	signal: AbortSignal;
	download(url: string, sha256: string, bytes: number): Promise<string>;
	run(cmd: string, args: string[], o?: RunIn): Promise<void>;
	progress(doneBytes: number): void;
};

export type Piece = {
	id: PieceId;
	label: string;
	version: string;
	bytes: number;
	needs: PieceId[];
	install(ctx: InstallCtx): Promise<void>;
	verify(p: RuntimePaths): Promise<boolean>;
};

// Used as `Couldn't install {label}.`
export const REASON_LABELS: Record<PieceId, string> = {
	tex: "LaTeX",
	uv: "uv",
	python: "Python",
	"video-env": "Video tools",
	ffmpeg: "ffmpeg",
	"whisper-env": "Speech Python",
	"whisper-model": "Speech model",
	narrator: "Narrator model",
};

export { PINS, TEX_PACKAGES } from "./pins.ts";

// TeX first, so practice PDFs work soonest.
export const PIECES: Piece[] = [
	texPiece(PINS.tex, TEX_PACKAGES),
	uvPiece(PINS.uv),
	pythonPiece(PINS.python),
	videoEnvPiece(PINS.videoEnv),
	ffmpegPiece(PINS.ffmpeg),
	whisperEnvPiece(PINS.whisper),
	whisperModelPiece(PINS.whisper),
	narratorPiece(PINS.narrator),
];
