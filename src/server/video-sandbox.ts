import { spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PATHS, ROOT } from "../../config.ts";
import { runtimePaths, runtimeRoot, runtimeSupported, type RuntimePaths } from "./runtime/paths.ts";
import { killTree, OWN_GROUP, plainFolder } from "./runtime/platform.ts";
import { linuxConfig, linuxFonts } from "./video-sandbox-linux.ts";
import { windowsConfig, windowsFonts, windowsKey, windowsRoot, type WindowsFolders } from "./video-sandbox-windows.ts";

// Model-written Python may write only its video's folder and a per-run temp folder, has no network,
// reads only what rendering needs, and never sees an API key. On the Mac sandbox-exec does that, on
// Linux and Windows a launcher in python/sandbox. Where it can't be set up, the code doesn't run.

const MAC = process.platform === "darwin";
const LINUX = process.platform === "linux";
const WINDOWS = process.platform === "win32";

/** The sandbox couldn't be set up, so nothing ran. */
export class SandboxError extends Error {}

export function toolsRoot(): string {
	return path.join(/* turbopackIgnore: true */ ROOT, "python");
}

const launchers = () => path.join(/* turbopackIgnore: true */ toolsRoot(), "sandbox");

const SECRET = /KEY|TOKEN|SECRET|PASSWORD|AUTH|COOKIE|CREDENTIAL/i;

export type Env = Record<string, string | undefined>;

const SYSTEM_BIN = WINDOWS ? [path.join(windowsRoot(), "System32"), windowsRoot()] : ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];

// Linux and Windows pass only these on, since a key can be in a variable of any name.
const KEPT = WINDOWS
	? /^(SYSTEMROOT|WINDIR|SYSTEMDRIVE|COMSPEC|PATHEXT|OS|NUMBER_OF_PROCESSORS|PROCESSOR_\w+|PROGRAMDATA|PROGRAMFILES|USERPROFILE|USERNAME|HOMEDRIVE|HOMEPATH)$/i
	: /^(HOME|USER|LOGNAME|LANG|LANGUAGE|LC_[A-Z]+|TZ)$/;

// On Apple silicon the runtime brings its own tools, so sandboxed code may not read or run these,
// even under /usr and /Library/Frameworks, which it otherwise reads.
export const FOREIGN_TOOLS = ["/usr/local", "/Library/TeX", "/opt/homebrew", "/Library/Frameworks/Python.framework"];

// Symlinks resolved and letter case as on disk, via the nearest existing parent for a missing path.
function realish(p: string): string {
	try {
		return fs.realpathSync.native(p);
	} catch {
		const parent = path.dirname(p);
		return parent === p ? p : path.join(realish(parent), path.basename(p));
	}
}

export function withoutSecrets(env: Env): Env {
	const out: Env = {};
	for (const [k, v] of Object.entries(env)) {
		if (v === undefined || SECRET.test(k) || k.startsWith("LH_") || k.startsWith("npm_")) continue;
		// Windows calls it Path; a copy of the environment must not end up with both.
		out[WINDOWS && k.toUpperCase() === "PATH" ? "PATH" : k] = v;
	}
	return out;
}

