"use client";

import { pageColumn } from "@/components/flow/page-layout";
import type { ReactNode } from "react";
import { sectionLabel } from "./styles";

/** Script review and watch: a list of about 16rem beside the page's column. `wide` goes above the column and may outgrow it: a video. */
export function ListDetail({ listLabel, list, wide, children, detailTestId }: { listLabel: string; list: ReactNode; wide?: ReactNode; children: ReactNode; detailTestId?: string }) {
	return (
		<div className="flex min-h-0 flex-1">
			<nav aria-label={listLabel} className="flex w-64 shrink-0 flex-col overflow-auto border-r border-border px-2.5 py-4">{list}</nav>
			<section data-testid={detailTestId} className="min-w-0 flex-1 overflow-auto pt-10 pb-10">
				{wide && <div className="px-8">{wide}</div>}
				<div className={pageColumn}>{children}</div>
			</section>
		</div>
	);
}

/** A labelled group in the list. Groups after the first are set apart by a rule. */
export function ListSection({ label, children, testid, aside }: { label?: string; children: ReactNode; testid?: string; aside?: ReactNode }) {
	return (
		<div data-testid={testid} className="border-b border-border px-0 py-3.5 first:pt-0 last:border-b-0">
			{(label || aside) && (
				<div className="mx-2.5 flex items-baseline justify-between gap-2">
					{label && <div className={sectionLabel}>{label}</div>}
					{aside}
				</div>
			)}
			{children}
		</div>
	);
}

/** A selectable row in the list. */
export function ListItem({ active, onClick, children, meta, testid }: { active?: boolean; onClick?: () => void; children: ReactNode; meta?: ReactNode; testid?: string }) {
	return (
		<button type="button" data-testid={testid} aria-current={active || undefined} onClick={onClick}
			className={`flex w-full items-baseline justify-between gap-2.5 rounded-sm px-2.5 py-2 text-left font-ui text-[13px] transition-colors ${active ? "bg-jlt-active text-foreground" : "text-jlt-strong hover:bg-jlt-hover"}`}>
			<span className="min-w-0 truncate">{children}</span>
			{meta !== undefined && <span className="shrink-0 font-mono text-[11.5px] text-jlt-faint">{meta}</span>}
		</button>
	);
}

/** Plain text in the list (not a button), padded to line up with list items. */
export function ListText({ children, className = "" }: { children: ReactNode; className?: string }) {
	return <div className={`px-2.5 font-ui text-[13px] text-jlt-strong ${className}`}>{children}</div>;
}

/** A section heading in the reading column. */
export function DetailLabel({ children }: { children: ReactNode }) {
	return <h3 className={`${sectionLabel} mt-7`}>{children}</h3>;
}
