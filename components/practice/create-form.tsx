"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { StatsBar } from "@/components/stats-bar";
import { Toggle } from "@/components/settings/controls";
import { SetupDialog } from "@/components/setup-dialog";
import { useModelSetup } from "@/components/setup-cta";
import { PracticeSetupNote, practiceBlocked, toolsMessage, useRuntimeStatus } from "@/components/runtime-status";
import { PageBar } from "@/components/flow/page-bar";
import { ChipField, NOTES_AND_PHOTOS_ACCEPT } from "@/components/flow/chip-field";
import { PagesButton } from "@/components/flow/pages-button";
import { Field, FieldError, FormPage, OptionsRow, StartAction, Stepper, Tile, useMissing, type Missing } from "@/components/flow/form-parts";
import { inputBox } from "@/components/flow/styles";
import {
	PRACTICE_LIMITS, QUESTION_TYPES, QUESTION_TYPE_LABEL, defaultPracticeConfig,
	type PageRange, type PracticeConfig, type PracticeFile, type PracticeTopic, type QuestionMix, type QuestionType,
	type RuntimeStatus,
} from "@/src/core";
import { useTopicSuggestions, type TopicSuggestion } from "./topic-suggestions";
import { FileDrop, FileRow } from "./file-drop";
import { takePracticeSeed } from "./practice-seed";
import { createPractice, uploadPracticeFile } from "./practice-api";
import { useReferenceMaterialCheck } from "@/components/reference-material-check";

function missingFrom(config: Pick<PracticeConfig, "types" | "topics" | "scope">, runtime: RuntimeStatus | null): Missing | null {
	if (config.topics.length === 0 && config.scope.length === 0) return { field: "topics", message: "Add a topic or notes" };
	if (config.types.length === 0) return { field: "types", message: "Pick a question type" };
	return practiceBlocked(runtime) ? { field: "tools", message: toolsMessage(runtime, "practice") } : null;
}

const MAX_PROBLEMS = PRACTICE_LIMITS.problems[1];

const mixTotal = (mix: QuestionMix) => Object.values(mix).reduce((sum, n) => sum + n, 0);

/** The total spread as evenly as it goes; earlier types take the remainder, and each gets at least one. */
function spreadMix(total: number, types: readonly QuestionType[]): QuestionMix {
	if (types.length === 0) return {};
	const each = Math.floor(total / types.length);
	const extra = total % types.length;
	return Object.fromEntries(types.map((t, i) => [t, Math.max(1, each + (i < extra ? 1 : 0))]));
}

/** Keeps `types` and `problems` in step with the mix, as the server derives them. */
function withMix(c: PracticeConfig, mix: QuestionMix): PracticeConfig {
	return { ...c, mix, types: QUESTION_TYPES.filter((t) => mix[t] !== undefined), problems: mixTotal(mix) || c.problems };
}

const uploadNotes = (file: File) => uploadPracticeFile(file, "notes");
const fileMeta = (f: PracticeFile) => (f.kind === "image" ? "photo" : "text");
const hasPages = (f: PracticeFile) => f.kind === "pdf" || f.kind === "pptx";
const withUse = (f: PracticeFile, use: PageRange | undefined): PracticeFile => { const { use: _old, ...rest } = f; return use ? { ...rest, use } : rest; };

const changedOptions = (config: PracticeConfig) => [
	config.timeLimitMin && `${config.timeLimitMin} min time limit`,
	!config.scopeOnly && "notes and beyond",
	config.style && `past paper: ${config.style.name}`,
	config.instructions.trim() && "instructions",
].map((o) => o || null);

