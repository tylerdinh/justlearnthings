import type { Usage } from "@earendil-works/pi-ai";
import type { PiEngine } from "../models.ts";
import type { Walkthrough, WalkthroughConfig } from "../../core/walkthroughs.ts";

export type WriterClaim = { id: string; name: string; statement: string };
export type WriterSource = { name: string; text: string };

export interface WalkthroughWriterInput {
	config: WalkthroughConfig;
	claims: WriterClaim[];
	/** Text of the notes, slides or readings (already capped). */
	sources: WriterSource[];
}

/**
 * Writes a walkthrough with a one-shot submit agent. Phase 3 of
 * docs/plans/2026-12-07-walkthroughs.md fills this in; until then it refuses.
 */
export async function writeWalkthrough(_opts: WalkthroughWriterInput & {
	engine: PiEngine;
	signal?: AbortSignal;
	onStep?: (usage: Usage, model: string) => void;
}): Promise<Walkthrough> {
	throw new Error("The walkthrough writer isn't built yet.");
}
