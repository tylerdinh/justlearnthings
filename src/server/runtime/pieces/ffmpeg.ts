import * as path from "node:path";
import type { Piece } from "../manifest.ts";
import { exe } from "../platform.ts";
import { type Download, moveIntoPlace, output, SetupError, unzip } from "./common.ts";

// `files`: where each program is in the zip.
export type FfmpegPin = { version: string; archives: readonly (Download & { files: { ffmpeg?: string; ffprobe?: string } })[] };

// What the pinned Linux build was linked against (Ubuntu 22.04, Debian 12, Fedora 36).
const MIN_GLIBC = 35;

function assertGlibc(): void {
	if (process.platform !== "linux") return;
	Object.assign(process.report, { excludeNetwork: true }); // it would look up every open connection's name
	const { header } = process.report.getReport() as { header?: { glibcVersionRuntime?: string } };
	const minor = /^2\.(\d+)/.exec(header?.glibcVersionRuntime ?? "")?.[1];
	if (!minor || Number(minor) < MIN_GLIBC) throw new SetupError("ffmpeg needs a newer Linux (glibc 2.35, as in Ubuntu 22.04 or Debian 12).");
}

export function ffmpegPiece(pin: FfmpegPin): Piece {
	return {
		id: "ffmpeg",
		label: "ffmpeg",
		version: pin.version,
		bytes: pin.archives.reduce((n, a) => n + a.bytes, 0),
		needs: [],
		async install(ctx) {
			assertGlibc();
			const staged = { ffmpeg: path.join(ctx.stage, exe("ffmpeg")), ffprobe: path.join(ctx.stage, exe("ffprobe")) };
			for (const a of pin.archives) {
				const zip = await ctx.download(a.url, a.sha256, a.bytes);
				await unzip(zip, {
					...(a.files.ffmpeg ? { [a.files.ffmpeg]: staged.ffmpeg } : {}),
					...(a.files.ffprobe ? { [a.files.ffprobe]: staged.ffprobe } : {}),
				});
			}
			moveIntoPlace(staged.ffprobe, ctx.paths.ffprobe);
			moveIntoPlace(staged.ffmpeg, ctx.paths.ffmpeg);
		},
		async verify(p) {
			const filters = await output(p.ffmpeg, ["-hide_banner", "-filters"], p);
			const probe = await output(p.ffprobe, ["-version"], p);
			return !!filters && /^\s*\S+\s+ass\s/m.test(filters) && /^\s*\S+\s+subtitles\s/m.test(filters) && probe !== null;
		},
	};
}
