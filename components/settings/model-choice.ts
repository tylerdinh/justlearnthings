import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { ModelCatalogEntry, ModelsSettings } from "@/src/core";
import { CUSTOM_PROVIDER } from "@/src/core";

// Apart from agent-section so the model pill doesn't pull the whole settings dialog into every page.

/** Keeps the saved cache choice, which only the advanced settings show. */
export function composeModelChoice(models: ModelsSettings | undefined, provider: string, id: string, thinking: ThinkingLevel | undefined): ModelsSettings {
	const cacheRetention = models?.strong?.cacheRetention;
	return { strong: {
		...(cacheRetention !== undefined ? { cacheRetention } : {}),
		model: { provider, id },
		...(thinking ? { thinkingLevel: thinking } : {}),
	} };
}

/** The app's one model has to read pictures. Custom endpoint models stay: the endpoint may not say. */
export function selectableModels(models: ModelCatalogEntry[] | undefined): ModelCatalogEntry[] | undefined {
	return models?.filter((m) => m.input.includes("image") || m.provider === CUSTOM_PROVIDER.id);
}

/** What the menu says when nothing can be picked. */
export function emptyModelsNote(models: ModelCatalogEntry[] | undefined): string | undefined {
	if (!models || selectableModels(models)!.length > 0) return undefined;
	return models.length === 0 ? "No models. Add a provider key in Settings → Providers and keys." : "None of your models can read images. Add another provider.";
}
