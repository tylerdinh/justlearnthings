// pi-ai owns all catalog and thinking-level data; this module only projects and validates,
// so there is no second registry to drift. A provider appears exactly when its key is present.

import { clampThinkingLevel, getSupportedThinkingLevels, type Api, type Model } from "@earendil-works/pi-ai";
import { getBuiltinModels } from "@earendil-works/pi-ai/providers/all";
import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import { piModels } from "../agent/models.ts";
import { customProviderAvailable } from "./custom-provider.ts";
import { chatGPTConnected, chatGPTModel, chatGPTModels, refreshChatGPTModels } from "../agent/chatgpt-bridge.ts";
import { NATIVE_SUBSCRIPTIONS } from "../core/contracts/subscriptions.ts";
import { nativeSubscriptionId, nativeSubscriptionConnected, nativeSubscriptionModel, nativeSubscriptionModels, refreshSubscriptionModels } from "../agent/subscription-bridge.ts";

export async function refreshConnectionCatalog(provider?: string): Promise<void> {
	await Promise.all([
		// The subscription bridge still trusts only the bundled OpenAI catalog.
		!provider || provider === "chatgpt" ? refreshChatGPTModels(getBuiltinModels("openai").filter((m): m is Model<"openai-responses"> => m.api === "openai-responses")) : Promise.resolve(),
		!provider || nativeSubscriptionId(provider) ? refreshSubscriptionModels() : Promise.resolve(),
	]);
}
function connectionModel(provider: string, id: string): Model<Api> | undefined {
	if (provider === CLAUDE_CODE_PROVIDER && !claudeCodeAvailable()) return undefined;
	return provider === "chatgpt" ? chatGPTModel(id) : nativeSubscriptionId(provider) ? nativeSubscriptionModel(provider, id) : piModels().getModel(provider, id);
}
function connectionProviderIds(): string[] { return [...piModels().getProviders().map((p) => p.id), "chatgpt", ...NATIVE_SUBSCRIPTIONS.map((p) => p.logicalId)]; }
import { effectiveSettings, stores } from "./stores.ts";
import { keyValue } from "./keys.ts";
import type {
	CatalogProvider,
	ModelCatalogEntry,
	ModelCatalogResponse,
} from "../core/contracts/models.ts";
import { AUTH_PROVIDER_KEYS, CUSTOM_PROVIDER } from "../core/auth-keys.ts";
import { claudeCodeAvailable } from "./claude-code-config.ts";
import { CLAUDE_CODE_PROVIDER } from "../agent/claude-code/constants.ts";
import {
	customProviderUsable,
	type ModelsSettings,
} from "../core/settings.ts";

export type ModelDto = ModelCatalogEntry;

function savedChoice(): ModelCatalogResponse["choice"] {
	const choice = stores.settingsStore.readSettings()?.models?.strong;
	return choice?.model ? { ...choice, model: choice.model } : null;
}

export function catalogProviders(): CatalogProvider[] {
	piModels();
	return AUTH_PROVIDER_KEYS.map((p) => ({
		id: p.id,
		envVar: p.envVar,
		keyPresent: keyValue(p.envVar) !== undefined,
	})).concat([
		{ id: "chatgpt", envVar: "", keyPresent: chatGPTConnected() },
		{ id: CLAUDE_CODE_PROVIDER, envVar: "", keyPresent: claudeCodeAvailable() },
		...NATIVE_SUBSCRIPTIONS.map((p) => ({ id: p.logicalId, envVar: "", keyPresent: nativeSubscriptionConnected(p.providerId) })),
		// keyPresent means usable here: keyless local servers are allowed.
		...(customProviderUsable(effectiveSettings().customProvider)
			? [{ id: CUSTOM_PROVIDER.id, envVar: CUSTOM_PROVIDER.envVar, keyPresent: customProviderAvailable() }]
			: []),
	]).sort((a, b) => a.id.localeCompare(b.id));
}

