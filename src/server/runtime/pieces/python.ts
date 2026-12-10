import * as fs from "node:fs";
import * as path from "node:path";
import type { Piece } from "../manifest.ts";
import { isUnder } from "../platform.ts";
import { managedPython, moveIntoPlace, output } from "./common.ts";

export type PythonPin = { versions: readonly string[]; bytes: number };

export function pythonPiece(pin: PythonPin): Piece {
	return {
		id: "python",
		label: "Python",
		version: pin.versions.join("+"),
		bytes: pin.bytes,
		needs: ["uv"],
		async install(ctx) {
			const dir = path.join(ctx.stage, "python");
			// --no-bin: no python3.x links in ~/.local/bin. --no-registry: no entry among the user's own Pythons on Windows.
			await ctx.run(ctx.paths.uv, ["python", "install", ...pin.versions, "--install-dir", dir, "--no-bin", "--no-registry", "--no-config", "--quiet"]);
			relativeLinks(dir);
			ctx.progress(pin.bytes);
			moveIntoPlace(dir, ctx.paths.pythonInstalls);
		},
		async verify(p) {
			for (const version of pin.versions) {
				const found = await output(p.uv, ["python", "find", version, "--managed-python", "--no-python-downloads", "--no-config"], p);
				if (!found || !isUnder(found.trim(), p.pythonInstalls) || !fs.existsSync(managedPython(p, version))) return false;
			}
			return true;
		},
	};
}

// uv links `cpython-3.12-…` by absolute path; relative links keep the folder working after a move.
// On Windows the link is a junction, which can only be absolute, so it goes: nothing uses that name.
function relativeLinks(dir: string, root = dir): void {
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		const p = path.join(dir, e.name);
		if (e.isSymbolicLink()) {
			const target = fs.readlinkSync(p);
			if (process.platform === "win32") {
				fs.unlinkSync(p);
			} else if (path.isAbsolute(target) && target.startsWith(root + path.sep)) {
				fs.rmSync(p);
				fs.symlinkSync(path.relative(dir, target), p);
			}
		} else if (e.isDirectory()) {
			relativeLinks(p, root);
		}
	}
}