export function PracticeCreate() {
	const router = useRouter();
	const topicSuggestions = useTopicSuggestions();
	const suggestions = useMemo(() => topicSuggestions.map((s) => ({ label: s.label, meta: s.meta, value: s })), [topicSuggestions]);
	const [config, setConfig] = useState<PracticeConfig>(() => defaultPracticeConfig());
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const seeded = useRef(false);
	const { configured, zeroKeys } = useModelSetup(true);
	const [setupOpen, setSetupOpen] = useState(false);
	const runtime = useRuntimeStatus();

	useEffect(() => {
		if (seeded.current) return;
		seeded.current = true;
		const seed = takePracticeSeed();
		if (seed) setConfig((c) => ({ ...c, topics: seed.topics }));
	}, []);

	const set = <K extends keyof PracticeConfig>(key: K, value: PracticeConfig[K]) => setConfig((c) => ({ ...c, [key]: value }));
	const addTopic = (t: PracticeTopic) => setConfig((c) => (c.topics.some((x) => x.label.toLowerCase() === t.label.toLowerCase()) ? c : { ...c, topics: [...c.topics, t] }));
	const remove = (key: string) => setConfig((c) => ({
		...c,
		topics: c.topics.filter((t) => `topic:${t.label}` !== key),
		scope: c.scope.filter((f) => `file:${f.id}` !== key),
	}));
	const mix = config.mix;
	const total = mix ? mixTotal(mix) : config.problems;
	const toggleType = (t: QuestionType) => {
		if (mix) {
			const { [t]: dropped, ...rest } = mix;
			setConfig((c) => withMix(c, dropped === undefined ? { ...mix, [t]: 1 } : rest));
			return;
		}
		set("types", config.types.includes(t) ? config.types.filter((x) => x !== t) : QUESTION_TYPES.filter((x) => x === t || config.types.includes(x)));
	};
	const toggleMix = (on: boolean) => setConfig((c) => {
		if (on) return withMix(c, spreadMix(c.problems, c.types));
		const { mix: _dropped, ...rest } = c;
		return rest;
	});
	const { form, stopped, errorFor } = useMissing(missingFrom(config, runtime));
	const { check: checkMaterial, dialog: materialDialog } = useReferenceMaterialCheck();
	const pickerRef = useRef<HTMLInputElement>(null);

	const generate = async () => {
		if (busy || stopped()) return;
		if (!configured || zeroKeys) { setSetupOpen(true); return; }
		checkMaterial(config.scope.length > 0, "Make anyway", () => void make(), () => pickerRef.current?.click());
	};

	const make = async () => {
		setBusy(true);
		setError(null);
		try {
			const created = await createPractice(config);
			router.push(`/practice/${created.id}`);
		} catch (e) {
			setBusy(false);
			setError(e instanceof Error ? e.message : "Couldn't make the practice set.");
		}
	};

	return (
		<div className="flex h-dvh flex-col">
			<PageBar section={{ label: "Practice" }} />
			<FormPage ref={form} title="New practice set" testid="practice-create" onSubmit={() => void generate()}>
				<Field label="Topics and notes" name="topics" error={errorFor("topics")}>
					<ChipField<TopicSuggestion, PracticeFile>
						label="Topics and notes"
						testid="topic-field"
						placeholder="Add a topic"
						chips={[
							...config.topics.map((t) => ({ key: `topic:${t.label}`, label: t.label, meta: "topic" })),
							...config.scope.map((f) => ({
								key: `file:${f.id}`, label: f.name, meta: fileMeta(f),
								metaNode: hasPages(f) ? <PagesButton file={f} onChange={(use) => setConfig((c) => ({ ...c, scope: c.scope.map((x) => (x.id === f.id ? withUse(x, use) : x)) }))} /> : undefined,
							})),
						]}
						onRemove={remove}
						suggestions={suggestions}
						onPick={(s) => addTopic({ label: s.label, claimIds: s.claimIds })}
						typed={{ meta: "New topic", add: (text) => addTopic({ label: text, claimIds: [] }) }}
						files={{ accept: NOTES_AND_PHOTOS_ACCEPT, upload: uploadNotes, onAdded: (f) => setConfig((c) => ({ ...c, scope: [...c.scope, f] })) }}
						pickerRef={pickerRef}
					/>
				</Field>

				<Field label="Question types" name="types" error={errorFor("types")}>
					<div className="flex flex-wrap gap-2 [&_button[role=checkbox]]:whitespace-nowrap">
						{QUESTION_TYPES.map((t) => {
							const count = mix?.[t];
							const tile = <Tile key={t} mode="checkbox" on={config.types.includes(t)} onClick={() => toggleType(t)} testid={`practice-type-${t}`}
								disabled={mix !== undefined && count === undefined && total >= MAX_PROBLEMS}>{QUESTION_TYPE_LABEL[t]}</Tile>;
							if (count === undefined) return tile;
							return (
								<div key={t} className="flex items-center gap-2">
									{tile}
									<Stepper label={`${QUESTION_TYPE_LABEL[t]} problems`} testid={`practice-mix-${t}`} value={count} min={1} max={count + MAX_PROBLEMS - total}
										onChange={(v) => setConfig((c) => withMix(c, { ...mix, [t]: v ?? count }))} />
								</div>
							);
						})}
					</div>
					<label className="mt-3 flex cursor-pointer items-center gap-2.5 font-ui text-[13px] text-jlt-strong">
						<Toggle label="Set how many of each" checked={mix !== undefined} onChange={toggleMix} />
						Set how many of each
					</label>
				</Field>

				<Field label="Problems">
					{mix
						? <p data-testid="practice-problems-total" className="font-ui text-[13px] text-jlt-strong">{total} {total === 1 ? "problem" : "problems"}</p>
						: <Stepper label="Problems" testid="practice-problems" value={config.problems} min={PRACTICE_LIMITS.problems[0]} max={MAX_PROBLEMS}
							onChange={(v) => set("problems", v ?? config.problems)} />}
				</Field>

				<OptionsRow label="More options" changed={changedOptions(config)} testid="practice-options">
					<Field label="Time limit">
						<Stepper label="Time limit" testid="practice-minutes" value={config.timeLimitMin} allowEmpty emptyLabel="None" unit="minutes"
							min={PRACTICE_LIMITS.minutes[0]} max={PRACTICE_LIMITS.minutes[1]} onChange={(v) => set("timeLimitMin", v)} />
					</Field>
					<label className="flex cursor-pointer items-center gap-2.5 font-ui text-[13px] text-jlt-strong">
						<Toggle label="Only ask about my notes" checked={config.scopeOnly} onChange={(v) => set("scopeOnly", v)} />
						Only ask about my notes
					</label>
					<Field label="Past paper">
						{config.style
							? <FileRow file={config.style} onPages={(use) => setConfig((c) => ({ ...c, style: c.style && withUse(c.style, use) }))} onRemove={() => set("style", null)} />
							: <FileDrop accept={NOTES_AND_PHOTOS_ACCEPT} multiple={false} testid="style-drop" upload={uploadNotes} onAdded={(f) => set("style", f)} label="Add a past paper" />}
					</Field>
					<Field label="Instructions" id="practice-instructions">
						<textarea id="practice-instructions" value={config.instructions} onChange={(e) => set("instructions", e.target.value)} rows={2}
							className={`${inputBox} field-sizing-content block min-h-16 w-full resize-none py-2`} />
					</Field>
				</OptionsRow>

				<div className="flex flex-col gap-4">
					<div data-field="tools">
						<PracticeSetupNote status={runtime} />
						<FieldError>{errorFor("tools")}</FieldError>
					</div>
					{error && <p role="alert" className="font-ui text-sm text-error">{error}</p>}
					<StartAction label="Make practice set" testid="practice-generate" busy={busy} />
				</div>
			</FormPage>
			<StatsBar turns={[]} />
			<SetupDialog open={setupOpen} onClose={() => setSetupOpen(false)} onDone={() => setSetupOpen(false)} />
			{materialDialog}
		</div>
	);
}
