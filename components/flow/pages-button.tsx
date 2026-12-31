"use client";

import { useEffect, useRef, useState } from "react";
import { MenuShell } from "@/components/menu-shell";
import { pageRange, pagesText, type PageRange, type PracticeFile } from "@/src/core";
import { inputBox } from "./styles";

/** A file's page count, which opens the pages to use. */
export function PagesButton({ file, onChange }: { file: Pick<PracticeFile, "kind" | "name" | "pages" | "use">; onChange: (use: PageRange | undefined) => void }) {
	const [open, setOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);

	useEffect(() => {
		if (!open) return;
		const onPointerDown = (e: PointerEvent) => {
			const t = e.target;
			if (t instanceof Element && (t.closest("[data-lh-menu]") || button.current?.contains(t))) return;
			setOpen(false);
		};
		document.addEventListener("pointerdown", onPointerDown);
		return () => document.removeEventListener("pointerdown", onPointerDown);
	}, [open]);

	if (file.pages < 2) return <span className="shrink-0 text-meta text-jlt-mute">{pagesText(file)}</span>;
	return (
		// The menu is a child of the field it sits in, whose own clicks and keys must not see these.
		<span className="relative inline-flex shrink-0" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key !== "Escape") e.stopPropagation(); }}>
			<button ref={button} type="button" data-testid="file-pages" aria-expanded={open} aria-label={`${file.name}: ${pagesText(file)}. Change the pages`}
				onClick={() => setOpen((o) => !o)}
				className="rounded-sm text-meta text-jlt-mute underline decoration-dotted underline-offset-2 transition-colors hover:text-foreground">{pagesText(file)}</button>
			{open && (
				<MenuShell anchorRef={button} testid="file-pages-menu" onClose={() => { setOpen(false); return "closed"; }} preferredSide="down" align="left"
					menuClass="rounded-lg border border-border bg-card p-3">
					<PagesForm file={file} onChange={onChange} onDone={() => setOpen(false)} />
				</MenuShell>
			)}
		</span>
	);
}

function PagesForm({ file, onChange, onDone }: { file: Pick<PracticeFile, "pages" | "use">; onChange: (use: PageRange | undefined) => void; onDone: () => void }) {
	const [from, setFrom] = useState(String(file.use?.[0] ?? 1));
	const [to, setTo] = useState(String(file.use?.[1] ?? file.pages));
	const check = (a: string, b: string) => {
		const first = Number(a || "1"), last = Number(b || String(file.pages));
		if (first < 1 || last < 1) return "Pages start at 1.";
		if (first > file.pages || last > file.pages) return `There are ${file.pages}.`;
		return first > last ? "From is after To." : null;
	};
	const problem = check(from, to);
	// A range with a problem isn't used: the last good one stays.
	const save = (a: string, b: string) => { if (!check(a, b)) onChange(pageRange([Number(a || "1"), Number(b || String(file.pages))], file.pages)); };
	const field = (label: string, value: string, set: (v: string) => void, commit: (v: string) => void, autoFocus = false) => (
		<label className="flex items-center gap-2">
			{label}
			<input aria-label={label} data-testid={`pages-${label.toLowerCase()}`} inputMode="numeric" value={value} autoFocus={autoFocus} aria-invalid={problem ? true : undefined}
				onFocus={(e) => e.currentTarget.select()}
				onChange={(e) => { const v = e.target.value.replace(/[^0-9]/g, "").slice(0, 5); set(v); commit(v); }}
				onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (!problem) onDone(); } }}
				className={`${inputBox} h-8 w-16 text-center tabular-nums`} />
		</label>
	);
	return (
		<div className="flex flex-col gap-2 font-ui text-ui text-foreground">
			<div className="flex items-center gap-4">
				{field("From", from, setFrom, (v) => save(v, to), true)}
				{field("To", to, setTo, (v) => save(from, v))}
			</div>
			{problem && <p role="alert" className="text-meta text-error">{problem}</p>}
		</div>
	);
}
