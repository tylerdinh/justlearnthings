import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { pipeline } from "node:stream/promises";
import { createInflateRaw } from "node:zlib";
import { ROOT } from "../../../../config.ts";
import { withoutSecrets } from "../../video-sandbox.ts";
import type { InstallCtx } from "../manifest.ts";
import { runtimeEnv, type RuntimePaths } from "../paths.ts";
import { exe, forPlatform, removeTree, venvPython, whileHeld } from "../platform.ts";

export type Download = { url: string; sha256: string; bytes: number };
export type HfModel = { repo: string; revision: string; bytes: number };

// Its message says what the user can do, so it is shown as it is and setup doesn't try again by itself.
export class SetupError extends Error {}

export const PYTHON_DIR = path.join(/* turbopackIgnore: true */ ROOT, "python");

export function shortDigest(text: string | Buffer): string {
	return createHash("sha256").update(text).digest("hex").slice(0, 12);
}

// Drops the user's uv, pip and Python settings: an index URL or PYTHONPATH would change what gets installed.
export function installerEnv(base: NodeJS.ProcessEnv, p: RuntimePaths): NodeJS.ProcessEnv {
	const env = withoutSecrets(base);
	for (const k of Object.keys(env)) if (/^(UV_|PIP_|PYTHON)/i.test(k)) delete env[k];
	// Either way the files exist once, also before uv's cache is emptied.
	return { ...runtimeEnv(env as NodeJS.ProcessEnv, p), UV_LINK_MODE: process.platform === "darwin" ? "clone" : "hardlink" };
}

export function output(cmd: string, args: string[], p: RuntimePaths, timeoutMs = 120_000): Promise<string | null> {
	return new Promise((resolve) => {
		execFile(/* turbopackIgnore: true */ cmd, args, { cwd: p.root, env: installerEnv(process.env, p), timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (error, stdout) => {
			resolve(error ? null : stdout);
		});
	});
}

export const REPLACED = ".replaced";

// Windows can't delete a program that is running, and deleting a folder in use would leave half of
// it. Moving the old copy into the stage works or changes nothing; the engine deletes it there.
export function moveIntoPlace(from: string, to: string): void {
	const old = `${from}${REPLACED}-${Date.now()}`;
	const aside = process.platform === "win32" && fs.existsSync(to);
	if (aside) whileHeld(() => fs.renameSync(to, old));
	else removeTree(to);
	fs.mkdirSync(path.dirname(to), { recursive: true });
	try {
		whileHeld(() => fs.renameSync(from, to));
	} catch (error) {
		if (aside) fs.renameSync(old, to);
		throw error;
	}
}

const TAR = process.platform === "darwin" ? "/usr/bin/tar" : "tar";

// Into the stage. An .exe is a 7-Zip archive that extracts itself into the current folder.
export async function unpack(ctx: InstallCtx, archive: string): Promise<void> {
	if (archive.endsWith(".exe")) await ctx.run(archive, ["-y"], { cwd: ctx.stage });
	else await ctx.run(TAR, [archive.endsWith(".xz") ? "-xJf" : "-xzf", archive, "-C", ctx.stage]);
	removeTree(archive);
}

// Extracts only `files` (name in the zip → where to write it), as programs. Read here because a
// Linux desktop may lack unzip and Windows' tar can't write to every folder name.
export async function unzip(zip: string, files: Record<string, string>): Promise<void> {
	const handle = await fs.promises.open(zip);
	try {
		const read = async (at: number, length: number) => {
			const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, at);
			return buffer.subarray(0, bytesRead);
		};
		const { size } = await handle.stat();
		const tail = await read(Math.max(0, size - 65_557), 65_557); // the end record and the longest comment
		const end = tail.lastIndexOf("PK\x05\x06", undefined, "latin1");
		if (end < 0) throw new Error(`${path.basename(zip)} is not a zip file`);
		const list = await read(tail.readUInt32LE(end + 16), tail.readUInt32LE(end + 12));
		const left = new Map(Object.entries(files));
		for (let at = 0; at + 46 <= list.length; at += 46 + list.readUInt16LE(at + 28) + list.readUInt16LE(at + 30) + list.readUInt16LE(at + 32)) {
			const name = list.toString("utf8", at + 46, at + 46 + list.readUInt16LE(at + 28));
			const to = left.get(name);
			if (!to) continue;
			const method = list.readUInt16LE(at + 10);
			if (method !== 8) throw new Error(`${name} is compressed in a way setup can't read`);
			const header = list.readUInt32LE(at + 42);
			const local = await read(header, 30);
			const start = header + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
			await pipeline(
				fs.createReadStream(zip, { start, end: start + list.readUInt32LE(at + 20) - 1 }),
				createInflateRaw(),
				fs.createWriteStream(to, { mode: 0o755 }),
			);
			if (fs.statSync(to).size !== list.readUInt32LE(at + 24)) throw new Error(`${name} came out of the zip with the wrong size`);
			left.delete(name);
		}
		if (left.size > 0) throw new Error(`${path.basename(zip)} has no ${[...left.keys()].join(", ")}`);
	} finally {
		await handle.close();
	}
}

