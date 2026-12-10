/**
 * Installs the shared tools (LaTeX, uv, Python, ffmpeg, the voice model) for real in a temp folder
 * whose name has spaces, uses each one, and deletes the folder. Downloads about 700 MB.
 *
 *   npx tsx scripts/platform-checks/runtime.mts [tex] [uv] [python] [ffmpeg]
 *
 * With names, only those are installed and used.
 */
import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const top = fs.mkdtempSync(path.join(os.tmpdir(), "jlt check "));
const home = path.join(top, "First Last");
fs.mkdirSync(home);
process.env.LH_RUNTIME_DIR = path.join(home, "runtime");
process.env.LH_DATA_DIR = path.join(home, "data");
process.env.LH_AUTH_FILE = path.join(home, "auth.json");
// CI switches own copies off; setup is never started here anyway.
delete process.env.CI;

const { FEATURE_PLATFORMS } = await import("../../src/core/runtime-status.ts");
const { practiceTex } = await import("../../src/core/practice.ts");
const { compileTex } = await import("../../src/server/latex.ts");
const { forgetOwnCopy, ownSandbox, ownVoiceHome, saveOwnCopy, toolPaths } = await import("../../src/server/own-tools.ts");
const { runPieces } = await import("../../src/server/runtime/engine.ts");
const { PIECES, PINS } = await import("../../src/server/runtime/manifest.ts");
const { runtimeEnv, runtimePaths } = await import("../../src/server/runtime/paths.ts");
const { removeTree, runtimePlatform } = await import("../../src/server/runtime/platform.ts");
const { buildEnv, hfSnapshot, installerEnv, managedPython, moveIntoPlace } = await import("../../src/server/runtime/pieces/common.ts");
const { refreshRuntimeStatus } = await import("../../src/server/runtime/setup.ts");
type Piece = (typeof PIECES)[number];
type PieceId = Piece["id"];

const platform = runtimePlatform();
if (!platform) {
	console.error(`${process.platform} ${process.arch} isn't supported`);
	process.exit(1);
}
// As if every feature were switched on here.
for (const list of Object.values(FEATURE_PLATFORMS) as string[][]) if (!list.includes(platform)) list.push(platform);

const paths = runtimePaths();
const work = path.join(home, "work");
fs.mkdirSync(work, { recursive: true });

