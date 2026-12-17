"use strict";
const { spawn } = require("node:child_process");
const path = require("node:path");
const { endTree } = require("./server-guard/process-tree.cjs");

// More than the two seconds server-guard/guard.cjs gives open requests.
const QUIT_MS = 5000;

const running = (child) => child.exitCode === null && child.signalCode === null;

/** The server, under this binary's own Node. `resources` holds the preloads, outside app.asar. */
function spawnServer({ entry, resources, env }) {
	const preloads = [
		// Next's native title setter would check this Node-mode process in as a foreground Mac app.
		...(process.platform === "darwin" ? [path.join(resources, "server-title-guard.cjs")] : []),
		path.join(resources, "server-guard", "guard.cjs"),
	];
	return spawn(process.execPath, [...preloads.flatMap((file) => ["--require", file]), entry], {
		cwd: path.dirname(entry),
		env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
		stdio: ["ignore", "pipe", "pipe", "ipc"],
		// Node ends other children at once when this process dies on Windows, which would leave what
		// they started. A detached server sees the IPC channel close and cleans up first.
		detached: process.platform === "win32",
	});
}

/** Resolves once the server is gone, and with it everything it started. */
function stopServer(child, quitMs = QUIT_MS) {
	if (!running(child)) return Promise.resolve();
	return new Promise((resolve) => {
		const force = setTimeout(() => endTree(child.pid), quitMs);
		child.once("exit", () => {
			clearTimeout(force);
			resolve();
		});
		if (process.platform !== "win32") child.kill("SIGTERM");
		else if (child.connected) child.send({ channel: "lh:shell", op: "quit" }, () => {});
		else endTree(child.pid);
	});
}

/** For exit handlers, which can't wait. */
function endServer(child) {
	if (running(child)) endTree(child.pid);
}

module.exports = { spawnServer, stopServer, endServer };
