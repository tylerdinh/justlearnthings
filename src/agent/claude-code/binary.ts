import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { CLAUDE_CODE_SETUP, type ClaudeCodePlatform } from "../../core/contracts/claude-code.ts";

type BinaryLookup = {
	env: Record<string, string | undefined>;
	platform: NodeJS.Platform;
	homeDir: string;
	cwd?: string;
	isExecutable: (path: string) => boolean;
	/** Names in a folder; none if it isn't there. */
	list: (dir: string) => string[];
};

type SearchSpec = {
	paths: path.PlatformPath;
	names: string[];
	knownDirs: string[];
	/** A parent folder per Node version, and where each keeps its programs. */
	versioned?: [parent: string, bin: string][];
	/** Searched inside every folder too. */
	inside?: string;
};

function getWindowsSearchSpec(env: BinaryLookup["env"], homeDir: string, list: BinaryLookup["list"]): SearchSpec {
	const paths = path.win32;
	const appData = env.APPDATA ?? paths.join(homeDir, "AppData", "Roaming");
	// WinGet puts one of its two folders on PATH, which a server that was already running never sees.
	const winget = paths.join(env.LOCALAPPDATA ?? paths.join(homeDir, "AppData", "Local"), "Microsoft", "WinGet");
	const packages = paths.join(winget, "Packages");

	return {
		paths,
		// Direct spawn deliberately uses no shell, so npm's claude.cmd isn't runnable.
		// The program it starts is in the package beside it.
		names: ["claude.exe"],
		inside: paths.join("node_modules", "@anthropic-ai", "claude-code", "bin"),
		knownDirs: [
			paths.join(homeDir, ".local", "bin"),
			paths.join(homeDir, ".claude", "local"),
			env.npm_config_prefix ?? paths.join(appData, "npm"),
			paths.join(winget, "Links"),
			...list(packages).filter((name) => name.startsWith("Anthropic.ClaudeCode_")).map((name) => paths.join(packages, name)),
		],
	};
}

function getPosixSearchSpec(env: BinaryLookup["env"], homeDir: string): SearchSpec {
	const paths = path.posix;
	const npmBin = env.npm_config_prefix
		? paths.join(env.npm_config_prefix, "bin")
		: paths.join(homeDir, ".npm-global", "bin");

	return {
		paths,
		names: ["claude"],
		knownDirs: [
			paths.join(homeDir, ".local", "bin"),
			paths.join(homeDir, ".claude", "local"),
			npmBin,
			"/opt/homebrew/bin",
			"/usr/local/bin",
			// Nix (home-manager with useUserPackages, standalone home-manager /
			// nix profile, NixOS/nix-darwin system packages). These are only on
			// PATH after shell init, so desktop launches never see them.
			...(env.USER ? [paths.join("/etc/profiles/per-user", env.USER, "bin")] : []),
			paths.join(homeDir, ".nix-profile", "bin"),
			"/run/current-system/sw/bin",
			// So are these package and version managers'.
			paths.join(homeDir, ".volta", "bin"),
			paths.join(homeDir, ".bun", "bin"),
			paths.join(homeDir, "Library", "pnpm"),
			paths.join(homeDir, ".local", "share", "pnpm"),
		],
		versioned: [
			[paths.join(env.NVM_DIR ?? paths.join(homeDir, ".nvm"), "versions", "node"), "bin"],
			...[env.FNM_DIR, paths.join(homeDir, "Library", "Application Support", "fnm"), paths.join(homeDir, ".local", "share", "fnm"), paths.join(homeDir, ".fnm")]
				.flatMap((dir): [string, string][] => (dir ? [[paths.join(dir, "node-versions"), paths.join("installation", "bin")]] : [])),
			[paths.join(homeDir, ".asdf", "installs", "nodejs"), "bin"],
			[paths.join(homeDir, ".local", "share", "mise", "installs", "node"), "bin"],
		],
	};
}

/** Every installed copy, in the order they are preferred. */
export function resolveClaudeBinaries({ env, platform, homeDir, cwd = process.cwd(), isExecutable, list }: BinaryLookup): string[] {
	const { paths, names, knownDirs, versioned = [], inside } = platform === "win32"
		? getWindowsSearchSpec(env, homeDir, list)
		: getPosixSearchSpec(env, homeDir);

	const pathDirs = (env.PATH ?? "").split(paths.delimiter).filter(Boolean);
	const dirs = [...pathDirs, ...knownDirs];
	// The newest Node first.
	for (const [parent, bin] of versioned) {
		for (const version of list(parent).sort((a, b) => b.localeCompare(a, "en", { numeric: true }))) dirs.push(paths.join(parent, version, bin));
	}
	if (inside) dirs.push(...dirs.map((dir) => paths.join(dir, inside)));

	const found = new Set<string>();
	for (const name of names) {
		for (const dir of dirs) {
			// Discovery is relative to the server cwd; probes/model work use
			// different directories and must receive the same absolute identity.
			const candidate = paths.resolve(cwd, dir, name);
			if (isExecutable(candidate)) found.add(candidate);
		}
	}

	return [...found];
}

function isExecutableFile(filePath: string): boolean {
	try {
		fs.accessSync(filePath, fs.constants.X_OK);
		return fs.statSync(filePath).isFile();
	} catch {
		return false;
	}
}

// The copy the last version check settled on: an old one can come first.
let chosen: string | null = null;
export const chooseClaudeBinary = (binary: string): void => { chosen = binary; };

export function getClaudeBinaries(): string[] {
	const all = resolveClaudeBinaries({
		env: process.env,
		platform: process.platform,
		homeDir: os.homedir(),
		isExecutable: isExecutableFile,
		list: (dir) => { try { return fs.readdirSync(/* turbopackIgnore: true */ dir); } catch { return []; } },
	});
	return chosen && all.includes(chosen) ? [chosen, ...all.filter((b) => b !== chosen)] : all;
}

export const getClaudeBinary = (): string | null => getClaudeBinaries()[0] ?? null;

/** The system the server runs on, which is where Claude Code must be. */
export const claudeCodePlatform = (platform: NodeJS.Platform = process.platform): ClaudeCodePlatform => platform === "win32" ? "windows" : "posix";

/** What starts this copy from a terminal. On Windows the installer's folder isn't always on PATH, so its copy is
 *  named in full; npm's and WinGet's are found by name. */
export function claudeCommand(binary: string | null, platform: NodeJS.Platform = process.platform, homeDir: string = os.homedir()): string {
	const own = path.win32.join(homeDir, ".local", "bin", "claude.exe");
	return platform === "win32" && binary?.toLowerCase() === own.toLowerCase() ? CLAUDE_CODE_SETUP.windows.signIn : "claude";
}