// Caches go in the run's temp folder because the sandbox can't write the runtime.
export function scrubbedEnv(env: Env, tmpDir: string, p: RuntimePaths = runtimePaths(), supported = runtimeSupported(), bins: string[] = []): Env {
	const out = withoutSecrets(env);
	if (!MAC) for (const k of Object.keys(out)) if (!KEPT.test(k)) delete out[k];
	const extra = [...bins, p.bin, p.texBin];
	// Apple silicon: nothing may fall back to MacTeX or Homebrew.
	const rest = supported || !MAC ? SYSTEM_BIN : (env.PATH ?? "/usr/bin:/bin").split(path.delimiter).filter((d) => !extra.includes(d));
	out.PATH = [...extra, ...rest].join(path.delimiter);
	out.TMPDIR = tmpDir;
	out.MPLCONFIGDIR = tmpDir;
	out.XDG_CACHE_HOME = tmpDir;
	out.TEXMFVAR = tmpDir;
	out.TEXMFCONFIG = tmpDir;
	out.PYTHONDONTWRITEBYTECODE = "1";
	if (LINUX) {
		out.XDG_CONFIG_HOME = tmpDir;
		// Kept between a video's runs: fontconfig would look through every font again each time.
		out.XDG_CACHE_HOME = path.join(path.dirname(tmpDir), ".cache");
	}
	if (WINDOWS) {
		for (const k of ["TEMP", "TMP", "APPDATA", "LOCALAPPDATA"]) out[k] = tmpDir;
		out.SystemRoot = windowsRoot(); // Python doesn't start without it.
		out.PYTHONUTF8 = "1"; // As on the Mac; Windows would use its old code page.
		out.PYTHONPATH = path.join(launchers(), "site");
	}
	return out;
}

const q = (p: string) => JSON.stringify(p);

// These hand work to launchd or another app, which would run outside the sandbox.
const LAUNCHERS = `(deny process-exec ${["/usr/bin/open", "/usr/bin/osascript", "/usr/bin/automator", "/usr/bin/shortcuts", "/usr/bin/lsappinfo", "/usr/bin/security", "/bin/launchctl"].map((b) => `(literal ${q(b)})`).join(" ")})`;

// Folders no install root may be or contain.
const PROTECTED = () => WINDOWS ? [
	os.homedir(), windowsRoot(), path.join(os.homedir(), "AppData", "Local", "Programs"),
	...["ProgramFiles", "ProgramFiles(x86)", "ProgramData", "PUBLIC", "APPDATA", "LOCALAPPDATA"].flatMap((k) => process.env[k] ?? []),
	os.tmpdir(), ROOT, runtimeRoot(), PATHS.data,
] : LINUX ? [
	os.homedir(), "/home", "/root", "/etc", "/var", "/opt", "/srv", "/mnt", "/media", "/run", "/proc", "/sys", "/dev", "/boot", "/tmp", "/snap",
	os.tmpdir(), ROOT, runtimeRoot(), PATHS.data,
] : [
	"/", os.homedir(), "/usr", "/usr/local", "/bin", "/sbin", "/System", "/Library", "/private", "/opt", "/opt/homebrew", "/Applications", "/Users", "/Volumes",
	"/private/var", "/private/tmp", "/private/etc", "/var", "/tmp", "/etc",
	...FOREIGN_TOOLS, ROOT, runtimeRoot(), PATHS.data,
];

// Folders no install root may be inside. /System/Volumes/Data is another name for the whole disk.
const NOT_INSIDE = () => WINDOWS ? [windowsRoot(), os.tmpdir(), ROOT, runtimeRoot(), PATHS.data]
	: LINUX ? ["/etc", "/var", "/run", "/proc", "/sys", "/dev", "/tmp", "/boot", "/root", os.tmpdir(), ROOT, runtimeRoot(), PATHS.data]
	: [os.tmpdir(), "/private/tmp", "/private/var", "/System/Volumes/Data", ROOT, runtimeRoot(), PATHS.data];

// Ignores letter case where the disk and the sandbox do.
const fold = (p: string) => (LINUX ? p : p.toLowerCase());
const inside = (p: string, dir: string) => {
	const a = fold(p), b = fold(dir);
	return a === b || a.startsWith(b.endsWith(path.sep) ? b : `${b}${path.sep}`);
};

const TOOLS = ["python3", "ffmpeg", "ffprobe", "latex", "kpsewhich", "dvisvgm"];
const PYTHON_N = /^python3\.\d+$/;
const LIBRARY = LINUX ? /\.so(\.\d+)*$/ : /\.(dylib|so)$/;

