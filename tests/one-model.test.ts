import { strict as assert } from "node:assert";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, beforeEach, test } from "node:test";
import type { ModelCatalogEntry, UserSettings } from "../src/core/index.ts";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "jlt-one-model-"));
process.env.LH_DATA_DIR = data; // before config.ts loads
process.env.LH_AUTH_FILE = path.join(data, "auth.json");
process.env.ANTHROPIC_API_KEY = "test";
const { claudeDefault, isModelsRefusal, modelConfigured, modelsNotConfigured, resolveModel, resolveSettings, sanitizeUserSettings } = await import("../src/core/index.ts");
const { settingsStore } = await import("../src/store/settings.ts");
const { stores } = await import("../src/server/stores.ts");
const { appEngine, readsImages } = await import("../src/server/engine.ts");
const { parseAgentSettingsBody, parseModelsSettingsBody } = await import("../src/server/settings-body.ts");
const { modelCatalog, validateModelsSettings } = await import("../src/server/model-catalog.ts");
const { automaticFollowUpAllowed } = await import("../src/server/jobs.ts");
const { composeModelChoice, emptyModelsNote, selectableModels } = await import("../components/settings/model-choice.ts");
after(() => fs.rmSync(data, { recursive: true, force: true }));
beforeEach(() => fs.rmSync(path.join(data, "settings.json"), { force: true }));

const main = { provider: "anthropic", id: "claude-opus-4-5" };
const other = { provider: "openai", id: "gpt-5" };
const old = {
	version: 1,
	models: { strong: { model: main, thinkingLevel: "high", cacheRetention: "long" }, cheap: { model: other }, vision: { model: other, thinkingLevel: "low" } },
	agent: { workerRequestConcurrency: 3, models: { extractor: { model: other }, sideQuestion: { thinkingLevel: "low" } } },
} as unknown as UserSettings;

test("settings with three slots and overrides load as Main alone, and the rest is dropped", () => {
	const settings = sanitizeUserSettings(old)!;
	assert.deepEqual(settings.models, { strong: { model: main, thinkingLevel: "high", cacheRetention: "long" } });
	assert.deepEqual(settings.agent, { workerRequestConcurrency: 3 });
	assert.deepEqual(resolveSettings(settings).model, { ...main, thinkingLevel: "high" });
	assert.equal(modelConfigured(settings.models), true);
});

test("no Main means no model, whatever the other slots held", () => {
	for (const models of [undefined, {}, { cheap: { model: other }, vision: { model: other } }, { strong: { thinkingLevel: "high" } }, { strong: null }, { strong: { model: { provider: "openai" } } }]) {
		const settings = sanitizeUserSettings({ version: 1, models });
		assert.equal(resolveModel(settings), null);
		assert.equal(modelConfigured(settings?.models), false);
	}
	assert.equal(resolveModel(null), null);
});

test("work without a model says to choose one; older saved refusals still read as refusals", () => {
	assert.throws(() => appEngine(), { message: "Choose a model in Settings → Models." });
	assert.equal(isModelsRefusal(modelsNotConfigured().error), true);
	assert.equal(isModelsRefusal("No model configured — set up your models first (missing: cheap)"), true);
	assert.equal(isModelsRefusal("The model failed."), false);
	assert.equal(modelCatalog().choice, null);
});

test("background work runs on the one model, read fresh", () => {
	settingsStore.writeSettings(old);
	assert.equal(appEngine().model.id, main.id);
	assert.equal(readsImages(appEngine()), true);
	assert.equal(modelCatalog().choice?.model.id, main.id);
	settingsStore.writeSettings({ version: 1, models: { strong: { model: { provider: "anthropic", id: "claude-haiku-4-5" } } } });
	assert.equal(appEngine().model.id, "claude-haiku-4-5");
});

test("a lesson's own saved model is ignored, and follow-ups obey the connection's background switch", () => {
	settingsStore.writeSettings(old);
	const chat = stores.chatStore.createChat("Lesson");
	const file = path.join(data, "chats", `${chat.id}.json`);
	fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), settings: { model: { provider: "chatgpt", id: "x" } } }));
	assert.equal(automaticFollowUpAllowed(chat.id), true);
	// ChatGPT isn't connected here, so nothing may run in the background on it.
	settingsStore.writeSettings({ version: 1, models: { strong: { model: { provider: "chatgpt", id: "x" } } } });
	assert.equal(automaticFollowUpAllowed(chat.id), false);
});

test("saving checks the choice and ignores the retired ones", () => {
	assert.deepEqual(parseModelsSettingsBody({ strong: { model: main, thinkingLevel: "low" }, cheap: { model: other } }), { ok: true, settings: { strong: { model: main, thinkingLevel: "low" } } });
	assert.deepEqual(parseModelsSettingsBody({}), { ok: true, settings: {} });
	for (const strong of [null, {}, { thinkingLevel: "low" }, { model: { provider: "openai" } }, { model: main, thinkingLevel: 1 }, { model: main, cacheRetention: "week" }]) {
		assert.equal(parseModelsSettingsBody({ strong }).ok, false);
	}
	assert.deepEqual(parseAgentSettingsBody({ models: { extractor: { model: other } } }), { ok: true, settings: {} });
	const missing = { strong: { model: { provider: "anthropic", id: "gone" } } };
	assert.equal(validateModelsSettings(missing).ok, false);
	assert.equal(validateModelsSettings(missing, missing).ok, true); // unchanged, so its thinking level can still change
});

const entry = (provider: string, id: string, input: ("text" | "image")[] = ["text", "image"]) => ({ provider, id, input, name: id, supportedLevels: ["off"] }) as unknown as ModelCatalogEntry;

test("menus list models that read images, and any custom endpoint's", () => {
	const text = entry("groq", "text-only", ["text"]), image = entry("openai", "gpt-5"), custom = entry("custom", "local", ["text"]);
	assert.deepEqual(selectableModels([text, image, custom]), [image, custom]);
	assert.equal(emptyModelsNote([text, image]), undefined);
	assert.match(emptyModelsNote([text])!, /read images/);
	assert.match(emptyModelsNote([])!, /provider key/);
	assert.equal(emptyModelsNote(undefined), undefined);
});

test("the Claude default is the newest Opus, Claude Code first", () => {
	const api = [entry("anthropic", "claude-opus-4-1"), entry("anthropic", "claude-opus-4-5"), entry("anthropic", "claude-haiku-4-5")];
	assert.equal(claudeDefault(api)?.id, "claude-opus-4-5");
	assert.equal(claudeDefault([...api, entry("claude-code", "opus")])?.provider, "claude-code");
	assert.equal(claudeDefault([entry("anthropic", "claude-haiku-4-5"), entry("openai", "gpt-5")]), undefined);
});

test("changing the model keeps the saved cache choice", () => {
	assert.deepEqual(composeModelChoice({ strong: { model: main, thinkingLevel: "high", cacheRetention: "long" } }, "openai", "gpt-5", "low"),
		{ strong: { model: other, thinkingLevel: "low", cacheRetention: "long" } });
});
