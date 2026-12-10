/**
 * Installs the video tools for real and makes a tiny video with them: a ManimGX scene with text, maths and a
 * shape, two sentences from Kokoro, and captions burned in. In a temp folder, without the app's sandbox.
 *
 *   npx tsx scripts/platform-checks/video-env.mts [--keep | --in <folder it kept>]
 */
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const kept = process.argv.includes("--in") ? process.argv[process.argv.indexOf("--in") + 1] : undefined;
const keep = kept !== undefined || process.argv.includes("--keep");
const tmp = fs.realpathSync(kept ?? fs.mkdtempSync(path.join(os.tmpdir(), "jlt-ve-")));
// Names like a real install's and a real person's: a space, an accent, an apostrophe.
const root = path.join(tmp, "Just Learn Things", "runtime");
const work = path.join(tmp, "Zoë's videos");
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
process.env.LH_RUNTIME_DIR = root;
process.env.LH_DATA_DIR = path.join(tmp, "data");
process.env.LH_AUTH_FILE = path.join(tmp, "auth.json");

const { PIECES } = await import("../../src/server/runtime/manifest.ts");
const { runPieces } = await import("../../src/server/runtime/engine.ts");
const { runtimeEnv, runtimePaths } = await import("../../src/server/runtime/paths.ts");
const { runtimePlatform } = await import("../../src/server/runtime/platform.ts");
const { PYTHON_DIR } = await import("../../src/server/runtime/pieces/common.ts");
const { sceneHeader } = await import("../../src/agent/video/coder.ts");

const paths = runtimePaths(root);
let failed = false;
const report = (ok: boolean, what: string, detail = "") => {
	if (!ok) failed = true;
	console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `: ${detail}` : ""}`);
	return ok;
};

// UTF-8 mode, as -X because -I ignores PYTHONUTF8; the variable is for what Python starts.
function python(what: string, args: string[], input?: unknown, program = paths.videoPython): string | null {
	const env = { ...runtimeEnv(process.env, paths), HF_HUB_OFFLINE: "1", PYTHONUTF8: "1" };
	const started = Date.now();
	const r = spawnSync(program, ["-X", "utf8", ...args], { cwd: work, env, input: input === undefined ? "" : JSON.stringify(input), encoding: "utf8", maxBuffer: 64e6, timeout: 20 * 60_000 });
	const ok = report(r.status === 0, what, `${((Date.now() - started) / 1000).toFixed(0)} s`);
	if (!ok) console.log([r.error?.message, r.stdout?.slice(-3000), r.stderr?.slice(-6000)].filter(Boolean).join("\n"));
	return ok ? r.stdout : null;
}
const lastJson = (out: string) => JSON.parse(out.trim().split("\n").at(-1) ?? "null") as Record<string, unknown>;

const WORDS = "Café naïve Rugby 258";
const SCENE = `
class Check(Scene):
    def construct(self):
        words = Text("${WORDS}", font_size=48).to_edge(UP)
        maths = MathTex(r"\\int_0^1 x^2\\,dx = \\frac{1}{3}")
        shape = Circle(color=BLUE, fill_opacity=0.8).scale(0.8).to_edge(DOWN)
        self.add(words, maths)
        self.play(Create(shape), run_time=0.5)
        self.wait(0.5)