const names = (dir: string): fs.Dirent[] => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const isFile = (p: string, executable: boolean): boolean => {
	// Windows has no execute bit; the name says it.
	try { const st = fs.statSync(WINDOWS && executable ? `${p}.exe` : p); return st.isFile() && (!executable || WINDOWS || (st.mode & 0o111) !== 0); } catch { return false; }
};

// Looks only at <root>, <root>/bin, <root>/bin/<one folder> (TeX's arch folder) and <root>/lib,
// so a parent of an install doesn't count. Folder links aren't followed; a link to the program is.
// On Windows also <root>/Scripts (a Python environment's) and python.exe, which has no version in its name.
function isInstallPrefix(root: string): boolean {
	if (WINDOWS && ["", "Scripts", "bin"].some((d) => isFile(path.join(root, d, "python"), true))) return true;
	const bin = path.join(root, "bin");
	const binNames = names(bin);
	const inBin = [...TOOLS, ...binNames.filter((e) => PYTHON_N.test(e.name)).map((e) => e.name)];
	const archDirs = binNames.filter((e) => e.isDirectory()).map((e) => path.join(bin, e.name));
	if (TOOLS.some((n) => isFile(path.join(root, n), true))) return true;
	if (inBin.some((n) => isFile(path.join(bin, n), true))) return true;
	if (archDirs.some((dir) => TOOLS.some((n) => isFile(path.join(dir, n), true)))) return true;
	const lib = path.join(root, "lib");
	return names(lib).some((e) => LIBRARY.test(e.name) && isFile(path.join(lib, e.name), false));
}

// Throws for anything that would open up far more than a tool.
export function installRoot(root: string): string {
	const real = realish(root);
	const refuse = () => new Error(`The sandbox won't open ${real} to your tools: point at the tool's own install folder instead.`);
	if (path.dirname(real) === real) throw refuse();
	for (const p of PROTECTED()) if (inside(p, real) || inside(realish(p), real)) throw refuse();
	for (const p of NOT_INSIDE()) if (inside(real, p) || inside(real, realish(p))) throw refuse();
	const home = realish(os.homedir());
	if (inside(real, home) && path.relative(home.toLowerCase(), real.toLowerCase()).split(path.sep).length < 2) throw refuse();
	const users = MAC ? "/Users" : LINUX ? "/home" : path.dirname(home);
	const user = inside(real, users) ? path.relative(fold(users), fold(real)).split(path.sep)[0] : undefined;
	if (user !== undefined && (user === "shared" || !inside(real, home))) throw refuse();
	let folder = false;
	try { folder = fs.statSync(real).isDirectory(); } catch { /* missing */ }
	if (!folder || !isInstallPrefix(real)) throw refuse();
	return real;
}

// Running a program needs no read permission, so exec is denied too. The user's own roots are then
// re-allowed and launchers denied again. These come last because SBPL's last matching rule wins.
export function sandboxDenied(allowRoots: string[], supported = runtimeSupported()): string[] {
	const roots = [...new Set(allowRoots.map(installRoot))];
	if (!supported) return [];
	const subpaths = (ps: string[]) => ps.map((p) => `(subpath ${q(p)})`).join(" ");
	return [
		`(deny file-read* process-exec ${subpaths(FOREIGN_TOOLS)})`,
		...(roots.length ? [`(allow file-read* process-exec ${subpaths(roots)})`, LAUNCHERS] : []),
	];
}