let failures = 0;
async function check(what: string, run: () => Promise<string | void> | string | void): Promise<boolean> {
	const started = Date.now();
	try {
		const note = await run();
		console.log(`ok    ${what}${note ? `: ${note}` : ""} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
		return true;
	} catch (error) {
		failures++;
		console.log(`FAIL  ${what}: ${error instanceof Error ? error.message : String(error)}`);
		return false;
	}
}
function assert(ok: unknown, message: string): asserts ok {
	if (!ok) throw new Error(message);
}

const live = new AbortController().signal;
async function install(pieces: Piece[], signal = live): Promise<{ installed: PieceId[] }> {
	const installed = new Set<PieceId>();
	const statuses = await runPieces(pieces, {
		paths,
		signal,
		onStatus: (all) => { for (const s of all) if (s.state === "installing") installed.add(s.id); },
	});
	if (!signal.aborted) {
		const bad = statuses.filter((s) => s.state !== "ready");
		assert(bad.length === 0, bad.map((s) => `${s.id} ${s.state}: ${s.error ?? ""} [${s.reason ?? ""}]`).join("; "));
		assert(!fs.existsSync(paths.lock), "the lock was left behind");
	}
	return { installed: [...installed] };
}
const piece = (id: PieceId): Piece => PIECES.find((p) => p.id === id)!;
const forget = (id: PieceId) => {
	const state = JSON.parse(fs.readFileSync(paths.state, "utf8")) as Record<string, string>;
	delete state[id];
	fs.writeFileSync(paths.state, JSON.stringify(state));
};
function tool(cmd: string, args: string[], cwd = work): string {
	const r = spawnSync(cmd, args, { cwd, env: runtimeEnv(process.env), encoding: "utf8", windowsHide: true, timeout: 300_000, maxBuffer: 64 * 1024 * 1024 });
	assert(r.status === 0, `${path.basename(cmd)} exited with ${r.status ?? r.signal ?? r.error?.message}: ${(r.stderr ?? "").trim().split("\n").slice(-4).join(" | ")}`);
	return r.stdout;
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(what: string, ok: () => boolean, ms: number): Promise<void> {
	const deadline = Date.now() + ms;
	while (!ok()) {
		assert(Date.now() < deadline, `${what} didn't happen within ${ms / 1000} s`);
		await new Promise((r) => setTimeout(r, 100));
	}
}

console.log(`${platform}, ${os.version()} ${os.release()}, Node ${process.version}, in ${home}`);

await check("the runtime's environment has one PATH, the system's included", () => {
	const env = runtimeEnv({ ...process.env });
	const keys = Object.keys(env).filter((k) => k.toUpperCase() === "PATH");
	assert(keys.length === 1, `found ${keys.join(", ")}`);
	const parts = env.PATH!.split(path.delimiter);
	assert(parts[0] === paths.bin && parts[1] === paths.texBin, "the runtime's folders don't come first");
	assert(env.PATH!.endsWith(process.env.PATH!), "the system's PATH is missing");
});

await check("stopping setup ends everything it started", async () => {
	const pidFile = path.join(work, "pids");
	const grandchild = "setInterval(() => {}, 1000)";
	const child = `const c = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(grandchild)}], { stdio: "ignore" }); require("node:fs").writeFileSync(process.argv[1], process.pid + " " + c.pid); setInterval(() => {}, 1000)`;
	const stuck: Piece = { ...piece("uv"), install: (ctx) => ctx.run(process.execPath, ["-e", child, pidFile]), verify: async () => false };
	const abort = new AbortController();
	const done = install([stuck], abort.signal);
	let pids: number[];
	try {
		await until("starting the processes", () => fs.existsSync(pidFile) && fs.readFileSync(pidFile, "utf8").includes(" "), 60_000);
		pids = fs.readFileSync(pidFile, "utf8").split(" ").map(Number);
		assert(pids.every(alive), "the processes weren't running");
	} finally {
		abort.abort();
		await done;
	}
	await until("ending them", () => !pids.some(alive), 10_000);
	assert(!fs.existsSync(paths.lock), "the lock was left behind");
});

// One at a time, so one failure doesn't hide the others.
const ready: Partial<Record<PieceId, boolean>> = {};
const only = process.argv.slice(2);
for (const id of ["tex", "uv", "python", "ffmpeg"] as const) {
	if (only.length > 0 && !only.includes(id)) continue;
	ready[id] = await check(`installs ${id}`, async () => {
		const { installed } = await install([piece(id)].map((p) => ({ ...p, needs: [] })));
		assert(installed.includes(id), "nothing was installed");
	});
}

await check("a second run finds them and installs nothing", async () => {
	const { installed } = await install((Object.keys(ready) as PieceId[]).filter((id) => ready[id]).map(piece));
	assert(installed.length === 0, `installed ${installed.join(", ")} again`);
});

if (ready.ffmpeg) {
	await check("replaces ffmpeg while it is running", async () => {
		forget("ffmpeg");
		const busy = spawn(paths.ffmpeg, ["-hide_banner", "-loglevel", "error", "-re", "-f", "lavfi", "-i", "testsrc", "-f", "null", "-"], { stdio: "ignore", windowsHide: true });
		try {
			await until("starting ffmpeg", () => busy.pid !== undefined, 5000);
			await install([piece("ffmpeg")]);
			assert(busy.exitCode === null, "the running ffmpeg stopped");
		} finally {
			busy.kill("SIGKILL");
		}
	});
}
if (ready.python) {
	await check("replaces Python", async () => {
		forget("python");
		await install([{ ...piece("python"), needs: [] }]);
		const links = fs.readdirSync(paths.pythonInstalls).filter((n) => !fs.existsSync(path.join(paths.pythonInstalls, n)));
		assert(links.length === 0, `dead links: ${links.join(", ")}`);
		return tool(managedPython(paths, PINS.videoEnv.python), ["-I", "-c", "import ssl, lzma, sqlite3, ctypes, sys; print(sys.version)"]).trim();
	});
}

const set = practiceTex({
	title: "Limits & series: 100% of it",
	config: { name: "", types: ["mc", "free"], problems: 2, timeLimitMin: 30, topics: [], scope: [] } as unknown as Parameters<typeof practiceTex>[0]["config"],
	problems: [
		{ n: 1, type: "mc", points: 2, statement: "What is $\\lim_{x \\to 0} \\frac{\\sin x}{x}$? Café, naïve, “quoted” – and $\\bm{v} \\in \\mathbb{R}^n$.", choices: ["$0$", "$1$", "$\\infty$", "It *doesn't* exist"] },
		{ n: 2, type: "free", points: 5, statement: "Show that $$\\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6}.$$ State **every** theorem you use." },
	] as unknown as Parameters<typeof practiceTex>[0]["problems"],
});
async function typeset(dir: string): Promise<string> {
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, "set.tex"), set);
	const r = await compileTex(dir, "set");
	if (!r.ok) {
		// compileTex keeps no output, so ask again for the reason.
		const again = spawnSync(path.join(toolPaths().latexBin, process.platform === "win32" ? "latexmk.exe" : "latexmk"), ["-pdf", "-interaction=nonstopmode", "set.tex"], { cwd: dir, env: runtimeEnv(process.env), encoding: "utf8", windowsHide: true, timeout: 60_000 });
		throw new Error(`${r.error} | ${r.log.trim().split("\n").slice(-5).join(" | ")} | latexmk ${again.status ?? again.error?.message}: ${`${again.stdout}${again.stderr}`.trim().split("\n").slice(-8).join(" | ")}`);
	}
	const pdf = fs.readFileSync(r.pdf);
	assert(pdf.subarray(0, 5).toString() === "%PDF-", "not a PDF");
	return `${pdf.length} bytes`;
}

