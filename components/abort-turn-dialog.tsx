"use client";

import type { ReactElement, ReactNode } from "react";
import { HostDialog } from "@/components/host-dialog";

// Esc on this popup only cancels; it must never chain into another abort. Chat's abort
// handler ignores Esc while this is open because two window listeners can't be ordered.
// Aborting a pending question is a dismissal: nothing wakes until the user's next message.

export type AbortMode = "turn" | "question" | "problem";

const COPY: Record<AbortMode, { title: string; action: string }> = {
	turn: {
		title: "Abort this turn?",
		action: "Abort",
	},
	question: {
		title: "Dismiss this question?",
		action: "Dismiss",
	},
	problem: {
		title: "Discard this problem?",
		action: "Discard",
	},
};

export function AbortTurnBody({
	mode,
	onClose,
	onConfirm,
	renderFrame,
}: {
	mode: AbortMode;
	onClose: () => void;
	onConfirm: () => void;
	renderFrame: (frame: ReactElement<{ children: ReactNode }>) => ReactNode;
}) {
	const copy = COPY[mode];
	const frame = (
			<div
				className="mx-4 w-full max-w-sm rounded-xl border bg-card p-5 shadow-lg"
				onClick={(e) => e.stopPropagation()}
			>
				<h2 className="text-sm font-semibold text-card-foreground" data-testid="abort-turn-title">
					{copy.title}
				</h2>
				<div className="mt-4 flex justify-end gap-2">
					<button
						type="button"
						data-testid="abort-turn-cancel"
						onClick={onClose}
						className="rounded-sm px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
					>
						Cancel
					</button>
					<button
						type="button"
						data-testid="abort-turn-confirm"
						onClick={onConfirm}
						className="rounded-sm border border-destructive/50 bg-destructive/10 px-3 py-1.5 text-xs text-destructive transition-colors hover:bg-destructive/20"
					>
						{copy.action}
					</button>
				</div>
			</div>
	);
	return renderFrame(frame);
}

export function AbortTurnDialog({
	mode,
	onClose,
	onConfirm,
}: {
	// null = closed.
	mode: AbortMode | null;
	onClose: () => void;
	onConfirm: (mode: AbortMode) => void;
}) {
	if (mode === null) return null;
	return <AbortTurnBody mode={mode} onClose={onClose} onConfirm={() => onConfirm(mode)}
		renderFrame={(frame) => <HostDialog open frame={frame} aria-label={COPY[mode].title}
			onClose={() => { onClose(); return "closed"; }}
			backdropProps={{ className: "fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm", "data-testid": "abort-turn-dialog" }}>
			{frame.props.children}
		</HostDialog>} />;
}