// A `listable` folder's names may be listed but its files not read (Python lists python/ to find video_utils).
export function sandboxProfile(o: { writable: string[]; readable: string[]; listable?: string[]; closing?: string[] }): string {
	const read = [
		"/usr", "/bin", "/sbin", "/System", "/Library/Frameworks", "/Library/Fonts", ...(o.closing?.length ? [] : ["/Library/TeX", "/usr/local/texlive"]),
		"/private/etc", "/private/var/db/timezone", "/private/var/db/dyld", "/etc", "/var/db/timezone", "/dev",
		...o.readable,
	];
	return [
		"(version 1)",
		"(deny default)",
		"(allow process-exec process-fork)",
		// Stop ends the process group, so nothing may leave it: setpgid, setsid and posix_spawn, which can do either.
		// Without posix_spawn, os.system fails; subprocess works.
		"(deny syscall-unix (syscall-number 82 147 244))",
		LAUNCHERS,
		"(allow signal (target same-sandbox))",
		"(allow sysctl-read)",
		// kern.procargs2 gives the environment, keys included, of the user's other programs. It takes both
		// rules, and a session of its own (OWN_GROUP), to stop that.
		'(deny sysctl-read (sysctl-name-prefix "kern.procargs"))',
		"(deny process-info* (target others))",
		"(allow mach-lookup)",
		// Services that reach beyond the run: the clipboard (read and replaced), opening apps and URLs, Apple
		// Events to other apps, the keychain, and the screen. Nothing a render uses.
		`(deny mach-lookup ${["com.apple.pasteboard.1", "com.apple.coreservices.launchservicesd", "com.apple.coreservices.appleevents", "com.apple.SecurityServer"].map((s) => `(global-name ${q(s)})`).join(" ")} (global-name-prefix "com.apple.windowserver"))`,
		"(allow ipc-posix-shm)",
		"(allow iokit-open)",
		"(allow file-read-metadata)",
		`(allow file-read* (literal "/") ${read.map((p) => `(subpath ${q(p)})`).join(" ")})`,
		...(o.listable?.length ? [`(allow file-read-data ${o.listable.map((p) => `(literal ${q(p)})`).join(" ")})`] : []),
		`(allow file-read* file-write* ${o.writable.map((p) => `(subpath ${q(p)})`).join(" ")} (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (literal "/dev/dtracehelper"))`,
		// The app writes, reads and deletes in the writable folders outside the sandbox, so code in it may not
		// plant a link there (or replace the folder itself with one) to steer those steps elsewhere.
		"(deny file-write-create (vnode-type SYMLINK))",
		"(deny file-link)",
		...(o.closing ?? []),
	].join("\n");
}

// Realpath'd because the sandbox matches real paths (the runtime can be a link to another disk).
export function sandboxReadable(extra: string[] = [], p: RuntimePaths = runtimePaths()): string[] {
	const fonts = LINUX ? linuxFonts() : [path.join(os.homedir(), "Library", "Fonts")];
	return [p.pythonInstalls, p.videoEnv, path.join(toolsRoot(), "video_utils"), p.texRoot, p.bin, ...fonts, ...extra].map(realish);
}

function windowsFolders(o: Pick<SandboxRun, "writeDir" | "readable" | "allowRoots">, p: RuntimePaths = runtimePaths()): WindowsFolders {
	return {
		write: realish(o.writeDir),
		trees: [p.pythonInstalls, p.videoEnv, p.texRoot, ...(o.readable ?? []), ...(o.allowRoots ?? []).map(installRoot)].map(realish),
		files: [path.join(toolsRoot(), "video_utils"), p.bin, ...windowsFonts()].map(realish),
		listable: [realish(toolsRoot())],
	};
}

export type SandboxResult = { code: number | null; stdout: string; stderr: string; denied: string[]; timedOut: boolean };

