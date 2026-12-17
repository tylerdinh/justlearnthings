/**
 * Installs cloned voices for real in a temp folder, makes a voice from a clip and narrates with it, on the
 * best GPU that works and on the processor. Downloads about 3 GB.
 *
 *   npx tsx scripts/platform-checks/voices.mts
 *
 * To try a graphics card on a computer where the app has its voice tools, run `voice-engine check` in
 * the app's runtime/voice-engine folder instead: it prints each card, its speed, and PASS or FAIL.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const top = fs.mkdtempSync(path.join(os.tmpdir(), "jlt-voices-"));
// Letters outside Windows' legacy code page, like a real person's folder may have.
const home = path.join(top, "Zoë 学生");
const tmp = path.join(home, "tmp");
fs.mkdirSync(tmp, { recursive: true });
// VOICES_RUNTIME: a runtime folder that already has the tools.
process.env.LH_RUNTIME_DIR = process.env.VOICES_RUNTIME ?? path.join(home, "runtime");
process.env.LH_DATA_DIR = path.join(home, "data");
process.env.LH_AUTH_FILE = path.join(home, "auth.json");
for (const k of ["TMPDIR", "TEMP", "TMP"]) process.env[k] = tmp;

const { FEATURE_PLATFORMS } = await import("../../src/core/runtime-status.ts");
const { toolEnv, toolPaths } = await import("../../src/server/own-tools.ts");
const { runPieces } = await import("../../src/server/runtime/engine.ts");
const { PIECES } = await import("../../src/server/runtime/manifest.ts");
const { runtimePaths } = await import("../../src/server/runtime/paths.ts");
const { killTree, OWN_GROUP, runtimePlatform } = await import("../../src/server/runtime/platform.ts");
const { voiceEngineProgram } = await import("../../src/server/runtime/pieces/voice-engine.ts");
const { narrationEngine, usesVoiceEngine, voiceDevice } = await import("../../src/server/voice-device.ts");
const { embedClip } = await import("../../src/server/voices.ts");

const platform = runtimePlatform();
if (!platform) {
	console.error(`${process.platform} ${process.arch} isn't supported`);
	process.exit(1);
}
const on = FEATURE_PLATFORMS.voice as string[];
if (!on.includes(platform)) on.push(platform);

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

// ZONOS3-Mini's own sample voice and the fingerprint its authors ship with it (MIT).
const SAMPLE = "https://raw.githubusercontent.com/Zyphra/ZONOS3-Mini/a50e14117d99181ba7f28047b451ba03ba1a09a9/assets/default_voices/AmericanFemale";
async function fetchFile(url: string, sha256: string): Promise<string> {
	const bytes = Buffer.from(await (await fetch(url)).arrayBuffer());
	assert(createHash("sha256").update(bytes).digest("hex") === sha256, `${url} changed`);
	const file = path.join(tmp, path.basename(url));
	fs.writeFileSync(file, bytes);
	return file;
}
const cosine = (a: number[], b: number[]) => {
	const dot = (x: number[], y: number[]) => x.reduce((n, v, i) => n + v * y[i]!, 0);
	return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));
};

const NARRATE = [
	"import json, sys",
	"cfg = json.load(sys.stdin)",
	"sys.path.insert(0, cfg['root'])",
	"from video_utils.tts import generate_and_save",
	"generate_and_save(cfg['scenes'], cfg['audio_dir'], short=False, zonos=cfg['zonos'])",
].join("\n");
const SCENES = {
	Scene1_Slope: { segments: { s1_seg1: "{START} Gradient descent takes a small step downhill. Then it {AGAIN} measures the slope again.", s1_seg2: "In 1905, Einstein published four papers." } },
	Scene2_Cell: { segments: { s2_seg1: "A cell copies its DNA before it divides." } },
};
type Timing = Record<string, { scene_duration: number; scene_file: string; segments: Record<string, { cues: Record<string, number>; sentences: { text: string; words: { text: string; start: number; end: number }[] }[] }> }>;

function narrate(embedding: number[], engine: object, stopAfterMs?: number): Promise<{ code: number | null; out: string; dir: string }> {
	const t = toolPaths();
	const dir = fs.mkdtempSync(path.join(tmp, "audio-"));
	const input = JSON.stringify({ root: path.resolve("python"), scenes: SCENES, audio_dir: dir, zonos: { model_dir: t.zonosModel, embedding, whisper_model: t.dictationModel, respell: { Einstein: "ine stine" }, ...engine } });
	return new Promise((resolve, reject) => {
		const child = spawn(t.zonosPython, ["-B", "-X", "utf8", "-I", "-c", NARRATE], { cwd: dir, env: { ...toolEnv(process.env), HF_HUB_OFFLINE: "1", ZONOS3_MLX_CACHE: path.join(tmp, "zonos3-mlx") }, stdio: ["pipe", "pipe", "pipe"], ...OWN_GROUP });
		let out = "";
		for (const s of [child.stdout, child.stderr]) s.setEncoding("utf8").on("data", (c: string) => { out += c; });
		if (stopAfterMs) setTimeout(() => killTree(child), stopAfterMs);
		child.on("error", reject);
		child.on("close", (code) => resolve({ code, out, dir }));
		child.stdin.end(input);
	});
}

async function narrationWorks(embedding: number[], engine: object): Promise<string> {
	const started = Date.now();
	const r = await narrate(embedding, engine);
	assert(r.code === 0, r.out.trim().split("\n").slice(-4).join(" / "));
	const d = JSON.parse(fs.readFileSync(path.join(r.dir, "durations.json"), "utf8")) as Timing;
	let seconds = 0;
	for (const [name, scene] of Object.entries(SCENES)) {
		seconds += d[name]!.scene_duration;
		assert(fs.statSync(d[name]!.scene_file).size > 5000, `${name} has no sound`);
		for (const key of Object.keys(scene.segments)) {
			for (const s of d[name]!.segments[key]!.sentences) {
				assert(s.words.length > 2 && s.words.every((w, i) => w.end >= w.start && (i === 0 || w.start >= s.words[i - 1]!.start - 0.05)), `the words of "${s.text}" are out of order`);
			}
		}
	}
	assert(!r.out.includes("kept the closest"), `a sentence didn't sound like its text: ${r.out}`);
	const cues = d.Scene1_Slope!.segments.s1_seg1!.cues;
	assert(cues.START! < 0.5 && cues.AGAIN! > 2, `cues at ${JSON.stringify(cues)}`);
	return `${seconds.toFixed(1)} s of narration in ${((Date.now() - started) / 1000).toFixed(1)} s${r.out.includes("graphics card failed") ? ", after the GPU failed" : ""}`;
}

const engines = () => (process.platform === "win32" ? execFileSync("tasklist", ["/FI", "IMAGENAME eq voice-engine.exe"], { encoding: "utf8" }) : execFileSync("ps", ["-Ao", "args"], { encoding: "utf8" })).split("\n").filter((l) => /voice-engine(\.exe)?\s/.test(l) && !l.includes("INFO:")).length;

const devices = (env = {}) => spawnSync(voiceEngineProgram(runtimePaths()), ["devices"], { encoding: "utf8", env: { ...process.env, ...env } }).stdout.trim();

console.log(`${platform}, ${os.cpus()[0]?.model} x${os.cpus().length}, ${Math.round(os.totalmem() / 2 ** 30)} GB, Node ${process.version}, in ${home}`);

const WANTED = ["uv", "python", "ffmpeg", "whisper-env", "whisper-model", "zonos-env", "zonos-model", "voice-engine"];
const installed = process.env.VOICES_RUNTIME !== undefined || (await check("install", async () => {
	const s = await runPieces(PIECES.filter((p) => WANTED.includes(p.id)), { paths: runtimePaths(), signal: new AbortController().signal, onStatus: () => {} });
	const bad = s.filter((x) => x.state !== "ready");
	assert(bad.length === 0, bad.map((x) => `${x.label}: ${x.state}${x.error ? ` (${x.error})` : ""}`).join("; "));
}));
if (installed) {
	let embedding: number[] = [];
	await check("a voice's fingerprint is the one a Mac makes", async () => {
		const mp3 = await fetchFile(`${SAMPLE}.mp3`, "e917cb7893fc7c49318143aca79cecf7536f74d1527002c31cc8632e86b9bec3");
		const npy = fs.readFileSync(await fetchFile(`${SAMPLE}.embedding.npy`, "7971c99d1b7f962be2e3317e5d9a4d484b3dcadbbd486ea747c9f39d4e42009c"));
		const floats = npy.subarray(npy.length - 192 * 4);
		const shipped = Array.from({ length: 192 }, (_, i) => floats.readFloatLE(i * 4));
		const wav = path.join(tmp, "clip.wav");
		execFileSync(toolPaths().ffmpeg, ["-nostdin", "-v", "error", "-y", "-i", mp3, "-ac", "1", "-ar", "44100", "-c:a", "pcm_s16le", wav]);
		embedding = await embedClip(wav, tmp);
		const same = cosine(embedding, shipped);
		assert(embedding.length === 192 && same > 0.9999, `it matches only ${same}`);
		return `matches ${same.toFixed(6)}`;
	});
	if (usesVoiceEngine()) {
		await check("what it runs on", async () => {
			return `${(await voiceDevice()).name ?? "the processor"}; GPUs: ${devices()}`;
		});
		// The app ignores Vulkan drivers that only imitate a GPU. Where one is installed (GitHub's Linux runner), it
		// still shows that the Vulkan half of the engine computes the right thing.
		const imitation = ["0", "1", "2", "3"].find((n) => devices({ GGML_VK_VISIBLE_DEVICES: n }).includes("llvmpipe"));
		if (imitation) {
			await check("Vulkan on a software driver matches the processor", async () => {
				const r = spawnSync(voiceEngineProgram(runtimePaths()), ["check", "--json", toolPaths().zonosModel], { encoding: "utf8", env: { ...process.env, GGML_VK_VISIBLE_DEVICES: imitation } });
				assert(r.status === 0, `${r.stdout} ${r.stderr.trim().split("\n").at(-1)}`);
				return r.stdout.trim();
			});
		}
		const { engine } = await narrationEngine();
		assert(engine, "no engine");
		if (engine.device !== "cpu") await check(`narration on ${engine.device}`, () => narrationWorks(embedding, { engine }));
		await check("narration on the processor", () => narrationWorks(embedding, { engine: { ...engine, device: "cpu" } }));
		await check("a GPU that isn't there: the processor carries on", () => narrationWorks(embedding, { engine: { ...engine, device: "Vulkan9", failed: path.join(tmp, "failed.json") } }).then((note) => {
			assert(fs.existsSync(path.join(tmp, "failed.json")), "the failure wasn't noted");
			return note;
		}));
		await check("Stop ends the engine too", async () => {
			await narrate(embedding, { engine: { ...engine, device: "cpu" } }, 8000);
			await new Promise((r) => setTimeout(r, 1000));
			assert(engines() === 0, `${engines()} still running`);
		});
	} else {
		await check("narration", () => narrationWorks(embedding, {}));
	}
}
try { fs.rmSync(top, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); } catch (error) { console.warn(`couldn't remove ${top}:`, error); }
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
