/**
 * Installs the video tools for real and makes a tiny video with them: a Manim scene with text, maths and a
 * shape, and captions burned in from a narration's timings. In a temp folder, without the app's sandbox.
 * The narration itself runs in the Speech Python: narration.mts checks it.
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
function python(what: string, args: string[], input?: unknown): string | null {
	const env = { ...runtimeEnv(process.env, paths), HF_HUB_OFFLINE: "1", PYTHONUTF8: "1" };
	const started = Date.now();
	const r = spawnSync(paths.videoPython, ["-X", "utf8", ...args], { cwd: work, env, input: input === undefined ? "" : JSON.stringify(input), encoding: "utf8", maxBuffer: 64e6, timeout: 20 * 60_000 });
	const ok = report(r.status === 0, what, `${((Date.now() - started) / 1000).toFixed(0)} s`);
	if (!ok) console.log([r.error?.message, r.stdout?.slice(-3000), r.stderr?.slice(-6000)].filter(Boolean).join("\n"));
	return ok ? r.stdout : null;
}
const lastJson = (out: string) => JSON.parse(out.trim().split("\n").at(-1) ?? "null") as Record<string, unknown>;

const WORDS = "Café naïve Rugby 258";
const SCENE = `
class Check(Scene):
    def construct(self):
        words = CText("${WORDS}", font_size=48).to_edge(UP)
        maths = MathTex(r"\\int_0^1 x^2\\,dx = \\frac{1}{3}")
        shape = Circle(color=BLUE, fill_opacity=0.8).scale(0.8).to_edge(DOWN)
        self.add(words, maths)
        self.play(Create(shape), run_time=0.5)
        self.wait(0.5)
`;

// Each third of the last frame holds one of the scene's three things. The words must also look like the
// ones Pillow draws from the same font's file: a broken font backend still draws something.
const LOOK = `
import glob, json, sys, av, numpy as np
from PIL import Image, ImageDraw, ImageFont
cfg = json.load(sys.stdin)
with av.open(cfg["video"]) as c:
    frames = [f.to_ndarray(format="gray") for f in c.decode(video=0)]
last = frames[-1].astype(int)
h = last.shape[0]
thirds = [int((last[a:b] > 100).sum()) for a, b in ((0, h // 3), (h // 3, 2 * h // 3), (2 * h // 3, h))]
def line(a):  # just the words, at one size
    ys, xs = np.where(a > 100)
    return np.asarray(Image.fromarray(a[ys.min():ys.max() + 1, xs.min():xs.max() + 1].astype(np.uint8)).resize((600, 60))).astype(float)
font = next((f for g in cfg["fonts"] for f in glob.glob(g, recursive=True)), None)
alike = None
if font and thirds[0]:
    im = Image.new("L", (2000, 300))
    ImageDraw.Draw(im).text((50, 50), cfg["words"], font=ImageFont.truetype(font, 120), fill=255)
    alike = round(float(np.corrcoef(line(last[:h // 3]).ravel(), line(np.asarray(im)).ravel())[0, 1]), 3)
print(json.dumps({"frames": len(frames), "size": list(last.shape), "thirds": thirds, "font": font, "alike": alike}))
`;
// The default text font's file on each system (manim_helpers.py chooses it).
const FONT_FILES = ["/System/Library/Fonts/Times.ttc", "C:/Windows/Fonts/times.ttf", "/usr/share/fonts/**/LiberationSerif-Regular.ttf"];

