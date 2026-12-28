import * as fs from "node:fs";
import * as path from "node:path";
import { PATHS } from "../../../config.ts";
import { writeFileAtomicSync } from "../../store/atomic-write.ts";
import type { RuntimePaths } from "./paths.ts";
import { hfModelDir } from "./pieces/common.ts";
import { removeTree } from "./platform.ts";

// Narration ran on Kokoro, and cloned voices on ZONOS3-Mini, before the one narrator (docs/adr/0003).
const RETIRED_PIECES = ["kokoro", "zonos-env", "zonos-model", "voice-engine"];
// Dictation and word times ran on Whisper before Nano (docs/adr/0005). The entries move to the new names with their
// old versions, so setup sees dictation is wanted and installs Nano.
const RENAMED_PIECES = { "whisper-env": "speech-env", "whisper-model": "speech-model" };

/** Deletes what earlier versions downloaded and this one doesn't use, a few GB: Whisper, Kokoro's model, the voice
 *  clone tools and the saved voice fingerprints. Videos made with them keep their files. Finds nothing to do after its
 *  first run. */
export function removeRetired(p: RuntimePaths): void {
	const gone = [
		path.join(p.root, "envs", "whisper"),
		path.join(p.root, "envs", "zonos"),
		path.join(p.root, "zonos"),
		path.join(p.root, "voice-engine"),
		...["mlx-community/whisper-large-v3-turbo", "dropbox-dash/faster-whisper-large-v3-turbo", "hexgrad/Kokoro-82M"].map((repo) => hfModelDir(path.join(p.hfHome, "hub"), repo)),
		path.join(/* turbopackIgnore: true */ PATHS.data, "voices"),
	];
	for (const dir of gone) {
		try {
			if (fs.existsSync(dir)) removeTree(dir);
		} catch (err) {
			console.error(`[runtime] couldn't remove ${dir}:`, err);
		}
	}
	try {
		const state = JSON.parse(fs.readFileSync(p.state, "utf8")) as Record<string, string>;
		if ([...RETIRED_PIECES, ...Object.keys(RENAMED_PIECES)].some((id) => id in state)) {
			for (const [from, to] of Object.entries(RENAMED_PIECES)) if (state[from] !== undefined) state[to] ??= state[from];
			for (const id of [...RETIRED_PIECES, ...Object.keys(RENAMED_PIECES)]) delete state[id];
			writeFileAtomicSync(p.state, `${JSON.stringify(state, null, "\t")}\n`);
		}
	} catch {
		// no state yet
	}
}
