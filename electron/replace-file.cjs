"use strict";
const fs = require("node:fs/promises");
const { setTimeout: sleep } = require("node:timers/promises");

/** Rename over `to`. Windows refuses while another program (antivirus, the search indexer) holds
 * the file open, usually for a moment; giving up at once would lose a rotated sign-in token. */
async function replaceFile(from, to, rename = fs.rename) {
	for (let delay = 10; ; delay *= 2) {
		try {
			return await rename(from, to);
		} catch (error) {
			if (process.platform !== "win32" || !["EPERM", "EACCES", "EBUSY"].includes(error.code) || delay > 1000) throw error;
			await sleep(delay);
		}
	}
}

module.exports = { replaceFile };
