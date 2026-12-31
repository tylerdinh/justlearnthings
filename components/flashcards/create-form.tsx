"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { StatsBar } from "@/components/stats-bar";
import { SetupDialog } from "@/components/setup-dialog";
import { useModelSetup } from "@/components/setup-cta";
import { PageBar } from "@/components/flow/page-bar";
import { ChipField } from "@/components/flow/chip-field";
import { Field, FormPage, OptionsRow, Segmented, StartAction, useMissing } from "@/components/flow/form-parts";
import { inputBox } from "@/components/flow/styles";
import { CARD_TYPES, CARD_TYPES_LABEL, type CardTypes, type DeckConfig, type DeckOrigin } from "@/src/core";
import { createDeck } from "./flashcard-api";
import { takeDeckSeed } from "./deck-seed";
import { useOriginSuggestions } from "./origin-suggestions";

const TYPES = CARD_TYPES.map((value) => ({ value, label: CARD_TYPES_LABEL[value] }));
const TYPES_NOTE: Record<CardTypes, string> = {
	both: "Cloze for definitions, theorems and formulas, front/back for the rest",
	basic: "A question and its answer",
	cloze: "Fill in the blank",
};

const originKey = (o: DeckOrigin) => `${o.kind}:${o.kind === "claims" ? o.ids.join(",") : o.kind === "field" ? o.path.join("\u0000") : o.id}`;
const originMeta = (o: DeckOrigin) => (o.kind === "claims" ? (o.ids.length === 1 ? "claim" : `${o.ids.length} claims`) : o.kind);

export function DeckCreate() {
	const router = useRouter();
	const suggestions = useOriginSuggestions();
	const { configured, zeroKeys } = useModelSetup(true);
	const [setupOpen, setSetupOpen] = useState(false);
	const [config, setConfig] = useState<DeckConfig>({ origins: [], types: "both", instructions: "" });
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const seeded = useRef(false);

	useEffect(() => {
		if (seeded.current) return;
		seeded.current = true;
		const origins = takeDeckSeed();
		if (origins.length) setConfig((c) => ({ ...c, origins }));
	}, []);

	const set = <K extends keyof DeckConfig>(key: K, value: DeckConfig[K]) => { setError(null); setConfig((c) => ({ ...c, [key]: value })); };
	const { form, stopped, errorFor } = useMissing(config.origins.length === 0 ? { field: "origins", message: "Add something from your graph" } : null);

	const go = async () => {
		if (busy || stopped()) return;
		if (!configured || zeroKeys) { setSetupOpen(true); return; }
		setBusy(true);
		setError(null);
		try {
			router.push(`/flashcards/${(await createDeck(config)).id}`);
		} catch (e) {
			setBusy(false);
			setError(e instanceof Error ? e.message : "Couldn't make the deck.");
		}
	};

	return (
		<div className="flex h-dvh flex-col">
			<PageBar section={{ label: "Flashcards" }} />
			<FormPage ref={form} title="New deck" testid="deck-create" onSubmit={() => void go()}>
				<Field label="From your knowledge graph" name="origins" error={errorFor("origins")}>
					<ChipField<DeckOrigin, never>
						label="From your knowledge graph"
						testid="deck-origin-field"
						placeholder="Add a field, lesson, notes, walkthrough or claim"
						chips={config.origins.map((o) => ({ key: originKey(o), label: o.label, meta: originMeta(o) }))}
						onRemove={(key) => set("origins", config.origins.filter((o) => originKey(o) !== key))}
						suggestions={suggestions ?? []}
						onPick={(o) => { if (!config.origins.some((x) => originKey(x) === originKey(o))) set("origins", [...config.origins, o]); }}
					/>
					{suggestions?.length === 0 && <p data-testid="deck-graph-empty" className="mt-2 font-ui text-[13px] text-jlt-mute">Your graph is empty. A lesson&apos;s ideas are added as you pass its steps.</p>}
				</Field>

				<Field label="Cards">
					<div className="flex flex-wrap items-center gap-3">
						<Segmented label="Cards" options={TYPES} value={config.types} onChange={(v) => set("types", v)} />
						<span className="font-ui text-[13px] text-jlt-mute">{TYPES_NOTE[config.types]}</span>
					</div>
				</Field>

				<OptionsRow label="Options" changed={[config.instructions.trim() && "instructions"]} testid="deck-options">
					<Field label="Instructions" id="deck-instructions">
						<textarea id="deck-instructions" value={config.instructions} onChange={(e) => set("instructions", e.target.value)} rows={2}
							placeholder="Ask for the conditions of each theorem"
							className={`${inputBox} field-sizing-content block min-h-16 w-full resize-none py-2`} />
					</Field>
				</OptionsRow>

				<div className="flex flex-col gap-4">
					{error && <p role="alert" className="font-ui text-sm text-error">{error}</p>}
					<StartAction label="Make the deck" testid="deck-go" busy={busy} />
				</div>
			</FormPage>
			<StatsBar turns={[]} />
			<SetupDialog open={setupOpen} onClose={() => setSetupOpen(false)} onDone={() => setSetupOpen(false)} />
		</div>
	);
}
