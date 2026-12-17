import * as fs from "node:fs";
import { SETTINGS_FILE } from "../../config.ts";
import { claudeDefaults } from "../core/claude-defaults.ts";
import { CLAUDE_CODE_PROVIDER } from "../core/contracts/claude-code.ts";
import { CURRENT_SETTINGS_VERSION, defaultOrderLevel, MODEL_SLOTS, type ModelsSettings } from "../core/settings.ts";
import { settingsStore } from "../store/settings.ts";
import { claudeCodeAvailable } from "./claude-code-config.ts";
import { claudeCodeInstallationStatus } from "./claude-code.ts";
import { modelCatalog, refreshConnectionCatalog } from "./model-catalog.ts";

// No slot has a model. A settings file that can't be read is left alone.
function unset(): boolean {
	const record = settingsStore.readSettings();
	return record ? MODEL_SLOTS.every((slot) => !record.models?.[slot]?.model) : !fs.existsSync(SETTINGS_FILE);
}

/** First run: if Claude Code is installed and nothing else is connected, the models start on it, with no key to enter
 *  and nothing to pick. Saved choices and other connections are never overruled. */
export async function startOnClaudeCode(): Promise<void> {
	if (!unset() || !claudeCodeAvailable()) return;
	try {
		await refreshConnectionCatalog();
		if ((await claudeCodeInstallationStatus()).state !== "meets-minimum") return;
		const { models, providers } = modelCatalog();
		if (providers.some((p) => p.keyPresent && p.id !== CLAUDE_CODE_PROVIDER)) return;
		const picks = claudeDefaults(models);
		const slots: ModelsSettings = {};
		for (const slot of MODEL_SLOTS) {
			const pick = picks[slot];
			if (!pick) return;
			slots[slot] = { model: { provider: pick.provider, id: pick.id }, thinkingLevel: defaultOrderLevel(pick.supportedLevels) };
		}
		// Something may have been saved meanwhile.
		if (!unset()) return;
		const record = settingsStore.readSettings() ?? { version: CURRENT_SETTINGS_VERSION };
		settingsStore.writeSettings({ ...record, models: { ...record.models, ...slots } });
	} catch (error) {
		console.warn("[claude-code] couldn't start on Claude Code:", error);
	}
}
