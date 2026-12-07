"use strict";
// Preloaded into the packaged server, so that nothing it starts (a render, a LaTeX run, an
// installer) outlives the app. Ships outside app.asar, like server-title-guard.cjs.
const { ChildProcess } = require("node:child_process");
const { subscribe } = require("node:diagnostics_channel");
const { endDescendants } = require("./process-tree.cjs");

// Next finishes open requests before it exits; a long one must not keep the app from quitting.
const GRACE_MS = 2000;

const children = new Set();
subscribe("child_process", ({ process: child }) => {
	children.add(child);
	// Not "exit", which a failed spawn never emits.
	child.once("close", () => children.delete(child));
});

process.on("exit", () => {
	const living = [...children].filter((child) => child.pid && child.exitCode === null && child.signalCode === null);
	if (living.length > 0) endDescendants(living.map((child) => child.pid));
});

process.on("SIGTERM", () => setTimeout(() => process.exit(143), GRACE_MS).unref());

// Windows has no SIGTERM: kill() there ends the server before it can stop an install and release
// its lock. The shell asks over IPC instead, and the same listeners run.
let quitting = false;
function quit() {
	if (quitting) return;
	quitting = true;
	process.emit("SIGTERM", "SIGTERM");
}
process.on("message", (message) => {
	if (message?.channel === "lh:shell" && message.op === "quit") quit();
});
// The shell crashed or was killed. A server left behind would share its data with the next one.
process.on("disconnect", quit);

// The server has no console on Windows, so each console program it starts would open one.
if (process.platform === "win32") {
	const { spawn } = ChildProcess.prototype;
	ChildProcess.prototype.spawn = function (options) {
		options.windowsHide = true;
		return spawn.call(this, options);
	};
}
