"use client";

import { ShortPage } from "@/components/flow/page-layout";
import type { PracticeSet } from "@/src/core";

export type WorkMode = "app" | "paper";

const card = "flex flex-1 flex-col gap-2 rounded-md border border-border bg-jlt-sunk px-5 py-5 text-left transition-colors hover:border-jlt-faint hover:bg-jlt-hover disabled:pointer-events-none disabled:opacity-60";

/** How to take a set: answer it here or work on the PDF. Asked on every visit until it is handed in (ADR 0002). */
export function ModeChooser({ set, onPick }: { set: PracticeSet; onPick: (mode: WorkMode) => void }) {
	const count = `${set.problems.length} ${set.problems.length === 1 ? "problem" : "problems"}`;
	const minutes = set.config.timeLimitMin;
	return (
		<ShortPage testid="mode-chooser" className="flex flex-col items-center">
				<h2 className="font-ui text-section font-medium text-foreground">How do you want to take it?</h2>
				<p className="mt-1 mb-6 font-ui text-ui text-jlt-mute">{minutes ? `${count}, ${minutes} minutes` : count}</p>
				<div className="flex w-full gap-3">
					<button type="button" data-testid="mode-app" className={card} onClick={() => onPick("app")}>
						<span className="font-ui text-ui font-medium text-foreground">Take it in the app</span>
					</button>
					<button type="button" data-testid="mode-paper" className={card} onClick={() => onPick("paper")}>
						<span className="font-ui text-ui font-medium text-foreground">Work on paper</span>
					</button>
				</div>
		</ShortPage>
	);
}
