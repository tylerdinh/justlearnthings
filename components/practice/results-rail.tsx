"use client";

import type { ReactNode } from "react";

export interface RailEntry {
	label: string;
	/** The question's number; none for the summary. */
	n?: number;
	mark?: ReactNode;
}

/** One entry per slide, just right of the 55rem slide while there's room, else at the edge: the summary's dot, then each question's number and mark. */
export function ResultsRail({ entries, current, onPick }: { entries: RailEntry[]; current: number; onPick: (i: number) => void }) {
	return (
		<nav aria-label="Slides" data-testid="results-rail" className="absolute top-1/2 right-[max(1.5rem,calc(50%-34.5rem))] flex -translate-y-1/2 flex-col gap-2">
			{entries.map((e, i) => (
				<button key={i} type="button" data-testid="rail-item" aria-label={e.label} title={e.label} aria-current={i === current || undefined} onClick={() => onPick(i)}
					className={`flex h-[38px] w-16 items-center justify-center gap-2 rounded-sm font-mono text-xs transition-colors ${i === current ? "bg-jlt-active" : "hover:bg-jlt-hover"}`}>
					{e.n === undefined
						? <span aria-hidden="true" className="text-jlt-strong">●</span>
						: <>
							<span aria-hidden="true" className={`w-3.5 text-right ${i === current ? "text-foreground" : "text-jlt-mute"}`}>{e.n}</span>
							<span aria-hidden="true" className="w-6 text-left">{e.mark}</span>
						</>}
				</button>
			))}
		</nav>
	);
}
