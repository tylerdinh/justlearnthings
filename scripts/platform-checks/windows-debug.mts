/** Temporary: what the Windows sandbox lets through, and why LaTeX stops in it. */
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";

const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "jlt-debug-")));
const base = path.join(top, "Zoë 学生");
const plainWork = path.join(top, "plain", "video", "work"), accentWork = path.join(base, "video", "work");
for (const d of [plainWork, accentWork]) fs.mkdirSync(d, { recursive: true });
process.env.LH_RUNTIME_DIR = path.join(base, "runtime");
process.env.LH_DATA_DIR = path.join(base, "data");
process.env.LH_AUTH_FILE = path.join(base, "auth.json");
const { PIECES } = await import("../../src/server/runtime/manifest.ts");
const { runPieces } = await import("../../src/server/runtime/engine.ts");
const { runtimePaths } = await import("../../src/server/runtime/paths.ts");
const { managedPython } = await import("../../src/server/runtime/pieces/common.ts");
const { runSandboxed, scrubbedEnv, toolsRoot } = await import("../../src/server/video-sandbox.ts");

const p = runtimePaths();
for (const s of await runPieces(PIECES.filter((x) => ["tex", "uv", "python", "ffmpeg"].includes(x.id)), { paths: p, signal: new AbortController().signal, onStatus: () => {} })) console.log(s.id, s.state, s.error ?? "");
const python = managedPython(p, "3.12.12");
console.log("tex", p.texBin, "python", python);

const show = (label: string, r: { code?: number | null; status?: number | null; stdout: string; stderr: string }) => console.log(`\n[${label}] exit ${r.code ?? r.status}\n${`${r.stdout}\n${r.stderr}`.trim().slice(-7000)}`);
async function inside(label: string, code: string, work = plainWork): Promise<void> {
	try { show(label, await runSandboxed([python, "-c", code], { cwd: work, writeDir: work, timeoutMs: 120_000 })); } catch (e) { console.log(`\n[${label}] refused: ${String(e)}`); }
}
const outside = (label: string, code: string, work = plainWork, env: NodeJS.ProcessEnv = process.env) => show(label, spawnSync(python, ["-X", "utf8", "-c", code], { cwd: work, env, encoding: "utf8", timeout: 120_000 }));
const ps = (label: string, command: string) => show(label, spawnSync("powershell", ["-NoProfile", "-Command", command], { encoding: "utf8" }));
const acl = (when: string) => ps(`permissions ${when}`, "foreach ($k in 'HKCU:\\', 'HKCU:\\Environment', 'HKCU:\\Software') { \"$k  $((Get-Acl $k).Sddl)\" }");

const LATEX = `
import subprocess, os
open('t.tex','w').write(r'\\documentclass{article}\\begin{document}$x^2$\\end{document}')
def go(*a, env=None):
    try:
        r = subprocess.run(a, capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=60, env=env)
        print('>', a, r.returncode & 0xffffffff, (r.stdout + r.stderr).strip()[-500:], flush=True)
    except Exception as e: print('>', a, repr(e), flush=True)
print('cwd', os.getcwd(), 'TEXMFVAR', os.environ.get('TEXMFVAR'))
go('latex', '--version')
for v in ('SELFAUTOLOC', 'TEXMFROOT', 'TEXMFCNF', 'TEXMFVAR'): go('kpsewhich', '-var-value=' + v)
go('kpsewhich', 'texmf.cnf'); go('kpsewhich', 'article.cls'); go('kpsewhich', '-engine=pdftex', 'latex.fmt')
go('latex', '-interaction=nonstopmode', 't.tex')
d = os.getcwd().replace('\\\\', '/')
for f in ('t.log', 't.dvi'):
    if os.path.exists(f): os.remove(f)
go('latex', '-interaction=batchmode', '-output-format=dvi', '-halt-on-error', '-output-directory=' + d, d + '/t.tex')
print(sorted(os.listdir('.')))
go('dvisvgm', d + '/t.dvi', '-n', '-v', '3', '-o', d + '/t.svg')
e = {k: v for k, v in os.environ.items() if not k.startswith('TEXMF')}
go('latex', '-interaction=nonstopmode', 't.tex', env=e)
print(sorted(os.listdir('.')))
`;
const ENV = "import winreg as r; print(r.QueryValueEx(r.OpenKey(r.HKEY_CURRENT_USER, 'Environment'), 'JLT_DEBUG')[0])";
const pipe = `\\\\.\\pipe\\jlt-debug-${process.pid}`;
const heard: string[] = [];
const server = net.createServer((c) => { heard.push("connection"); c.on("data", (d) => heard.push(String(d))); c.on("error", () => {}); });
await new Promise<void>((r) => server.listen(pipe, r));
const PIPE = `
for m in ('rb', 'wb', 'r+b'):
    try:
        f = open(${JSON.stringify(pipe)}, m, buffering=0); print(m, 'opened')
        if m != 'rb': print(m, 'wrote', f.write(b'hi ' + m.encode()))
        f.close()
    except OSError as e: print(m, repr(e))
`;
const SDDL = `
import ctypes, msvcrt
from ctypes import wintypes as w
f = open(${JSON.stringify(pipe)}, 'r+b', buffering=0)
a = ctypes.WinDLL('advapi32'); sd = ctypes.c_void_p(); s = ctypes.c_wchar_p()
a.GetSecurityInfo.argtypes = [w.HANDLE, ctypes.c_int, w.DWORD] + [ctypes.c_void_p] * 5
print(a.GetSecurityInfo(msvcrt.get_osfhandle(f.fileno()), 6, 0x17, None, None, None, None, ctypes.byref(sd)))
a.ConvertSecurityDescriptorToStringSecurityDescriptorW(sd, 1, 0x17, ctypes.byref(s), None); print(s.value)
`;
const hear = async (label: string) => { await new Promise((r) => setTimeout(r, 300)); console.log(`[${label}] heard ${JSON.stringify(heard.splice(0))}`); };

