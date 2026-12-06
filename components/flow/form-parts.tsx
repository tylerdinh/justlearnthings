"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronDownIcon, CornerDownLeftIcon, MinusIcon, PlusIcon } from "lucide-react";
import { button, fieldLabel } from "./styles";

/** A form's page: its heading, then the fields in a 44rem column. */
export function FormPage({ title, onSubmit, testid, children }: { title: string; onSubmit: () => void; testid?: string; children: ReactNode }) {
	return (
		<div className="min-h-0 flex-1 overflow-auto">
			<form data-testid={testid} className="mx-auto w-full max-w-[44rem] px-8 pt-10 pb-16" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
				<h1 className="mb-7 font-ui text-[26px] font-medium tracking-[-0.5px] text-foreground">{title}</h1>
				<div className="flex flex-col gap-7">{children}</div>
			</form>
		</div>
	);
}

/** A labelled field. */
export function Field({ label, children, id }: { label: string; children: ReactNode; id?: string }) {
	return (
		<div>
			<label htmlFor={id} className={fieldLabel}>{label}</label>
			{children}
		</div>
	);
}

/** A compact either/or switch, such as Full video / Short. */
export function Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
	return (
		<div role="radiogroup" aria-label={label} className="inline-flex rounded-sm border border-border bg-jlt-sunk p-0.5">
			{options.map((o) => (
				<button key={o.value} type="button" role="radio" aria-checked={value === o.value} data-testid={`choice-${o.value}`} onClick={() => onChange(o.value)}
					className={`rounded-[2px] px-3.5 py-1 font-ui text-[13px] transition-colors ${value === o.value ? "bg-jlt-active font-medium text-foreground" : "text-jlt-mute hover:text-foreground"}`}>
					{o.label}
				</button>
			))}
		</div>
	);
}

/** The one choice tile: a radio (one of several) or a checkbox (any of several). */
export function Tile({ on, onClick, mode = "radio", disabled, testid, children }: { on: boolean; onClick: () => void; mode?: "radio" | "checkbox"; disabled?: boolean; testid?: string; children: ReactNode }) {
	return (
		<button type="button" role={mode} aria-checked={on} disabled={disabled} data-testid={testid} onClick={onClick}
			className={`flex min-h-9 items-center gap-2.5 rounded-sm border px-3 py-2 text-left font-ui text-[13px] transition-colors disabled:opacity-50 ${on ? "border-jlt-mute bg-jlt-active text-foreground" : "border-border bg-jlt-sunk text-jlt-strong hover:border-jlt-faint"}`}>
			{mode === "checkbox" && (
				<span aria-hidden="true" className={`relative size-[14px] shrink-0 rounded-[3px] border-[1.5px] ${on ? "border-foreground bg-foreground" : "border-jlt-faint"}`}>
					{on && <span className="absolute top-[0.5px] left-[3.5px] h-[7px] w-[4px] rotate-45 border-r-[1.5px] border-b-[1.5px] border-background" />}
				</span>
			)}
			<span className="min-w-0">{children}</span>
		</button>
	);
}

/** A whole number with − and + buttons; typing works too, clamped on blur. */
export function Stepper({ label, value, min, max, onChange, unit, allowEmpty = false, emptyLabel = "None", testid }: {
	label: string; value: number | null; min: number; max: number; onChange: (v: number | null) => void;
	unit?: string; allowEmpty?: boolean; emptyLabel?: string; testid?: string;
}) {
	const [draft, setDraft] = useState(value === null ? "" : String(value));
	useEffect(() => { setDraft(value === null ? "" : String(value)); }, [value]);
	const commit = () => {
		if (!draft.trim()) { if (allowEmpty) onChange(null); else setDraft(value === null ? "" : String(value)); return; }
		const n = Math.round(Number(draft));
		if (!Number.isFinite(n)) { setDraft(value === null ? "" : String(value)); return; }
		onChange(Math.min(max, Math.max(min, n)));
	};
	const step = (d: number) => {
		if (value === null) { onChange(d > 0 ? min : null); return; }
		const n = value + d;
		if (allowEmpty && n < min) { onChange(null); return; }
		onChange(Math.min(max, Math.max(min, n)));
	};
	const box = "flex size-9 items-center justify-center text-jlt-mute transition-colors hover:bg-jlt-hover hover:text-foreground disabled:text-jlt-faint disabled:hover:bg-transparent";
	return (
		<div className="flex items-center gap-2.5">
			<div className="inline-flex items-stretch rounded-sm border border-border bg-jlt-sunk">
				<button type="button" aria-label={`Fewer ${label.toLowerCase()}`} className={box} disabled={value === null || (!allowEmpty && value <= min)} onClick={() => step(-1)}><MinusIcon className="size-3.5" /></button>
				<input data-testid={testid} aria-label={label} inputMode="numeric" value={draft} placeholder={allowEmpty ? emptyLabel : undefined}
					onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ""))} onBlur={commit}
					onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.currentTarget as HTMLInputElement).blur(); } }}
					className="h-9 w-14 border-x border-border bg-transparent text-center font-mono text-sm text-foreground outline-none placeholder:font-ui placeholder:text-jlt-faint" />
				<button type="button" aria-label={`More ${label.toLowerCase()}`} className={box} disabled={value !== null && value >= max} onClick={() => step(1)}><PlusIcon className="size-3.5" /></button>
			</div>
			{unit && value !== null && <span className="font-ui text-[13px] text-jlt-mute">{unit}</span>}
		</div>
	);
}

/** Settings that rarely change: one row showing what's set, opening to change them. */
export function OptionsRow({ label, summary, children, testid }: { label: string; summary: string; children: ReactNode; testid?: string }) {
	const [open, setOpen] = useState(false);
	return (
		<div data-testid={testid} className="border-y border-border">
			<button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}
				className="flex w-full items-center gap-3 py-3 text-left font-ui text-[13px]">
				<span className="shrink-0 font-medium text-foreground">{label}</span>
				<span className="min-w-0 flex-1 truncate text-jlt-mute">{summary}</span>
				<ChevronDownIcon aria-hidden="true" className={`size-4 shrink-0 text-jlt-mute transition-transform ${open ? "rotate-180" : ""}`} />
			</button>
			{open && <div className="flex flex-col gap-6 pt-1 pb-5">{children}</div>}
		</div>
	);
}

/** The start button, left-aligned, with ↵ and a note beside it saying what's missing. */
export function StartAction({ label, disabled, busy, missing, testid }: { label: string; disabled: boolean; busy: boolean; missing: string | null; testid?: string }) {
	return (
		<div className="flex items-center gap-3">
			<button type="submit" data-testid={testid} disabled={disabled || busy} className={`${button.primary} h-9 px-4 text-sm`}>
				{label}
				<CornerDownLeftIcon aria-hidden="true" className="size-3.5" />
			</button>
			{missing && <span data-testid="start-missing" className="font-ui text-[13px] text-jlt-faint">{missing}</span>}
		</div>
	);
}
