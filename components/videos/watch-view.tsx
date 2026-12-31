"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatClock } from "@/src/core";
import { buildGraphModel } from "@/components/graph/graph-model";
import { useGraphSnapshot } from "@/components/graph/use-graph-snapshot";
import { fieldGroupOf, useFieldTags } from "@/components/graph/use-field-tags";
import { Tex } from "@/components/graph/claim-panel";
import { seedPractice } from "@/components/practice/practice-seed";
import { DetailLabel, ListDetail, ListItem, ListSection } from "@/components/flow/list-detail";
import { currentSentence } from "./video-view-model";
import { fileUrl, videoActions, type VideoResponse } from "./video-api";
import { Tour } from "@/components/tour";

/** A full-width action in the list beside the video; its label can wrap. */
const more = "flex min-h-8 w-full items-center rounded-sm border border-border px-3 py-1.5 text-left font-ui text-ui text-foreground transition-colors hover:bg-jlt-hover";
// Outputs are full paths, and on Windows those are separated by "\".
const base = (p?: string) => p?.split(/[\\/]/).at(-1) ?? "";

export function WatchView({ data }: { data: VideoResponse }) {
	const v = data.video;
	const router = useRouter();
	const player = useRef<HTMLVideoElement>(null);
	const wantsPlay = useRef(false);
	const [t, setT] = useState(0);
	const [shortError, setShortError] = useState("");
	const [trouble, setTrouble] = useState<"silent" | "failed">();
	const { snapshot } = useGraphSnapshot();
	const fields = useFieldTags();
	const model = useMemo(() => (snapshot ? buildGraphModel(snapshot, fields.view ? fieldGroupOf(fields.view) : undefined) : null), [snapshot, fields.view]);
	const claims = (v.script?.claims ?? []).flatMap((id) => { const c = model?.byId.get(id); return c ? [c] : []; });
	const takeaways = v.script?.takeaways ?? [];
	const playing = base(v.outputs?.captioned ?? v.outputs?.video);
	const now = currentSentence(data.transcript, t);
	const chapter = (v.chapters ?? []).reduce((at, c, i) => (c.start <= t ? i : at), 0);
	const seek = (s: number) => { if (player.current) { player.current.currentTime = s; void player.current.play(); } };
	// When the computer's sound can't start, Chromium reports a decode error and the picture stops too. Muted, the
	// video still plays, so it is loaded again that way. An error while already muted is not about sound.
	const failed = () => {
		const el = player.current;
		if (!el?.error) return;
		if (el.error.code !== MediaError.MEDIA_ERR_DECODE || el.muted) return setTrouble("failed");
		const at = el.currentTime;
		el.muted = true;
		el.load();
		el.currentTime = at;
		// Not at once: play() during the reload is dropped.
		if (wantsPlay.current) el.addEventListener("canplay", () => void el.play().catch(() => {}), { once: true });
		setTrouble("silent");
	};
	const vertical = v.kind === "short";
	const practice = () => {
		seedPractice({ topics: claims.length ? [{ label: v.title, claimIds: claims.map((c) => c.id) }] : [{ label: v.title, claimIds: [] }] });
		router.push("/practice/new");
	};
	return (
		<ListDetail listLabel="Video" detailTestId="video-watch" list={<>
			{(v.chapters?.length ?? 0) > 0 && (
				<ListSection label="Chapters">
					{v.chapters!.map((c, i) => <ListItem key={i} active={i === chapter} onClick={() => seek(c.start)} meta={formatClock(c.start * 1000)}>{c.title}</ListItem>)}
				</ListSection>
			)}
			{claims.length > 0 && (
				<ListSection label="Covers these claims">
					{claims.map((c) => (
						<Link key={c.id} href={`/graph?claim=${encodeURIComponent(c.id)}`} className="block rounded-sm px-2.5 py-2 font-ui text-[12.5px] text-jlt-strong transition-colors hover:bg-jlt-hover">
							<Tex text={c.statement} className="block" />
							<span className="mt-0.5 block text-[11.5px] text-jlt-faint">{c.group.at(-1)}</span>
						</Link>
					))}
				</ListSection>
			)}
			<ListSection label="More">
				<div className="flex flex-col gap-1.5 px-2.5">
					<a href={fileUrl(v.id, playing, true)} className={more}>Download MP4</a>
					{v.outputs?.srt && <a href={fileUrl(v.id, base(v.outputs.srt), true)} className={more}>Captions (.srt)</a>}
					{v.kind === "full" && v.outputs?.video && <a href={fileUrl(v.id, base(v.outputs.video), true)} className={more}>Download without captions</a>}
					{v.kind === "full" && <button type="button" className={more} onClick={() => { setShortError(""); videoActions.short(v.id).then((s) => router.push(`/videos/${s.id}`), (e: unknown) => setShortError(e instanceof Error ? e.message : String(e))); }}>Make a short from this</button>}
					<button type="button" className={more} onClick={practice}>Practice this</button>
					{shortError && <p role="alert" className="font-ui text-[12.5px] text-jlt-mute">{shortError}</p>}
				</div>
			</ListSection>
		</>} wide={
			/* As large as the window allows, with the takeaways still in view. */
			<div className={`overflow-hidden rounded-sm border border-border bg-[#0c0c0f] mx-auto w-full ${vertical ? "max-w-[calc((100dvh-11rem)*9/16)]" : "max-w-[calc((100dvh-11rem)*16/9)]"}`}>
				{/* Captions are burned in; the .srt also rides as a track for screen readers. */}
				<video ref={player} controls playsInline preload="metadata" className={`block w-full ${vertical ? "aspect-[9/16]" : "aspect-video"}`}
					src={fileUrl(v.id, playing)} poster={v.outputs?.cover ? fileUrl(v.id, base(v.outputs.cover)) : undefined} onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
					onPlay={() => { wantsPlay.current = true; }} onPause={() => { wantsPlay.current = false; }} onError={failed}>
					{v.outputs?.srt && <track kind="captions" srcLang="en" label="English" src={fileUrl(v.id, base(v.outputs.srt).replace(/\.srt$/, ".vtt"))} />}
				</video>
			</div>
		}>
			{trouble && (
				<p role="alert" data-testid="video-trouble" className="font-ui text-[12.5px] text-jlt-mute">
					{trouble === "silent" ? "Sound couldn't start on this computer, so the video is playing without it." : "This video couldn't be played here. Download MP4 still gives you the file."}
				</p>
			)}
			{takeaways.length > 0 && (
				<section data-testid="video-takeaways">
					<DetailLabel>Takeaways</DetailLabel>
					<ul className="flex list-disc flex-col gap-1 pl-5 font-prose text-[17px] leading-7 text-foreground marker:text-jlt-faint">
						{takeaways.map((text, i) => <li key={i}><Tex text={text} /></li>)}
					</ul>
				</section>
			)}
			{data.transcript.length > 0 && <>
				<DetailLabel>Transcript</DetailLabel>
				<div data-testid="video-transcript" className="flex flex-col">
					{data.transcript.map((s, i) => (
						<button key={i} type="button" onClick={() => seek(s.start)} aria-current={i === now || undefined}
							className={`flex items-baseline gap-4 rounded-sm py-0.5 text-left transition-colors ${i === now ? "text-foreground" : i < now ? "text-jlt-mute" : "text-jlt-faint"} hover:text-foreground`}>
							<span className="w-10 shrink-0 font-mono text-[11.5px] text-jlt-faint tabular-nums">{formatClock(s.start * 1000)}</span>
							<span className="font-prose text-[17px] leading-7">{s.text}</span>
						</button>
					))}
				</div>
			</>}
			<Tour id="watch" />
		</ListDetail>
	);
}
