"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { StatsBar } from "@/components/stats-bar";
import { SetupDialog } from "@/components/setup-dialog";
import { useModelSetup } from "@/components/setup-cta";
import { useRuntimeStatus } from "@/components/runtime-status";
import { PageBar } from "@/components/flow/page-bar";
import { ChipField, NOTES_ACCEPT } from "@/components/flow/chip-field";
import { Field, FormPage, OptionsRow, Segmented, StartAction } from "@/components/flow/form-parts";
import { inputBox } from "@/components/flow/styles";
import { buildGraphModel } from "@/components/graph/graph-model";
import { useGraphSnapshot } from "@/components/graph/use-graph-snapshot";
import { useTopicSuggestions, type TopicSuggestion } from "@/components/practice/topic-suggestions";
import { VoicePicker } from "@/components/videos/create-form";
import { useVoices } from "@/components/videos/video-api";
import {
	DEFAULT_VOICE, DEFAULT_WALKTHROUGH_LENGTH, WALKTHROUGH_LENGTHS, cloneVoiceId, voiceLabel,
	type PracticeFile, type PracticeTopic, type VideoVoice, type WalkthroughConfig, type WalkthroughLength,
} from "@/src/core";
import { createWalkthrough, uploadWalkthroughNotes } from "./walkthrough-api";
import { takeWalkthroughSeed } from "./walkthrough-seed";

const LENGTHS = (Object.keys(WALKTHROUGH_LENGTHS) as WalkthroughLength[]).map((value) => ({ value, label: WALKTHROUGH_LENGTHS[value].label }));
const fileMeta = (f: PracticeFile) => (f.kind === "pptx" ? "slides" : f.kind === "text" ? "notes" : "pdf");

// Dropping bypasses the picker's accept list, and photos can't be notes.
async function uploadNotes(file: File): Promise<PracticeFile> {
	const uploaded = await uploadWalkthroughNotes(file);
	if (uploaded.kind === "image") throw new Error("use a PDF, slides or a text file");
	return uploaded;
}

/** The graph's claims that came from one lesson (chat). */
function useLessonClaims(chatId: string | null): string[] | null {
	const { snapshot } = useGraphSnapshot();
	return useMemo(() => {
		if (!chatId || !snapshot) return null;
		return buildGraphModel(snapshot).claims.filter((c) => c.sessions.includes(chatId)).map((c) => c.id);
	}, [chatId, snapshot]);
}

