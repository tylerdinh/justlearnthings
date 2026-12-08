import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { writeFileAtomicSync } from "../store/atomic-write.ts";
import { toolEnv, toolPaths } from "./own-tools.ts";
import { runtimePaths } from "./runtime/paths.ts";
import { shortDigest } from "./runtime/pieces/common.ts";
import { voiceEngineDir, voiceEngineProgram } from "./runtime/pieces/voice-engine.ts";
import { PINS } from "./runtime/pins.ts";
import { killTree, OWN_GROUP, runtimePlatform } from "./runtime/platform.ts";
import { withoutSecrets } from "./video-sandbox.ts";

// What speaks in a cloned voice on Windows and Linux: the first GPU that passes the engine's own check
// (it gives the processor's numbers, fast enough), else the processor. Each GPU is checked once, in a
// process of its own because a driver can crash or hang, and again after a driver or engine update.

const pin = () => PINS.zonos.engine[runtimePlatform() ?? "mac-arm64"];
// A Mac speaks through MLX.
export const usesVoiceEngine = (): boolean => pin() !== null;

/** `name`: null for the processor. `slower`: a GPU that works, but not as fast as the processor. */
export type VoiceDevice = { id: string; name: string | null; slower?: string };
const PROCESSOR: VoiceDevice = { id: "cpu", name: null };

type Gpu = { id: string; name: string; driver: string };
// `failures`: failed checks and narrations it dropped out of. One can be another program's fault (a game
// that filled its memory), so only a second puts it aside.
type Verdict = { ok: boolean; failures: number; why?: string; slower?: true; speed?: number; cpuSpeed?: number };
type Memory = { engine: string; gpus: Record<string, Verdict> };
const MAX_FAILURES = 2;
// Whisper reads the takes back on the processor meanwhile, so a GPU a little slower still saves time.
const FAST_ENOUGH = 0.7;

const LIST_MS = 60_000;
const CHECK_MS = 5 * 60_000;

const memoryFile = () => path.join(/* turbopackIgnore: true */ runtimePaths().cache, "voice-gpus.json");
const keyOf = (gpu: Gpu) => `${gpu.name} | ${gpu.driver}`;
// zonos_engine.py writes it when the GPU fails in the middle of a narration.
const failedFile = (key: string) => path.join(/* turbopackIgnore: true */ runtimePaths().cache, `voice-gpu-failed-${shortDigest(key)}.json`);

function readJson<T>(file: string): T | null {
	try { return JSON.parse(fs.readFileSync(file, "utf8")) as T; } catch { return null; }
}

function readMemory(): Memory {
	const engine = pin()?.sha256 ?? "";
	const saved = readJson<Memory>(memoryFile());
	return saved?.engine === engine && saved.gpus ? saved : { engine, gpus: {} };
}

/** The engine's last line of output, as JSON. Rejects when it fails, crashes or takes too long. */
export function askVoiceEngine<T>(args: string[], o: { timeoutMs: number; signal?: AbortSignal; exitCodes?: number[] }): Promise<T> {
	const p = runtimePaths();
	return new Promise((resolve, reject) => {
		if (o.signal?.aborted) return reject(o.signal.reason);
		// Its own folder: ggml never looks for libraries in a video's.
		const child = spawn(/* turbopackIgnore: true */ voiceEngineProgram(p), args, { cwd: voiceEngineDir(p), env: toolEnv(withoutSecrets(process.env) as NodeJS.ProcessEnv), stdio: ["ignore", "pipe", "pipe"], ...OWN_GROUP });
		let stdout = "";
		let stderr = "";
		let late = false;
		child.stdout.setEncoding("utf8").on("data", (c: string) => { stdout = (stdout + c).slice(-100_000); });
		child.stderr.setEncoding("utf8").on("data", (c: string) => { stderr = (stderr + c).slice(-20_000); });
		const kill = () => killTree(child);
		const timer = setTimeout(() => { late = true; kill(); }, o.timeoutMs);
		o.signal?.addEventListener("abort", kill, { once: true });
		const done = () => { clearTimeout(timer); o.signal?.removeEventListener("abort", kill); };
		child.on("error", (e) => { done(); reject(e); });
		child.on("close", (code, signal) => {
			done();
			if (o.signal?.aborted) return reject(o.signal.reason);
			const last = (s: string) => s.trim().split("\n").filter(Boolean).at(-1) ?? "";
			if (late) return reject(new Error("the voice engine took too long"));
			if (!(o.exitCodes ?? [0]).includes(code ?? -1)) return reject(new Error(last(stderr) || `the voice engine stopped (${code ?? signal})`));
			try { resolve(JSON.parse(last(stdout)) as T); } catch { reject(new Error(last(stderr) || "the voice engine said nothing")); }
		});
	});
}

