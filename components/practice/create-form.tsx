"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { StatsBar } from "@/components/stats-bar";
import { Toggle } from "@/components/settings/controls";
import { SetupDialog } from "@/components/setup-dialog";
import { useModelSetup } from "@/components/setup-cta";
import { PracticeSetupNote, practiceBlocked, useRuntimeStatus } from "@/components/runtime-status";
import { PageBar } from "@/components/flow/page-bar";
import { ChipField, NOTES_ACCEPT } from "@/components/flow/chip-field";
import { Field, FormPage, OptionsRow, StartAction, Stepper, Tile } from "@/components/flow/form-parts";
import { inputBox } from "@/components/flow/styles";
import {
	PRACTICE_LIMITS, QUESTION_TYPES, QUESTION_TYPE_LABEL, defaultPracticeConfig,
	type PracticeConfig, type PracticeFile, type PracticeTopic, type QuestionType,
} from "@/src/core";
import { useTopicSuggestions, type TopicSuggestion } from "./topic-suggestions";
import { FileDrop, FileRow } from "./file-drop";
import { takePracticeSeed } from "./practice-seed";
import { createPractice, uploadPracticeFile } from "./practice-api";

function missingNote(config: Pick<PracticeConfig, "types" | "topics" | "scope">): string | null {
	if (config.topics.length === 0 && config.scope.length === 0) return "Add a topic or notes";
	if (config.types.length === 0) return "Pick a question type";
	return null;
}

const fileMeta = (f: PracticeFile) => (f.kind === "pptx" ? "slides" : f.kind === "text" ? "notes" : "pdf");

// Dropping bypasses the picker's accept list, and photos can't be notes.
async function uploadNotes(file: File): Promise<PracticeFile> {
	const uploaded = await uploadPracticeFile(file);
	if (uploaded.kind === "image") throw new Error("use a PDF, slides or a text file");
	return uploaded;
}

function optionsSummary(config: PracticeConfig): string {
	return [
		config.timeLimitMin ? `${config.timeLimitMin} min time limit` : "No time limit",
		config.scopeOnly ? "only what the notes cover" : "notes and beyond",
		config.style ? `past paper: ${config.style.name}` : "no past paper",
		config.instructions.trim() ? "instructions" : "no instructions",
	].join(" · ");
}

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
	const toggleType = (t: QuestionType) => set("types", config.types.includes(t) ? config.types.filter((x) => x !== t) : QUESTION_TYPES.filter((x) => x === t || config.types.includes(x)));
	const missing = missingNote(config);

	const generate = async () => {
		if (missing || busy || practiceBlocked(runtime)) return;
		if (!configured || zeroKeys) { setSetupOpen(true); return; }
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
			<PageBar section={{ label: "Practice" }} title="New practice set" />
			<FormPage title="New practice set" testid="practice-create" onSubmit={() => void generate()}>
				<Field label="Topics and notes">
					<ChipField<TopicSuggestion, PracticeFile>
						label="Topics and notes"
						testid="topic-field"
						placeholder="Add a topic"
						chips={[
							...config.topics.map((t) => ({ key: `topic:${t.label}`, label: t.label, meta: "topic" })),
							...config.scope.map((f) => ({ key: `file:${f.id}`, label: f.name, meta: fileMeta(f) })),
						]}
						onRemove={remove}
						suggestions={suggestions}
						onPick={(s) => addTopic({ label: s.label, claimIds: s.claimIds })}
						typed={{ meta: "New topic", add: (text) => addTopic({ label: text, claimIds: [] }) }}
						files={{ accept: NOTES_ACCEPT, upload: uploadNotes, onAdded: (f) => setConfig((c) => ({ ...c, scope: [...c.scope, f] })) }}
					/>
				</Field>

				<Field label="Question types">
					<div className="flex flex-wrap gap-2 [&>button]:whitespace-nowrap">
						{QUESTION_TYPES.map((t) => (
							<Tile key={t} mode="checkbox" on={config.types.includes(t)} onClick={() => toggleType(t)} testid={`practice-type-${t}`}>{QUESTION_TYPE_LABEL[t]}</Tile>
						))}
					</div>
				</Field>

				<Field label="Problems">
					<Stepper label="Problems" testid="practice-problems" value={config.problems} min={PRACTICE_LIMITS.problems[0]} max={PRACTICE_LIMITS.problems[1]}
						onChange={(v) => set("problems", v ?? config.problems)} />
				</Field>

				<OptionsRow label="More options" summary={optionsSummary(config)} testid="practice-options">
					<Field label="Time limit">
						<Stepper label="Time limit" testid="practice-minutes" value={config.timeLimitMin} allowEmpty emptyLabel="None" unit="minutes"
							min={PRACTICE_LIMITS.minutes[0]} max={PRACTICE_LIMITS.minutes[1]} onChange={(v) => set("timeLimitMin", v)} />
					</Field>
					<label className="flex cursor-pointer items-center gap-2.5 font-ui text-[13px] text-jlt-strong">
						<Toggle label="Only ask about what my notes cover, in their notation" checked={config.scopeOnly} onChange={(v) => set("scopeOnly", v)} />
						Only ask about what my notes cover, in their notation
					</label>
					<Field label="Past paper">
						{config.style
							? <FileRow file={config.style} onRemove={() => set("style", null)} />
							: <FileDrop accept={NOTES_ACCEPT} multiple={false} testid="style-drop" upload={uploadNotes} onAdded={(f) => set("style", f)} label="Add a past paper to copy the style of" />}
					</Field>
					<Field label="Instructions" id="practice-instructions">
						<textarea id="practice-instructions" value={config.instructions} onChange={(e) => set("instructions", e.target.value)} rows={2}
							placeholder="Focus on derivations, and include one proof"
							className={`${inputBox} field-sizing-content block min-h-16 w-full resize-none py-2`} />
					</Field>
				</OptionsRow>

				<div className="flex flex-col gap-4">
					<PracticeSetupNote status={runtime} />
					{error && <p role="alert" className="font-ui text-sm text-error">{error}</p>}
					<StartAction label="Make practice set" testid="practice-generate" disabled={missing !== null || practiceBlocked(runtime)} busy={busy} missing={missing} />
				</div>
			</FormPage>
			<StatsBar turns={[]} />
			<SetupDialog open={setupOpen} onClose={() => setSetupOpen(false)} onDone={() => setSetupOpen(false)} />
		</div>
	);
}
