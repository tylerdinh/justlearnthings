import { parseDeckConfig, type DeckOrigin } from "@/src/core";

/** The hand-off from a lesson or the graph to the New deck form. sessionStorage keeps long claim lists out of the URL. */
const KEY = "jlt:flashcards-seed";

export function seedDeck(origins: DeckOrigin[]): void {
	try { window.sessionStorage.setItem(KEY, JSON.stringify({ origins })); } catch { /* the form opens empty */ }
}

/** Read once: the seed is removed so a reload starts clean. */
export function takeDeckSeed(): DeckOrigin[] {
	try {
		const raw = window.sessionStorage.getItem(KEY);
		window.sessionStorage.removeItem(KEY);
		const parsed = parseDeckConfig(raw ? JSON.parse(raw) : null);
		return parsed.ok ? parsed.config.origins : [];
	} catch {
		return [];
	}
}