type Check = { ok: boolean; speed: number; cpuSpeed: number; error: string };

async function checkGpu(gpu: Gpu, before: Verdict | undefined, signal: AbortSignal): Promise<Verdict> {
	const failures = (before?.failures ?? 0) + 1;
	try {
		const r = await askVoiceEngine<Check>(["check", "--json", toolPaths().zonosModel, gpu.id], { timeoutMs: CHECK_MS, signal, exitCodes: [0, 1] });
		const { speed, cpuSpeed } = r;
		if (!r.ok) return { ok: false, failures, why: r.error || "it doesn't match the processor", speed, cpuSpeed };
		if (speed < cpuSpeed * FAST_ENOUGH) return { ok: false, failures: MAX_FAILURES, why: "slower than the processor", slower: true, speed, cpuSpeed };
		return { ok: true, failures: before?.failures ?? 0, speed, cpuSpeed };
	} catch (error) {
		signal.throwIfAborted();
		return { ok: false, failures, why: error instanceof Error ? error.message : String(error) };
	}
}

async function find(signal: AbortSignal): Promise<VoiceDevice & { key?: string }> {
	let gpus: Gpu[];
	try {
		gpus = await askVoiceEngine<Gpu[]>(["devices"], { timeoutMs: LIST_MS, signal });
	} catch (error) {
		signal.throwIfAborted();
		console.warn("[voices] couldn't look for graphics cards:", error);
		return PROCESSOR;
	}
	const memory = readMemory();
	const save = () => { fs.mkdirSync(path.dirname(memoryFile()), { recursive: true }); writeFileAtomicSync(memoryFile(), `${JSON.stringify(memory, null, "\t")}\n`); };
	let slower: string | undefined;
	for (const gpu of gpus) {
		const key = keyOf(gpu);
		const failed = readJson<{ why?: string }>(failedFile(key));
		if (failed) {
			memory.gpus[key] = { ...memory.gpus[key], ok: false, failures: (memory.gpus[key]?.failures ?? 0) + 1, why: failed.why };
			save();
			fs.rmSync(failedFile(key), { force: true });
		}
		let verdict = memory.gpus[key];
		if (!verdict || (!verdict.ok && verdict.failures < MAX_FAILURES)) {
			verdict = memory.gpus[key] = await checkGpu(gpu, verdict, signal);
			save();
			console.log(`[voices] ${key}: ${verdict.ok ? "works" : `not used, ${verdict.why}`}${verdict.speed ? ` (${verdict.speed.toFixed(1)}x real time, the processor ${verdict.cpuSpeed?.toFixed(1)}x)` : ""}`);
		}
		if (verdict.ok) return { id: gpu.id, name: gpu.name, key };
		if (verdict.slower) slower ??= gpu.name;
	}
	return { ...PROCESSOR, slower };
}

// globalThis: Next dev gives each route its own module copy, and two checks at once would slow each other down.
type Search = { result: ReturnType<typeof find>; abort: AbortController; waiting: number };
const g = globalThis as typeof globalThis & { __jltVoiceDevice?: Search | null };

/** Looks for it (seconds), or checks a new GPU first (a minute or so). Stopped once nobody waits for it. */
export async function voiceDevice(signal?: AbortSignal): Promise<VoiceDevice & { key?: string }> {
	signal?.throwIfAborted();
	if (!g.__jltVoiceDevice) {
		const abort = new AbortController();
		const search: Search = { result: find(abort.signal), abort, waiting: 0 };
		g.__jltVoiceDevice = search;
		const over = () => { if (g.__jltVoiceDevice === search) g.__jltVoiceDevice = null; };
		search.result.then(over, over);
	}
	const search = g.__jltVoiceDevice;
	search.waiting++;
	let stop: (() => void) | undefined;
	try {
		return await Promise.race([search.result, new Promise<never>((_, reject) => {
			stop = () => reject(signal!.reason);
			signal?.addEventListener("abort", stop, { once: true });
		})]);
	} finally {
		if (stop) signal?.removeEventListener("abort", stop);
		if (--search.waiting === 0 && signal?.aborted) {
			if (g.__jltVoiceDevice === search) g.__jltVoiceDevice = null;
			search.abort.abort(signal.reason);
		}
	}
}

/** What tts_zonos.py needs beyond the Mac's: nothing on a Mac. */
export async function narrationEngine(signal?: AbortSignal): Promise<{ engine?: { program: string; device: string; packages: string | null; failed: string | null } }> {
	if (!usesVoiceEngine()) return {};
	const p = runtimePaths();
	const { id, key } = await voiceDevice(signal);
	return { engine: { program: voiceEngineProgram(p), device: id, packages: toolPaths(p).own.clonePython ? null : p.zonosEnv, failed: key ? failedFile(key) : null } };
}
