// Defined here, not in the server catalog, so client components never import server code.
import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { ModelChoice } from "../settings.ts";

/** Costs are USD per 1M tokens. */
export interface ModelCatalogEntry {
	id: string;
	name: string;
	provider: string;
	reasoning: boolean;
	input: ("text" | "image")[];
	supportedLevels: ThinkingLevel[];
	/** Null when LearnHarness cannot estimate prices for this connection. */
	cost: { input: number; output: number; cacheRead: number; cacheWrite: number } | null;
	/** Null for native CLI aliases whose effective limits are session-specific. */
	contextWindow: number | null;
	maxTokens: number | null;
}

export interface ModelCatalogResponse {
	models: ModelCatalogEntry[];
	/** The one model everything runs on. Null when none is chosen. */
	choice: (ModelChoice & { model: { provider: string; id: string } }) | null;
	/** Includes disconnected providers; a row does not imply the provider has selectable models. */
	providers: CatalogProvider[];
}

export type ModelCatalogRefreshOutcome = "updated" | "unchanged" | "no-providers";

export interface ModelCatalogRefreshResponse {
	outcome: ModelCatalogRefreshOutcome;
	catalog: ModelCatalogResponse;
}

export interface CatalogProvider {
	id: string;
	/** Empty for subscription/native CLI routes. */
	envVar: string;
	/** Local availability, not a remote health check; keyless custom connections can be true without a key. */
	keyPresent: boolean;
}