"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Segmented } from "@/components/flow/form-parts";
import { button, fieldLabel, inputBox, sectionLabel } from "@/components/flow/styles";
import { Tex } from "@/components/graph/claim-panel";
import { MathInline, MathText, mathTextHtml } from "@/components/practice/math-text";
import type { CardContent, ClozeContent, Flashcard } from "@/src/core";

// Private-use characters: they pass through the math text renderer untouched, then become the highlight.
const OPEN = "\uE000", CLOSE = "\uE001";

/** The sentence with its blank highlighted. */
export function ClozeText({ card, className }: { card: ClozeContent; className?: string }) {
	const { text, blank } = card;
	const html = useMemo(() => {
		const at = text.indexOf(blank);
		if (at < 0) return mathTextHtml(text);
		return mathTextHtml(text.slice(0, at) + OPEN + blank + CLOSE + text.slice(at + blank.length))
			.replace(OPEN, '<mark data-testid="card-blank" class="rounded-[2px] bg-jlt-active px-1 text-foreground underline decoration-jlt-faint underline-offset-4">')
			.replace(CLOSE, "</mark>");
	}, [text, blank]);
	return <div className={`jlt-math-text ${className ?? ""}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

const NEW: Record<CardContent["kind"], CardContent> = {
	basic: { kind: "basic", front: "", back: "" },
	cloze: { kind: "cloze", text: "", blank: "", hint: "" },
};

/** Edits a card, or writes a new one, whose type can be chosen. */
export function CardForm({ card, kind = "basic", onSave, onCancel }: {
	card?: CardContent;
	/** A new card's type to start with. */
	kind?: CardContent["kind"];
	onSave: (content: CardContent) => Promise<void>;
	onCancel: () => void;
}) {
	const [draft, setDraft] = useState<CardContent>(card ?? NEW[kind]);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const save = async () => {
		if (busy) return;
		setBusy(true);
		setError(null);
		try { await onSave(draft); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't save it."); setBusy(false); }
	};
	const field = (label: string, value: string, change: (v: string) => void, opts: { long?: boolean; focus?: boolean } = {}) => (
		<label className="block">
			<span className={fieldLabel}>{label}</span>
			{opts.long
				? <textarea value={value} autoFocus={opts.focus} rows={2} onChange={(e) => change(e.target.value)} className={`${inputBox} field-sizing-content block min-h-16 w-full resize-none py-2`} />
				: <input value={value} onChange={(e) => change(e.target.value)} className={`${inputBox} block h-9 w-full`} />}
		</label>
	);
	return (
		<form data-testid="card-form" className="flex flex-col gap-4 rounded-md border border-jlt-faint px-5 py-4"
			onSubmit={(e) => { e.preventDefault(); void save(); }}
			onKeyDown={(e) => {
				if (e.key === "Escape") { e.stopPropagation(); onCancel(); }
				else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); }
			}}>
			{!card && <div><Segmented label="Card type" options={[{ value: "basic", label: "Front/back" }, { value: "cloze", label: "Cloze" }]} value={draft.kind} onChange={(k) => { setError(null); setDraft(NEW[k]); }} /></div>}
			{draft.kind === "basic" ? <>
				{field("Front", draft.front, (front) => setDraft({ ...draft, front }), { long: true, focus: true })}
				{field("Back", draft.back, (back) => setDraft({ ...draft, back }), { long: true })}
			</> : <>
				{field("Sentence", draft.text, (text) => setDraft({ ...draft, text }), { long: true, focus: true })}
				{field("Blank, copied exactly from the sentence", draft.blank, (blank) => setDraft({ ...draft, blank }))}
				{field("Hint (optional)", draft.hint ?? "", (hint) => setDraft({ ...draft, hint }))}
			</>}
			{error && <p role="alert" className="font-ui text-[13px] text-error">{error}</p>}
			<div className="flex gap-2">
				<button type="submit" disabled={busy} className={button.primary}>{card ? "Save" : "Add card"}</button>
				<button type="button" onClick={onCancel} className={button.quiet}>Cancel</button>
			</div>
		</form>
	);
}

export type ClaimRef = { id: string; name: string };

export function CardItem({ card, claims, onSave, onDelete }: {
	card: Flashcard;
	/** Its claims still in the graph. */
	claims: ClaimRef[];
	onSave: (content: CardContent) => Promise<void>;
	onDelete: () => Promise<void>;
}) {
	const [mode, setMode] = useState<"view" | "edit" | "delete">("view");
	const [error, setError] = useState<string | null>(null);
	if (mode === "edit") return <li><CardForm card={card} onCancel={() => setMode("view")} onSave={async (content) => { await onSave(content); setMode("view"); }} /></li>;
	const prose = "font-prose text-[17px] leading-relaxed";
	return (
		<li data-testid="flashcard" data-kind={card.kind} className="rounded-md border border-border px-5 py-4">
			{card.kind === "basic" ? <>
				<div className={sectionLabel}>Front</div>
				<MathText text={card.front} className={`${prose} text-foreground`} />
				<div className={`${sectionLabel} mt-3.5 border-t border-border pt-3.5`}>Back</div>
				<MathText text={card.back} className={`${prose} text-jlt-strong`} />
			</> : <>
				<div className={sectionLabel}>Cloze</div>
				<ClozeText card={card} className={`${prose} text-foreground`} />
				{card.hint && <p className="mt-2 font-ui text-[13px] text-jlt-mute">Hint: <MathInline text={card.hint} /></p>}
			</>}
			<div className="mt-3.5 flex items-baseline gap-4">
				<div className="flex min-w-0 flex-1 flex-wrap gap-x-3 gap-y-1">
					{claims.map((c) => (
						<Link key={c.id} href={`/graph?claim=${encodeURIComponent(c.id)}`} data-testid="card-claim" className="max-w-full truncate font-ui text-xs text-jlt-mute underline-offset-2 transition-colors hover:text-foreground hover:underline"><Tex text={c.name} /></Link>
					))}
				</div>
				{mode === "delete" ? (
					<div className="flex shrink-0 items-baseline gap-3 font-ui text-[13px] text-jlt-strong">
						Delete this card?
						<button type="button" autoFocus data-testid="card-delete-confirm" className="font-medium text-foreground underline-offset-2 hover:underline"
							onClick={() => { setError(null); onDelete().catch((e: unknown) => { setMode("view"); setError(e instanceof Error ? e.message : "Couldn't delete it."); }); }}>Delete</button>
						<button type="button" className={button.link} onClick={() => setMode("view")}>Keep</button>
					</div>
				) : (
					<div className="flex shrink-0 gap-3">
						<button type="button" className={button.link} onClick={() => setMode("edit")}>Edit</button>
						<button type="button" className={button.link} onClick={() => setMode("delete")}>Delete</button>
					</div>
				)}
			</div>
			{error && <p role="alert" className="mt-2 font-ui text-[13px] text-error">{error}</p>}
		</li>
	);
}
