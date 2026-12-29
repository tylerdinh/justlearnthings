/**
 * Installs the narrator for real in a temp folder (the Speech Python and model, Phonon and its voice, ffmpeg) and
 * narrates a short script through the app's own code: every word timed, the cues and the {PAUSE} placed, the pace
 * near 150 words a minute, words starting on their sound after a pause, and Nano hearing the right words in the result. The
 * narrator then dictates a sentence with fillers, which dictation leaves out. Downloads about 0.9 GB.
 *
 *   npx tsx scripts/platform-checks/narration.mts
 */
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const top = fs.mkdtempSync(path.join(os.tmpdir(), "jlt-narration-"));
// Letters outside Windows' legacy code page, like a real person's folder may have.
const home = path.join(top, "Zoë 学生");
const tmp = path.join(home, "tmp");
fs.mkdirSync(tmp, { recursive: true });
process.env.LH_RUNTIME_DIR = path.join(home, "runtime");
process.env.LH_DATA_DIR = path.join(home, "data");
process.env.LH_AUTH_FILE = path.join(home, "auth.json");
for (const k of ["TMPDIR", "TEMP", "TMP"]) process.env[k] = tmp;

const { scriptWords } = await import("../../src/core/videos.ts");
const { speechModelFile, toolPaths } = await import("../../src/server/own-tools.ts");
const { runPieces } = await import("../../src/server/runtime/engine.ts");
const { PIECES } = await import("../../src/server/runtime/manifest.ts");
const { runtimeEnv, runtimePaths } = await import("../../src/server/runtime/paths.ts");
const { runtimePlatform } = await import("../../src/server/runtime/platform.ts");
const { refreshRuntimeStatus } = await import("../../src/server/runtime/setup.ts");
const { transcribePcm } = await import("../../src/server/speech.ts");
const { generateNarration } = await import("../../src/server/video-media.ts");
const { newVideoId, projectPaths } = await import("../../src/store/videos.ts");

const platform = runtimePlatform();
if (!platform) {
	console.error(`${process.platform} ${process.arch} isn't supported`);
	process.exit(1);
}

