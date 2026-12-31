/**
 * An explicit value in the record wins; an absent key resolves to the factory
 * default, except the model: there is no factory model, so unset resolves to null
 * and whatever needs it refuses (503 models_not_configured).
 * Browser-safe: import config types only (config.ts pulls node:path).
 */

import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { SearchEngineId } from "./search.ts";
import {
	DISCLOSURE_KINDS,
	FACTORY_SETTINGS,
	type AppearanceSettings,
	type DisclosureKind,
	type FactorySettings,
	type DictationSettings,
	type CompactionSettings,
	type CustomModel,
	type CustomModelOverride,
	type GraphSettings,
	type UserSettings,
} from "./settings.ts";

/** Undefined thinking level is legal: the engine build picks it from DEFAULT_THINKING_ORDER. */
export interface EffectiveModel {
	provider: string;
	id: string;
	thinkingLevel?: ThinkingLevel;
}

export type EffectiveAppearance = FactorySettings["appearance"];

export function resolveExpandByDefault(stored: AppearanceSettings["expandByDefault"]): Record<DisclosureKind, boolean> {
	const factory = FACTORY_SETTINGS.appearance.expandByDefault;
	return Object.fromEntries(DISCLOSURE_KINDS.map((kind) => [kind, stored?.[kind] ?? factory[kind]])) as Record<DisclosureKind, boolean>;
}

export interface EffectiveSettings {
	dictation: Required<DictationSettings>;
	agent: {
		workerRequestConcurrency: number;
		/** As stored; absent key → enabled. */
		tools: Record<string, boolean>;
		/** As stored; absent key → override off. */
		prompts: Record<string, boolean>;
		/** As stored; engine resolution needs the keys, so it happens in server/search.ts. */
		search: { engine?: SearchEngineId };
		/** As stored; absent → on. Consumers use graphToolsEnabled. */
		graphTools: { enabled?: boolean };
	};
	/** The one model everything runs on. Null when none is chosen. */
	model: EffectiveModel | null;
	appearance: EffectiveAppearance;
	graph: Required<GraphSettings>;
	compaction: Required<CompactionSettings>;
	customProvider: { baseUrl: string; models: CustomModel[]; overrides: Record<string, CustomModelOverride>; manualModels: string[] };
}

/** A choice without a model (a thinking level alone) is inert. */
export function resolveModel(record: UserSettings | null): EffectiveModel | null {
	const choice = record?.models?.strong;
	if (!choice?.model) return null;
	return { provider: choice.model.provider, id: choice.model.id, thinkingLevel: choice.thinkingLevel };
}

/** `record` is null on first boot. */
export function resolveSettings(record: UserSettings | null): EffectiveSettings {
	const agent = record?.agent ?? {};
	const appearance = record?.appearance ?? {};
	const md = appearance.mdRendering ?? {};
	const graph = record?.graph ?? {};
	const factoryAppearance = FACTORY_SETTINGS.appearance;
	const factoryMd = factoryAppearance.mdRendering;
	return {
		dictation: {
			language: record?.dictation?.language ?? FACTORY_SETTINGS.dictation.language,
		},
		agent: {
			workerRequestConcurrency: agent.workerRequestConcurrency ?? FACTORY_SETTINGS.agent.workerRequestConcurrency,
			tools: agent.tools ?? {},
			prompts: agent.prompts ?? {},
			search: agent.search ?? {},
			graphTools: agent.graphTools ?? {},
		},
		model: resolveModel(record),
		appearance: {
			fontFamily: appearance.fontFamily ?? factoryAppearance.fontFamily,
			proseFontSize: appearance.proseFontSize ?? factoryAppearance.proseFontSize,
			codeLigatures: appearance.codeLigatures ?? factoryAppearance.codeLigatures,
			sessionNameSerif: appearance.sessionNameSerif ?? factoryAppearance.sessionNameSerif,
			compactSessionList: appearance.compactSessionList ?? factoryAppearance.compactSessionList,
			transcriptMaxWidth: appearance.transcriptMaxWidth ?? factoryAppearance.transcriptMaxWidth,
			adaptiveQuestions: appearance.adaptiveQuestions ?? factoryAppearance.adaptiveQuestions,
			mdRendering: {
				headingWeight: md.headingWeight ?? factoryMd.headingWeight,
			},
			expandByDefault: resolveExpandByDefault(appearance.expandByDefault),
		},
		graph: {
			enabled: graph.enabled ?? FACTORY_SETTINGS.graph.enabled,
			// Display-only: picks the home's main view (canvas vs chains), never gates data.
			rendering: graph.rendering ?? FACTORY_SETTINGS.graph.rendering,
		},
		compaction: {
			thresholdTokens: record?.compaction?.thresholdTokens ?? FACTORY_SETTINGS.compaction.thresholdTokens,
			includeReasoning: record?.compaction?.includeReasoning ?? FACTORY_SETTINGS.compaction.includeReasoning,
		},
		customProvider: {
			baseUrl: record?.customProvider?.baseUrl ?? "",
			models: record?.customProvider?.models ?? [],
			overrides: record?.customProvider?.overrides ?? {},
			manualModels: record?.customProvider?.manualModels ?? [],
		},
	};
}

export function extractionEnabled(graph: { enabled: boolean }): boolean {
	return graph.enabled;
}

/** The toggle gates tool registration, but the tools mean nothing unless the graph runs. */
export function graphToolsEnabled(effective: {
	graph: { enabled: boolean };
	agent: { graphTools: { enabled?: boolean } };
}): boolean {
	return effective.graph.enabled && (effective.agent.graphTools.enabled ?? true);
}