if (ready.tex) {
	await refreshRuntimeStatus();
	await check("typesets a practice set", () => typeset(path.join(home, "data", "practice", "a set")));
	await check("typesets it again over the old PDF", () => typeset(path.join(home, "data", "practice", "a set")));
	await check("reports an error in the LaTeX", async () => {
		const dir = path.join(work, "broken");
		fs.mkdirSync(dir);
		fs.writeFileSync(path.join(dir, "set.tex"), "\\documentclass{article}\n\\begin{document}\n\\nosuchcommand\n\\end{document}\n");
		const r = await compileTex(dir, "set");
		assert(!r.ok, "it compiled");
		assert(r.error.startsWith("! Undefined control sequence.\nl.3 \\nosuchcommand\n"), JSON.stringify(r.error));
	});
	await check("stops LaTeX that never ends, after a minute", async () => {
		const dir = path.join(work, "endless");
		fs.mkdirSync(dir);
		fs.writeFileSync(path.join(dir, "set.tex"), "\\documentclass{article}\n\\begin{document}\n\\def\\x{\\x}\\x\n\\end{document}\n");
		const started = Date.now();
		const r = await compileTex(dir, "set");
		assert(!r.ok && Date.now() - started < 90_000, "it wasn't stopped");
		removeTree(dir); // Windows refuses while pdflatex still runs in it
		assert(!fs.existsSync(dir), "its folder is still in use");
	});
	await check("turns a formula into an SVG, as Manim does", () => {
		fs.writeFileSync(path.join(work, "formula.tex"), "\\documentclass[preview]{standalone}\n\\usepackage[english]{babel}\n\\usepackage{amsmath,amssymb,dsfont,setspace,relsize,textcomp,mathrsfs,calligra,wasysym,ragged2e,physics,xcolor,microtype}\n\\begin{document}\n$\\displaystyle\\int_0^1 x^2\\,dx$\n\\end{document}\n");
		tool(path.join(paths.texBin, "latex"), ["-interaction=batchmode", "-halt-on-error", "formula.tex"]);
		tool(path.join(paths.texBin, "dvisvgm"), ["formula.dvi", "-n", "-v", "0", "-o", "formula.svg"]);
		assert(fs.readFileSync(path.join(work, "formula.svg"), "utf8").includes("<path"), "the SVG has no shapes");
	});
}

