import { strict as assert } from "node:assert";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";

// Before the app loads: updating also clears an old folder in the data directory, which must not be the real one.
const home = fs.mkdtempSync(path.join(os.tmpdir(), "jlt-speech-home-"));
process.env.LH_DATA_DIR = path.join(home, "data");
process.env.LH_RUNTIME_DIR = path.join(home, "runtime");
after(() => fs.rmSync(home, { recursive: true, force: true }));

const { DICTATION_LANGUAGES, isDictationLanguage } = await import("../src/core/dictation.ts");
const { sanitizeUserSettings } = await import("../src/core/settings.ts");
const { checkOwnCopy } = await import("../src/server/own-tools.ts");
const { speechLanguage } = await import("../src/server/speech.ts");
const { runtimeEnv, runtimePaths } = await import("../src/server/runtime/paths.ts");
const { hfModelDir } = await import("../src/server/runtime/pieces/common.ts");
const { PINS } = await import("../src/server/runtime/pins.ts");
const { removeRetired } = await import("../src/server/runtime/retired.ts");

const tempDir = (t: { after(fn: () => void): void }) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jlt-speech-test-"));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	return dir;
};

test("every dictation language is one Nano knows", () => {
	const nano = ["ar", "de", "el", "en", "es", "fr", "it", "ja", "ko", "nl", "pl", "pt", "vi", "zh"];
	const offered = DICTATION_LANGUAGES.filter(({ code }) => code !== "multi").map(({ code }) => speechLanguage(code));
	assert.deepEqual([...new Set(offered)].sort(), nano);
	assert.equal(speechLanguage("multi"), null);
	assert.equal(isDictationLanguage("zh-HK"), false, "Cantonese would be heard as Mandarin");
});

test("a saved language Nano lacks falls back to the default, others stay", () => {
	assert.deepEqual(sanitizeUserSettings({ version: 1, dictation: { language: "hi" } })?.dictation, {});
	assert.deepEqual(sanitizeUserSettings({ version: 1, dictation: { language: "de-CH" } })?.dictation, { language: "de-CH" });
	assert.deepEqual(sanitizeUserSettings({ version: 1, dictation: { language: "multi" } })?.dictation, { language: "multi" });
});

test("an own Speech model must hold Nano's file", async (t) => {
	const dir = tempDir(t);
	fs.writeFileSync(path.join(dir, "config.json"), "{}");
	assert.deepEqual(await checkOwnCopy("dictationModel", dir), { ok: false, problem: `missing ${PINS.speech.model.file}` });
	const nano = path.join(dir, "nano");
	fs.mkdirSync(nano);
	fs.writeFileSync(path.join(nano, PINS.speech.model.file), "");
	assert.deepEqual(await checkOwnCopy("dictationModel", nano), { ok: true });
});

test("updating deletes Whisper and keeps dictation wanted", (t) => {
	const p = runtimePaths(tempDir(t));
	const whisper = [
		path.join(p.root, "envs", "whisper"),
		hfModelDir(path.join(p.hfHome, "hub"), "mlx-community/whisper-large-v3-turbo"),
		hfModelDir(path.join(p.hfHome, "hub"), "dropbox-dash/faster-whisper-large-v3-turbo"),
	];
	const kept = [path.join(p.root, "envs", "video"), p.narrator, p.speechEnv];
	for (const dir of [...whisper, ...kept]) fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(p.state, JSON.stringify({ "whisper-env": "old-env", "whisper-model": "old-model", narrator: "n" }));

	removeRetired(p);
	for (const dir of whisper) assert.equal(fs.existsSync(dir), false, dir);
	for (const dir of kept) assert.equal(fs.existsSync(dir), true, dir);
	// The old versions don't match Nano's, so setup installs it.
	const state = () => JSON.parse(fs.readFileSync(p.state, "utf8")) as Record<string, string>;
	assert.deepEqual(state(), { "speech-env": "old-env", "speech-model": "old-model", narrator: "n" });

	fs.writeFileSync(p.state, JSON.stringify({ ...state(), "speech-env": "new-env", "whisper-env": "old-env" }));
	removeRetired(p);
	assert.equal(state()["speech-env"], "new-env", "a finished install is never marked old");
});

test("ONNX Runtime's reports to Microsoft are off", () => {
	assert.equal(runtimeEnv(process.env).ORT_DISABLE_TELEMETRY, "1");
});
