"use client";

import type { PracticeSet } from "@/src/core";

export type WorkMode = "app" | "paper";

// The flow Tile's look (components/flow/form-parts.tsx), as an action rather than a radio.
const card = "flex flex-1 flex-col gap-2 rounded-sm border border-border bg-jlt-sunk px-5 py-5 text-left transition-colors hover:border-jlt-faint hover:bg-jlt-hover";

/** How to take a set: answer it here or work on the PDF. Asked on every visit until it is handed in (ADR 0002). */
export function ModeChooser({ set, onPick }: { set: PracticeSet; onPick: (mode: WorkMode) => void }) {
<<<<<<< HEAD
	const timed = !!set.config.timeLimitMin;
=======
>>>>>>> 92517a0bb0b1906fcb12b2ca099c9a002dd2d6c6
	const count = `${set.problems.length} ${set.problems.length === 1 ? "problem" : "problems"}`;
	const minutes = set.config.timeLimitMin;
	return (
		<div data-testid="mode-chooser" className="min-w-0 flex-1 overflow-auto">
			<div className="mx-auto flex w-full max-w-[40rem] flex-col items-center px-8 py-16">
				<h2 className="font-ui text-[15px] font-medium text-foreground">How do you want to take it?</h2>
				<p className="mt-1 mb-6 font-ui text-[13px] text-jlt-mute">{minutes ? `${count} · ${minutes} minutes` : count}</p>
				<div className="flex w-full gap-3">
					<button type="button" data-testid="mode-app" className={card} onClick={() => onPick("app")}>
						<span className="font-ui text-[15px] font-medium text-foreground">Take it in the app</span>
					</button>
					<button type="button" data-testid="mode-paper" className={card} onClick={() => onPick("paper")}>
						<span className="font-ui text-[15px] font-medium text-foreground">Work on paper</span>
					</button>
				</div>
			</div>
		</div>
	);
}
