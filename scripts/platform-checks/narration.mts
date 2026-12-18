/**
 * Installs the narrator for real in a temp folder (the Speech Python and model, Phonon and its voice, ffmpeg) and
 * narrates a short script through the app's own code: every word timed, the cues and the {PAUSE} placed, the pace
 * near 150 words a minute, and Whisper hearing the right words in the result. Downloads about 2 GB.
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
const { toolPaths } = await import("../../src/server/own-tools.ts");
const { runPieces } = await import("../../src/server/runtime/engine.ts");
const { PIECES } = await import("../../src/server/runtime/manifest.ts");
const { runtimeEnv, runtimePaths } = await import("../../src/server/runtime/paths.ts");
const { runtimePlatform } = await import("../../src/server/runtime/platform.ts");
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

console.log(`${platform}, ${os.cpus()[0]?.model} x${os.cpus().length}, ${Math.round(os.totalmem() / 2 ** 30)} GB, Node ${process.version}, in ${home}`);

try {
	const installed = await check("the narrator installs", async () => {
		const statuses = await runPieces(PIECES.filter((p) => ["uv", "python", "ffmpeg", "whisper-env", "whisper-model", "narrator"].includes(p.id)), {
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
			await check("Whisper hears the narration", async () => {
				const file = timing.Scene1_Slope!.scene_file;
				const heard = python(platform === "mac-arm64"
					? "import sys, mlx_whisper; print(mlx_whisper.transcribe(sys.argv[1], path_or_hf_repo=sys.argv[2], language='en', verbose=None)['text'])"
					: "import sys; from faster_whisper import WhisperModel; s, _ = WhisperModel(sys.argv[2], device='cpu', compute_type='int8').transcribe(sys.argv[1], language='en'); print(' '.join(x.text for x in s))",
				file, toolPaths().dictationModel).trim();
				const missing = [/steep/i, /curve/i, /quarter/i, /slope/i, /derivative/i].filter((w) => !w.test(heard));
				assert(missing.length === 0, `heard "${heard}", without ${missing.join(", ")}`);
				return heard;
			});
		}
	}
} finally {
	fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
