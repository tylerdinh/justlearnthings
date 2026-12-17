import * as path from "node:path";
import type { Piece } from "../manifest.ts";
import { type Download, moveIntoPlace, output, unpack, unzip } from "./common.ts";

// `file`: where uv is in the archive.
export type UvPin = Download & { version: string; file: string };

export function uvPiece(pin: UvPin): Piece {
	return {
		id: "uv",
		label: "uv",
		version: pin.version,
		bytes: pin.bytes,
		needs: [],
		async install(ctx) {
			const archive = await ctx.download(pin.url, pin.sha256, pin.bytes);
			const uv = path.join(ctx.stage, pin.file);
			if (archive.endsWith(".zip")) await unzip(archive, { [pin.file]: uv });
			else await unpack(ctx, archive);
			moveIntoPlace(uv, ctx.paths.uv);
		},
		async verify(p) {
			const out = await output(p.uv, ["--version"], p);
			return /^uv (\S+)/.exec(out ?? "")?.[1] === pin.version;
		},
	};
}
