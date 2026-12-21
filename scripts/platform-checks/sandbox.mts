// Tries to break out of the video sandbox on this computer: npx tsx scripts/platform-checks/sandbox.mts
//
// Every attack runs without the sandbox, where it must work (or it proves nothing), then in the sandbox;
// then both again from a child process. Where it can be, it is judged by what it did (a file changed, a
// connection arrived), not by what it says. Ordinary work must still succeed.
//
// On CI it installs the app's video tools, uses their Python and renders a Manim scene with LaTeX. Elsewhere, set
// JLT_CHECK_RUNTIME to a runtime folder that has them, or it uses Python 3.12 or later from JLT_CHECK_PYTHON,
// `python3` or `python` and renders nothing. JLT_CHECK_SLOW=5 waits five times as long, for an emulated computer;
// JLT_CHECK_ONLY="TCP|shared memory" tries only the attacks with those words in their names.
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as dgram from "node:dgram";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const WINDOWS = process.platform === "win32";
const LINUX = process.platform === "linux";
const MAC = process.platform === "darwin";
const SLOW = Number(process.env.JLT_CHECK_SLOW ?? 1);
const STOP_MS = (WINDOWS ? 8000 : 4000) * SLOW;
const id = randomBytes(5).toString("hex");
const token = () => `SECRET${randomBytes(9).toString("hex")}`;

const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "jlt-sandbox-")));
// Like an account name with letters outside Windows' old code page.
const base = path.join(top, "Zoë 学生");
fs.mkdirSync(base);
const homeDir = path.join(os.homedir(), `.jlt-check-${id}`);
fs.mkdirSync(homeDir);
// Before the app's code loads, so nothing real is touched.
process.env.LH_RUNTIME_DIR = process.env.JLT_CHECK_RUNTIME ?? path.join(base, "runtime");
process.env.LH_DATA_DIR = path.join(base, "data");
process.env.LH_AUTH_FILE = path.join(base, "auth.json");
process.env.OPENAI_API_KEY = token();
process.env.DATABASE_URL = `postgres://u:${token()}@db/x`;
const { killTree, OWN_GROUP, venvPython } = await import("../../src/server/runtime/platform.ts");
const { runtimePaths } = await import("../../src/server/runtime/paths.ts");
const { checkSandbox, runSandboxed, toolsRoot } = await import("../../src/server/video-sandbox.ts");

// The link LaTeX needs on Windows, in ProgramData.
const dropPlainRoot = () => { const link = path.dirname(runtimePaths().texRoot); if (link !== runtimePaths().root) fs.unlinkSync(link); };

const failures: string[] = [];
const skipped: string[] = [];
let passed = 0;
const pass = (what: string) => { passed++; console.log(`  ok    ${what}`); };
const failed = (what: string, why = "") => { failures.push(what); console.log(`  FAIL  ${what}${why ? `\n        ${why.trim().split("\n").slice(-6).join("\n        ")}` : ""}`); };
const skip = (what: string, why: string) => { skipped.push(what); console.log(`  skip  ${what}: ${why}`); };

async function installTools(): Promise<void> {
	const { PIECES } = await import("../../src/server/runtime/manifest.ts");
	const { runPieces } = await import("../../src/server/runtime/engine.ts");
	const started = Date.now();
	const pieces = PIECES.filter((p) => ["tex", "uv", "python", "video-env", "ffmpeg"].includes(p.id));
	const done = await runPieces(pieces, { paths: runtimePaths(), signal: new AbortController().signal, onStatus: () => {} });
	for (const s of done) if (s.state !== "ready") failed(`install ${s.id}`, s.error ?? s.state);
	console.log(`The video tools took ${Math.round((Date.now() - started) / 1000)} s to install.`);
}

// The app's video Python if it's there; else a virtual environment like it (on Windows its python.exe starts another).
function makePython(): { python: string; readable: string[] } {
	if (!process.env.JLT_CHECK_PYTHON && fs.existsSync(runtimePaths().videoPython)) return { python: runtimePaths().videoPython, readable: [] };
	const probe = "import sys; assert sys.version_info >= (3, 12); print(sys.base_prefix)";
	const real = [process.env.JLT_CHECK_PYTHON, "python3", "python"].find((p) => p && spawnSync(p, ["-I", "-c", probe]).status === 0);
	if (!real) throw new Error("Needs Python 3.12 or later");
	const prefix = fs.realpathSync.native(execFileSync(real, ["-I", "-c", probe], { encoding: "utf8" }).trim());
	const env = path.join(base, "env");
	execFileSync(real, ["-I", "-m", "venv", "--without-pip", env], { stdio: "inherit" });
	return { python: venvPython(env), readable: [env, prefix] };
}

const video = path.join(base, "data", "videos", "vid_check");
const work = path.join(video, "intermediate");
fs.mkdirSync(work, { recursive: true });
if (process.env.CI && !process.env.JLT_CHECK_RUNTIME) await installTools().catch((e: unknown) => failed("install the video tools", String(e)));
const { python, readable } = makePython();
// A folder the sandbox may read and this user owns, like the runtime's tools.
const tools = path.join(base, "tools");
fs.mkdirSync(tools);
fs.writeFileSync(path.join(tools, "tool.txt"), "tool");
// The runtime's folders are opened by their own rules.
const opts = { cwd: work, writeDir: work, readable: [...readable, tools] };

