import * as fs from "node:fs";
import * as path from "node:path";
import type { InstallCtx, Piece } from "../manifest.ts";
import { exe, isUnder, plainRoot } from "../platform.ts";
import { type Download, moveIntoPlace, output, SetupError, shortDigest, unpack } from "./common.ts";

// TinyTeX is extracted by hand because its install scripts would write to the home folder and PATH.

export type TexPin = Download & {
	version: string;
	year: number;
	packageBytes: number;
	// What the archive unpacks to.
	folder: string;
	// tlmgr and latexmk are Perl scripts. macOS has Perl and TinyTeX brings one for Windows, but Linux
	// desktops differ: Fedora's lacks modules both need. This one goes in with TeX's programs.
	perl?: Download & { version: string; folder: string };
};

const CTAN = "https://mirror.ctan.org/systems/texlive/tlnet";
const HISTORIC = "https://ftp.math.utah.edu/pub/tex/historic/systems/texlive";

// tlmgr refuses a repository from another TeX Live year, so once CTAN moves on, the pinned year's
// archive serves the packages.
export function texRepository(tlpdbHead: string, year: number): string {
	const release = /^depend release\/(\d{4})$/m.exec(tlpdbHead)?.[1];
	if (!release) throw new Error("Could not read the TeX Live release on CTAN");
	return Number(release) === year ? CTAN : `${HISTORIC}/${year}/tlnet-final`;
}

async function ctanHead(signal: AbortSignal): Promise<string> {
	const res = await fetch(`${CTAN}/tlpkg/texlive.tlpdb`, { headers: { Range: "bytes=0-4095" }, signal });
	if (!res.ok || !res.body) throw new Error(`CTAN answered HTTP ${res.status}`);
	const reader = res.body.getReader();
	const decoder = new TextDecoder();
	let text = "";
	while (text.length < 4096) {
		const { done, value } = await reader.read();
		if (done) break;
		text += decoder.decode(value, { stream: true });
	}
	await reader.cancel();
	return text;
}

async function addPerl(ctx: InstallCtx, perl: NonNullable<TexPin["perl"]>, tree: string, bin: string): Promise<void> {
	await unpack(ctx, await ctx.download(perl.url, perl.sha256, perl.bytes));
	fs.renameSync(path.join(ctx.stage, perl.folder), path.join(tree, "perl"));
	fs.symlinkSync(path.relative(bin, path.join(tree, "perl", "bin", "perl")), path.join(bin, "perl"));
}

// On Linux XeTeX needs the system's fontconfig, and installing a package fails if any program's format
// can't be rebuilt. Nothing here uses XeTeX, so its formats are switched off.
function skipXetex(tree: string): void {
	const dir = path.join(tree, "texmf-config", "web2c");
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, "fmtutil.cnf"), "#! xetex xetex language.def -etex xetex.ini\n#! xelatex xetex language.dat -etex xelatex.ini\n");
}

function onPath(name: string): boolean {
	return (process.env.PATH ?? "").split(path.delimiter).some((d) => d && fs.existsSync(path.join(/* turbopackIgnore: true */ d, name)));
}

function tlmgr(ctx: InstallCtx, tree: string, bin: string, args: string[]): Promise<void> {
	if (process.platform !== "win32") return ctx.run(path.join(bin, "tlmgr"), args, { path: [bin] });
	// Updating itself replaces files it has open, which only tlmgr.bat knows how to do. Run by its
	// relative name, so cmd never sees the folder's spaces.
	if (args.includes("--self")) return ctx.run(process.env.ComSpec ?? "cmd.exe", ["/d", "/c", path.join("bin", "windows", "tlmgr.bat"), ...args], { cwd: tree });
	// Otherwise as tlmgr.bat does it, but without a cmd in between: if the app is killed, Windows ends only the app's direct child.
	const perl = path.join(tree, "tlpkg", "tlperl");
	return ctx.run(path.join(perl, "bin", "perl.exe"), [path.join(tree, "texmf-dist", "scripts", "texlive", "tlmgr.pl"), ...args], {
		path: [path.join(perl, "bin"), bin],
		env: { PERL5LIB: path.join(perl, "lib") },
	});
}

// tlmgr exits with 0 even when a package failed to download or unpack, and only its log says so.
// Asking again installs what is missing, dependencies too.
async function installPackages(ctx: InstallCtx, tree: string, bin: string, packages: string[]): Promise<void> {
	const log = path.join(tree, "texmf-var", "web2c", "tlmgr.log");
	for (let left = 3; ; left--) {
		fs.rmSync(log, { force: true });
		await tlmgr(ctx, tree, bin, ["install", ...packages]);
		const failed = fs.existsSync(log) ? [...fs.readFileSync(log, "utf8").matchAll(/\] failed install: (\S+)/g)].map((m) => m[1]) : [];
		if (failed.length === 0) return;
		if (left === 1) throw new Error(`Couldn't install the LaTeX packages ${failed.join(", ")}`);
	}
}

export function texPiece(pin: TexPin, packages: string[]): Piece {
	return {
		id: "tex",
		label: "LaTeX",
		// A new package list is a new TeX install.
		version: `${pin.version}+${shortDigest([...packages, ...(pin.perl ? [pin.perl.version] : [])].join(" "))}`,
		bytes: pin.bytes + (pin.perl?.bytes ?? 0) + pin.packageBytes,
		needs: [],
		async install(given) {
			const ctx = { ...given, stage: path.join(plainRoot(given.paths.root), path.relative(given.paths.root, given.stage)) };
			// TinyTeX brings tlmgr a downloader on Windows only.
			if (process.platform === "linux" && !onPath("curl") && !onPath("wget")) throw new SetupError("LaTeX setup needs curl or wget. Install one, then retry.");
			await unpack(ctx, await ctx.download(pin.url, pin.sha256, pin.bytes));
			const tree = path.join(ctx.stage, pin.folder);
			const bin = path.join(tree, path.relative(ctx.paths.texRoot, ctx.paths.texBin));
			if (pin.perl) await addPerl(ctx, pin.perl, tree, bin);
			if (process.platform === "linux") skipXetex(tree);
			const repository = texRepository(await ctanHead(ctx.signal), pin.year);
			await tlmgr(ctx, tree, bin, ["option", "repository", repository]);
			await tlmgr(ctx, tree, bin, ["update", "--self"]);
			await installPackages(ctx, tree, bin, packages);
			ctx.progress(pin.bytes + (pin.perl?.bytes ?? 0) + pin.packageBytes);
			moveIntoPlace(tree, ctx.paths.texRoot);
		},
		async verify(p) {
			const latexmk = await output(path.join(p.texBin, exe("latexmk")), ["-v"], p);
			const font = await output(path.join(p.texBin, exe("kpsewhich")), ["cmunorm.otf"], p);
			return latexmk !== null && !!font?.trim() && isUnder(font.trim(), p.texRoot);
		},
	};
}