export function WalkthroughCreate() {
	const router = useRouter();
	const topicSuggestions = useTopicSuggestions();
	const suggestions = useMemo(() => topicSuggestions.map((s) => ({ label: s.label, meta: s.meta, value: s })), [topicSuggestions]);
	const voices = useVoices();
	const runtime = useRuntimeStatus();
	const { configured, zeroKeys } = useModelSetup(true);
	const [setupOpen, setSetupOpen] = useState(false);
	const [config, setConfig] = useState<WalkthroughConfig>({ topics: [], sources: [], length: DEFAULT_WALKTHROUGH_LENGTH, voice: DEFAULT_VOICE, instructions: "" });
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [lesson, setLesson] = useState<{ chatId: string; label: string } | null>(null);
	const seeded = useRef(false);

	useEffect(() => {
		if (seeded.current) return;
		seeded.current = true;
		const seed = takeWalkthroughSeed();
		if (!seed) return;
		setConfig((c) => ({ ...c, topics: seed.topics }));
		if (seed.lesson) setLesson(seed.lesson);
	}, []);

	// A walkthrough started from a lesson covers the claims the graph has from it, once the graph loads.
	const lessonClaims = useLessonClaims(lesson?.chatId ?? null);
	useEffect(() => {
		if (!lesson || !lessonClaims) return;
		setConfig((c) => ({ ...c, topics: c.topics.map((t) => (t.label === lesson.label && t.claimIds.length === 0 ? { ...t, claimIds: lessonClaims } : t)) }));
		setLesson(null);
	}, [lesson, lessonClaims]);

	const set = <K extends keyof WalkthroughConfig>(key: K, value: WalkthroughConfig[K]) => setConfig((c) => ({ ...c, [key]: value }));
	const addTopic = (t: PracticeTopic) => setConfig((c) => (c.topics.some((x) => x.label.toLowerCase() === t.label.toLowerCase()) ? c : { ...c, topics: [...c.topics, t] }));
	const remove = (key: string) => setConfig((c) => ({
		...c,
		topics: c.topics.filter((t) => `topic:${t.label}` !== key),
		sources: c.sources.filter((f) => `file:${f.id}` !== key),
	}));

	// A picked cloned voice that was deleted, or whose tools aren't ready, falls back to Kokoro.
	const clone = cloneVoiceId(config.voice);
	const voice: VideoVoice = clone && (runtime?.stage.voice !== "ready" || !voices?.some((v) => v.id === clone)) ? DEFAULT_VOICE : config.voice;
	const cloneName = voices?.find((v) => `clone:${v.id}` === voice)?.name;
	const voiceName = voiceLabel({ voice, voiceName: cloneName }) ?? "Your voice";
	const missing = config.topics.length === 0 && config.sources.length === 0 ? "Add a topic or notes" : null;
	const narratorReady = runtime?.stage.videos === "ready";

	const go = async () => {
		if (missing || busy) return;
		if (!configured || zeroKeys) { setSetupOpen(true); return; }
		setBusy(true);
		setError(null);
		try {
			const created = await createWalkthrough({ ...config, voice, ...(cloneName ? { voiceName: cloneName } : {}) });
			router.push(`/walkthroughs/${created.id}`);
		} catch (e) {
			setBusy(false);
			setError(e instanceof Error ? e.message : "Couldn't make the walkthrough.");
		}
	};

	return (
		<div className="flex h-dvh flex-col">
			<PageBar section={{ label: "Walkthroughs" }} title="New walkthrough" />
			<FormPage title="New walkthrough" testid="walkthrough-create" onSubmit={() => void go()}>
				<Field label="Topics and notes">
					<ChipField<TopicSuggestion, PracticeFile>
						label="Topics and notes"
						testid="walkthrough-topic-field"
						placeholder="Add a topic"
						chips={[
							...config.topics.map((t) => ({ key: `topic:${t.label}`, label: t.label, meta: "topic" })),
							...config.sources.map((f) => ({ key: `file:${f.id}`, label: f.name, meta: fileMeta(f) })),
						]}
						onRemove={remove}
						suggestions={suggestions}
						onPick={(s) => addTopic({ label: s.label, claimIds: s.claimIds })}
						typed={{ meta: "New topic", add: (text) => addTopic({ label: text, claimIds: [] }) }}
						files={{ accept: NOTES_ACCEPT, upload: uploadNotes, onAdded: (f) => setConfig((c) => ({ ...c, sources: [...c.sources, f] })) }}
					/>
				</Field>

				<Field label="Length">
					<div className="flex flex-wrap items-center gap-3">
						<Segmented label="Length" options={LENGTHS} value={config.length} onChange={(v) => set("length", v)} />
						<span className="font-ui text-[13px] text-jlt-mute">
							{`${WALKTHROUGH_LENGTHS[config.length].chapters.join("–")} chapters, about ${WALKTHROUGH_LENGTHS[config.length].minutes} minutes`}
						</span>
					</div>
				</Field>

				<OptionsRow label="Options" summary={`${voiceName} · ${config.instructions.trim() ? "instructions" : "no instructions"}`} testid="walkthrough-options">
					<Field label="Voice">
						<VoicePicker value={voice} onChange={(v) => set("voice", v)} voices={voices} runtime={runtime} />
						{runtime && !narratorReady && (
							<p className="mt-2 font-ui text-[12px] text-jlt-mute">Until the video tools are set up (New video), your browser&apos;s voice reads it.</p>
						)}
					</Field>
					<Field label="Instructions" id="walkthrough-instructions">
						<textarea id="walkthrough-instructions" value={config.instructions} onChange={(e) => set("instructions", e.target.value)} rows={2}
							placeholder="Use a medical test as the running example"
							className={`${inputBox} field-sizing-content block min-h-16 w-full resize-none py-2`} />
					</Field>
				</OptionsRow>

				<div className="flex flex-col gap-4">
					{error && <p role="alert" className="font-ui text-sm text-error">{error}</p>}
					<StartAction label="Make the walkthrough" testid="walkthrough-go" disabled={missing !== null} busy={busy} missing={missing} />
				</div>
			</FormPage>
			<StatsBar turns={[]} />
			<SetupDialog open={setupOpen} onClose={() => setSetupOpen(false)} onDone={() => setSetupOpen(false)} />
		</div>
	);
}
