"use client";

import { pageColumn, pageTop } from "@/components/flow/page-layout";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { ChevronDownIcon, CornerDownLeftIcon, MinusIcon, PlusIcon } from "lucide-react";

/** A form's page: its heading, then the fields in the page's column. */
export function FormPage({ title, onSubmit, testid, children, ref }: { title: string; onSubmit: () => void; testid?: string; children: ReactNode; ref?: Ref<HTMLDivElement> }) {
	return (
		<div ref={ref} className="min-h-0 flex-1 overflow-auto">
			<form data-testid={testid} className={`${pageColumn} ${pageTop} pb-16`} onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
				<h1 className="mb-7 font-ui text-title font-medium tracking-[-0.5px] text-foreground">{title}</h1>
				<div className="flex flex-col gap-7">{children}</div>
			</form>
		</div>
	);
}

/** What stops a form from starting: the `data-field` to go to, and what to say there. */
export type Missing = { field: string; message: string };

/** Says what's missing only once the learner tries to start, and takes them there. */
export function useMissing(missing: Missing | null) {
	const [asked, setAsked] = useState(false);
	const form = useRef<HTMLDivElement>(null);
	/** True when something is missing: it's shown, and the form shouldn't start. */
	const stopped = (): boolean => {
		if (!missing) return false;
		setAsked(true);
		const field = form.current?.querySelector<HTMLElement>(`[data-field="${missing.field}"]`);
		field?.scrollIntoView({ block: "nearest" });
		field?.querySelector<HTMLElement>("input:not([type=file]), textarea")?.focus();
		return true;
	};
	const errorFor = (field: string): string | null => (asked && missing?.field === field ? missing.message : null);
	return { form, stopped, errorFor };
}

export function FieldError({ children }: { children: string | null | undefined }) {
	return children ? <p role="alert" data-testid="field-error" className="font-ui text-ui text-error">{children}</p> : null;
}

/** A labelled field. Its error sits beside the label, where a field's suggestions can't cover it. */
export function Field({ label, children, id, name, error }: { label: string; children: ReactNode; id?: string; name?: string; error?: string | null }) {
	return (
		<div data-field={name}>
			<div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
				<label htmlFor={id} className="font-ui text-ui text-jlt-strong">{label}</label>
				<FieldError>{error}</FieldError>
			</div>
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
					className={`rounded-sm px-3.5 py-1 font-ui text-ui transition-colors ${value === o.value ? "bg-jlt-active font-medium text-foreground" : "text-jlt-mute hover:text-foreground"}`}>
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
			className={`flex min-h-9 items-center gap-2.5 rounded-sm border px-3 py-2 text-left font-ui text-ui transition-colors disabled:opacity-50 ${on ? "border-jlt-mute bg-jlt-active text-foreground" : "border-border bg-jlt-sunk text-jlt-strong hover:border-jlt-faint"}`}>
			{mode === "checkbox" && (
				<span aria-hidden="true" className={`relative size-[14px] shrink-0 rounded-sm border-[1.5px] ${on ? "border-foreground bg-foreground" : "border-jlt-faint"}`}>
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
	const box = "flex size-9 items-center justify-center text-jlt-mute transition-colors hover:bg-jlt-hover hover:text-foreground disabled:opacity-50 disabled:hover:bg-transparent";
	return (
		<div className="flex items-center gap-2.5">
			<div className="inline-flex items-stretch rounded-sm border border-border bg-jlt-sunk">
				<button type="button" aria-label={`Fewer ${label.toLowerCase()}`} className={box} disabled={value === null || (!allowEmpty && value <= min)} onClick={() => step(-1)}><MinusIcon className="size-3.5" /></button>
				<input data-testid={testid} aria-label={label} inputMode="numeric" value={draft} placeholder={allowEmpty ? emptyLabel : undefined}
					onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ""))} onBlur={commit}
					onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.currentTarget as HTMLInputElement).blur(); } }}
					className="h-9 w-14 border-x border-border bg-transparent text-center font-ui text-ui tabular-nums text-foreground outline-none placeholder:text-jlt-mute" />
				<button type="button" aria-label={`More ${label.toLowerCase()}`} className={box} disabled={value !== null && value >= max} onClick={() => step(1)}><PlusIcon className="size-3.5" /></button>
			</div>
			{unit && value !== null && <span className="font-ui text-ui text-jlt-mute">{unit}</span>}
		</div>
	);
}

/** Settings that rarely change, in a row that opens. `changed` names only what differs from the usual. */
export function OptionsRow({ label, changed, children, testid }: { label: string; changed: (string | null | false | undefined)[]; children: ReactNode; testid?: string }) {
	const [open, setOpen] = useState(false);
	return (
		<div data-testid={testid} className="border-y border-border">
			<button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}
				className="flex w-full items-center gap-3 py-3 text-left font-ui text-ui">
				<span className="shrink-0 font-medium text-foreground">{label}</span>
				<span className="min-w-0 flex-1 truncate text-jlt-mute">{changed.filter(Boolean).join(", ")}</span>
				<ChevronDownIcon aria-hidden="true" className={`size-4 shrink-0 text-jlt-mute transition-transform ${open ? "rotate-180" : ""}`} />
			</button>
			{open && <div className="flex flex-col gap-6 pt-1 pb-5">{children}</div>}
		</div>
	);
}

/** The start button. It's always enabled until pressed; `useMissing` says what's missing. */
export function StartAction({ label, busy, testid }: { label: string; busy: boolean; testid?: string }) {
	return (
		<Button type="submit" data-testid={testid} disabled={busy} className="self-start">
			{label}
			<CornerDownLeftIcon aria-hidden="true" className="size-3.5" />
		</Button>
	);
}