`;

// Each third of the last frame holds one of the scene's three things.
const LOOK = `
import json, sys, numpy as np
from PIL import Image
cfg = json.load(sys.stdin)
last = np.asarray(Image.open(cfg["png"]).convert("L")).astype(int)
h = last.shape[0]
thirds = [int((last[a:b] > 100).sum()) for a, b in ((0, h // 3), (h // 3, 2 * h // 3), (2 * h // 3, h))]
print(json.dumps({"size": list(last.shape), "thirds": thirds}))
`;

// What each env loaded, and from where: nothing of the computer's own that it should bring along.
const libraries = (imports: string) => `
import json, os, sys
${imports}
env = os.path.realpath(sys.prefix)
names = ("msvcp140", "vcruntime140_threads") if sys.platform == "win32" else ()
loaded = sorted({m.path for m in __import__("psutil").Process().memory_maps()} if names else set())
found = {n: [p for p in loaded if os.path.basename(p).lower().startswith(n)] for n in names}
print(json.dumps({"found": found, "outside": [p for ps in found.values() for p in ps if not os.path.normcase(os.path.realpath(p)).startswith(os.path.normcase(env))]}))
`;

const SPEAK = `
import json, os, sys
cfg = json.load(sys.stdin)
sys.path.insert(0, cfg["tools"])
import misaki.espeak
from phonemizer.backend.espeak.wrapper import EspeakWrapper
EspeakWrapper.set_data_path(cfg["espeak"])
from video_utils.tts import generate_and_save
from video_utils.tts_kokoro import _pipeline
t = generate_and_save({"Check": {"segments": {"one": "The café is small. {GROW}Two naïve flibbertigons ≤ three."}}}, cfg["audio"])
from pydub import AudioSegment
audio = AudioSegment.from_mp3(t["Check"]["scene_file"])
seg = t["Check"]["segments"]["one"]
print(json.dumps({"seconds": t["Check"]["scene_duration"], "dBFS": audio.dBFS, "words": sum(len(s["words"]) for s in seg["sentences"]),
                  "cue": seg["cues"].get("GROW"), "unknown": _pipeline("af_heart").g2p("flibbertigons")[0]}))
`;

// Absolute paths in the filter, so Windows's "C:\\" and the apostrophe go through ffmpeg's escaping.
const CAPTION = `
import json, sys
from pathlib import Path
cfg = json.load(sys.stdin)
sys.path.insert(0, cfg["tools"])
from video_utils.captions import burn_captions, generate_ass_words, generate_srt
out = Path(cfg["work"])
generate_srt(cfg["durations"], out / "c.srt")
events = generate_ass_words(cfg["durations"], out / "c.ass")
burn_captions(cfg["video"], out / "c.srt", out / "srt.mp4")
burn_captions(cfg["video"], out / "c.ass", out / "ass.mp4")
print(json.dumps({"events": events}))
`;

try {
	console.log(`${runtimePlatform() ?? "unsupported"} ${os.release()}, ${tmp}`);
	const pieces = PIECES.filter((p) => ["tex", "uv", "python", "video-env", "anim-env", "kokoro", "ffmpeg"].includes(p.id));
	const started = Date.now();
	let last = "";
	const statuses = await runPieces(pieces, {
		paths,
		signal: new AbortController().signal,
		onStatus: (all) => {
			const now = all.filter((s) => s.state !== "missing").map((s) => `${s.id} ${s.state}`).join(", ");
			if (now !== last) console.log(`     ${((Date.now() - started) / 1000).toFixed(0)} s: ${now}`);
			last = now;
		},
	});
	for (const s of statuses) report(s.state === "ready", `install ${s.id}`, s.error ?? s.state);
	if (failed) throw new Error("the video tools didn't install");

	const envs = [
		{ name: "video env", program: paths.videoPython, imports: "import kokoro, torch, fitz, spacy, soundfile, scipy", dlls: true },
		// skia-pathops is C++ and loads the C++ runtime from the env; it has no psutil to list what it loaded.
		{ name: "animation env", program: paths.animPython, imports: "import manimgx, pathops; manimgx.Square()", dlls: false },
	];
	for (const e of envs) {
		const out = python(`import the ${e.name}`, ["-I", "-c", e.dlls ? libraries(e.imports) : e.imports], undefined, e.program);
		if (!out || !e.dlls || runtimePlatform() !== "win-x64") continue;
		const { outside, found } = lastJson(out) as { outside: string[]; found: Record<string, string[]> };
		report(outside.length === 0, `${e.name}: libraries come from the env`, outside.join(", "));
		for (const [name, files] of Object.entries(found)) report(files.length > 0, `${e.name}: ${name} loaded`, files.map((f) => path.basename(f)).join(", "));
	}

	const file = path.join(work, "video_check.py");
	const durations = path.join(work, "audio", "durations.json");
	fs.writeFileSync(file, `${sceneHeader({ toolsRoot: PYTHON_DIR, durations, kind: "full" })}${SCENE}`);
	python("render a scene", [path.join(PYTHON_DIR, "video_utils", "render.py"), "video_check.py", "media", "Check", "--size", "854x480", "--fps", "15"], undefined, paths.animPython);
	const video = path.join(work, "media", "Check.mp4");
	const png = path.join(work, "last.png");
	const grab = fs.existsSync(video) ? spawnSync(paths.ffmpeg, ["-y", "-v", "error", "-i", video, "-vf", "fps=15", "-ss", "0.9", "-frames:v", "1", png], { encoding: "utf8" }) : null;
	if (grab && grab.status !== 0) console.log(grab.error?.message ?? grab.stderr);
	const seen = grab?.status === 0 && fs.existsSync(png) ? python("read the video back", ["-I", "-c", LOOK], { png }, paths.animPython) : null;
	if (seen) {
		const { thirds, size } = lastJson(seen) as { thirds: number[]; size: number[] };
		["text", "maths", "shape"].forEach((what, i) => report((thirds[i] ?? 0) > 200, `the frame shows the ${what}`, `${thirds[i]} bright pixels of ${size.join("x")}`));
	} else report(false, "a rendered video");

	// A copy at a short path, as the app makes one, but in the folder with the accent.
	const espeak = path.join(work, "espeak-ng-data");
	const data = python("find espeak's data", ["-I", "-c", "import espeakng_loader; print(espeakng_loader.get_data_path())"])?.trim();
	if (data) fs.cpSync(data, espeak, { recursive: true });
	const spoken = python("speak two sentences", ["-I", "-c", SPEAK], { tools: PYTHON_DIR, espeak, audio: path.join(work, "audio") });
	if (spoken) {
		const s = lastJson(spoken) as { seconds: number; dBFS: number; words: number; cue: number; unknown: string };
		report(s.seconds > 2 && s.seconds < 15 && s.dBFS > -40 && s.words >= 8 && s.cue > 0.5, "the narration is audible and timed", JSON.stringify(s));
		report(s.unknown.length > 5 && !s.unknown.includes("❓"), "espeak says a word Kokoro doesn't know", s.unknown);
	}

	if (seen && spoken && python("burn in captions", ["-I", "-c", CAPTION], { tools: PYTHON_DIR, work, video, durations })) {
		report(fs.readFileSync(path.join(work, "c.srt"), "utf8").includes("naïve flibbertigons ≤ three."), "captions keep accents and symbols");
		for (const name of ["srt.mp4", "ass.mp4"]) report(fs.statSync(path.join(work, name), { throwIfNoEntry: false })?.isFile() === true, `captioned video ${name}`);
	}
} catch (error) {
	report(false, error instanceof Error ? error.message : String(error));
} finally {
	if (keep) console.log(`kept ${tmp}`);
	else fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 });
}
console.log(failed ? "video-env: FAILED" : "video-env: all checks passed");
process.exit(failed ? 1 : 0);
