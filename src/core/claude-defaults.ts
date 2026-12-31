// A saved choice always wins over this default. Claude Code (your plan) wins over the Anthropic API when both exist.
import { CLAUDE_CODE_PROVIDER } from "./contracts/claude-code.ts";
import type { ModelCatalogEntry } from "./contracts/models.ts";

export const CLAUDE_PROVIDERS: readonly string[] = [CLAUDE_CODE_PROVIDER, "anthropic"];

/** 0 for Claude Code, 1 for Anthropic, 2 for everything else. */
export function claudeRank(provider: string): number {
	const i = CLAUDE_PROVIDERS.indexOf(provider);
	return i < 0 ? CLAUDE_PROVIDERS.length : i;
}

/** "claude-opus-5-5" → [5, 5]; dated snapshots ("-20251001") are not versions. */
function version(id: string): number[] {
	return (id.match(/\d+/g) ?? []).filter((n) => n.length < 8).map(Number);
}

function newer(a: ModelCatalogEntry, b: ModelCatalogEntry): number {
	const va = version(a.id), vb = version(b.id);
	for (let i = 0; i < Math.max(va.length, vb.length); i++) {
		const d = (vb[i] ?? 0) - (va[i] ?? 0);
		if (d) return d;
	}
	return a.id.length - b.id.length; // the undated alias over its snapshot
}

/** The newest Opus that reads images, from the first Claude provider that has one. */
export function claudeDefault(models: readonly ModelCatalogEntry[]): ModelCatalogEntry | undefined {
	for (const provider of CLAUDE_PROVIDERS) {
		const pick = models.filter((m) => m.provider === provider && m.id.toLowerCase().includes("opus") && m.input.includes("image")).sort(newer)[0];
		if (pick) return pick;
	}
	return undefined;
}
