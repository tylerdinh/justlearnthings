"use client";

import { useMemo } from "react";
import type { ChipSuggestion } from "@/components/flow/chip-field";
import { buildGraphModel, type GraphModel } from "@/components/graph/graph-model";
import { UNSORTED, fieldGroupOf, useFieldTags } from "@/components/graph/use-field-tags";
import { useGraphSnapshot } from "@/components/graph/use-graph-snapshot";
import { texPlain } from "@/components/graph/inline-tex";
import type { DeckOrigin } from "@/src/core";

const claimsMeta = (kind: string, n: number) => `${kind}, ${n} ${n === 1 ? "claim" : "claims"}`;
const fileTitle = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** `byField` is false while the graph has no fields: its groups are then lessons and notes, listed below anyway. */
export function originSuggestions(model: GraphModel, byField: boolean): ChipSuggestion<DeckOrigin>[] {
	const out: ChipSuggestion<DeckOrigin>[] = [];
	for (const g of byField ? model.groups : []) {
		if (g.name === UNSORTED) continue;
		out.push({ label: g.name, meta: claimsMeta(g.depth === 1 ? "Field" : "Subfield", g.members.length), value: { kind: "field", path: g.path, label: g.name } });
	}
	const sources = [
		{ kind: "lesson", meta: "Lesson", of: "sessions", title: (id: string) => model.sessions[id] },
		{ kind: "notes", meta: "Notes", of: "files", title: (id: string) => fileTitle(model.fileSources[id] ?? "") },
		{ kind: "walkthrough", meta: "Walkthrough", of: "walkthroughs", title: (id: string) => model.walkthroughs[id] },
	] as const;
	for (const source of sources) {
		const counts = new Map<string, number>();
		for (const c of model.claims) for (const id of c[source.of]) counts.set(id, (counts.get(id) ?? 0) + 1);
		for (const [id, n] of counts) {
			const label = source.title(id);
			if (label) out.push({ label, meta: claimsMeta(source.meta, n), value: { kind: source.kind, id, label } });
		}
	}
	for (const c of model.claims) {
		const label = texPlain(c.name);
		out.push({ label, meta: `Claim in ${c.group.at(-1) ?? "your graph"}`, value: { kind: "claims", ids: [c.id], label } });
	}
	return out;
}

/** What a deck can be made from; null until the graph loads. */
export function useOriginSuggestions(): ChipSuggestion<DeckOrigin>[] | null {
	const { snapshot } = useGraphSnapshot();
	const { view } = useFieldTags();
	return useMemo(() => (snapshot ? originSuggestions(buildGraphModel(snapshot, view ? fieldGroupOf(view) : undefined), view !== null) : null), [snapshot, view]);
}
