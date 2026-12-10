import * as fs from "node:fs";
import * as path from "node:path";
import { ROOT } from "../../../config.ts";
import { FEATURE_PLATFORMS, type Feature } from "../../core/runtime-status.ts";
import { exe, featureSupported, forPlatform, plainRoot, takePath, venvPython } from "./platform.ts";

export function runtimeSupported(): boolean {
	return (Object.keys(FEATURE_PLATFORMS) as Feature[]).some((f) => featureSupported(f));
}

// Worktrees share the main checkout's runtime folder. A worktree's `.git` is a file pointing there
// (absolute, or relative with `worktree.useRelativePaths`).
export function mainCheckoutRoot(repoRoot: string): string {
	try {
		const text = fs.readFileSync(path.join(/* turbopackIgnore: true */ repoRoot, ".git"), "utf8");
		const gitdir = /^gitdir:\s*(.+?)\s*$/m.exec(text)?.[1];
		const match = gitdir ? /^(.+?)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(path.resolve(repoRoot, gitdir)) : null;
		if (match?.[1]) return match[1];
	} catch {
		// `.git` is a directory (EISDIR) or missing: this is the main checkout.
	}
	return repoRoot;
}

export function runtimeRoot(): string {
	if (process.env.LH_RUNTIME_DIR) return process.env.LH_RUNTIME_DIR;
	return path.join(/* turbopackIgnore: true */ mainCheckoutRoot(ROOT), "runtime");
}

export type RuntimePaths = {
	root: string;
	staging: string;
	state: string;
	lock: string;
	bin: string;
	texRoot: string;
	texBin: string;
	pythonInstalls: string;
	videoEnv: string;
	videoPython: string;
	animEnv: string;
	animPython: string;
	whisperEnv: string;
	whisperPython: string;
	zonosEnv: string;
	zonosPython: string;
	// A folder with backbone-ptq.gguf, spk-encoder.gguf and zac-keep2.gguf.
	zonosModel: string;
	hfHome: string;
	cache: string;
	uvCache: string;
	uv: string;
	ffmpeg: string;
	ffprobe: string;
};

export function runtimePaths(root = runtimeRoot()): RuntimePaths {
	const bin = path.join(root, "bin");
	const texRoot = path.join(plainRoot(root), "tex");
	const videoEnv = path.join(root, "envs", "video");
	const animEnv = path.join(root, "envs", "anim");
	const whisperEnv = path.join(root, "envs", "whisper");
	const zonosEnv = path.join(root, "envs", "zonos");
	return {
		root,
		staging: path.join(root, "staging"),
		state: path.join(root, "state.json"),
		lock: path.join(root, "setup.lock"),
		bin,
		texRoot,
		texBin: path.join(texRoot, "bin", forPlatform({ "mac-arm64": "universal-darwin", "linux-x64": "x86_64-linux", "win-x64": "windows" })),
		pythonInstalls: path.join(root, "python"),
		videoEnv,
		videoPython: venvPython(videoEnv),
		animEnv,
		animPython: venvPython(animEnv),
		whisperEnv,
		whisperPython: venvPython(whisperEnv),
		zonosEnv,
		zonosPython: venvPython(zonosEnv),
		zonosModel: path.join(root, "zonos"),
		hfHome: path.join(root, "hf"),
		cache: path.join(root, "cache"),
		uvCache: path.join(root, "uv-cache"),
		uv: path.join(bin, exe("uv")),
		ffmpeg: path.join(bin, exe("ffmpeg")),
		ffprobe: path.join(bin, exe("ffprobe")),
	};
}

// TeX's programs expect forward slashes on Windows too.
export const texPath = (p: string): string => p.replaceAll(path.sep, "/");

export function runtimeEnv(base: NodeJS.ProcessEnv, p = runtimePaths()): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = { ...base };
	const rest = takePath(env);
	Object.assign(env, {
		PATH: [p.bin, p.texBin, rest].filter(Boolean).join(path.delimiter),
		HF_HOME: p.hfHome,
		HF_HUB_DISABLE_TELEMETRY: "1",
		UV_CACHE_DIR: p.uvCache,
		XDG_CACHE_HOME: p.cache,
		UV_PYTHON_INSTALL_DIR: p.pythonInstalls,
		TEXMFVAR: texPath(path.join(p.texRoot, "texmf-var")),
		TEXMFCONFIG: texPath(path.join(p.texRoot, "texmf-config")),
	});
	delete env.HF_TOKEN;
	delete env.HUGGING_FACE_HUB_TOKEN;
	// These would send downloads outside the runtime folder.
	delete env.HF_HUB_CACHE;
	delete env.HUGGINGFACE_HUB_CACHE;
	// Off the Mac, TeX's scripts run on a Perl the runtime brings, which can't load modules built for another.
	if (process.platform !== "darwin") for (const k of Object.keys(env)) if (/^PERL/i.test(k)) delete env[k];
	return env;
}