// What the renderer loaded, and from where: nothing of the computer's own that it should bring along.
const LIBRARIES = `
import json, os, sys
import cairo, manimpango, psutil, fitz, soundfile, pydub
manimpango.list_fonts()
env = os.path.realpath(sys.prefix)
names = ("cairo", "pango", "glib-2", "gobject-2", "gio-2", "harfbuzz", "fontconfig", "freetype", "pixman", "expat") if sys.platform == "linux" else ("msvcp140", "vcruntime140_threads")
loaded = sorted({m.path for m in psutil.Process().memory_maps()} if sys.platform != "darwin" else set())
found = {n: [p for p in loaded if os.path.basename(p).lower().removeprefix("lib").startswith(n) and "pillow.libs" not in p] for n in names}
print(json.dumps({"fonts": len(manimpango.list_fonts()), "found": found,
                  "outside": [p for ps in found.values() for p in ps if not os.path.normcase(os.path.realpath(p)).startswith(os.path.normcase(env))]}))
`;

// Timings in the shape the narration writes (video_utils/tts_phonon.py), two sentences with accents and a symbol.
function writeTimings(file: string): void {
	const words = (text: string, from: number) => text.replace(/[.,]/g, "").split(" ").map((w, i) => ({ text: w, start: from + 0.35 * i, end: from + 0.35 * i + 0.3 }));
	const sentences = [
		{ text: "The café is small.", start: 0, end: 1.4, duration: 1.4, words: words("The café is small.", 0) },
		{ text: "Two naïve flibbertigons ≤ three.", start: 1.75, end: 3.6, duration: 1.85, words: words("Two naïve flibbertigons ≤ three.", 0) },
	];
	const one = { duration: 3.6, sentences, cues: { GROW: 1.75 }, file: "one.mp3" };
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, JSON.stringify({ Check: { scene_duration: 3.6, scene_file: "Check.mp3", segments: { one } }, segments: { one: 3.6 }, meta: { sentence_gap: 0.35, segment_gap: 0.5 } }));
}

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
	const pieces = PIECES.filter((p) => ["tex", "uv", "python", "video-env", "ffmpeg"].includes(p.id));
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

	const libs = python("import everything", ["-I", "-c", LIBRARIES]);
	if (libs) {
		const { outside, found, ...rest } = lastJson(libs) as { outside: string[]; found: Record<string, string[]> };
		console.log(`     ${JSON.stringify(rest)}`);
		if (runtimePlatform() !== "mac-arm64") {
			report(outside.length === 0, "libraries come from the env", outside.join(", "));
			for (const [name, files] of Object.entries(found)) report(files.length > 0, `${name} loaded`, files.map((f) => path.basename(f)).join(", "));
		}
		// pycairo and ManimPango each bundle cairo; loading both copies would be two of everything in it.
		if (runtimePlatform() === "linux-x64") report(["cairo", "fontconfig", "freetype"].every((n) => found[n]?.length === 1), "one cairo, fontconfig and freetype");
	}

	const file = path.join(work, "video_check.py");
	const durations = path.join(work, "audio", "durations.json");
	fs.writeFileSync(file, `${sceneHeader({ toolsRoot: PYTHON_DIR, durations, kind: "full" })}${SCENE}`);
	python("render a scene", ["-m", "manim", "render", "-ql", "--disable_caching", "--progress_bar", "none", "--media_dir", "media", "video_check.py", "Check"]);
	const video = path.join(work, "media", "videos", "video_check", "480p15", "Check.mp4");
	const seen = fs.existsSync(video) ? python("read the video back", ["-I", "-c", LOOK], { video, words: WORDS, fonts: FONT_FILES }) : null;
	if (seen) {
		const { thirds, size, frames, font, alike } = lastJson(seen) as { thirds: number[]; size: number[]; frames: number; font: string | null; alike: number | null };
		["text", "maths", "shape"].forEach((what, i) => report((thirds[i] ?? 0) > 200, `the frame shows the ${what}`, `${thirds[i]} bright pixels of ${size.join("x")}, ${frames} frames`));
		if (font) report((alike ?? 0) > 0.8, "the words are drawn right", `${alike} like ${font}`);
		else console.log("     no font file to compare the words with");
	} else report(false, "a rendered video");

	writeTimings(durations);

	if (seen && python("burn in captions", ["-I", "-c", CAPTION], { tools: PYTHON_DIR, work, video, durations })) {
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
