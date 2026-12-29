/**
 * Installs dictation for real in a temp folder and dictates to it through the app's own code: English,
 * German, a detected language, a language it lacks, silence, noise and a missing file. Downloads about 0.8 GB.
 *
 *   npx tsx scripts/platform-checks/speech.mts
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const top = fs.mkdtempSync(path.join(os.tmpdir(), "jlt-speech-"));
// Letters outside Windows' legacy code page, like a real person's folder may have. The worker reads its clips there.
const home = path.join(top, "Zoë 学生");
const tmp = path.join(home, "tmp");
fs.mkdirSync(tmp, { recursive: true });
process.env.LH_RUNTIME_DIR = path.join(home, "runtime");
process.env.LH_DATA_DIR = path.join(home, "data");
process.env.LH_AUTH_FILE = path.join(home, "auth.json");
for (const k of ["TMPDIR", "TEMP", "TMP"]) process.env[k] = tmp;

const { FEATURE_PLATFORMS } = await import("../../src/core/runtime-status.ts");
const { toolPaths } = await import("../../src/server/own-tools.ts");
const { runPieces } = await import("../../src/server/runtime/engine.ts");
const { PIECES } = await import("../../src/server/runtime/manifest.ts");
const { runtimeEnv, runtimePaths } = await import("../../src/server/runtime/paths.ts");
const { runtimePlatform } = await import("../../src/server/runtime/platform.ts");
const { refreshRuntimeStatus } = await import("../../src/server/runtime/setup.ts");
const { speechState, transcribePcm, warmSpeech } = await import("../../src/server/speech.ts");

const platform = runtimePlatform();
if (!platform) {
	console.error(`${process.platform} ${process.arch} isn't supported`);
	process.exit(1);
}
// As if dictation were switched on here.
const on = FEATURE_PLATFORMS.dictation as string[];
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

const RATE = 16000;
const seconds = (pcm: Buffer, from: number, to: number) => pcm.subarray(from * RATE * 2, to * RATE * 2);
const wavData = (wav: Buffer) => wav.subarray(wav.indexOf("data", 36, "latin1") + 8);
async function fetchFile(url: string, sha256: string): Promise<string> {
	const bytes = Buffer.from(await (await fetch(url)).arrayBuffer());
	assert(createHash("sha256").update(bytes).digest("hex") === sha256, `${url} changed`);
	const file = path.join(tmp, path.basename(url));
	fs.writeFileSync(file, bytes);
	return file;
}
const python = (code: string, ...args: string[]) =>
	execFileSync(toolPaths().dictationPython, ["-I", "-X", "utf8", "-c", code, ...args], { env: runtimeEnv(process.env), maxBuffer: 64e6, windowsHide: true });

const decodeMp3 = (file: string): Buffer =>
	execFileSync(toolPaths().ffmpeg, ["-v", "error", "-i", file, "-f", "s16le", "-ac", "1", "-ar", String(RATE), "pipe:1"], { maxBuffer: 64e6, windowsHide: true });

async function says(pcm: Buffer, language: string | null, words: RegExp[]): Promise<string> {
	const text = await transcribePcm(pcm, language);
	const missing = words.filter((w) => !w.test(text));
	assert(missing.length === 0, `heard "${text}", without ${missing.join(", ")}`);
	return text;
}

type Worker = import("node:child_process").ChildProcessWithoutNullStreams;
const worker = () => (globalThis as { __jltSpeech?: { worker: Worker | null } }).__jltSpeech?.worker ?? null;

console.log(`${platform}, ${os.cpus()[0]?.model} x${os.cpus().length}, ${Math.round(os.totalmem() / 2 ** 30)} GB, Node ${process.version}, in ${home}`);

try {
	const installed = await check("dictation installs", async () => {
		const statuses = await runPieces(PIECES.filter((p) => ["uv", "python", "ffmpeg", "speech-env", "speech-model"].includes(p.id)), {
			paths: runtimePaths(), signal: new AbortController().signal, onStatus: () => {},
		});
		const bad = statuses.filter((s) => s.state !== "ready");
		assert(bad.length === 0, bad.map((s) => `${s.id} ${s.state}: ${s.error ?? ""}`).join("; "));
		assert((await refreshRuntimeStatus()).ready.dictation, "the app doesn't see it as ready");
	});

	if (installed && platform === "win-x64") {
		// The runners have the C++ library in System32; a person's computer may not.
		await check("the C++ library comes from the env", async () => {
			const found = python([
				"import ctypes, onnxruntime, transcribe_cpp",
				"k = ctypes.WinDLL('kernel32'); k.GetModuleHandleW.restype = ctypes.c_void_p; k.GetModuleFileNameW.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_uint]",
				"for n in ('msvcp140.dll', 'msvcp140_1.dll'):",
				"    b = ctypes.create_unicode_buffer(1024); h = k.GetModuleHandleW(n); print(n, k.GetModuleFileNameW(h, b, 1024) and h and b.value)",
			].join("\n")).toString("utf8").trim();
			assert(found.split("\n").every((l) => l.toLowerCase().includes(path.join("envs", "speech").toLowerCase())), found);
			return found.replace(/\r?\n/g, ", ");
		});
	}

	if (installed && (await check("the worker starts", async () => { await warmSpeech(); assert(speechState().state === "ready", speechState().state); }))) {
		let jfk = Buffer.alloc(0);
		let recording = Buffer.alloc(0);
		await check("the test recordings open", async () => {
			jfk = Buffer.from(wavData(fs.readFileSync(await fetchFile(
				"https://raw.githubusercontent.com/ggml-org/whisper.cpp/b0a11594aec50892a02cd8d129eee2dfe93a8bb8/samples/jfk.wav",
				"59dfb9a4acb36fe2a2affc14bacbee2920ff435cb13cc314a08c13f66ba7860e",
			))));
			recording = Buffer.from(seconds(decodeMp3(await fetchFile(
				"https://raw.githubusercontent.com/SYSTRAN/faster-whisper/bcd8ce0fc72d1fa4e42bdf5fd34d5d17bae680c2/tests/data/multilingual.mp3",
				"717fe3e42d425ed1c9fc55c424f32ac0cf82ba3c64d0fc4b2a09a441e059f865",
			)), 30, 55));
		});
		const german = seconds(recording, 0, 12);
		const ENGLISH = [/fellow Americans/i, /what your country can do for you/i, /what you can do for your country/i];
		const GERMAN = [/Software/, /Genehmigung/, /uneingeschränkt/];

		await check("English", () => says(jfk, "en-US", ENGLISH));
		await check("English, detected", () => says(jfk, "multi", ENGLISH));
		await check("German", () => says(german, "de", GERMAN));
		await check("German, detected", () => says(german, "multi", GERMAN));
		await check("a full segment keeps up with speech", async () => {
			const started = Date.now();
			await says(recording, "de", [...GERMAN, /vervielfältigen/]);
			const took = (Date.now() - started) / 1000;
			const spoken = recording.length / 2 / RATE;
			assert(took < spoken, `${took.toFixed(1)} s for ${spoken} s of speech`);
			return `${took.toFixed(1)} s for ${spoken} s of speech`;
		});
		await check("a language it lacks is an error", async () => {
			const answer = await transcribePcm(jfk, "hi").then((text) => `heard "${text}"`, (error: Error) => error);
			assert(answer instanceof Error && /unsupported language/i.test(answer.message), String(answer));
			return answer.message;
		});
		const quiet = Buffer.alloc(5 * RATE * 2);
		const noise = Buffer.alloc(5 * RATE * 2);
		for (let i = 0; i < noise.length; i += 2) noise.writeInt16LE(Math.round((Math.random() - 0.5) * 2000), i);
		for (const [what, pcm] of [["silence", quiet], ["noise", noise]] as const) {
			await check(what, async () => {
				const text = await transcribePcm(pcm, "en");
				assert(text === "", `heard "${text}"`);
			});
		}
		await check("a missing file is an error, and the worker goes on", async () => {
			const w = worker()!;
			const reply = new Promise<string>((resolve) => {
				const read = (chunk: string) => { if (chunk.includes("bad-path")) { w.stdout.off("data", read); resolve(chunk); } };
				w.stdout.on("data", read);
			});
			w.stdin.write(`${JSON.stringify({ id: "bad-path", path: path.join(tmp, "missing é.wav"), language: "en" })}\n`);
			const { error } = JSON.parse(await reply) as { error?: string };
			assert(error?.includes("missing é.wav"), `answered ${error}`);
			await says(jfk, "en", ENGLISH);
			assert(worker() === w, "the worker was restarted");
			return error;
		});
		await check("no clip is left behind", async () => {
			const left = fs.readdirSync(tmp).filter((n) => n.startsWith("jlt-dictation-"));
			assert(left.length === 0, left.join(", "));
		});
	}
} finally {
	const w = worker();
	if (w) {
		const gone = new Promise((resolve) => w.once("exit", resolve));
		w.stdin.end();
		await gone;
	}
	fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