spawnSync("reg", ["add", "HKCU\\Environment", "/v", "JLT_DEBUG", "/d", "LEAKED", "/f"]);
acl("before");
async function all(round: string): Promise<void> {
	await inside(`${round}: imports`, "import socket, ssl, ctypes, multiprocessing, asyncio, sqlite3, subprocess, sys; print(subprocess.run([sys.executable, '-c', 'print(5)'], capture_output=True, text=True)); s = socket.socket(); print('ok')");
	await inside(`${round}: environment`, ENV);
	await hear("before the pipe");
	await inside(`${round}: pipe`, PIPE);
	await hear(`${round}: pipe`);
	await inside(`${round}: latex, plain folder`, LATEX);
	await inside(`${round}: latex, accented folder`, LATEX, accentWork);
}
outside("pipe permissions", SDDL);
await hear("permissions");
await all("as it is");
acl("after a run");
for (const [name, work] of [["plain", plainWork], ["accented", accentWork]] as const) outside(`latex outside, ${name} folder, the sandbox's environment`, LATEX, work, scrubbedEnv(process.env, work) as NodeJS.ProcessEnv);

const launcher = path.join(toolsRoot(), "sandbox", "windows.py");
const original = fs.readFileSync(launcher, "utf8");
outside("take every app's entry off HKCU\\Environment", `
import importlib.util
s = importlib.util.spec_from_file_location('w', ${JSON.stringify(launcher)}); w = importlib.util.module_from_spec(s); s.loader.exec_module(w)
K = r'CURRENT_USER\\Environment'
for sid in ('S-1-15-2-1', 'S-1-15-2-2'):
    x = w.sid_from(sid); p = w.Permissions(K, w.REGISTRY_KEY); print(sid, 'there:', p.mentions(x))
    if p.mentions(x): p.change((x, 0, 0, w.REVOKE)); print('now:', w.Permissions(K, w.REGISTRY_KEY).mentions(x))
`);
acl("without every app");
await inside("without every app: environment", ENV);

const edit = (...pairs: [string, string][]) => {
	let s = original;
	for (const [a, b] of pairs) { if (s.split(a).length < 2) throw new Error(`not found: ${a}`); s = s.replaceAll(a, b); }
	fs.writeFileSync(launcher, s);
};
const LESS: [string, string][] = [
	["InitializeProcThreadAttributeList(None, 3,", "InitializeProcThreadAttributeList(None, 4,"],
	["InitializeProcThreadAttributeList(attributes, 3,", "InitializeProcThreadAttributeList(attributes, 4,"],
	["(0x2000D, jobs))", "(0x2000D, jobs), (0x2000F, DWORD(1)))"],
];
edit(...LESS);
await all("less privileged");
edit(...LESS, ["start(sid, [tools, own],", "start(sid, [tools, own, capability('registryRead'), capability('lpacCom')],"]);
await all("less privileged, with registryRead and lpacCom");
fs.writeFileSync(launcher, original);
spawnSync("reg", ["delete", "HKCU\\Environment", "/v", "JLT_DEBUG", "/f"]);
server.close();
process.exit(0);