if (ready.ffmpeg && ready.tex) {
	await check("burns captions into an H.264 video with TeX's font", () => {
		const font = tool(path.join(paths.texBin, "kpsewhich"), ["cmunorm.otf"]).trim();
		fs.mkdirSync(path.join(work, "fonts"));
		fs.copyFileSync(font, path.join(work, "fonts", "cmunorm.otf"));
		fs.writeFileSync(path.join(work, "c.srt"), "1\n00:00:00,000 --> 00:00:02,000\nHello captions\n");
		const burn = ["-vf", "subtitles=c.srt:fontsdir=fonts:force_style='FontName=CMU Concrete'"];
		const r = spawnSync(paths.ffmpeg, ["-v", "verbose", "-f", "lavfi", "-i", "color=black:s=640x360:d=1", ...burn, "-frames:v", "1", "-f", "null", "-"], { cwd: work, env: runtimeEnv(process.env), encoding: "utf8", windowsHide: true });
		const chosen = r.stderr.split(/\r?\n/).find((l) => l.includes("fontselect:"))?.replace(/^.*fontselect: /, "");
		assert(chosen && /-> CMUConcrete-Roman\b/.test(chosen), `the captions' font: ${chosen ?? "none"}`);
		tool(paths.ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "color=black:s=640x360:d=2", "-f", "lavfi", "-i", "sine=d=2", ...burn, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "out.mp4"]);
		const codecs = tool(paths.ffprobe, ["-v", "error", "-show_entries", "stream=codec_name", "-of", "csv=p=0", "out.mp4"]).trim().split(/\s+/);
		assert(codecs.join() === "h264,aac", codecs.join());
	});
}

if (ready.uv && ready.python) {
	// A small stand-in for the Video Python: kokoro needs only its huggingface_hub.
	const env = await check("builds a Python env from a hashed lock", async () => {
		const wants = path.join(work, "wants.in");
		const lock = path.join(work, "wants.lock");
		fs.writeFileSync(wants, "huggingface_hub==2.5.0\n");
		const r = spawnSync(paths.uv, ["pip", "compile", "--generate-hashes", "--only-binary", ":all:", "--no-config", "--quiet", "--python", managedPython(paths, PINS.videoEnv.python), "-o", lock, wants], { env: installerEnv(process.env, paths), encoding: "utf8" });
		assert(r.status === 0, r.stderr);
		const build: Piece = {
			...piece("video-env"),
			needs: [],
			async install(ctx) {
				const target = path.join(ctx.stage, "video");
				await buildEnv(ctx, { python: managedPython(ctx.paths, PINS.videoEnv.python), lock, target });
				moveIntoPlace(target, ctx.paths.videoEnv);
			},
			verify: async () => fs.existsSync(paths.videoPython),
		};
		await install([build]);
		assert(!fs.existsSync(paths.uvCache), "uv's cache is still there");
		tool(paths.videoPython, ["-I", "-c", "import huggingface_hub"]);
	});
	const voice = env && await check("installs the voice model", async () => { await install([{ ...piece("kokoro"), needs: [] }]); });
	if (voice) {
		const find = (hfHome: string) => {
			const code = "import os, sys; os.environ.update(HF_HOME=sys.argv[1], HF_HUB_OFFLINE='1'); from huggingface_hub import hf_hub_download as d; p = d('hexgrad/Kokoro-82M', 'kokoro-v1_0.pth'); print(os.path.getsize(p), os.path.getsize(d('hexgrad/Kokoro-82M', 'voices/af_heart.pt')))";
			return tool(paths.videoPython, ["-I", "-c", code, hfHome]).trim();
		};
		await check("finds the voice model offline by name", () => `${find(paths.hfHome)} bytes`);
		await check("uses a voice model folder of your own, and only unlinks it after", async () => {
			const own = path.join(home, "my voice model");
			fs.cpSync(hfSnapshot(paths, PINS.kokoro), own, { recursive: true, dereference: true, mode: fs.constants.COPYFILE_FICLONE });
			const before = fs.readdirSync(own, { recursive: true }).length;
			const saved = await saveOwnCopy("voiceModel", own);
			assert(saved.ok, saved.ok ? "" : saved.problem);
			const linked = ownVoiceHome();
			assert(linked, "it isn't in use");
			try {
				find(linked.home);
			} finally {
				linked.cleanup();
			}
			assert(!fs.existsSync(linked.home), "the temp folder was left behind");
			assert(fs.readdirSync(own, { recursive: true }).length === before, "files were deleted from your folder");
			forgetOwnCopy("voiceModel");
		});
	}
}

