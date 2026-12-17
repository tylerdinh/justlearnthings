"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { HostDialog } from "@/components/host-dialog";
import { button } from "@/components/flow/styles";
import { notifySettingsSaved, useSettingsSaved } from "@/components/settings-signal";
import { parseFilePaths, type UserSettings } from "@/src/core";

type Pending = { goLabel: string; go: () => void; addFiles: () => void };

/** Whether a lesson draft carries reference material: an attached file or folder path. */
export const draftHasReferenceMaterial = (draft: string) => parseFilePaths(draft).some((p) => p.kind === "path");

/** Lessons can attach files only where the desktop bridge resolves local paths. */
export const canAttachLessonFiles = () => typeof window !== "undefined" && Boolean(window.lh?.getPathForFile);

/**
 * Asks "Start without reference material?" before a creation that has none, unless the learner turned that off.
 * `check` runs `go` when there is material or the ask is off; `addFiles` must open a file picker
 * synchronously, since it runs inside the button's click.
 */
export function useReferenceMaterialCheck(): {
	check: (hasMaterial: boolean, goLabel: string, go: () => void, addFiles: () => void) => void;
	dialog: ReactNode;
} {
	const askRef = useRef<Promise<boolean> | null>(null);
	const [pending, setPending] = useState<Pending | null>(null);
	const [dontAsk, setDontAsk] = useState(false);
	const addFilesRef = useRef<HTMLButtonElement>(null);

	// An unreadable record asks: a missed ask costs more than an extra one.
	const read = useCallback(() => {
		askRef.current = fetch("/api/settings", { cache: "no-store" })
			.then((r) => r.json() as Promise<{ settings: UserSettings | null }>)
			.then((body) => body.settings?.referenceMaterial?.ask ?? true)
			.catch(() => true);
	}, []);
	useEffect(read, [read]);
	useSettingsSaved((section) => { if (section === "referenceMaterial") read(); });

	// Awaits the setting so a creation fired on load (the ⌘K auto-start) honors it too.
	const check = useCallback((hasMaterial: boolean, goLabel: string, go: () => void, addFiles: () => void) => {
		if (hasMaterial) { go(); return; }
		void (askRef.current ?? Promise.resolve(true)).then((ask) => {
			if (!ask) { go(); return; }
			setDontAsk(false);
			setPending({ goLabel, go, addFiles });
		});
	}, []);

	const choose = (action: () => void) => {
		if (dontAsk) {
			askRef.current = Promise.resolve(false);
			void fetch("/api/settings/referenceMaterial", {
				method: "PUT",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ ask: false }),
			}).then((r) => { if (r.ok) notifySettingsSaved("referenceMaterial"); }).catch(() => {});
		}
		setPending(null);
		action();
	};

	const dialog = (
		<HostDialog
			open={pending !== null}
			onClose={() => { setPending(null); return "closed"; }}
			initialFocusRef={addFilesRef}
			backdropProps={{ className: "fixed inset-0 z-50 flex items-center justify-center bg-background/80" }}
			frame={
				<div
					aria-labelledby="reference-material-heading"
					data-testid="reference-material-dialog"
					onClick={(e) => e.stopPropagation()}
					className="w-[26rem] max-w-[calc(100vw-2rem)] rounded-xl border bg-card p-5 shadow-xl"
				/>
			}
		>
			<h2 id="reference-material-heading" className="font-ui text-sm font-semibold text-foreground">Start without reference material?</h2>
			<div className="mt-5 flex items-center gap-2">
				<label className="mr-auto flex cursor-pointer items-center gap-2 font-ui text-xs text-jlt-mute">
					<input type="checkbox" data-testid="reference-material-dont-ask" checked={dontAsk} onChange={(e) => setDontAsk(e.target.checked)} className="size-3.5 accent-primary" />
					Don&apos;t ask again
				</label>
				<button type="button" data-testid="reference-material-go" className={button.quiet} onClick={() => pending && choose(pending.go)}>{pending?.goLabel}</button>
				<button ref={addFilesRef} type="button" data-testid="reference-material-add" className={button.primary} onClick={() => pending && choose(pending.addFiles)}>Add files</button>
			</div>
		</HostDialog>
	);
	return { check, dialog };
}
