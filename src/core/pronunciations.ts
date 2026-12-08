import type { VideoScript } from "./videos.ts";

// Kokoro mispronounces many names ("Lipschitz" → "lip-skits"). Values are in Kokoro's
// misaki phoneme letters (A = "ay", I = "eye", O = "oh", W = "ow", Y = "oy"), each checked by ear.
export const BUILTIN_PHONEMES: Readonly<Record<string, string>> = {
	Banach: "bˈɑnɑk",
	"Bézier": "bˈɛziˌA",
	Cauchy: "kOʃˈi",
	Cholesky: "kəlˈɛski",
	Dirichlet: "dˌiɹiʃlˈA",
	"Erdős": "ˈɛɹdɪʃ",
	Fourier: "fˈʊɹiˌA",
	"Fréchet": "fɹAʃˈA",
	Frobenius: "fɹObˈAniəs",
	Huygens: "hˈYɡənz",
	Kronecker: "kɹˈOnɛkəɹ",
	Lagrange: "ləɡɹˈɑnʤ",
	Lagrangian: "ləɡɹˈɑnʤiən",
	Lebesgue: "ləbˈɛɡ",
	Legendre: "ləʒˈɑndɹə",
	Lipschitz: "lˈɪpʃɪts",
	Lyapunov: "liˈɑpunɑf",
	Navier: "nævjˈA",
	Noether: "nˈɜɹtəɹ",
	Poisson: "pwɑsˈɔn",
	ReLU: "ɹˈAlu",
	Riemann: "ɹˈimɑn",
	Viterbi: "vɪtˈɜɹbi",
	Wasserstein: "vˈɑsəɹʃtˌIn",
	Wiener: "vˈinəɹ",
	tanh: "tˈænʧ",
};

const CUE = /\{[A-Z0-9_]+\}/g;
const hasWord = (text: string, word: string) => new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(text);

// Built-in sounds win over the writer's respellings.
export function pronunciationsFor(script: Pick<VideoScript, "scenes" | "pronunciations">): { phonemes: Record<string, string>; respell: Record<string, string> } {
	return pronunciationsForText(script.scenes.flatMap((s) => s.segments.map((g) => g.text)), script.pronunciations);
}

/** The built-in sounds and the given respellings for words that occur in `texts` (narration with {CUE} markers). */
export function pronunciationsForText(texts: readonly string[], pronunciations?: VideoScript["pronunciations"]): { phonemes: Record<string, string>; respell: Record<string, string> } {
	const text = texts.map((t) => t.replace(CUE, " ")).join(" ");
	const phonemes: Record<string, string> = {};
	for (const [word, sound] of Object.entries(BUILTIN_PHONEMES)) if (hasWord(text, word)) phonemes[word] = sound;
	const respell: Record<string, string> = {};
	for (const p of pronunciations ?? []) {
		const word = p.word.trim();
		if (word && !phonemes[word] && p.sayLike.trim() && hasWord(text, word)) respell[word] = p.sayLike.trim();
	}
	return { phonemes, respell };
}