export function managedPython(p: RuntimePaths, version: string): string {
	const [major, minor] = version.split(".");
	const build = forPlatform({ "mac-arm64": "macos-aarch64-none", "linux-x64": "linux-x86_64-gnu", "win-x64": "windows-x86_64-none" });
	const dir = path.join(p.pythonInstalls, `cpython-${version}-${build}`);
	return process.platform === "win32" ? path.join(dir, exe("python")) : path.join(dir, "bin", `python${major}.${minor}`);
}

// `--no-build`: nothing is ever compiled on the learner's computer. uv's cache is emptied after,
// since the env holds its own copies and the wheels would otherwise keep ~1.7 GB.
export async function buildEnv(ctx: InstallCtx, o: { python: string; lock: string; target: string; findLinks?: string }): Promise<void> {
	const uv = ctx.paths.uv;
	await ctx.run(uv, ["venv", o.target, "--python", o.python, "--relocatable", "--no-config", "--no-python-downloads", "--quiet"]);
	await ctx.run(uv, [
		"pip", "sync", "--require-hashes", "--no-build", "--no-config", "--quiet",
		"--python", venvPython(o.target),
		...(o.findLinks ? ["--find-links", o.findLinks] : []),
		o.lock,
	]);
	try { removeTree(ctx.paths.uvCache); } catch { /* held open (Windows): the next env empties it */ }
}

// For Windows: torch, CTranslate2 and others need Microsoft's C++ runtime, which Windows doesn't come with
// and Python ships only part of. The msvc-runtime wheel puts it in the env's own folder; Python runs this
// line at startup, so every extension finds it there.
export function useOwnMsvcRuntime(env: string): void {
	fs.writeFileSync(path.join(env, "Lib", "site-packages", "msvc-runtime.pth"), "import os, sys; os.add_dll_directory(sys.prefix)\n");
}

export function hfModelDir(hub: string, repo: string): string {
	return path.join(hub, `models--${repo.replaceAll("/", "--")}`);
}

export function hfSnapshot(p: RuntimePaths, model: HfModel): string {
	return path.join(hfModelDir(path.join(p.hfHome, "hub"), model.repo), "snapshots", model.revision);
}

// No xet chunk cache, so the weights exist once; no shared blob store, so the model's folder
// holds its own files and can move. Links need a privilege on Windows, so there the files are plain.
const SNAPSHOT_PY = `
import os, sys
os.environ["HF_XET_CHUNK_CACHE_SIZE_BYTES"] = "0"
os.environ["HF_HUB_DISABLE_SHARED_BLOBS"] = "1"
os.environ["HF_HUB_DISABLE_PROGRESS_BARS"] = "1"
if os.name == "nt":
    os.environ["HF_HUB_DISABLE_SYMLINKS"] = "1"
from huggingface_hub import snapshot_download
snapshot_download(repo_id=sys.argv[1], revision=sys.argv[2], cache_dir=sys.argv[3])
`;

// Downloads into the stage so a killed download leaves nothing in the cache. `refs/main` names
// the pinned commit, so loading the model by name offline finds this snapshot.
export async function installSnapshot(ctx: InstallCtx, python: string, model: HfModel, doneBefore = 0): Promise<void> {
	const hub = path.join(ctx.stage, "hub");
	const dir = hfModelDir(hub, model.repo);
	const timer = setInterval(() => ctx.progress(doneBefore + Math.min(folderBytes(dir), model.bytes)), 1000);
	try {
		await ctx.run(python, ["-I", "-c", SNAPSHOT_PY, model.repo, model.revision, hub]);
	} finally {
		clearInterval(timer);
	}
	fs.mkdirSync(path.join(dir, "refs"), { recursive: true });
	fs.writeFileSync(path.join(dir, "refs", "main"), model.revision);
	ctx.progress(doneBefore + model.bytes);
	moveIntoPlace(dir, hfModelDir(path.join(ctx.paths.hfHome, "hub"), model.repo));
}

function folderBytes(dir: string): number {
	let total = 0;
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return 0;
	}
	for (const e of entries) {
		const p = path.join(dir, e.name);
		if (e.isDirectory()) total += folderBytes(p);
		else if (e.isFile()) total += fs.statSync(p, { throwIfNoEntry: false })?.size ?? 0;
	}
	return total;
}