let failures = 0;
async function check(what: string, run: () => Promise<string | void>): Promise<boolean> {
	const started = Date.now();
	try {
		const note = await run();
		console.log(`ok    ${what} (${((Date.now() - started) / 1000).toFixed(1)} s)${note ? `: ${note}` : ""}`);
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

const python = (code: string, ...args: string[]) =>
	execFileSync(toolPaths().dictationPython, ["-I", "-X", "utf8", "-c", code, ...args], { env: runtimeEnv(process.env), maxBuffer: 64e6, windowsHide: true }).toString("utf8");

// A respelled name (Cauchy), digits, a cue mid-sentence, and a {PAUSE} after a question.
const SCRIPT = {
	scenes: [{
		name: "Scene1_Slope", title: "Slope", part: "build", visual: "",
		segments: [
			{ key: "s1_seg1", text: "How steep is a curve at one point? {LINE} A line through it and a second point at 1.5 rises one and a quarter over a run of a half." },
			{ key: "s1_seg2", text: "Why do you think the slope lands just above two? {PAUSE} {ANSWER} By the Cauchy limit, the touching line's slope is exactly two: the derivative." },
		],
	}],
} as unknown as Parameters<typeof generateNarration>[0];

type Word = { text: string; start: number; end: number };
type Durations = Record<string, { scene_file: string; scene_duration: number; segments: Record<string, { duration: number; cues: Record<string, number>; sentences: { text: string; start: number; end: number; duration: number; words: Word[] }[] }> }> & { meta: { voice: string; wpm: number } };

// Every word's start in the scene's audio, where segments follow each other a gap apart.
function sceneStarts(d: Durations): number[] {
	const segments = Object.values(d.Scene1_Slope!.segments);
	const gap = (d.Scene1_Slope!.scene_duration - segments.reduce((n, s) => n + s.duration, 0)) / Math.max(1, segments.length - 1);
	let at = 0;
	return segments.flatMap((seg) => {
		const starts = seg.sentences.flatMap((s) => s.words.map((w) => at + s.start + w.start));
		at += seg.duration + gap;
		return starts;
	});
}

console.log(`${platform}, ${os.cpus()[0]?.model} x${os.cpus().length}, ${Math.round(os.totalmem() / 2 ** 30)} GB, Node ${process.version}, in ${home}`);

try {
	const installed = await check("the narrator installs", async () => {
		const statuses = await runPieces(PIECES.filter((p) => ["uv", "python", "ffmpeg", "speech-env", "speech-model", "narrator"].includes(p.id)), {
			paths: runtimePaths(), signal: new AbortController().signal, onStatus: () => {},
		});
		const bad = statuses.filter((s) => s.state !== "ready");
		assert(bad.length === 0, bad.map((s) => `${s.id} ${s.state}: ${s.reason ?? s.error ?? ""}`).join("; "));
		return python("import ptts; print(ptts.build_info())").trim();
	});

	if (installed) {
		const paths = projectPaths(newVideoId(), "check", path.join(home, "videos"));
		let d: Durations | null = null;
		const narrated = await check("it narrates a short", async () => {
			const started = Date.now();
			d = await generateNarration(SCRIPT, paths, { kind: "short", sources: [], minutes: 1, review: false, concept: "slope" }) as Durations;
			const audio = d.Scene1_Slope!.scene_duration;
			return `${((Date.now() - started) / 1000).toFixed(1)} s for ${audio.toFixed(1)} s of narration`;
		});

		if (narrated && d) {
			const timing: Durations = d;
			const segments = timing.Scene1_Slope!.segments;
			await check("every word is timed, in order, inside its sentence", async () => {
				let words = 0;
				for (const seg of Object.values(segments)) {
					for (const s of seg.sentences) {
						let last = 0;
						for (const w of s.words) {
							assert(w.end - w.start >= 0.03, `"${w.text}" has no time in "${s.text}"`);
							assert(w.start >= last - 0.01 && w.end <= s.duration + 0.01, `"${w.text}" is out of order in "${s.text}"`);
							last = w.end;
							words++;
						}
					}
				}
				assert(words === scriptWords(SCRIPT), `${words} timed words for ${scriptWords(SCRIPT)} in the script`);
				return `${words} words`;
			});
			await check("the cues and the pause are placed", async () => {
				const [one, two] = [segments.s1_seg1!, segments.s1_seg2!];
				const question = two.sentences[0]!;
				assert(Math.abs(two.cues.PAUSE! - question.end) < 0.01, `PAUSE at ${two.cues.PAUSE}, the question ends at ${question.end}`);
				assert(two.sentences[1]!.start - question.end > 2.5, "no pause after the question");
				assert(two.cues.ANSWER! >= two.sentences[1]!.start, `ANSWER at ${two.cues.ANSWER}`);
				assert(one.cues.LINE! >= one.sentences[1]!.start, `LINE at ${one.cues.LINE}`);
				return JSON.stringify({ ...one.cues, ...two.cues });
			});
			await check("the pace is near 150 words a minute", async () => {
				assert(timing.meta.voice === "Preston", `voice ${timing.meta.voice}`);
				assert(Math.abs(timing.meta.wpm - 150) <= 12, `${timing.meta.wpm} words a minute`);
				return `${timing.meta.wpm} words a minute`;
			});
			await check("words after a pause start on their sound", async () => {
				// Each word against the nearest end of a quiet stretch in the narration itself.
				const out = python([
					"import json, subprocess, sys, numpy as np",
					"sys.path.insert(0, sys.argv[1])",
					"from video_utils import tts_phonon as t",
					"pcm = np.frombuffer(subprocess.run([sys.argv[2], '-v', 'error', '-i', sys.argv[3], '-f', 'f32le', '-ac', '1', '-ar', str(t.SR), 'pipe:1'], capture_output=True, check=True).stdout, dtype='<f4')",
					"starts = json.loads(sys.argv[4])",
					"print(json.dumps([round(min((s - end for s in starts), key=abs) * 1000) for begin, end in t._quiet_runs(pcm) if begin > 0 and end < len(pcm) / t.SR - 0.1]))",
				].join("\n"), path.resolve("python"), toolPaths().ffmpeg, timing.Scene1_Slope!.scene_file, JSON.stringify(sceneStarts(timing)));
				const off = JSON.parse(out) as number[];
				assert(off.length >= 3, `only ${off.length} pauses`);
				assert(off.every((ms) => Math.abs(ms) <= 150), `${off.join(", ")} ms off`);
				return `${off.join(", ")} ms off`;
			});
			await check("Nano hears the narration", async () => {
				const file = timing.Scene1_Slope!.scene_file;
				const heard = python([
					"import subprocess, sys, numpy as np, transcribe_cpp",
					"pcm = np.frombuffer(subprocess.run([sys.argv[1], '-v', 'error', '-i', sys.argv[2], '-f', 'f32le', '-ac', '1', '-ar', '16000', 'pipe:1'], capture_output=True, check=True).stdout, dtype='<f4')",
					"print(transcribe_cpp.Model(sys.argv[3]).session().run(pcm, language='en', timestamps='none').text)",
				].join("\n"), toolPaths().ffmpeg, file, speechModelFile()).trim();
				const missing = [/steep/i, /curve/i, /quarter/i, /slope/i, /derivative/i].filter((w) => !w.test(heard));
				assert(missing.length === 0, `heard "${heard}", without ${missing.join(", ")}`);
				return heard;
			});
		}
		await check("dictation leaves out fillers and stuttered words", async () => {
			const pcm = execFileSync(toolPaths().dictationPython, ["-I", "-X", "utf8", "-c", [
				"import sys, numpy as np, ptts",
				"from scipy.signal import resample_poly",
				"tts = ptts.TTS(sys.argv[1], lang='en'); tts.add_voice('Preston', sys.argv[2])",
				"said = tts.synth('Um, so the, the Krebs cycle makes energy, and uh then the cell uses it.', voice='Preston')",
				"pcm = resample_poly(np.asarray(said, dtype=np.float32).reshape(-1), 2, 3)",
				"sys.stdout.buffer.write((np.clip(pcm, -1, 1) * 32767).astype('<i2').tobytes())",
			].join("\n"), runtimePaths().narrator, path.join(runtimePaths().narrator, "preston.safetensors")], { env: runtimeEnv(process.env), maxBuffer: 64e6, windowsHide: true });
			await refreshRuntimeStatus();
			const text = await transcribePcm(pcm, "en");
			assert(/so the krebs cycle/i.test(text) && !/\b(um|uh)\b/i.test(text), `heard "${text}"`);
			return text;
		});
	}
} finally {
	// Windows can't delete the env while dictation's worker runs in it.
	const worker = (globalThis as { __jltSpeech?: { worker: import("node:child_process").ChildProcess | null } }).__jltSpeech?.worker;
	if (worker) {
		const gone = new Promise((resolve) => worker.once("exit", resolve));
		worker.stdin!.end();
		await gone;
	}
	fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
