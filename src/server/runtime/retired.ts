import * as fs from "node:fs";
import * as path from "node:path";
import { PATHS } from "../../../config.ts";
import { writeFileAtomicSync } from "../../store/atomic-write.ts";
import type { RuntimePaths } from "./paths.ts";
import { hfModelDir } from "./pieces/common.ts";
import { removeTree } from "./platform.ts";

// Narration ran on Kokoro, and cloned voices on ZONOS3-Mini, before the one narrator (docs/adr/0003).
const RETIRED_PIECES = ["kokoro", "zonos-env", "zonos-model", "voice-engine"];

/** Deletes what the voices before the narrator left: Kokoro's model, the voice clone tools and the saved voice
 *  fingerprints, a few GB. Videos made with them keep their files. Finds nothing to do after its first run. */
export function removeRetired(p: RuntimePaths): void {
	const gone = [
		path.join(p.root, "envs", "zonos"),
		path.join(p.root, "zonos"),
		path.join(p.root, "voice-engine"),
		hfModelDir(path.join(p.hfHome, "hub"), "hexgrad/Kokoro-82M"),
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
		if (RETIRED_PIECES.some((id) => id in state)) {
			for (const id of RETIRED_PIECES) delete state[id];
			writeFileAtomicSync(p.state, `${JSON.stringify(state, null, "\t")}\n`);
		}
	} catch {
		// no state yet
	}
}
