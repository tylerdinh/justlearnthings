"use client";

import { Button } from "@/components/ui/button";
import { useCallback, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { PaperclipIcon, XIcon } from "lucide-react";

/** One accepted-file list for every notes field: notes, slides and papers. */
export const NOTES_ACCEPT = ".pdf,.pptx,.tex,.md,.markdown,.txt,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,text/markdown";

/** Where photos count as notes too. */
export const NOTES_AND_PHOTOS_ACCEPT = `${NOTES_ACCEPT},.png,.jpg,.jpeg,image/png,image/jpeg`;

/** `metaNode` replaces `meta` where the detail can be changed, such as the pages of a file. */
export type Chip = { key: string; label: string; meta: string; metaNode?: ReactNode };
/** A suggestion: what it adds, plus its label and a short kind ("Lesson", "Field, 12 claims"). */
export type ChipSuggestion<T> = { label: string; meta: string; value: T };

function matches<T>(all: readonly ChipSuggestion<T>[], query: string, taken: ReadonlySet<string>, limit: number): ChipSuggestion<T>[] {
	const q = query.trim().toLowerCase();
	if (!q) return [];
	const hits = all.filter((s) => !taken.has(s.label.toLowerCase()) && s.label.toLowerCase().includes(q));
	hits.sort((a, b) => Number(!a.label.toLowerCase().startsWith(q)) - Number(!b.label.toLowerCase().startsWith(q)));
	return hits.slice(0, limit);
}

/**
 * The one chip input: pick from suggestions, type your own (Enter or comma), and attach files with Files or by
 * dropping them on the field. Backspace in an empty input removes the last chip.
 */
export function ChipField<T, F>({ label, chips, onRemove, suggestions, onPick, typed, files, pickerRef, placeholder, testid, commaCommits = true }: {
	/** The field's accessible name. */
	label: string;
	chips: Chip[];
	onRemove: (key: string) => void;
	suggestions: readonly ChipSuggestion<T>[];
	onPick: (value: T) => void;
	/** Typed text that isn't a suggestion: what its row says ("Concept", "New topic") and what to do with it. */
	typed?: { meta: string; add: (text: string) => void };
	files?: { accept: string; upload: (file: File) => Promise<F>; onAdded: (file: F) => void };
	/** The hidden file input, for callers that open the picker themselves. */
	pickerRef?: RefObject<HTMLInputElement | null>;
	placeholder: string;
	testid?: string;
	/** A comma ends a chip, like Enter. Off where typed text is a sentence, such as a video's concept. */
	commaCommits?: boolean;
}) {
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const [open, setOpen] = useState(false);
	const [over, setOver] = useState(false);
	const [uploading, setUploading] = useState<string[]>([]);
	const [error, setError] = useState<string | null>(null);
	const inputRef = useRef<HTMLInputElement>(null);
	const ownPicker = useRef<HTMLInputElement>(null);
	const picker = pickerRef ?? ownPicker;
	const taken = useMemo(() => new Set(chips.map((c) => c.label.toLowerCase())), [chips]);
	const found = useMemo(() => matches(suggestions, query, taken, 6), [suggestions, query, taken]);
	const text = (commaCommits ? query.trim().replace(/,$/, "") : query).trim();
	type Row = { kind: "pick"; s: ChipSuggestion<T> } | { kind: "typed"; text: string };
	const rows: Row[] = [
		...found.map((s) => ({ kind: "pick" as const, s })),
		...(typed && text && !found.some((s) => s.label.toLowerCase() === text.toLowerCase()) && !taken.has(text.toLowerCase()) ? [{ kind: "typed" as const, text }] : []),
	];
	const shown = open && rows.length > 0;

	const choose = (row: Row | undefined) => {
		if (!row) return;
		if (row.kind === "pick") onPick(row.s.value);
		else typed?.add(row.text);
		setQuery("");
		setActive(0);
	};

	const upload = useCallback(async (list: File[]) => {
		if (!files || list.length === 0) return;
		setError(null);
		setUploading((u) => [...u, ...list.map((f) => f.name)]);
		for (const f of list) {
			try { files.onAdded(await files.upload(f)); } catch (e) { setError(`${f.name}: ${e instanceof Error ? e.message : "upload failed"}`); }
			setUploading((u) => { const i = u.indexOf(f.name); return i < 0 ? u : [...u.slice(0, i), ...u.slice(i + 1)]; });
		}
	}, [files]);

	return (
		<div className="relative">
			<div
				data-testid={testid}
				onClick={() => inputRef.current?.focus()}
				onDragOver={files ? (e) => { e.preventDefault(); setOver(true); } : undefined}
				onDragLeave={files ? () => setOver(false) : undefined}
				onDrop={files ? (e) => { e.preventDefault(); setOver(false); void upload([...e.dataTransfer.files]); } : undefined}
				className={`flex min-h-11 flex-wrap items-center gap-1.5 rounded-sm border bg-jlt-sunk px-2 py-1.5 transition-colors focus-within:border-jlt-faint ${over ? "border-jlt-mute bg-jlt-hover" : "border-border"}`}
			>
				{chips.map((c) => (
					<span key={c.key} data-testid="chip" className="inline-flex max-w-full items-center gap-1.5 rounded-sm bg-jlt-active py-1 pr-1 pl-2 font-ui text-ui text-foreground">
						<span className="truncate">{c.label}</span>
						{c.metaNode ?? <span className="shrink-0 text-meta text-jlt-mute">{c.meta}</span>}
						<button type="button" aria-label={`Remove ${c.label}`} onClick={(e) => { e.stopPropagation(); onRemove(c.key); }}
							className="flex size-4 shrink-0 items-center justify-center rounded-sm text-jlt-mute hover:text-foreground">
							<XIcon className="size-3" />
						</button>
					</span>
				))}
				{uploading.map((name, i) => (
					<span key={`${name}:${i}`} className="inline-flex max-w-full items-center gap-1.5 rounded-sm border border-dashed border-jlt-track py-1 px-2 font-ui text-ui text-jlt-mute">
						<span className="truncate">{name}</span><span className="shrink-0 text-meta text-jlt-mute">uploading</span>
					</span>
				))}
				<input
					ref={inputRef}
					value={query}
					aria-label={label}
					placeholder={chips.length || uploading.length ? "" : placeholder}
					onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true); }}
					onFocus={() => setOpen(true)}
					onBlur={() => window.setTimeout(() => setOpen(false), 100)}
					onKeyDown={(e) => {
						if (e.key === "ArrowDown" && shown) { e.preventDefault(); setActive((a) => Math.min(a + 1, rows.length - 1)); }
						else if (e.key === "ArrowUp" && shown) { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
						else if ((e.key === "Enter" || (e.key === "," && commaCommits)) && text) { e.preventDefault(); choose(rows[Math.min(active, rows.length - 1)]); }
						else if (e.key === "Backspace" && !query && chips.length) onRemove(chips.at(-1)!.key);
						else if (e.key === "Escape" && shown) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
					}}
					className="h-7 min-w-40 flex-1 bg-transparent px-1 font-ui text-ui text-foreground outline-none placeholder:text-jlt-mute"
				/>
				{files && (
					<Button type="button" variant="quiet" size="small" className="ml-auto" onClick={(e) => { e.stopPropagation(); picker.current?.click(); }}>
						<PaperclipIcon aria-hidden="true" className="size-3.5" />Files
					</Button>
				)}
			</div>
			{files && <input ref={picker} type="file" accept={files.accept} multiple hidden onChange={(e) => { void upload([...(e.target.files ?? [])]); e.target.value = ""; }} />}
			{error && <p role="alert" className="mt-1.5 font-ui text-ui text-error">{error}</p>}
			{shown && (
				<div role="listbox" aria-label={`${label} suggestions`} className="lh-pop absolute top-full right-0 left-0 z-30 mt-1 flex flex-col gap-0.5 rounded-md border bg-card p-1">
					{rows.map((r, i) => (
						<button key={r.kind === "pick" ? `${r.s.label}:${r.s.meta}` : `typed:${r.text}`} type="button" role="option" aria-selected={i === active}
							onMouseDown={(e) => { e.preventDefault(); choose(r); }} onMouseEnter={() => setActive(i)}
							className={`flex items-baseline justify-between gap-3 rounded-sm px-2 py-1.5 text-left font-ui text-ui ${i === active ? "bg-jlt-active text-foreground" : "text-jlt-strong"}`}>
							<span className="min-w-0 truncate">{r.kind === "pick" ? r.s.label : r.text}</span>
							<span className="shrink-0 text-meta text-jlt-mute">{r.kind === "pick" ? r.s.meta : typed?.meta}</span>
						</button>
					))}
				</div>
			)}
		</div>
	);
}
