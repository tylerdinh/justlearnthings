import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { exe, featureSupported, killTree, OWN_GROUP, plainFolder, removeTree } from "./runtime/platform.ts";
import { ownSandbox, toolEnv, toolPaths } from "./own-tools.ts";
import { runtimeStatus } from "./runtime/setup.ts";
import { runSandboxed, SandboxError, withoutSecrets } from "./video-sandbox.ts";
import { videoPython } from "./video-tools.ts";

const TIMEOUT_MS = 60_000;

// The Linux launcher starts a Python; this one becomes latexmk.
const EXEC = "import os, sys; os.execv(sys.argv[1], sys.argv[1:])";

function findLatexmk(): string | null {
	const tools = toolPaths();
	if (tools.own.latex || featureSupported("practice")) {
		const latexmk = path.join(/* turbopackIgnore: true */ tools.latexBin, exe("latexmk"));
		return fs.existsSync(latexmk) ? latexmk : null;
	}
	const usual = process.platform === "win32" ? [] : ["/Library/TeX/texbin", "/usr/local/bin", "/opt/homebrew/bin", "/usr/bin"];
	const dirs = [...(process.env.PATH ?? "").split(path.delimiter), ...usual];
	for (const dir of dirs) {
		if (!dir) continue;
		const candidate = path.join(/* turbopackIgnore: true */ dir, exe("latexmk"));
		try { fs.accessSync(candidate, fs.constants.X_OK); return candidate; } catch { /* next */ }
	}
	return null;
}

export type CompileResult = { ok: true; pdf: string } | { ok: false; error: string; log: string };

export function latexErrors(log: string): string {
	const lines = log.split(/\r?\n/);
	const out: string[] = [];
	for (let i = 0; i < lines.length && out.length < 12; i++) {
		if (!lines[i]!.startsWith("!")) continue;
		out.push(lines[i]!);
		for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) if (/^l\.\d+/.test(lines[j]!)) out.push(lines[j]!);
	}
	return out.join("\n");
}

// The problems' math is model-written and goes into the .tex as is, and TeX reads any file it can name
// (\input, \openin): its own openin_any=p doesn't stop absolute paths. So latexmk runs in the video
// sandbox, which lets it read TeX and write only `dir`: always on macOS, and on Linux once the video
// Python is there for the launcher to run on. Windows' sandbox would open itself again for every
// practice folder, so there it runs as before, as it does on Linux without the sandbox.
async function runLatexmk(latexmk: string, dir: string, args: string[], supported: boolean): Promise<void> {
	const run = { cwd: dir, writeDir: dir, timeoutMs: TIMEOUT_MS, ...ownSandbox() };
	if (process.platform === "darwin") {
		await runSandboxed([latexmk, ...args], run);
		return;
	}
	const python = process.platform === "linux" ? videoPython() : null;
	if (python && fs.existsSync(python)) {
		try {
			await runSandboxed([python, "-c", EXEC, latexmk, ...args], run);
			return;
		} catch (err) {
			// The launcher refused to start (an older kernel, say): compile as without it.
			if (!(err instanceof SandboxError)) throw err;
		}
	}
	const texbin = path.dirname(latexmk);
	await new Promise<void>((resolve) => {
		const child = spawn(/* turbopackIgnore: true */ latexmk, args, {
			cwd: plainFolder(dir),
			env: supported ? toolEnv(withoutSecrets(process.env) as NodeJS.ProcessEnv) : { ...(withoutSecrets(process.env) as NodeJS.ProcessEnv), PATH: `${texbin}${path.delimiter}${process.env.PATH ?? ""}` },
			stdio: "ignore",
			...OWN_GROUP,
		});
		// The whole tree: latexmk alone would leave a looping pdflatex behind, holding the files open.
		const timer = setTimeout(() => killTree(child), TIMEOUT_MS);
		const done = () => { clearTimeout(timer); resolve(); };
		child.on("error", done);
		child.on("close", done);
	});
}

export async function compileTex(dir: string, base = "set"): Promise<CompileResult> {
	const supported = featureSupported("practice");
	// Where setup runs, another TeX is never used; a missing latexmk means setup isn't done.
	const status = supported ? runtimeStatus() : null;
	const tex = status ? { ready: status.ready.practice, percent: status.percent.practice } : null;
	const latexmk = tex && !tex.ready ? null : findLatexmk();
	if (!latexmk) {
		return tex
			? { ok: false, error: `LaTeX is still being set up (${Math.min(99, tex.percent)}%). Try again in a minute.`, log: "" }
			: { ok: false, error: `LaTeX isn't installed. Install ${process.platform === "darwin" ? "MacTeX (or TeX Live)" : "TeX Live"} to typeset practice sets.`, log: "" };
	}
	const pdf = path.join(dir, `${base}.pdf`);
	removeTree(pdf); // so an old PDF is never mistaken for this run's
	await runLatexmk(latexmk, dir, ["-pdf", "-interaction=nonstopmode", "-halt-on-error", `${base}.tex`], supported);
	let log = "";
	try { log = fs.readFileSync(path.join(dir, `${base}.log`), "utf8"); } catch { /* no log */ }
	const errors = latexErrors(log);
	if (!errors && fs.existsSync(pdf)) return { ok: true, pdf };
	return { ok: false, error: errors || "LaTeX stopped without a PDF.", log };
}