// Own copies may not be in the temp folder, so this one writes to the home folder: only on a throwaway machine.
if (process.env.GITHUB_ACTIONS && ready.tex && ready.ffmpeg) {
	const own = path.join(os.homedir(), "jlt check own tools");
	await check("uses your own LaTeX and ffmpeg", async () => {
		fs.cpSync(paths.texRoot, path.join(own, "tex"), { recursive: true, verbatimSymlinks: true });
		fs.mkdirSync(path.join(own, "ffmpeg", "bin"), { recursive: true });
		for (const f of [paths.ffmpeg, paths.ffprobe]) fs.copyFileSync(f, path.join(own, "ffmpeg", "bin", path.basename(f)));
		const latex = path.join(own, "tex", path.relative(paths.texRoot, paths.texBin));
		for (const [item, at] of [["latex", latex], ["ffmpeg", path.join(own, "ffmpeg", "bin", path.basename(paths.ffmpeg))]] as const) {
			const r = await saveOwnCopy(item, at);
			assert(r.ok, r.ok ? "" : `${item}: ${r.problem}`);
		}
		const roots = ownSandbox().allowRoots.map((r) => path.basename(r)).sort();
		assert(roots.join() === "ffmpeg,tex", `the sandbox would open ${ownSandbox().allowRoots.join(", ")}`);
		assert(toolPaths().latexBin === latex, "the downloaded LaTeX is still in use");
		await refreshRuntimeStatus();
		const note = await typeset(path.join(home, "data", "practice", "own latex"));
		forgetOwnCopy("latex");
		forgetOwnCopy("ffmpeg");
		await refreshRuntimeStatus();
		return note;
	});
	await check("deletes those copies", () => { removeTree(own); });
}

if (ready.tex) {
	await check("typesets from a folder with accents, after a move", async () => {
		const moved = path.join(top, "Zoë 学生");
		moveIntoPlace(home, moved);
		process.env.LH_RUNTIME_DIR = path.join(moved, "runtime");
		process.env.LH_DATA_DIR = path.join(moved, "data");
		const link = path.dirname(runtimePaths().texRoot);
		try {
			return await typeset(path.join(moved, "data", "practice", "another set"));
		} finally {
			if (link !== runtimePaths().root) fs.unlinkSync(link); // in ProgramData, on Windows
		}
	});
}

await check("deletes everything", () => {
	process.chdir(os.tmpdir());
	removeTree(top);
	assert(!fs.existsSync(top), `${top} is still there`);
});

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