// Python quotes a path as it would in code. Windows says "Access is denied" in the user's language, so go by the number.
const DENIED = /\[(?:Errno 1|Errno 13|WinError 5)\][^\n]*?: ('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")(?: -> ('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"))?/g;
const LAUNCHER_DENIED = /^jlt-sandbox: Permission denied: '(.+)'$/gm;

export function deniedPaths(stderr: string): string[] {
	const out = new Set<string>();
	if (!MAC) {
		const unquoted = (q: string) => q.slice(1, -1).replace(/\\(.)/g, "$1");
		for (const m of stderr.matchAll(DENIED)) for (const p of m.slice(1)) if (p) out.add(unquoted(p));
		for (const m of stderr.matchAll(LAUNCHER_DENIED)) out.add(unquoted(`'${m[1]!}'`));
		return [...out];
	}
	for (const m of stderr.matchAll(/(?:Operation not permitted|Permission denied):\s*'([^']+)'/g)) out.add(m[1]!);
	for (const m of stderr.matchAll(/deny\(\d+\)\s+file-[a-z-]+\s+(\S+)/g)) out.add(m[1]!);
	return [...out];
}

const tail = (s: string, n = 200_000) => (s.length > n ? s.slice(-n) : s);

/** `writeDir` is a video's intermediate/ folder, never its record, sources or final files. */
export type SandboxRun = { cwd: string; writeDir: string; timeoutMs: number; signal?: AbortSignal; onChild?(child: ChildProcess): void; readable?: string[]; allowRoots?: string[]; bins?: string[] };

// What the launchers in python/sandbox say when they won't start the program.
const REFUSED = 125;
const REFUSAL = /^jlt-sandbox: (?!Permission denied)(.+)$/m;

/** args[0] is a Python; on Linux and Windows the launcher runs on it too. */
export async function runSandboxed(args: string[], o: SandboxRun): Promise<SandboxResult> {
	if (MAC) {
		const profile = sandboxProfile({ writable: [...new Set([fs.realpathSync(o.writeDir), o.writeDir])], readable: sandboxReadable(o.readable), listable: [realish(toolsRoot())], closing: sandboxDenied(o.allowRoots ?? []) });
		return inTempFolder(o, (env) => start("/usr/bin/sandbox-exec", ["-p", profile, ...args], o, { cwd: o.cwd, env }));
	}
	if (WINDOWS) await openToWindowsSandbox(args[0]!, o);
	return launch(args[0]!, args, o);
}

/** Confirms the sandbox works on this computer, so a video fails before it has cost anything. Throws SandboxError. */
export async function checkSandbox(python: string, o: Omit<SandboxRun, "cwd" | "timeoutMs">): Promise<void> {
	if (MAC) return;
	const run = { ...o, cwd: o.writeDir, timeoutMs: OPENING_MS };
	await (WINDOWS ? openToWindowsSandbox(python, run) : launch(python, [], run));
}

// Opening a new install's 50,000 files to the sandbox takes a while, so it happens before a run's time starts.
const OPENING_MS = 15 * 60_000;
const opened = new Map<string, Promise<void>>();

async function openToWindowsSandbox(python: string, o: SandboxRun): Promise<void> {
	const key = windowsKey(windowsFolders(o));
	let opening = opened.get(key);
	if (!opening) {
		opening = launch(python, [], { ...o, cwd: o.writeDir, timeoutMs: OPENING_MS }).then(() => undefined);
		opened.set(key, opening);
		opening.catch(() => opened.delete(key));
	}
	await opening;
}

// With no args: sets the sandbox up, tries its walls, and runs nothing.
async function launch(python: string, args: string[], o: SandboxRun): Promise<SandboxResult> {
	if (!LINUX && !WINDOWS) throw new SandboxError("Videos don't run on this computer.");
	if (o.signal?.aborted) throw new Error("aborted");
	const write = realish(o.writeDir);
	// -I and -S: nothing from the environment or the Python's own packages loads before the walls are up.
	const flags = ["-I", "-S", "-B", "-X", "utf8"];
	const r = await inTempFolder(o, (env) => {
		if (LINUX) {
			const readable = [...sandboxReadable(o.readable), ...(o.allowRoots ?? []).map(installRoot)].filter((p) => !inside(realish(os.homedir()), p));
			return start(python, [...flags, path.join(launchers(), "linux.py"), linuxConfig({ write, readable, listable: [realish(toolsRoot())] }), ...args], o, { cwd: o.cwd, env });
		}
		// dvisvgm can't write where a folder above has letters like ë or 学.
		const input = windowsConfig({ ...windowsFolders(o), args, cwd: plainFolder(realish(o.cwd)), env });
		// Not in the video's folder, where a planted DLL could load into the launcher.
		return start(python, [...flags, path.join(launchers(), "windows.py")], o, { cwd: launchers(), env, input });
	});
	const refusal = r.code === REFUSED ? REFUSAL.exec(r.stderr)?.[1] : undefined;
	if (refusal) throw new SandboxError(refusal);
	if (args.length === 0 && r.code !== 0) throw new SandboxError(r.timedOut ? "Setting up the video sandbox took too long." : `The video sandbox didn't start: ${r.stderr.trim().split("\n").at(-1) || `exit ${r.code}`}`);
	// Windows gives the same error for a file in use or a folder opened as a file, so a path the run may write isn't a refusal.
	// The run chose these paths, so they are only compared: looking one up could reach another program or computer for it.
	const cwd = realish(o.cwd);
	const mine = r.denied.length ? [write, plainFolder(write)] : [];
	return { ...r, denied: r.denied.filter((p) => !mine.some((dir) => inside(path.resolve(/* turbopackIgnore: true */ cwd, p), dir))) };
}

// On Windows, Electron's rmSync follows a folder link and empties what it points at.
function dropLinks(p: string): void {
	const st = fs.lstatSync(p, { throwIfNoEntry: false });
	if (st?.isSymbolicLink()) {
		try { fs.unlinkSync(p); } catch { fs.rmdirSync(p); }
	} else if (st?.isDirectory()) {
		for (const e of fs.readdirSync(p)) dropLinks(path.join(p, e));
	}
}

/** Deletes `p`, in (or the same as) `folder`, which sandboxed code writes and could have left links in. */
export function removeWritten(p: string, folder: string): void {
	if (WINDOWS) dropLinks(folder);
	// Windows can hold a file for a moment after its program is gone.
	fs.rmSync(p, { recursive: true, force: true, ...(WINDOWS ? { maxRetries: 10, retryDelay: 100 } : {}) });
}

async function inTempFolder(o: SandboxRun, run: (env: NodeJS.ProcessEnv) => Promise<SandboxResult>): Promise<SandboxResult> {
	const tmpDir = fs.mkdtempSync(path.join(MAC ? o.writeDir : realish(o.writeDir), ".run-"));
	try {
		return await run(scrubbedEnv(process.env, tmpDir, runtimePaths(), runtimeSupported(), o.bins) as NodeJS.ProcessEnv);
	} finally {
		removeWritten(tmpDir, tmpDir);
	}
}

function start(cmd: string, args: string[], o: SandboxRun, s: { cwd: string; env: NodeJS.ProcessEnv; input?: string }): Promise<SandboxResult> {
	return new Promise((resolve) => {
		const child = spawn(cmd, args, { cwd: s.cwd, env: s.env, stdio: [s.input === undefined ? "ignore" : "pipe", "pipe", "pipe"], ...OWN_GROUP });
		o.onChild?.(child);
		let stdout = "";
		let stderr = "";
		let timedOut = false;
		child.stdout!.setEncoding("utf8").on("data", (c: string) => { stdout = tail(stdout + c); });
		child.stderr!.setEncoding("utf8").on("data", (c: string) => { stderr = tail(stderr + c); });
		child.stdin?.on("error", () => { /* it ended first, and says why */ }).end(s.input);
		const kill = () => killTree(child);
		// What the program left running. On Windows the launcher does this.
		if (!WINDOWS) child.on("exit", kill);
		const timer = setTimeout(() => { timedOut = true; kill(); }, o.timeoutMs);
		const onAbort = () => kill();
		o.signal?.addEventListener("abort", onAbort, { once: true });
		const done = (code: number | null) => {
			clearTimeout(timer);
			o.signal?.removeEventListener("abort", onAbort);
			resolve({ code, stdout, stderr, denied: deniedPaths(stderr), timedOut });
		};
		child.on("error", (e) => { stderr += `\n${e.message}`; done(null); });
		child.on("close", (code) => done(code));
	});
}