function keyedProviderIds(): Set<string> {
	return new Set(catalogProviders().filter((p) => p.keyPresent).map((p) => p.id));
}

export function toModelDto(model: Model<Api>): ModelDto {
	return {
		id: model.id,
		name: model.name,
		provider: model.provider,
		reasoning: model.reasoning,
		input: [...model.input],
		supportedLevels: getSupportedThinkingLevels(model),
		cost: model.provider === CLAUDE_CODE_PROVIDER || model.provider === CUSTOM_PROVIDER.id ? null : {
			input: model.cost.input,
			output: model.cost.output,
			cacheRead: model.cost.cacheRead,
			cacheWrite: model.cost.cacheWrite,
		},
		contextWindow: model.provider === CLAUDE_CODE_PROVIDER ? null : model.contextWindow,
		maxTokens: model.provider === CLAUDE_CODE_PROVIDER ? null : model.maxTokens,
	};
}

// provider:id → contextWindow. CLI aliases are excluded: only a session's own CLI report knows
// their window. There is no fallback; a missing model has no known limit.
export function catalogContextLimits(): Map<string, number> {
	const keyed = keyedProviderIds();
	const index = new Map<string, number>();
	for (const provider of piModels().getProviders()) {
		if (!keyed.has(provider.id) || provider.id === CLAUDE_CODE_PROVIDER) continue;
		for (const model of piModels().getModels(provider.id)) {
			index.set(`${provider.id}:${model.id}`, model.contextWindow);
		}
	}
	for (const model of [...chatGPTModels(), ...nativeSubscriptionModels()]) index.set(`${model.provider}:${model.id}`, model.contextWindow);
	return index;
}

export function modelCatalog(): ModelCatalogResponse {
	const keyed = keyedProviderIds();
	const models = piModels()
		.getProviders()
		.filter((p) => keyed.has(p.id))
		.flatMap((p) => piModels().getModels(p.id))
		.map(toModelDto)
		.sort((a, b) => (a.provider === b.provider ? a.id.localeCompare(b.id) : a.provider.localeCompare(b.provider)))
		.concat([...chatGPTModels(), ...nativeSubscriptionModels()].map(toModelDto));
	return {
		models,
		choice: savedChoice(),
		providers: catalogProviders(),
	};
}

export type SettingsValidation = { ok: true } | { ok: false; error: string };

// An unchanged model skips the catalog check: a disconnected subscription loses its catalog,
// but its stored selection must not block changing the thinking level.
export function validateModelsSettings(settings: ModelsSettings, stored?: ModelsSettings): SettingsValidation {
	const model = settings.strong?.model;
	const previous = stored?.strong?.model;
	if (!model || (previous && model.provider === previous.provider && model.id === previous.id)) return { ok: true };
	const providers = connectionProviderIds();
	if (!providers.includes(model.provider)) {
		return { ok: false, error: `Unknown provider "${model.provider}" — configured: ${providers.join(", ")}` };
	}
	if (!connectionModel(model.provider, model.id)) {
		return { ok: false, error: `No model "${model.id}" in the ${model.provider} catalog` };
	}
	// Levels never reject; the route clamps them (clampModelsLevels).
	return { ok: true };
}

// A model swap keeps a pinned thinking level by clamping it to the new model's nearest supported
// level, the same clamp the engine applies at runtime, and saving the clamped value.

// Without model metadata the level is kept; runtime clamps after reconnect.
function clampLevelFor(provider: string, id: string, level: ThinkingLevel): ThinkingLevel {
	const model = connectionModel(provider, id);
	return model ? clampThinkingLevel(model, level) : level;
}

export function clampModelsLevels(settings: ModelsSettings): ModelsSettings {
	const choice = settings.strong;
	if (!choice?.model || choice.thinkingLevel === undefined) return settings;
	return { strong: { ...choice, thinkingLevel: clampLevelFor(choice.model.provider, choice.model.id, choice.thinkingLevel) } };
}
