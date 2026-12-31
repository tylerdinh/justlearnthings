"use client";
// Only provider keys count (tool keys like Deepgram unlock no models). The keys pill takes precedence
// over the model setup CTA, since model pickers list only what keys unlock.

import { useEffect, useState } from "react";
import type { ModelCatalogResponse } from "@/src/core";
import { useModelCatalog } from "@/components/model-catalog";

/** Whether a model is chosen, not whether its provider is available. Keeps the last known answer
 *  while a connection change reloads the catalog. */
export function useModelSetup(initialConfigured: boolean) {
	const { catalog } = useModelCatalog();
	const [lastConfigured, setLastConfigured] = useState(initialConfigured);
	const configured = catalog ? !!catalog.choice : lastConfigured;
	useEffect(() => { if (catalog) setLastConfigured(!!catalog.choice); }, [catalog]);
	return { catalog, configured, zeroKeys: catalog ? !catalog.providers.some((p) => p.keyPresent) : false };
}

/** A known unavailable route needs an explicit replacement, never an
 * automatic provider/model substitution. Unknown metadata defers to the
 * server's admission gate instead of declaring a route disconnected. */
export function selectedModelUnavailable(catalog: ModelCatalogResponse | undefined, selected: string | undefined): boolean {
	return !!catalog && !!selected && !catalog.models.some((m) => `${m.provider}:${m.id}` === selected);
}

/** Reuse the ordinary control (also opened by the existing keyboard action). */
export function openModelPicker(): void {
	window.dispatchEvent(new CustomEvent("lh:kbd-open-model-picker"));
}

export function ZeroKeysPill({ onOpen, inline = false }: { onOpen: () => void; inline?: boolean }) {
	const button = (
		<button
			type="button"
			data-testid="setup-cta-keys"
			onClick={onOpen}
			className="cursor-pointer rounded-sm border border-border bg-card px-3 py-1.5 font-ui text-xs text-foreground transition-colors duration-100 hover:bg-jlt-hover"
		>
			Connect Claude or add a key
		</button>
	);
	return inline ? button : <div className="pointer-events-auto mb-2 flex justify-center">{button}</div>;
}
