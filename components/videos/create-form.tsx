"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { StatsBar } from "@/components/stats-bar";
import { Toggle } from "@/components/settings/controls";
import { SetupDialog } from "@/components/setup-dialog";
import { useModelSetup } from "@/components/setup-cta";
import { PageBar } from "@/components/flow/page-bar";
import { Field, FieldError, FormPage, OptionsRow, Segmented, StartAction, Stepper, useMissing } from "@/components/flow/form-parts";
import { ChipField, NOTES_ACCEPT, type Chip, type ChipSuggestion } from "@/components/flow/chip-field";
import { useTopicSuggestions } from "@/components/practice/topic-suggestions";
import { DEFAULT_FULL_MINUTES, FULL_MINUTES, hasVideoMaterial, type ChatListItem, type VideoFile, type VideoKind, type VideoSettings, type VideoSource } from "@/src/core";
import { createButtonLabel } from "./video-view-model";
import { takeVideoSeed } from "./video-seed";
import { VideoSetupNote, toolsMessage, useRuntimeStatus, videosBlocked } from "@/components/runtime-status";
import { createVideo, uploadVideoFile } from "./video-api";
import { Tour } from "@/components/tour";
import { useReferenceMaterialCheck } from "@/components/reference-material-check";

const KINDS: readonly { value: VideoKind; label: string }[] = [{ value: "full", label: "Full video" }, { value: "short", label: "Short" }];
const FILE_META: Record<VideoFile["kind"], string> = { pdf: "pdf", pptx: "slides", text: "notes" };
const CONCEPT = "concept";

/** Lessons (by chat) plus fields, subfields and claims from the graph. */
function useSourceSuggestions(): ChipSuggestion<VideoSource>[] {
	const graph = useTopicSuggestions();
	const [lessons, setLessons] = useState<ChatListItem[]>([]);
	useEffect(() => {
		fetch("/api/chats", { cache: "no-store" }).then((r) => r.json() as Promise<{ chats: ChatListItem[] }>).then((d) => setLessons(d.chats.filter((c) => c.kind !== "practice"))).catch(() => {});
	}, []);
	return useMemo(() => [
		...lessons.map((c) => ({ label: c.title, meta: "Lesson", value: { kind: "lesson" as const, label: c.title, chatId: c.id } })),
		...graph.filter((g) => !g.meta.startsWith("Lesson")).map((g) => ({ label: g.label, meta: g.meta, value: { kind: "claims" as const, label: g.label, claimIds: g.claimIds } })),
	], [graph, lessons]);
}

/** The concept first (the video is named after it), then the sources in the order they were added. */
function aboutChips(s: VideoSettings): Chip[] {
	return [
		...(s.concept.trim() ? [{ key: CONCEPT, label: s.concept.trim(), meta: "concept" }] : []),
		...s.sources.map((x, i) => ({ key: String(i), label: x.label, meta: x.kind === "file" ? (x.file ? FILE_META[x.file.kind] : "notes") : x.kind })),
	];
}

export function VideoCreate() {
	const router = useRouter();
	const suggestions = useSourceSuggestions();
	const { configured, zeroKeys } = useModelSetup(true);
	const [setupOpen, setSetupOpen] = useState(false);
	const runtime = useRuntimeStatus();
	const [s, setS] = useState<VideoSettings>({ kind: "full", sources: [], minutes: DEFAULT_FULL_MINUTES, review: true, concept: "" });
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const seeded = useRef(false);
	useEffect(() => {
		if (seeded.current) return;
		seeded.current = true;
		const seed = takeVideoSeed();
		if (!seed) return;
		setS((c) => ({ ...c, ...(seed.kind ? { kind: seed.kind } : {}), sources: seed.sources }));
	}, []);
	const set = <K extends keyof VideoSettings>(k: K, v: VideoSettings[K]) => setS((c) => ({ ...c, [k]: v }));
	const settings: VideoSettings = { ...s, minutes: s.kind === "short" ? 1 : s.minutes };
	const hasMaterial = hasVideoMaterial(s);
	const { form, stopped, errorFor } = useMissing(!hasMaterial ? { field: "about", message: "Add what it's about" }
		: videosBlocked(runtime) ? { field: "tools", message: toolsMessage(runtime, "videos") } : null);
	const { check: checkMaterial, dialog: materialDialog } = useReferenceMaterialCheck();
	const pickerRef = useRef<HTMLInputElement>(null);
	const go = async () => {
		if (busy || stopped()) return;
		if (!configured || zeroKeys) { setSetupOpen(true); return; }
		checkMaterial(s.sources.some((x) => x.kind === "file"), "Make anyway", () => void make(), () => pickerRef.current?.click());
	};
	const make = async () => {
		setBusy(true);
		setError(null);
		try { router.push(`/videos/${(await createVideo(settings)).id}`); } catch (e) { setBusy(false); setError(e instanceof Error ? e.message : "Couldn't start it."); }
	};
	const remove = (key: string) => setS((c) => key === CONCEPT ? { ...c, concept: "" } : { ...c, sources: c.sources.filter((_, i) => String(i) !== key) });
	const addSource = (source: VideoSource) => setS((c) => ({ ...c, sources: [...c.sources, source] }));
	return (
		<div className="flex h-dvh flex-col">
			<PageBar section={{ label: "Videos" }} />
			<FormPage ref={form} title="New video" testid="video-create" onSubmit={() => void go()}>
				<div><Segmented label="Full video or short" options={KINDS} value={s.kind} onChange={(k) => set("kind", k)} /></div>

				<Field label="What it's about" name="about" error={errorFor("about")}>
					<ChipField<VideoSource, VideoFile> label="What it's about" testid="video-about" placeholder="Add a lesson or claims, or type a concept"
						chips={aboutChips(s)} onRemove={remove} suggestions={suggestions} onPick={addSource}
						typed={{ meta: "Concept", add: (text) => set("concept", text) }} commaCommits={false}
						files={{ accept: NOTES_ACCEPT, upload: uploadVideoFile, onAdded: (file) => addSource({ kind: "file", label: file.name, file }) }}
						pickerRef={pickerRef} />
				</Field>

				{s.kind === "full" && (
					<Field label="Length">
						<Stepper label="Minutes" unit="minutes" value={s.minutes} min={FULL_MINUTES[0]} max={FULL_MINUTES[1]} onChange={(m) => { if (m !== null) set("minutes", m); }} />
					</Field>
				)}

				<OptionsRow label="Options" testid="video-options" changed={[!s.review && "no script review"]}>
					<label className="flex cursor-pointer items-center gap-2.5 font-ui text-[13px] text-jlt-strong">
						<Toggle label="Let me review the script before it renders" checked={s.review} onChange={(v) => set("review", v)} />
						Let me review the script before it renders
					</label>
				</OptionsRow>

				<div className="flex flex-col gap-4">
					<div data-field="tools">
						<VideoSetupNote status={runtime} />
						<FieldError>{errorFor("tools")}</FieldError>
					</div>
					{error && <p role="alert" className="font-ui text-sm text-error">{error}</p>}
					<StartAction label={createButtonLabel(s.review, s.kind)} testid="video-go" busy={busy} />
				</div>
			</FormPage>
			<StatsBar turns={[]} />
			<Tour id="videos" />
			<SetupDialog open={setupOpen} onClose={() => setSetupOpen(false)} onDone={() => setSetupOpen(false)} />
			{materialDialog}
		</div>
	);
}
