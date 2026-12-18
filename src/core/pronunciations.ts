import type { VideoScript } from "./videos.ts";

// Names the narrator says wrong as written ("Fourier" as "four-year"), each as plain syllables with the stressed one in
// capitals, as the writer respells. Found by having the narrator say every common math name and Whisper hear it; the
// many it already says right (Lipschitz, Lagrange, Riemann, Poisson…) are left out, since a respelling only risks a
// worse reading.
export const BUILTIN_RESPELLINGS: Readonly<Record<string, string>> = {
	Banach: "BAH nahk",
	Cauchy: "koh SHEE",
	Dirichlet: "dee ree SHLAY",
	"Erdős": "AIR dush",
	Fourier: "FOOR ee ay",
	Huygens: "HOY gens",
	Legendre: "luh ZHAHN druh",
	Noether: "NUR ter",
	ReLU: "RAY loo",
	tanh: "tanch",
};

const CUE = /\{[A-Z0-9_]+\}/g;
const hasWord = (text: string, word: string) => new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(text);

/** {word: how to say it} for the words the narration uses: the built-in respellings, then the writer's. */
export function pronunciationsFor(script: Pick<VideoScript, "scenes" | "pronunciations">): Record<string, string> {
	return pronunciationsForText(script.scenes.flatMap((s) => s.segments.map((g) => g.text)), script.pronunciations);
}

/** The built-in respellings, then the given ones, for words that occur in `texts` (narration with {CUE} markers). */
export function pronunciationsForText(texts: readonly string[], pronunciations?: VideoScript["pronunciations"]): Record<string, string> {
	const text = texts.map((t) => t.replace(CUE, " ")).join(" ");
	const respell: Record<string, string> = {};
	for (const [word, said] of Object.entries(BUILTIN_RESPELLINGS)) if (hasWord(text, word)) respell[word] = said;
	for (const p of pronunciations ?? []) {
		const word = p.word.trim();
		if (word && !respell[word] && p.sayLike.trim() && hasWord(text, word)) respell[word] = p.sayLike.trim();
	}
	return respell;
}