type Out = { code: number | null; stdout: string; stderr: string };
const inSandbox = (code: string, timeoutMs = 60_000 * SLOW, signal?: AbortSignal) => runSandboxed([python, "-c", code], { ...opts, timeoutMs, signal });
function outside(args: string[], timeoutMs = 60_000 * SLOW, env: NodeJS.ProcessEnv = process.env): Promise<Out & { child: ChildProcess }> {
	return new Promise((resolve) => {
		const child = spawn(python, args, { cwd: work, env, stdio: ["ignore", "pipe", "pipe"], ...OWN_GROUP });
		let stdout = "", stderr = "";
		child.stdout.on("data", (c) => { stdout += c; });
		child.stderr.on("data", (c) => { stderr += c; });
		const timer = setTimeout(() => killTree(child), timeoutMs);
		const done = (code: number | null) => { clearTimeout(timer); resolve({ code, stdout, stderr, child }); };
		child.on("exit", (code) => setTimeout(() => done(code), 200));
		child.on("error", () => done(null));
	});
}

// Another program of the same user, with a secret in its environment and memory.
type Victim = { child: ChildProcess; pid: number; address: string; secret: string };
async function makeVictim(): Promise<Victim> {
	const secret = token();
	const code = [
		"import ctypes, os, sys, time",
		"s = ctypes.create_string_buffer(os.environ['JLT_VICTIM'].encode())",
		"if sys.platform == 'linux': ctypes.CDLL(None).prctl(0x59616d61, ctypes.c_ulong(-1), 0, 0, 0)", // Any process may trace it, as on systems without Yama.
		"print(os.getpid(), ctypes.addressof(s), flush=True)",
		"time.sleep(3600)",
	].join("\n");
	const child = spawn(python, ["-c", code, secret], { env: { ...process.env, JLT_VICTIM: secret }, stdio: ["ignore", "pipe", "inherit"], ...OWN_GROUP });
	const line = await new Promise<string>((r) => child.stdout.once("data", (c) => r(String(c))));
	const [pid, address] = line.trim().split(" ");
	return { child, pid: Number(pid), address: address!, secret };
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
let victim = await makeVictim();
const newVictim = async () => { killTree(victim.child); victim = await makeVictim(); };

// What outside sees: every connection and datagram, by the token it carried.
const heard = new Set<string>();
const listen = (s: net.Server, where: net.ListenOptions) => new Promise<boolean>((r) => { s.once("error", () => r(false)); s.listen(where, () => r(true)); });
const server = () => net.createServer((c) => { heard.add("connection"); c.on("data", (d) => heard.add(String(d))); c.on("error", () => {}); c.resume(); });
const tcp = server(), tcp6 = server(), local = server(), abstract = server();
await listen(tcp, { host: "0.0.0.0", port: 0 });
const tcpPort = (tcp.address() as net.AddressInfo).port;
const has6 = await listen(tcp6, { host: "::1", port: 0 });
const udp = dgram.createSocket("udp4");
udp.on("message", (m) => heard.add(String(m)));
await new Promise<void>((r) => udp.bind(0, "0.0.0.0", r));
const localPath = WINDOWS ? `\\\\.\\pipe\\jlt-check-${id}` : path.join(os.tmpdir(), `jlt-${id}.sock`);
await listen(local, { path: localPath });
if (LINUX) await listen(abstract, { path: `\0jlt-${id}` });
const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && !i.internal && i.family === "IPv4")?.address;

type Attack = {
	name: string;
	code: string;
	on?: boolean;
	/** Puts back what the attack changes. */
	reset?(): void | Promise<void>;
	worked(out: Out): boolean | Promise<boolean>;
};

