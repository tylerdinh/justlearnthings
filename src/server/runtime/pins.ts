import type { WhisperPin } from "./pieces/whisper.ts";
import { forPlatform } from "./platform.ts";

// Its own module so own-tools.ts can name pinned model folders without loading the pieces.

// The Mac's dictation model (OpenAI's whisper-large-v3-turbo) converted for CTranslate2: the repo
// faster-whisper itself names for it.
const CT2_REPO = "dropbox-dash/faster-whisper-large-v3-turbo";
const CT2_REVISION = "0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf";
const ct2File = (name: string, sha256: string, bytes: number) => ({ url: `https://huggingface.co/${CT2_REPO}/resolve/${CT2_REVISION}/${name}`, sha256, bytes });
const WHISPER_CT2: WhisperPin["model"] = {
	repo: CT2_REPO,
	revision: CT2_REVISION,
	bytes: 1_621_665_983,
	files: [
		ct2File("config.json", "b0253ea6c0d3bea6b1e19e91a02acfd3b53f4467362efcb5a3e6b16c9b3a9b7e", 2263),
		ct2File("model.bin", "e76620f83d5f5b69efd3d87e3dc180c1bd21df9fbebacfd4335e5e1efcc018da", 1_617_884_929),
		ct2File("preprocessor_config.json", "7ccc62c6f2765af1f3b46c00c9b5894426835a05021c8b9c01eecb6dfb542711", 340),
		ct2File("tokenizer.json", "297b13372ac43916285644fb9687add3cc62ee2a1adb60da3dc25cc94c1871fd", 2_710_337),
		ct2File("vocabulary.json", "c69260f2ab26d659b7c398f9a2b2b48ed0df16c3b47d7326782fd9cba71690c1", 1_068_114),
	],
};

// Re-pin by changing a version together with its URL, SHA-256 and size.
export const PINS = {
	tex: {
		version: "2026.11",
		year: 2026,
		url: "https://github.com/rstudio/tinytex-releases/releases/download/v2026.11/TinyTeX-1-darwin-v2026.11.tar.xz",
		sha256: "9416a257c4caea2f82351fa2f89252b8bd75dceeb0ce6e442d25530b1922a02d",
		bytes: 67_211_812,
		packageBytes: 110_000_000,
	},
	uv: {
		version: "0.13.8",
		url: "https://github.com/astral-sh/uv/releases/download/0.13.8/uv-aarch64-apple-darwin.tar.gz",
		sha256: "6b71028a6b904f2ae3340ef52e595512de807d06c0a20eaef2f692581b246558",
		bytes: 14_375_545,
	},
	python: { version: "3.12.12", bytes: 17_000_000 },
	videoEnv: { python: "3.12.12", bytes: 400_000_000 },
	kokoro: { repo: "hexgrad/Kokoro-82M", revision: "f3ff3571791e39611d31c381e3a41a3af07b4987", bytes: 363_323_757 },
	// Martin Riedl's static macOS arm64 release builds (libass, fontconfig, x264).
	ffmpeg: {
		version: "9.1",
		ffmpeg: {
			url: "https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1/ffmpeg.zip",
			sha256: "1f66e9a690a7f1c9e60b012379f8869c11818d1797f45b21dbb2f2564ba61ae1",
			bytes: 28_623_086,
		},
		ffprobe: {
			url: "https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1/ffprobe.zip",
			sha256: "6ef2df5f575042923a28537ab37adf936f28bf3e7b85de23a1447ed447ec1dbd",
			bytes: 28_541_295,
		},
	},
	whisper: forPlatform<WhisperPin>({
		"mac-arm64": {
			python: "3.12.12",
			lock: "whisper-requirements.lock",
			envBytes: 250_000_000,
			model: { repo: "mlx-community/whisper-large-v3-turbo", revision: "a4aaeec0636e6fef84abdcbe3544cb2bf7e9f6fb", bytes: 1_613_979_758 },
		},
		"linux-x64": { python: "3.12.12", lock: "whisper-requirements-linux-x64.lock", envBytes: 121_000_000, model: WHISPER_CT2 },
		"win-x64": { python: "3.12.12", lock: "whisper-requirements-win-x64.lock", envBytes: 94_000_000, model: WHISPER_CT2 },
	}),
	// Voice cloning: the env from python/zonos-requirements.lock (ZONOS3-Mini's packages at commit
	// a50e14117d99181ba7f28047b451ba03ba1a09a9, built into python/wheels) and the three GGUFs
	// embedding mode needs, from Zyphra/ZONOS3-Mini at a pinned commit (SHA-256: the files' LFS ids).
	zonos: {
		python: "3.12.12",
		envBytes: 325_000_000,
		model: {
			revision: "2921b8821772b0bd10a04456863d21abf9d2f283",
			files: [
				{
					url: "https://huggingface.co/Zyphra/ZONOS3-Mini/resolve/2921b8821772b0bd10a04456863d21abf9d2f283/gguf/backbone-ptq.gguf",
					sha256: "66fceb6d73a8c30bde80249e4112bb308380ab7f3384fa11c8e4048115e4ceec",
					bytes: 663_150_624,
				},
				{
					url: "https://huggingface.co/Zyphra/ZONOS3-Mini/resolve/2921b8821772b0bd10a04456863d21abf9d2f283/gguf/spk-encoder.gguf",
					sha256: "9539f340b70be246005403b9c254732e180e85e0b3c57fb1973f0d6bc6c59bdc",
					bytes: 45_385_728,
				},
				{
					url: "https://huggingface.co/Zyphra/ZONOS3-Mini/resolve/2921b8821772b0bd10a04456863d21abf9d2f283/gguf/zac-keep2.gguf",
					sha256: "834e5b70b88294afc3c702a478487e0664dcc6b574c16fc6167d72444aabeafd",
					bytes: 452_325_440,
				},
			],
		},
	},
} as const;

// Beyond TinyTeX's own (fontenc and inputenc are LaTeX's base).
export const TEX_PACKAGES: string[] = [
	// practice
	"latexmk", "geometry", "amsmath", "amscls", "amsfonts", "mathtools", "tools", "lm", "enumitem", "cm-super",
	// Manim
	"standalone", "preview", "dvisvgm", "doublestroke", "relsize", "everysel", "setspace", "rsfs", "ragged2e",
	"fundus-calligra", "microtype", "wasysym", "wasy", "physics", "xcolor", "babel-english", "jknapltx",
	"mathastext", "cbfonts-fd",
	// captions
	"cm-unicode",
];
