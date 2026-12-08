import { spawnSync, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { FEATURE_PLATFORMS, type Feature, type RuntimePlatform } from "../../core/runtime-status.ts";
export type { RuntimePlatform } from "../../core/runtime-status.ts";

// Everything that differs by operating system and isn't one piece's own business.

export function runtimePlatform(platform: string = process.platform, arch: string = process.arch): RuntimePlatform | null {
	if (platform === "darwin" && arch === "arm64") return "mac-arm64";
	if (platform === "linux" && arch === "x64") return "linux-x64";
	if (platform === "win32" && arch === "x64") return "win-x64";
	return null;
}

export function featureSupported(feature: Feature, platform = runtimePlatform()): boolean {
	return platform !== null && FEATURE_PLATFORMS[feature].includes(platform);
}

// An unsupported computer gets the Mac's value: its pieces are listed but never installed.
export function forPlatform<T>(by: Record<RuntimePlatform, T>, platform = runtimePlatform()): T {
	return by[platform ?? "mac-arm64"];
}

const WINDOWS = process.platform === "win32";

export const exe = (name: string): string => (WINDOWS ? `${name}.exe` : name);

export const venvPython = (env: string): string => (WINDOWS ? path.join(env, "Scripts", "python.exe") : path.join(env, "bin", "python"));

// Removes PATH, however it is spelled, and returns it. Windows says `Path` and ignores case, but a
// copied environment is a plain object, where `PATH` beside `Path` would be a second entry.
export function takePath(env: NodeJS.ProcessEnv): string | undefined {
	let value: string | undefined;
	for (const k of Object.keys(env)) {
		if (k !== "PATH" && !(WINDOWS && k.toUpperCase() === "PATH")) continue;
		value ??= env[k];
		delete env[k];
	}
	return value;
}

// Through links, and on Windows through slashes, letter case and 8.3 names.
export function isUnder(file: string, dir: string): boolean {
	try {
		const rel = path.relative(fs.realpathSync.native(dir), fs.realpathSync.native(file));
		return rel !== "" && rel.split(path.sep)[0] !== ".." && !path.isAbsolute(rel);
	} catch {
		return false;
	}
}

const plain = new Map<string, string>();
const ASCII = /^[ -~]*$/;

// On Windows, LaTeX's Perl scripts can't open folders whose names have letters like ë or 学, and the account's
// name is in every path. So such a path is given by its 8.3 name, up to the last of those folders (the rest may
// not exist yet). A drive can have 8.3 names turned off; the path then stays as it is.
export function plainPath(p: string): string {
	if (!WINDOWS || ASCII.test(p)) return p;
	const known = plain.get(p);
	if (known) return known;
	const parts = path.resolve(/* turbopackIgnore: true */ p).split(path.sep);
	const end = parts.findLastIndex((x) => !ASCII.test(x)) + 1;
	const long = parts.slice(0, end).join(path.sep);
	if (!fs.existsSync(/* turbopackIgnore: true */ long)) return p;
	const { stdout } = spawnSync(process.env.ComSpec ?? "cmd.exe", ["/d", "/c", 'for %I in ("%JLT_LONG%") do @echo %~sI'], {
		env: { ...process.env, JLT_LONG: long }, encoding: "latin1", windowsHide: true, windowsVerbatimArguments: true,
	});
	const short = stdout?.trim() ?? "";
	const out = /^[A-Za-z]:\\[ -~]+$/.test(short) && fs.existsSync(/* turbopackIgnore: true */ short) ? [short, ...parts.slice(end)].join(path.sep) : p;
	plain.set(p, out);
	return out;
}

const HELD_FOR_MS = 10_000;

// Windows refuses to rename or replace what antivirus or another process holds open, which is usual
// for a moment after a file is written. Synchronous, like the calls it retries.
export function whileHeld<T>(act: () => T): T {
	const deadline = Date.now() + HELD_FOR_MS;
	for (let delay = 10; ; delay = Math.min(delay * 2, 500)) {
		try {
			return act();
		} catch (error) {
			const held = ["EPERM", "EACCES", "EBUSY", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code ?? "");
			if (!WINDOWS || !held || Date.now() >= deadline) throw error;
			Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delay);
		}
	}
}

export function removeTree(p: string): void {
	fs.rmSync(p, { recursive: true, force: true, ...(WINDOWS ? { maxRetries: 8, retryDelay: 100 } : {}) });
}

// Its own process group, so killTree also ends what it starts. Windows has no groups, and
// `detached` would open a console window there; taskkill walks the tree instead.
export const OWN_GROUP = { detached: !WINDOWS, windowsHide: true } as const;

// Synchronous so a signal handler can call it. The child must be spawned with OWN_GROUP.
export function killTree(child: ChildProcess): void {
	if (child.pid && child.exitCode === null && WINDOWS) {
		const taskkill = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");
		spawnSync(taskkill, ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true, timeout: 10_000 });
	} else if (child.pid && !WINDOWS) {
		try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ }
	}
	try { child.kill("SIGKILL"); } catch { /* gone */ }
}
