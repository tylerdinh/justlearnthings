"use strict";
const { spawnSync } = require("node:child_process");
const path = require("node:path");

// Synchronous: the last callers are exit handlers.

function taskkill(pids) {
	if (pids.length === 0) return;
	spawnSync(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"),
		["/F", "/T", ...pids.flatMap((pid) => ["/PID", String(pid)])],
		{ stdio: "ignore", windowsHide: true, timeout: 10_000 });
}

/** Every process below `pid`, also those in their own process groups. Not for Windows. */
function descendants(pid) {
	const ps = spawnSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8", timeout: 5000, maxBuffer: 16 * 1024 * 1024 });
	const children = new Map();
	for (const line of (ps.stdout ?? "").split("\n")) {
		const [child, parent] = line.trim().split(/\s+/).map(Number);
		if (!child || child === ps.pid) continue;
		if (!children.has(parent)) children.set(parent, []);
		children.get(parent).push(child);
	}
	const found = [];
	for (const queue = [pid]; queue.length > 0;) {
		const next = children.get(queue.shift()) ?? [];
		found.push(...next);
		queue.push(...next);
	}
	return found;
}

function kill(pid) {
	try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
}

/** Ends what this process started. `direct` is its living children: Windows can only walk down from those. */
function endDescendants(direct) {
	if (process.platform === "win32") taskkill(direct);
	else descendants(process.pid).forEach(kill);
}

/** Ends another process with everything below it. */
function endTree(pid) {
	if (process.platform === "win32") return taskkill([pid]);
	const below = descendants(pid);
	kill(pid);
	below.forEach(kill);
}

module.exports = { endDescendants, endTree };
