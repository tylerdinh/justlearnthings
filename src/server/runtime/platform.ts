import { spawnSync, type ChildProcess } from "node:child_process";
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
