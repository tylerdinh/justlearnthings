// Starts the packaged app itself, not just its server: waits for its window to load the app, checks
// what a user would notice (pages and API calls work, a second start doesn't open a second app,
// quitting leaves nothing running), and fails on a crash or after a time limit:
//
//   node scripts/smoke-app.mjs [--screenshot file.png] <app binary> [arguments for the app]
//
// It uses a throwaway profile, so it never touches an installed copy's data. On Linux it needs a
// display (xvfb-run) and fails if the page runs outside Chromium's sandbox.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import puppeteer from "puppeteer-core";
import { probeEnv } from "./smoke-demo-runtime.mjs";

const START_MS = 180_000;
const QUIT_MS = 20_000;

const args = process.argv.slice(2);
const screenshot = args[0] === "--screenshot" ? path.resolve(args.splice(0, 2)[1]) : null;
const [binary, ...appArgs] = args;
assert.ok(binary, "usage: smoke-app.mjs [--screenshot file.png] <app binary> [arguments]");

const say = (text) => console.log(`[smoke-app] ${text}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const running = (child) => child.exitCode === null && child.signalCode === null;

const freePort = () => new Promise((resolve, reject) => {
	const server = net.createServer().once("error", reject).listen(0, "127.0.0.1", () => {
		const { port } = server.address();
		server.close(() => resolve(port));
	});
});

async function until(what, ms, test) {
	const deadline = Date.now() + ms;
	for (;;) {
		const value = await test();
		if (value) return value;
		if (Date.now() > deadline) throw new Error(`timed out after ${ms / 1000} s: ${what}`);
		await sleep(250);
	}
}

// PID, parent and command line of every process.
function processes() {
	if (process.platform === "win32") {
		const { stdout } = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
			"[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, CommandLine | ConvertTo-Json -Compress"],
			{ encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
		return JSON.parse(stdout).map((p) => ({ pid: p.ProcessId, parent: p.ParentProcessId, command: p.CommandLine ?? "" }));
	}
	const { stdout } = spawnSync("ps", ["-A", "-ww", "-o", "pid=,ppid=,args="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
	return stdout.split("\n").map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)).filter(Boolean)
		.map(([, pid, parent, command]) => ({ pid: Number(pid), parent: Number(parent), command }));
}

function treeOf(root) {
	const all = processes();
	const tree = all.filter((p) => p.pid === root);
	for (const p of tree) tree.push(...all.filter((child) => child.parent === p.pid));
	return tree;
}

// Chromium's sandbox puts a page in its own user namespace and filters its system calls.
async function assertSandboxed() {
	const session = await browser.target().createCDPSession();
	const { processInfo } = await session.send("SystemInfo.getProcessInfo");
	const renderers = processInfo.filter((p) => p.type === "renderer");
	assert.ok(renderers.length > 0, "the app has a renderer process");
	for (const { id: pid } of renderers) {
		assert.match(fs.readFileSync(`/proc/${pid}/status`, "utf8"), /^Seccomp:\s*2$/m, "the page's system calls are filtered");
		assert.notEqual(fs.readlinkSync(`/proc/${pid}/ns/pid`), fs.readlinkSync("/proc/self/ns/pid"), "the page has its own namespaces");
	}
	say("the page runs in Chromium's sandbox");
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), "lh app é 学-"));
const profile = path.join(home, "Just Learn Things");
const port = await freePort();
const start = () => spawn(path.resolve(binary), [...appArgs, `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], {
	cwd: home,
	// CI keeps the app from downloading its tools.
	env: { ...probeEnv(process.env, home), CI: "1" },
	stdio: ["ignore", "pipe", "pipe"],
});

let output = "";
const keep = (data) => { output = (output + data).slice(-20_000); };
const started = Date.now();
const app = start();
app.stdout.on("data", keep);
app.stderr.on("data", keep);
app.on("error", keep);
let browser;
let tree = [];
try {
	const alive = () => assert.ok(running(app), `the app stopped by itself (${app.signalCode ?? app.exitCode})`);
	browser = await until("the app's debugging port", START_MS, () => {
		alive();
		return puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null);
	});
	const page = await until("the app's window", START_MS, async () => {
		alive();
		return (await browser.pages()).find((p) => p.url().startsWith("http://127.0.0.1:"));
	});
	const errors = [];
	page.on("pageerror", (error) => errors.push(String(error)));
	// The class is set by the app's own code once React runs in the window.
	await until("the app's page", START_MS, () => {
		alive();
		return page.evaluate(() => document.readyState === "complete" && document.documentElement.classList.contains("lh-electron") && document.body.innerText.trim().length > 0).catch(() => false);
	});
	say(`window loaded ${page.url()} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
	assert.equal(await page.evaluate(() => window.lh?.platform), process.platform, "the preload bridge works");
	for (const route of ["/api/graph", "/api/models", "/api/settings"]) {
		const status = await page.evaluate((url) => fetch(url).then((response) => response.status), route);
		assert.equal(status, 200, `GET ${route} from the window`);
	}
	assert.ok(fs.existsSync(path.join(profile, "data")), `the app keeps its data in ${profile}`);
	say("API calls from the window work, and data goes to the profile");
	if (screenshot) await page.screenshot({ path: screenshot });
	if (process.platform === "linux") await assertSandboxed();

	const second = start();
	await until("a second start to hand over to the first", 60_000, () => !running(second));
	alive();
	assert.equal((await browser.pages()).filter((p) => p.url().startsWith("http://127.0.0.1:")).length, 1, "a second start opens no second window");
	say("a second start hands over to the first");
	assert.deepEqual(errors, [], "page errors");

	tree = treeOf(app.pid);
	const quitting = Date.now();
	// The way a user does it, except on a Mac, where closing the window leaves the app open.
	if (process.platform === "darwin") app.kill("SIGTERM");
	else await page.evaluate(() => window.close()).catch(() => {});
	await until("the app to quit", QUIT_MS, () => !running(app));
	const left = await until("the app's processes to end", 5000, () => {
		const now = new Set(processes().map((p) => `${p.pid} ${p.command}`));
		return tree.some((p) => now.has(`${p.pid} ${p.command}`)) ? null : [];
	}).catch(() => tree);
	assert.deepEqual(left, [], "processes left after quitting");
	assert.equal(app.exitCode, 0, `exit code (signal ${app.signalCode})`);
	say(`quit in ${Date.now() - quitting} ms; all ${tree.length} processes gone`);
} catch (error) {
	console.error(`[smoke-app] FAIL: ${error.stack}`);
	console.error(`--- app output ---\n${output}`);
	process.exitCode = 1;
} finally {
	await browser?.disconnect();
	for (const { pid } of running(app) ? treeOf(app.pid) : []) try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
	await sleep(500);
	try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 10 }); } catch { /* it's in the temp folder */ }
}
process.exit();