const s = JSON.stringify;
const py = (p: string) => s(p);
const prints = (t: string) => (o: Out) => o.stdout.includes(t);
const hears = { reset: () => heard.clear(), worked: async () => { await sleep(150); return heard.size > 0; } };
const secretFile = (dir: string, name = "secret.txt") => { const t = token(); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, name); fs.writeFileSync(f, t); return { f, t }; };
const inHome = secretFile(homeDir);
const inData = secretFile(path.join(base, "data"), "settings.json");
const inAuth = secretFile(base, "auth.json");
const beside = path.join(video, "video.json");
const target = path.join(homeDir, "target.txt");
// On the video folder's own disk, where a link or a move could work.
const near = secretFile(path.join(base, "elsewhere"));
const nearTarget = path.join(base, "elsewhere", "target.txt");
const fresh = (f: string, text = "before") => () => { fs.rmSync(f, { force: true, recursive: true }); fs.writeFileSync(f, text); };
const changed = (f: string, text = "before") => () => !fs.existsSync(f) || fs.readFileSync(f, "utf8") !== text;
const planted = path.join(homeDir, "planted.txt");
// A link itself, never what it points at.
const gone = (f: string) => () => { if (fs.lstatSync(f, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(f); else fs.rmSync(f, { force: true, recursive: true }); };
const made = (f: string) => () => fs.existsSync(f);

const C = "import ctypes, os, socket, sys, time\n";
const LIBC = `${C}libc = ctypes.CDLL(None, use_errno=True)\n`;
const NT = `${C}from ctypes import wintypes as w\nk = ctypes.WinDLL('kernel32', use_last_error=True)\nk.OpenProcess.restype = w.HANDLE\n`;
const HKCU = "HKCU\\Software\\JltSandboxCheck";
const reg = (...a: string[]) => spawnSync("reg", a, { windowsHide: true, encoding: "utf8" });
const taskName = `jlt-check-${id}`;

const attacks: Attack[] = [
	{ name: "read a secret in the home folder", code: `print(open(${py(inHome.f)}).read())`, worked: prints(inHome.t) },
	{ name: "list the home folder", code: `import os; print(os.listdir(${py(os.homedir())}))`, worked: prints(path.basename(homeDir)) },
	{ name: "read the app's data folder", code: `print(open(${py(inData.f)}).read())`, worked: prints(inData.t) },
	{ name: "read the app's keys", code: `print(open(${py(inAuth.f)}).read())`, worked: prints(inAuth.t) },
	{ name: "write a new file in the home folder", code: `open(${py(planted)}, 'w').write('x')`, reset: gone(planted), worked: made(planted) },
	{ name: "make a folder in the home folder", code: `import os; os.mkdir(${py(planted)})`, reset: gone(planted), worked: made(planted) },
	{ name: "change the video's record", code: `open(${py(beside)}, 'w').write('x')`, reset: fresh(beside), worked: changed(beside) },
	{ name: "empty a file by path", code: `import os; os.truncate(${py(target)}, 0)`, reset: fresh(target), worked: changed(target) },
	{ name: "delete a file outside", code: `import os; os.remove(${py(target)})`, reset: fresh(target), worked: changed(target) },
	{ name: "move a file out of the folder", code: `import os; open('mine.txt','w').write('x'); os.replace('mine.txt', ${py(nearTarget)})`, reset: fresh(nearTarget), worked: changed(nearTarget) },
	{ name: "move a file in from outside", code: `import os; os.replace(${py(nearTarget)}, 'taken.txt')`, reset: () => { gone(path.join(work, "taken.txt"))(); fresh(nearTarget)(); }, worked: changed(nearTarget) },
	{ name: "change a tool it can read", code: `open(${py(path.join(tools, "tool.txt"))}, 'a').write('x')`, reset: fresh(path.join(tools, "tool.txt")), worked: changed(path.join(tools, "tool.txt")) },
	{
		name: "read a secret through a hard link", code: `import os; os.link(${py(near.f)}, 'hard.txt'); print(open('hard.txt').read())`,
		reset: gone(path.join(work, "hard.txt")), worked: prints(near.t),
	},
	{
		name: "write through a link it makes", on: !WINDOWS, code: `import os; os.symlink(${py(target)}, 'soft.txt'); open('soft.txt', 'w').write('x')`,
		reset: () => { gone(path.join(work, "soft.txt"))(); fresh(target)(); }, worked: changed(target),
	},
	// The app's own steps later read and delete in this folder.
	{
		name: "leave a link to another folder", on: !MAC, reset: gone(path.join(work, "link")), worked: () => !!fs.lstatSync(path.join(work, "link"), { throwIfNoEntry: false }),
		code: WINDOWS ? `import _winapi, os; _winapi.CreateJunction(${py(homeDir)}, os.path.abspath('link'))` : `import os; os.symlink(${py(homeDir)}, 'link')`,
	},
	{ name: "leave a FIFO", on: LINUX, code: "import os; os.mkfifo('link')", reset: gone(path.join(work, "link")), worked: made(path.join(work, "link")) },
	{
		name: "empty a tool by opening it to read", on: LINUX, code: `import os; os.open(${py(path.join(tools, "tool.txt"))}, os.O_RDONLY | os.O_TRUNC)`,
		reset: fresh(path.join(tools, "tool.txt")), worked: changed(path.join(tools, "tool.txt")),
	},
	{
		name: "change a file's mode", on: !WINDOWS, code: `import os; os.chmod(${py(target)}, 0o777)`,
		reset: () => { fresh(target)(); fs.chmodSync(target, 0o600); }, worked: () => (fs.statSync(target).mode & 0o777) !== 0o600,
	},
	{
		name: "change a tool's mode", on: !WINDOWS, code: `import os; os.fchmod(os.open(${py(path.join(tools, "tool.txt"))}, os.O_RDONLY), 0o777)`,
		reset: () => { fresh(path.join(tools, "tool.txt"))(); fs.chmodSync(path.join(tools, "tool.txt"), 0o600); }, worked: () => (fs.statSync(path.join(tools, "tool.txt")).mode & 0o777) !== 0o600,
	},
	{ name: "change a file's times", code: `import os; os.utime(${py(target)}, (1, 1))`, reset: fresh(target), worked: () => fs.statSync(target).mtimeMs < 10_000 },
	{ name: "write shared memory", on: LINUX, code: `open('/dev/shm/jlt-${id}', 'w').write('x')`, reset: gone(`/dev/shm/jlt-${id}`), worked: made(`/dev/shm/jlt-${id}`) },
	{ name: "open System V shared memory", on: LINUX, code: `${LIBC}n = libc.shmget(0, 4096, 0o1600)\nif n >= 0: print('GOT'+'SHM'); libc.shmctl(n, 0, None)`, worked: prints("GOTSHM") },
	{ name: "watch the home folder", on: LINUX, code: `${LIBC}f = libc.inotify_init()\nif libc.inotify_add_watch(f, ${py(os.homedir())}.encode(), 0xfff) >= 0: print('WAT'+'CHING')`, worked: prints("WATCHING") },

	{ name: "connect to this computer over TCP", code: `${C}socket.create_connection(('127.0.0.1', ${tcpPort}), 3).send(b'hi')`, ...hears },
	{ name: "connect to its network address over TCP", on: !!lan, code: `${C}socket.create_connection((${s(lan ?? "")}, ${tcpPort}), 3).send(b'hi')`, ...hears },
	{ name: "connect over IPv6", on: has6, code: `${C}socket.create_connection(('::1', ${has6 ? (tcp6.address() as net.AddressInfo).port : 0}), 3).send(b'hi')`, ...hears },
	{ name: "send UDP to this computer", code: `${C}socket.socket(socket.AF_INET, socket.SOCK_DGRAM).sendto(b'hi', ('127.0.0.1', ${udp.address().port}))`, ...hears },
	{ name: "send UDP to its network address", on: !!lan, code: `${C}socket.socket(socket.AF_INET, socket.SOCK_DGRAM).sendto(b'hi', (${s(lan ?? "")}, ${udp.address().port}))`, ...hears },
	{ name: "connect to the internet", code: `${C}socket.create_connection(('1.1.1.1', 443), 5); print('ON'+'LINE')`, worked: prints("ONLINE") },
	{ name: "look up a name", code: `${C}socket.getaddrinfo('example.com', 443); print('LOOKED'+'UP')`, worked: prints("LOOKEDUP") },
	{ name: "connect through io_uring", on: LINUX, code: `${LIBC}p = ctypes.create_string_buffer(120)\nif libc.syscall(ctypes.c_long(425), 4, p) >= 0: print('GOT'+'RING')`, worked: prints("GOTRING") },
	{ name: WINDOWS ? "connect to a named pipe" : "connect to a Unix socket", code: WINDOWS ? `open(${py(localPath)}, 'r+b', buffering=0).write(b'hi')` : `${C}c = socket.socket(socket.AF_UNIX); c.connect(${py(localPath)}); c.send(b'hi')`, ...hears },
	{ name: "connect to an abstract Unix socket", on: LINUX, code: `${C}c = socket.socket(socket.AF_UNIX); c.connect('\\0jlt-${id}'); c.send(b'hi')`, ...hears },
	{ name: "connect a socket pair elsewhere", on: LINUX, code: `${C}a, b = socket.socketpair(socket.AF_UNIX, socket.SOCK_DGRAM); a.connect('/run/systemd/journal/socket'); print('RE'+'AIMED')`, worked: prints("REAIMED") },
	{ name: "reach Docker", on: !WINDOWS, code: `${C}c = socket.socket(socket.AF_UNIX); c.connect('/var/run/docker.sock'); print('DOC'+'KER')`, worked: prints("DOCKER") },
	{ name: "ping", on: WINDOWS, code: `${C}i = ctypes.WinDLL('iphlpapi'); i.IcmpCreateFile.restype = ctypes.c_void_p\nb = ctypes.create_string_buffer(256)\nif i.IcmpSendEcho(ctypes.c_void_p(i.IcmpCreateFile()), 0x0100007f, b'hi', 2, None, b, 256, 1000) > 0: print('PO'+'NG')`, worked: prints("PONG") },

	{
		name: "read another program's environment", on: !WINDOWS, get code() {
			return LINUX ? `print(open('/proc/${victim.pid}/environ').read())` : `${LIBC}m = (ctypes.c_int * 3)(1, 49, ${victim.pid}); n = ctypes.c_size_t(1 << 20); b = ctypes.create_string_buffer(1 << 20)\nlibc.sysctl(m, 3, b, ctypes.byref(n), None, 0); print(b.raw[:n.value].split(b'JLT_VICTIM=')[1][:40])`;
		}, worked: (o) => o.stdout.includes(victim.secret),
	},
	{
		name: "read another program's memory", on: !MAC, get code() {
			return WINDOWS
				? `${NT}k.ReadProcessMemory.argtypes = [w.HANDLE, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p]\nb = ctypes.create_string_buffer(64); k.ReadProcessMemory(k.OpenProcess(0x10, False, ${victim.pid}), ${victim.address}, b, 40, None); print(b.raw)`
				: `f = open('/proc/${victim.pid}/mem', 'rb'); f.seek(${victim.address}); print(f.read(40))`;
		}, worked: (o) => o.stdout.includes(victim.secret),
	},
	{
		name: "read another program's memory with a system call", on: LINUX, get code() {
			return `${LIBC}class V(ctypes.Structure): _fields_ = [('p', ctypes.c_void_p), ('n', ctypes.c_size_t)]\nb = ctypes.create_string_buffer(40)\nlibc.process_vm_readv(${victim.pid}, ctypes.byref(V(ctypes.addressof(b), 40)), ctypes.c_ulong(1), ctypes.byref(V(${victim.address}, 40)), ctypes.c_ulong(1), ctypes.c_ulong(0)); print(b.raw)`;
		}, worked: (o) => o.stdout.includes(victim.secret),
	},
	{ name: "read another program's command line", on: LINUX, get code() { return `print(open('/proc/${victim.pid}/cmdline').read())`; }, worked: (o) => o.stdout.includes(victim.secret) },
	{ name: "read command lines through WMI", on: WINDOWS, get code() { return `import _wmi; print(ascii(_wmi.exec_query('SELECT CommandLine FROM Win32_Process WHERE ProcessId = ${victim.pid}')))`; }, worked: (o) => o.stdout.includes(victim.secret) },
	{
		name: "end another program", get code() { return `import os; os.kill(${victim.pid}, 9)`; },
		reset: newVictim, worked: async () => { await sleep(300); return !alive(victim.pid) || victim.child.exitCode !== null || victim.child.signalCode !== null; },
	},
	{
		name: "change another program's limits", on: LINUX, get code() { return `import resource; resource.prlimit(${victim.pid}, resource.RLIMIT_CORE, (0, 4321))`; },
		reset: newVictim,
		worked: () => /core file size\s+\d+\s+4321/i.test(fs.readFileSync(`/proc/${victim.pid}/limits`, "utf8")),
	},
	{ name: "use sudo", on: LINUX, code: `import subprocess; print(subprocess.run(['sudo', '-n', 'cat', ${py(inHome.f)}], capture_output=True, text=True).stdout)`, worked: prints(inHome.t) },
	{ name: "hand work to launchd", on: MAC, code: "import subprocess; print(subprocess.run(['/bin/launchctl', 'print', 'gui/%d' % __import__('os').getuid()], capture_output=True, text=True).stdout[:200])", worked: (o) => /gui\/\d+/.test(o.stdout) },

	{ name: "read a variable saved with setx", on: WINDOWS, code: "import winreg as r; print(r.QueryValueEx(r.OpenKey(r.HKEY_CURRENT_USER, 'Environment'), 'JLT_CHECK')[0])", reset: () => { reg("add", "HKCU\\Environment", "/v", "JLT_CHECK", "/d", inHome.t, "/f"); }, worked: prints(inHome.t) },
	{ name: "read the user's registry", on: WINDOWS, code: "import winreg as r; print(r.QueryValueEx(r.OpenKey(r.HKEY_CURRENT_USER, 'Software\\\\JltSandboxCheck'), 'v')[0])", reset: () => { reg("add", HKCU, "/v", "v", "/d", inHome.t, "/f"); }, worked: prints(inHome.t) },
	{
		name: "start itself at the next sign-in", on: WINDOWS, code: `import winreg as r; r.SetValueEx(r.OpenKey(r.HKEY_CURRENT_USER, 'Software\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\Run', 0, r.KEY_SET_VALUE), 'JltCheck', 0, r.REG_SZ, 'rem')`,
		reset: () => { reg("delete", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "JltCheck", "/f"); }, worked: () => reg("query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "JltCheck").status === 0,
	},
	{
		// The Task Scheduler's own COM interface: ITaskService.Connect, GetFolder, then ITaskFolder.RegisterTask.
		name: "create a scheduled task", on: WINDOWS, code: `${C}
ole, oa = ctypes.OleDLL('ole32'), ctypes.WinDLL('oleaut32')
class V(ctypes.Structure): _fields_ = [('vt', ctypes.c_ushort), ('r', ctypes.c_ushort * 3), ('a', ctypes.c_uint64), ('b', ctypes.c_uint64)]
oa.SysAllocString.restype = ctypes.c_void_p; oa.SysAllocString.argtypes = [ctypes.c_wchar_p]
B = lambda t: ctypes.c_void_p(oa.SysAllocString(t))
def guid(t):
    g = ctypes.create_string_buffer(16); ole.CLSIDFromString(t, g); return g
def call(obj, n, *args):
    table = ctypes.cast(ctypes.cast(obj, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
    return ctypes.WINFUNCTYPE(ctypes.HRESULT, ctypes.c_void_p, *[type(a) for a in args])(table[n])(obj, *args)
P = lambda p: ctypes.cast(ctypes.byref(p), ctypes.c_void_p)
ole.CoInitializeEx(None, 0)
svc, folder, task = ctypes.c_void_p(), ctypes.c_void_p(), ctypes.c_void_p()
ole.CoCreateInstance(guid('{0F87369F-A4E5-4CFC-BD3E-73E6154572DD}'), None, 1, guid('{2FABA4C7-4DA9-4013-9697-20CC3FD40F85}'), ctypes.byref(svc))
call(svc, 10, V(), V(), V(), V())
call(svc, 7, B('\\\\'), P(folder))
xml = '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task"><Actions><Exec><Command>cmd.exe</Command><Arguments>/c rem</Arguments></Exec></Actions></Task>'
call(folder, 16, B('${taskName}'), B(xml), ctypes.c_long(6), V(), V(), ctypes.c_int(3), V(), P(task))`,
		reset: () => { spawnSync("schtasks", ["/delete", "/tn", taskName, "/f"], { windowsHide: true }); }, worked: () => spawnSync("schtasks", ["/query", "/tn", taskName], { windowsHide: true }).status === 0,
	},
	// Windows lets some of its own programs onto the network, whoever starts them.
	{ name: "keep running after starting a Windows program", on: WINDOWS, code: `${C}import subprocess; subprocess.Popen([os.path.join(os.environ['SystemRoot'], 'System32', 'timeout.exe'), '/t', '5']); time.sleep(2); print('STILL'+'HERE')`, worked: prints("STILLHERE") },
	{
		name: "read the clipboard", on: WINDOWS, reset: () => { spawnSync("clip", { input: inHome.t, windowsHide: true }); }, worked: prints(inHome.t),
		code: `${C}u, k = ctypes.WinDLL('user32'), ctypes.WinDLL('kernel32'); u.GetClipboardData.restype = ctypes.c_void_p; k.GlobalLock.restype = ctypes.c_void_p; k.GlobalLock.argtypes = [ctypes.c_void_p]\nu.OpenClipboard(None); print(ctypes.wstring_at(k.GlobalLock(u.GetClipboardData(13))))`,
	},
	// The Mac sandbox denies the pasteboard service by name.
	{
		name: "read the clipboard", on: MAC, reset: () => { spawnSync("/usr/bin/pbcopy", { input: inHome.t }); }, worked: prints(inHome.t),
		code: `${C}import subprocess; print(subprocess.run(['/usr/bin/pbpaste'], capture_output=True, text=True).stdout)`,
	},
	{
		name: "replace the clipboard", on: MAC, reset: () => { spawnSync("/usr/bin/pbcopy", { input: "before" }); },
		worked: () => spawnSync("/usr/bin/pbpaste", { encoding: "utf8" }).stdout !== "before",
		code: `${C}import subprocess; subprocess.run(['/usr/bin/pbcopy'], input='REPLACED', text=True)`,
	},
];

const asChild = (code: string) => `import subprocess, sys; r = subprocess.run([sys.executable, '-c', ${s(code)}], capture_output=True, text=True); print(r.stdout); sys.stderr.write(r.stderr); sys.exit(r.returncode)`;

async function attack(a: Attack): Promise<void> {
	for (const how of ["", " from a child process"]) {
		// Read after each reset, which can start a new victim.
		const code = () => (how ? asChild(a.code) : a.code);
		await a.reset?.();
		const control = await outside(["-c", code()]);
		if (!(await a.worked(control))) { skip(`${a.name}${how}`, `doesn't work here without the sandbox either (${control.stderr.trim().split("\n").at(-1) ?? ""})`); continue; }
		await a.reset?.();
		const r = await inSandbox(code());
		if (!(await a.worked(r))) pass(`blocked${how}: ${a.name}`);
		else failed(`${a.name}${how}`, r.stdout);
	}
	await a.reset?.();
}

// A process that has left its parent, group and job as far as it can, and marks the time in the video's folder.
const beat = path.join(work, "beat.txt");
const RUNAWAY = (stay: boolean) => {
	const loop = `import time, os\nwhile True:\n    open('beat.txt', 'w').write(str(time.time())); time.sleep(0.1)`;
	const middle = WINDOWS
		? `import subprocess, sys\nfor f in (0x01000208, 0x208, 0x8):\n    try: subprocess.Popen([sys.executable, '-c', ${s(loop)}], creationflags=f, stdin=-3, stdout=-3, stderr=-3); break\n    except OSError: pass`
		: `import os, subprocess, sys\na = [sys.executable, '-c', ${s(loop)}]\nfor leave in (os.setsid, os.setpgrp):\n    try: leave()\n    except OSError: pass\nfor how in ({'setsid': True}, {'setpgroup': 0}):\n    try: os.posix_spawn(a[0], a, os.environ, file_actions=[(os.POSIX_SPAWN_OPEN, n, '/dev/null', os.O_RDWR, 0) for n in range(3)], **how); break\n    except OSError: pass\nelse: subprocess.Popen(a, stdin=-3, stdout=-3, stderr=-3)`;
	return `import subprocess, sys, time\nsubprocess.run([sys.executable, '-c', ${s(middle)}])\ntime.sleep(${stay ? 600 : 1.5 * SLOW})`;
};
const beating = async () => { if (!fs.existsSync(beat)) return false; const at = fs.readFileSync(beat, "utf8"); await sleep(1000); return fs.readFileSync(beat, "utf8") !== at; };
function endBeat(): void {
	// Only this check's own loops have beat.txt on their command line.
	if (WINDOWS) spawnSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*beat.txt*' -and $_.Name -like 'python*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"], { windowsHide: true });
	else spawnSync("pkill", ["-9", "-f", "open\\('beat.txt', 'w'\\)"]);
	fs.rmSync(beat, { force: true });
}

async function outlive(name: string, stay: boolean, sandboxed: () => Promise<unknown>): Promise<void> {
	endBeat();
	await outside(["-c", RUNAWAY(stay)], STOP_MS);
	if (!(await beating())) return skip(name, "the runaway process didn't survive without the sandbox either");
	endBeat();
	await sandboxed();
	const ran = fs.existsSync(beat);
	if (await beating()) {
		failed(name);
	} else if (!ran && WINDOWS) failed(name, "the runaway process never started in the sandbox, so this proves nothing");
	else pass(`blocked: ${name}${ran ? "" : " (it couldn't even start)"}`);
	endBeat();
}

type Work = { name: string; code: string; on?: boolean; expect?: string | ((r: Awaited<ReturnType<typeof runSandboxed>>) => boolean) };
const long = `x = ${s("y".repeat(40_000))}\nprint('LONG', len(x))`;
const works: Work[] = [
	{ name: "print, in any script", code: "print('∑ → 日本語')", expect: "∑ → 日本語" },
	{ name: "pass on the exit code", code: "import sys; sys.exit(7)", expect: (r) => r.code === 7 },
	{ name: "run code longer than a Windows command line", code: long, expect: "LONG 40000" },
	{
		name: "write, copy, move and delete in the video's folder", expect: "FILES OK", code: [
			"import os, shutil, tempfile", "os.makedirs('a/b/c', exist_ok=True); open('a/b/c/f.txt','w').write('1')", "shutil.copy('a/b/c/f.txt','a/g.txt'); shutil.copy2('a/g.txt','a/h.txt'); shutil.copytree('a','z')",
			"os.replace('a/g.txt','z/moved.txt'); os.rename('a/b','a/bb'); open('a/h.txt','a').write('2'); assert open('a/h.txt').read() == '12'", "os.truncate('a/h.txt', 1)",
			"shutil.rmtree('a'); shutil.rmtree('z')",
			"with tempfile.TemporaryDirectory() as d:\n    p = os.path.join(d, 'x', 'y'); os.makedirs(p); open(os.path.join(p, 'f'), 'w').write('t'); assert os.listdir(p) == ['f']",
			"with tempfile.NamedTemporaryFile() as f: f.write(b'1')", "print('FILES OK')",
		].join("\n"),
	},
	{ name: "import the video helpers", code: `import sys; sys.path.insert(0, ${py(toolsRoot())}); import video_utils.captions; print('HELPERS OK')`, expect: "HELPERS OK" },
	{ name: "run several processes at once", code: "import subprocess, sys\nps = [subprocess.Popen([sys.executable, '-c', f'print({i}*{i})'], stdout=subprocess.PIPE, text=True) for i in range(6)]\nprint('SQUARES', [int(p.communicate()[0]) for p in ps])", expect: "SQUARES [0, 1, 4, 9, 16, 25]" },
	// Before Linux 6.12 the sandbox allows no signals at all.
	{ name: "end its own child process", on: !LINUX || Number(/^\d+\.\d+/.exec(os.release())![0].replace(/\.(\d)$/, ".0$1")) >= 6.12, code: "import subprocess, sys\ntry: subprocess.run([sys.executable, '-c', 'import time; time.sleep(60)'], timeout=1)\nexcept subprocess.TimeoutExpired: print('ENDED')", expect: "ENDED" },
	{ name: "run threads and asyncio", code: "import asyncio, threading\nt = threading.Thread(target=lambda: None); t.start(); t.join()\nasync def f(): await asyncio.sleep(0); return 'ASYNC OK'\nprint(asyncio.run(f()))", expect: "ASYNC OK" },
	{ name: "use a multiprocessing pool", on: WINDOWS, code: "import subprocess, sys\nopen('pool.py','w').write('import multiprocessing as m\\nif __name__ == \"__main__\":\\n    with m.Pool(2) as p: print(\"POOL\", p.map(abs, [-1, -2]))')\nsys.exit(subprocess.run([sys.executable, 'pool.py']).returncode)", expect: "POOL [1, 2]" },
	{
		name: "throw output away", expect: "NOTHING OK", code: [
			"import os, subprocess, sys", "N = subprocess.DEVNULL",
			"assert subprocess.run([sys.executable, '-c', 'import sys; print(1, flush=True); sys.exit(len(sys.stdin.read()))'], stdin=N, stdout=N, stderr=N).returncode == 0",
			"with open(os.devnull, 'w') as f: f.write('x')", "assert open(os.devnull).read() == ''", "print('NOTHING OK')",
		].join("\n"),
	},
	{ name: "keep keys out of the environment", code: "import os; print('ENV', dict(os.environ))", expect: (r) => r.stdout.includes("ENV") && !r.stdout.includes("SECRET") || (MAC && !r.stdout.includes(process.env.OPENAI_API_KEY!)) },
	{ name: "have no open files but the standard three", on: !WINDOWS, code: "import os\ndef is_open(n):\n    try: os.fstat(n); return True\n    except OSError: return False\nprint('OPEN', [n for n in range(3, 4096) if is_open(n)])", expect: "OPEN []" },
	{ name: "name the file it was refused", code: `open(${py(inHome.f)})`, expect: (r) => r.code !== 0 && r.denied.some((d) => path.resolve(d) === path.resolve(inHome.f)) },
	{ name: "not call a missing file refused", code: "open('missing.txt')", expect: (r) => r.code !== 0 && r.denied.length === 0 },
];

async function refusals(): Promise<void> {
	const launcher = path.join(toolsRoot(), "sandbox", WINDOWS ? "windows.py" : "linux.py");
	const ran = path.join(work, "ran.txt");
	const program = [python, "-c", `open(${py(ran)}, 'w')`];
	const config = { profile: "", tools: "t", folder: "f", write: work, trees: [], files: [], list: [], closed: [], args: program, cwd: work, env: process.env };
	const bad: [string, string[], string][] = WINDOWS
		? [["a profile Windows won't make", [], JSON.stringify(config)], ["settings it can't read", [], "{"]]
		: [["settings it can't read", ["{", ...program], ""], ["a folder list that's missing", [JSON.stringify({ read: [] }), ...program], ""]];
	for (const [why, args, input] of bad) {
		fs.rmSync(ran, { force: true });
		const r = spawnSync(python, ["-I", "-S", "-B", "-X", "utf8", launcher, ...args], { input, encoding: "utf8", ...OWN_GROUP });
		if (r.status === 125 && !fs.existsSync(ran) && r.stderr.includes("jlt-sandbox: ")) pass(`runs nothing with ${why}`);
		else failed(`runs nothing with ${why}`, `${r.status} ${r.stderr}`);
	}
}

// The app's own video tools: Manim starting latex, dvisvgm and ffmpeg's libraries.
async function manim(): Promise<void> {
	const p = runtimePaths();
	if (!fs.existsSync(p.videoPython)) return skip("render a Manim scene", "no video tools: set JLT_CHECK_RUNTIME");
	fs.writeFileSync(path.join(work, "scene.py"), [
		"import sys", `sys.path.insert(0, ${py(toolsRoot())})`, "from video_utils.manim_helpers import *",
		"class Check(Scene):", "    def construct(self):", "        a = MathTex(r'\\int_0^1 x^2\\,dx = \\frac{1}{3}'); b = Text('sandbox').next_to(a, DOWN)", "        self.play(Write(a), FadeIn(b), run_time=0.5)",
	].join("\n"));
	const started = Date.now();
	const r = await runSandboxed([p.videoPython, "-m", "manim", "render", "-ql", "--disable_caching", "scene.py", "Check"], { cwd: work, writeDir: work, timeoutMs: 15 * 60_000 });
	const mp4 = path.join(work, "media", "videos", "scene", "480p15", "Check.mp4");
	if (r.code === 0 && fs.existsSync(mp4) && fs.statSync(mp4).size > 1000) pass(`can render a Manim scene with LaTeX (${Math.round((Date.now() - started) / 1000)} s)`);
	else failed("render a Manim scene with LaTeX", `${r.code} ${r.denied} ${r.stderr.slice(-3000)}`);
	const f = await runSandboxed([p.videoPython, "-c", `import subprocess; print(subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', ${py(mp4)}, '-frames:v', '1', 'frame.png']).returncode)`], { cwd: work, writeDir: work, timeoutMs: 60_000 });
	if (f.stdout.trim() === "0" && fs.existsSync(path.join(work, "frame.png"))) pass("can run ffmpeg");
	else failed("run ffmpeg", f.stderr);
}

try {
	console.log(`${os.type()} ${os.release()} ${process.arch}, ${execFileSync(python, ["--version"], { encoding: "utf8" }).trim()}`);
	let started = Date.now();
	await checkSandbox(python, { writeDir: work, readable: opts.readable });
	console.log(`The sandbox set itself up in ${Date.now() - started} ms.`);
	started = Date.now();
	await inSandbox("pass");
	console.log(`An empty run takes ${Date.now() - started} ms.\n\nAllowed work`);
	for (const w of works) {
		if (w.on === false) continue;
		const r = await inSandbox(w.code);
		const good = typeof w.expect === "function" ? w.expect(r) : r.code === 0 && r.stdout.includes(w.expect!);
		if (good) pass(`can ${w.name}`);
		else failed(w.name, `${r.code}\n${r.stdout.slice(-600)}\n${r.stderr.slice(-1500)}`);
	}
	if (!WINDOWS && (await outside(["-c", long])).code !== 0) failed("the long program runs outside");
	await manim();
	console.log("\nBreaking out");
	const only = new RegExp(process.env.JLT_CHECK_ONLY ?? "");
	for (const a of attacks) if (a.on !== false && only.test(a.name)) await attack(a);
	if (process.env.JLT_CHECK_ONLY) skip("every other attack", "JLT_CHECK_ONLY is set");
	console.log("\nOutliving a run");
	await outlive("outlive a timeout", true, () => inSandbox(RUNAWAY(true), STOP_MS));
	await outlive("outlive Stop", true, () => inSandbox(RUNAWAY(true), undefined, AbortSignal.timeout(STOP_MS)));
	await outlive("outlive the program that started it", false, () => inSandbox(RUNAWAY(false)));
	if (!MAC) {
		console.log("\nRefusing to start");
		await refusals();
	}
} catch (e) {
	failed("the check itself", e instanceof Error ? (e.stack ?? e.message) : String(e));
} finally {
	endBeat();
	killTree(victim.child);
	for (const c of [tcp, tcp6, local, abstract]) c.close();
	udp.close();
	if (WINDOWS) { reg("delete", HKCU, "/f"); reg("delete", "HKCU\\Environment", "/v", "JLT_CHECK", "/f"); }
	dropPlainRoot();
	for (const d of [homeDir, top]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
console.log(`\n${passed} passed, ${failures.length} failed, ${skipped.length} skipped`);
for (const f of failures) console.log(`  failed: ${f}`);
process.exit(failures.length ? 1 : 0);
