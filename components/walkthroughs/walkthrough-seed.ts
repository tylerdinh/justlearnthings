import type { PracticeTopic } from "@/src/core";

/** The hand-off from where a walkthrough was started (a lesson, the graph, the palette) to the
 *  create form. sessionStorage keeps long claim lists out of the URL. `lesson` asks the form to
 *  add the claims the graph has from that lesson to its topic. */
export type WalkthroughSeed = { topics: PracticeTopic[]; lesson?: { chatId: string; label: string } };

const KEY = "jlt:walkthrough-seed";

export function seedWalkthrough(seed: WalkthroughSeed): void {
	try { window.sessionStorage.setItem(KEY, JSON.stringify(seed)); } catch { /* the form opens empty */ }
}

/** Read once: the seed is removed so a reload starts clean. */
export function takeWalkthroughSeed(): WalkthroughSeed | null {
	try {
		const raw = window.sessionStorage.getItem(KEY);
		window.sessionStorage.removeItem(KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as WalkthroughSeed;
		if (!Array.isArray(parsed.topics)) return null;
		const topics = parsed.topics
			.filter((t) => t && typeof t.label === "string" && Array.isArray(t.claimIds))
			.map((t) => ({ label: t.label, claimIds: t.claimIds.filter((c) => typeof c === "string") }));
		const lesson = parsed.lesson && typeof parsed.lesson.chatId === "string" && typeof parsed.lesson.label === "string" ? parsed.lesson : undefined;
		return { topics, ...(lesson ? { lesson } : {}) };
	} catch {
		return null;
	}
}
