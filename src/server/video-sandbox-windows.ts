import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PATHS } from "../../config.ts";

// What python/sandbox/windows.py is told. One AppContainer for every install; each video's folder has a
// capability of its own, so a run writes only its own video.

const PROFILE = "JustLearnThings.Videos";
const TOOLS = "justLearnThingsVideoTools";

export const windowsRoot = (): string => process.env.SystemRoot ?? "C:\\Windows";

export const windowsFonts = (): string[] => [path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "Microsoft", "Windows", "Fonts")];

/** `trees`: tools with many files, opened once per install. `files`: folders looked through on every run. */
export type WindowsFolders = { write: string; trees: string[]; files: string[]; listable: string[] };

const there = (dirs: string[]) => [...new Set(dirs)].filter((d) => fs.existsSync(d));

export function windowsConfig(o: WindowsFolders & { args: string[]; cwd: string; env: Record<string, string | undefined> }): string {
	return JSON.stringify({
		profile: PROFILE, tools: TOOLS, folder: `justLearnThingsVideo${createHash("sha256").update(o.write.toLowerCase()).digest("hex").slice(0, 32)}`,
		write: o.write, trees: there(o.trees), files: there(o.files), list: there(o.listable), closed: there([os.homedir(), PATHS.data, path.dirname(o.write)]),
		args: o.args, cwd: o.cwd, env: o.env,
	});
}

// A tool installed again is a new folder, which must be opened again.
export function windowsKey(o: WindowsFolders): string {
	return JSON.stringify([o.write, ...there([...o.trees, ...o.files])].map((d) => { const st = fs.statSync(d, { bigint: true }); return [d, String(st.ino), String(st.birthtimeNs)]; }));
}
