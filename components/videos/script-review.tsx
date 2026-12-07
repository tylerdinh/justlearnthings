"use client";

import { useEffect, useState } from "react";
import { LEGEND_HEX, VIDEO_APPROACHES, formatClock, isApproach, segmentWords, type ScenePart, type VideoRecord, type VideoVoice } from "@/src/core";
import { Tex } from "@/components/graph/claim-panel";
import { DetailLabel, ListDetail, ListItem, ListSection, ListText } from "@/components/flow/list-detail";
import { button, inputBox } from "@/components/flow/styles";
import { reviewLength, segmentTags } from "./video-view-model";
import { videoActions, type VideoAct } from "./video-api";

const PART_LABEL: Record<ScenePart, string> = { question: "Question", build: "Build", example: "Worked example", wrap: "Wrap" };
const CUE_TAG = "mx-0.5 rounded-[3px] border border-border px-1 align-[2px] font-mono text-[10.5px] text-jlt-mute";
const spoken = (words: number, voice: VideoVoice) => formatClock(reviewLength(words, 1, voice).seconds * 1000);

export function ScriptReview({ video, act, busy, error }: { video: VideoRecord; act: VideoAct; busy: boolean; error: string | null }) {
	const script = video.script!;
	const voice = video.settings.voice;
	const [scene, setScene] = useState(0);
	const [editing, setEditing] = useState<string | null>(null);
	const [draft, setDraft] = useState("");
	const [feedback, setFeedback] = useState("");
	useEffect(() => { if (scene >= script.scenes.length) setScene(0); }, [scene, script.scenes.length]);
	const sc = script.scenes[Math.min(scene, script.scenes.length - 1)]!;
	const sceneWords = sc.segments.reduce((n, s) => n + segmentWords(s.text), 0);
	const saveEdit = async (key: string) => {
		setEditing(null);
		const before = sc.segments.find((s) => s.key === key)?.text;
		if (draft.trim() && draft.trim() !== before) await act(() => videoActions.edit(video.id, [{ key, text: draft }]));
	};
	const revise = () => void act(() => videoActions.revise(video.id, feedback)).then((ok) => { if (ok) setFeedback(""); });
	return (
		<ListDetail listLabel="Outline" detailTestId="script-scene" list={<>
			{video.settings.sources.length === 0 && (
				<ListSection label="Sources" testid="script-no-sources">
					<ListText>None: taught from the concept alone. Check its facts before you render.</ListText>
				</ListSection>
			)}
			{isApproach(script.approach) && (
				<ListSection label="Approach" testid="script-approach">
					<ListText>{VIDEO_APPROACHES[script.approach]}</ListText>
				</ListSection>
			)}
			{script.takeaways?.length ? (
				<ListSection label="Takeaways" testid="script-takeaways">
					<ul className="mx-2.5 flex list-disc flex-col gap-1 pl-4 font-ui text-[13px] text-jlt-strong marker:text-jlt-faint">
						{script.takeaways.map((t, i) => <li key={i}><Tex text={t} /></li>)}
					</ul>
				</ListSection>
			) : null}
			<ListSection label="Scenes">
				{script.scenes.map((s, i) => (
					<ListItem key={s.name} active={i === scene} onClick={() => setScene(i)} meta={spoken(s.segments.reduce((n, x) => n + segmentWords(x.text), 0), voice)}>
						<span className="block text-[11px] text-jlt-faint">{PART_LABEL[s.part]}</span>
						<span className="block truncate">{`${i + 1}. ${s.title}`}</span>
					</ListItem>
				))}
			</ListSection>
			{script.legend?.length ? (
				<ListSection label="Colour legend" testid="script-legend">
					{script.legend.map((e, i) => (
						<div key={`${e.name}:${i}`} className="flex gap-2 px-2.5 py-1 font-ui text-[12.5px] leading-[18px]">
							<span aria-hidden="true" className="mt-1 size-2.5 shrink-0 rounded-[2px]" style={{ background: LEGEND_HEX[e.color] }} />
							<p className="min-w-0"><span className="text-jlt-strong">{e.name}</span> <span className="text-jlt-faint">{e.meaning}</span></p>
						</div>
					))}
				</ListSection>
			) : null}
		</>}>
			<h2 className="mb-1 font-ui text-xl tracking-[-0.3px] text-foreground">{`${scene + 1}. ${sc.title}`}</h2>
			<p className={`${sc.visual ? "mb-1" : "mb-4"} font-ui text-[12.5px] text-jlt-faint`}>{`${sc.segments.length} segments · ${sceneWords} words · ~${spoken(sceneWords, voice)}`}</p>
			{sc.visual && <p className="mb-4 font-ui text-[12.5px] text-jlt-mute">{`Visual: ${sc.visual}`}</p>}
			{sc.segments.map((sg) => {
				const words = segmentWords(sg.text);
				return (
					<div key={sg.key} className="border-t border-border py-3.5">
						<div className="mb-1.5 flex justify-between font-mono text-[11.5px] text-jlt-faint">
							<span>{sg.key}{sg.edited ? " · edited" : ""}</span>
							<span>{`${words} words · ${spoken(words, voice)}`}</span>
						</div>
						{editing === sg.key ? (
							<textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => void saveEdit(sg.key)}
								onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setEditing(null); } if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void saveEdit(sg.key); }}
								aria-label={`Edit ${sg.key}`} className="field-sizing-content w-full resize-none rounded-sm border border-jlt-faint bg-jlt-sunk px-2.5 py-2 font-prose text-[17px] leading-7 text-foreground outline-none" />
						) : (
							<p role="button" tabIndex={0} onClick={() => { setEditing(sg.key); setDraft(sg.text); }} onKeyDown={(e) => { if (e.key === "Enter") { setEditing(sg.key); setDraft(sg.text); } }}
								className="cursor-text rounded-sm font-prose text-[17px] leading-7 text-jlt-strong hover:bg-jlt-hover">
								{segmentTags(sg.text).map((p, i) => p.kind === "cue"
									? <span key={i} className={CUE_TAG}>{p.value}</span>
									: <span key={i}>{p.value}</span>)}
							</p>
						)}
						{sg.beats.length ? (
							<details className="mt-2">
								<summary className="cursor-pointer font-ui text-[12.5px] text-jlt-faint transition-colors hover:text-jlt-mute">{`Beats (${sg.beats.length})`}</summary>
								<ul aria-label={`Beats in ${sg.key}`} className="mt-1.5 flex flex-col gap-1 border-l border-jlt-track pl-3 font-ui text-[12.5px] text-jlt-mute">
									{sg.beats.map((b, i) => <li key={`${b.cue}:${i}`}><span className={CUE_TAG}>{b.cue}</span>{` ${b.show}`}</li>)}
								</ul>
							</details>
						) : null}
					</div>
				);
			})}
			{script.check && scene === script.scenes.findIndex((s) => s.part === "example") && <>
				<DetailLabel>Python check</DetailLabel>
				<pre className="overflow-auto rounded-sm border border-border bg-jlt-sunk px-3 py-2.5 font-mono text-[12.5px] leading-5 text-jlt-strong">{script.check}</pre>
			</>}
			<div className="mt-7 flex items-center gap-2">
				<input value={feedback} onChange={(e) => setFeedback(e.target.value)} aria-label="Ask for changes" placeholder={'Ask for changes, like "slower in scene 4" or "use a hiker, not a hillside"'}
					onKeyDown={(e) => { if (e.key === "Enter" && feedback.trim() && !busy) revise(); }}
					className={`${inputBox} h-8 min-w-0 flex-1`} />
				<button type="button" disabled={!feedback.trim() || busy} onClick={revise} className={button.quiet}>Rewrite</button>
			</div>
			{error && <p role="alert" className="mt-2 font-ui text-xs text-error">{error}</p>}
		</ListDetail>
	);
}
