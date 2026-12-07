// Builds an unsigned desktop package for the system it runs on, into dist/:
//
//   npm run desktop:package
//
// Windows gets an installer, Linux an AppImage and a .deb, and a Mac what
// `npm run desktop:dist:unsigned` makes. Next traces the native modules of the
// computer it builds on, so there is no packaging for another system.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);

function run(command, args) {
	console.log(`\n[package] ${args.map((arg) => path.relative(ROOT, path.resolve(ROOT, arg))).join(" ")}`);
	const { status, signal, error } = spawnSync(command, args, { cwd: ROOT, stdio: "inherit" });
	if (error) throw error;
	if (status === 0) return;
	console.error(`[package] that step failed (${signal ?? status})`);
	process.exit(status ?? 1);
}

// Through Node, not npm's .cmd files, which Windows only runs in a shell.
const node = (...args) => run(process.execPath, args);
const bin = (name) => {
	const manifest = require.resolve(`${name}/package.json`);
	return path.join(path.dirname(manifest), require(manifest).bin[name]);
};

if (process.platform === "darwin") {
	run("npm", ["run", "desktop:dist:unsigned"]);
	process.exit();
}
const target = { "win32-x64": "--win", "linux-x64": "--linux" }[`${process.platform}-${process.arch}`];
if (!target) {
	console.error(`[package] the desktop app has no ${process.platform} ${process.arch} package, only Windows and Linux x64 and Apple silicon Macs`);
	process.exit(1);
}
for (const dir of ["dist", path.join(".next", "standalone")]) fs.rmSync(path.join(ROOT, dir), { recursive: true, force: true });
node(bin("next"), "build");
// Check the fresh trace before any static copying/curation.
node("scripts/smoke-provider-runtime.mjs");
node("scripts/build-server.mjs");
node("scripts/smoke-server.mjs", "--electron");
node(bin("electron-builder"), target, "--x64", "--publish", "never");
