// Checks that nothing the desktop app's server starts outlives the app, with the real
// electron/server-process.cjs and server-guard, and a stand-in server that starts children and
// grandchildren the way a render or an install does:
//
//   node scripts/smoke-quit.mjs [Electron binary]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const SELF = fileURLToPath(import.meta.url);
const ELECTRON_DIR = path.resolve(import.meta.dirname, "..", "electron");

// A child that starts one of its own, reports its PID, and would run for ten minutes.
const PARENT = `const c = require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 600000)"], { stdio: "ignore" });
console.log(c.pid); setTimeout(() => {}, 600000);`;

async function server() {
	const [, , , marker, hang] = process.argv;
	const pids = [process.pid];
	// A render has its own process group; LaTeX doesn't.
	for (const detached of process.platform === "win32" ? [false] : [false, true]) {
		const child = spawn(process.execPath, ["-e", PARENT], { stdio: ["ignore", "pipe", "ignore"], detached });
		pids.push(child.pid, Number(await new Promise((resolve) => child.stdout.once("data", resolve))));
	}
	// Stands in for runtime/setup.ts, which stops an install and releases its lock here. Like Next
	// with an open request, it doesn't exit by itself.
	process.on("SIGTERM", () => fs.writeFileSync(marker, "released"));
	setInterval(() => {}, 1000);
	process.stdout.write(`${JSON.stringify(pids)}\n`, () => {
		if (hang) for (;;); // never sees the request to quit
	});
}

const firstLine = (child) => new Promise((resolve, reject) => {
	child.stdout.once("data", (data) => resolve(JSON.parse(data)));
	child.once("exit", (code) => reject(new Error(`exited early: ${code}`)));
});

// The app's side: starts the server the way main.cjs does.
async function shell(marker, hang) {
	const { spawnServer } = require(path.join(ELECTRON_DIR, "server-process.cjs"));
	const entry = path.join(path.dirname(marker), "server.mjs");
	fs.writeFileSync(entry, `process.argv.splice(2, 0, "--server", ${JSON.stringify(marker)}${hang ? ', "hang"' : ""}); await import(${JSON.stringify(new URL(import.meta.url).href)});\n`);
	const child = spawnServer({ entry, resources: ELECTRON_DIR, env: process.env });
	child.stderr.pipe(process.stderr);
	return { child, pids: await firstLine(child) };
}

const alive = (pid) => {
	try { process.kill(pid, 0); } catch (error) { return error.code === "EPERM"; }
	if (process.platform !== "linux") return true;
	// Dead, but in a container without an init nobody collects it.
	try { return !/^State:\s*Z/m.test(fs.readFileSync(`/proc/${pid}/status`, "utf8")); } catch { return false; }
};

async function allGone(what, pids) {
	const deadline = Date.now() + 10_000;
	while (pids.some(alive) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
	const left = pids.filter(alive);
	for (const pid of left) try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
	assert.deepEqual(left, [], `${what}: processes left running`);
}

async function check() {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "lh quit é-"));
	const marker = (name) => path.join(home, name);
	try {
		const { stopServer } = require(path.join(ELECTRON_DIR, "server-process.cjs"));
		{
			const { child, pids } = await shell(marker("quit"));
			assert.ok(pids.length >= 3 && pids.every(alive), "the stand-in server started its processes");
			const from = Date.now();
			await stopServer(child);
			await allGone("quitting", pids);
			assert.ok(fs.existsSync(marker("quit")), "the server got to release its install lock");
			console.log(`[smoke-quit] quitting: ${pids.length} processes gone in ${Date.now() - from} ms, lock released`);
		}
		{
			const { child, pids } = await shell(marker("hang"), true);
			await stopServer(child, 1000);
			await allGone("quitting with a stuck server", pids);
			console.log(`[smoke-quit] stuck server: ${pids.length} processes gone`);
		}
		{
			const app = spawn(process.execPath, [SELF, "--shell", marker("crash")], { stdio: ["ignore", "pipe", "pipe"] });
			app.stderr.pipe(process.stderr);
			const pids = await firstLine(app);
			assert.ok(pids.every(alive));
			app.kill("SIGKILL");
			await allGone("a killed app", pids);
			assert.ok(fs.existsSync(marker("crash")), "the server noticed the app was gone");
			console.log(`[smoke-quit] killed app: ${pids.length} processes gone, lock released`);
		}
	} finally {
		fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
	}
}

if (process.argv[2] === "--server") await server();
else if (process.argv[2] === "--shell") console.log(JSON.stringify((await shell(process.argv[3])).pids));
else if (process.versions.electron) await check();
else {
	// Everything runs under Electron's own Node, as in the app.
	// Pipes, because Electron is no console program on Windows and can't count on inheriting one.
	const child = spawn(process.argv[2] ?? require("electron"), [SELF], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
	child.stdout.pipe(process.stdout);
	child.stderr.pipe(process.stderr);
	child.on("exit", (code) => { process.exitCode = code ?? 1; });
}
