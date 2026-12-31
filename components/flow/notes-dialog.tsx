"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { HostDialog } from "@/components/host-dialog";
import { Button } from "@/components/ui/button";
import { MathText } from "@/components/practice/math-text";
import type { NotesFile, NotesPage } from "@/src/core";

type Shown = { file: NotesFile; page: NotesPage };

/** Opens each page of the notes beside what was read from it. `src` is the notes route, whose pages are pictures. */
export function ReadFromNotes({ src }: { src: string }) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button type="button" variant="quiet" size="small" data-testid="read-from-notes" onClick={() => setOpen(true)}>Read from notes</Button>
			{open && <NotesDialog src={src} onClose={() => setOpen(false)} />}
		</>
	);
}

function NotesDialog({ src, onClose }: { src: string; onClose: () => void }) {
	const [files, setFiles] = useState<NotesFile[] | null>(null);
	const [failed, setFailed] = useState(false);
	const [at, setAt] = useState(0);
	const pages = useMemo<Shown[]>(() => (files ?? []).filter((f) => f.kind !== "text").flatMap((file) => file.pages.map((page) => ({ file, page }))), [files]);

	useEffect(() => {
		let gone = false;
		fetch(src, { cache: "no-store" })
			.then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<{ files: NotesFile[] }>; })
			.then((b) => { if (!gone) setFiles(b.files); })
			.catch(() => { if (!gone) setFailed(true); });
		return () => { gone = true; };
	}, [src]);

	const go = (d: number) => setAt((i) => Math.min(pages.length - 1, Math.max(0, i + d)));
	const shown = pages[at];
	const unit = shown?.file.kind === "pptx" ? "slide" : "page";
	return (
		<HostDialog open onClose={() => { onClose(); return "closed"; }} aria-label="Read from notes"
			backdropProps={{ className: "fixed inset-0 z-50 flex items-center justify-center bg-background/80", "data-testid": "notes-backdrop" }}
			frame={<div data-testid="notes-dialog" className="flex h-[85vh] w-[1040px] max-w-[92vw] flex-col overflow-hidden rounded-lg border border-border bg-background"
				onKeyDown={(e) => { if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); } else if (e.key === "ArrowRight") { e.preventDefault(); go(1); } }} />}>
			<header className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-3 font-ui text-ui">
				<h2 className="shrink-0 font-medium text-foreground">Read from notes</h2>
				{shown && <span data-testid="notes-at" className="min-w-0 truncate text-jlt-mute">{shown.file.kind === "image" ? shown.file.name : `${shown.file.name}, ${unit} ${shown.page.page}`}</span>}
				<span className="ml-auto flex shrink-0 items-center gap-1">
					{pages.length > 1 && <>
						<Button type="button" variant="plain" size="icon-small" aria-label="Previous page" disabled={at === 0} onClick={() => go(-1)}><ChevronLeftIcon /></Button>
						<span className="font-ui text-meta tabular-nums text-jlt-mute">{`${at + 1} / ${pages.length}`}</span>
						<Button type="button" variant="plain" size="icon-small" aria-label="Next page" disabled={at === pages.length - 1} onClick={() => go(1)}><ChevronRightIcon /></Button>
					</>}
					<Button type="button" variant="plain" size="icon-small" aria-label="Close" onClick={onClose}><XIcon /></Button>
				</span>
			</header>
			{failed && <p role="alert" className="p-6 font-ui text-ui text-error">Couldn&apos;t load your notes.</p>}
			{shown && (
				<div className="grid min-h-0 flex-1 grid-cols-2 divide-x divide-border">
					<PagePicture key={`${shown.file.id}/${shown.page.page}`} src={`${src}/${shown.file.id}/${shown.page.page}`} alt={`${shown.file.name}, ${unit} ${shown.page.page}`} />
					<div key={at} data-testid="notes-text" tabIndex={0} aria-label="What was read" className="min-h-0 overflow-auto p-6 outline-none">
						<PageText page={shown.page} unit={unit} />
					</div>
				</div>
			)}
		</HostDialog>
	);
}

function PagePicture({ src, alt }: { src: string; alt: string }) {
	const [missing, setMissing] = useState(false);
	return (
		<div className="min-h-0 overflow-auto bg-jlt-sunk p-4">
			{missing
				? <p className="font-ui text-ui text-jlt-mute">No picture of this slide.</p>
				// eslint-disable-next-line @next/next/no-img-element -- a local page render, already sized
				: <img src={src} alt={alt} onError={() => setMissing(true)} className="mx-auto w-full" />}
		</div>
	);
}

/** Typed pages come as Markdown; math text has bold but no headings. */
const boldHeadings = (text: string) => text.replace(/^#{1,3} (.+)$/gm, "**$1**").replace(/^\\#/gm, "#");

function PageText({ page, unit }: { page: NotesPage; unit: string }) {
	const line = page.state === "blank" ? `Nothing on this ${unit}.`
		: page.state === "unread" ? `This ${unit} wasn't read.`
		: page.state === "part" ? `Only this ${unit}'s text was read.`
		: page.state === "out" ? `This ${unit} didn't fit your model.`
		: null;
	return (
		<>
			{line && <p className="mb-4 font-ui text-ui text-jlt-mute">{line}</p>}
			{page.text && <MathText text={boldHeadings(page.text)} className="text-read text-foreground" />}
		</>
	);
}
