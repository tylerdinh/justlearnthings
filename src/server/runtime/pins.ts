import type { FfmpegPin } from "./pieces/ffmpeg.ts";
import type { TexPin } from "./pieces/tex.ts";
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
		packageBytes: 110_000_000,
		...forPlatform<Pick<TexPin, "url" | "sha256" | "bytes" | "folder" | "perl">>({
			"mac-arm64": {
				url: "https://github.com/rstudio/tinytex-releases/releases/download/v2026.11/TinyTeX-1-darwin-v2026.11.tar.xz",
				sha256: "9416a257c4caea2f82351fa2f89252b8bd75dceeb0ce6e442d25530b1922a02d",
				bytes: 67_211_812,
				folder: "TinyTeX",
			},
			// The .gz holds the same files as TinyTeX-1-linux-x86_64's .tar.xz, which tar can't open without xz.
			"linux-x64": {
				url: "https://github.com/rstudio/tinytex-releases/releases/download/v2026.11/TinyTeX-1-tar-v2026.11.gz",
				sha256: "fabd41c053ab6d95d446f037a7eba7a2d52b84c5382f0232e5a02a1846f4c592",
				bytes: 74_744_549,
				folder: ".TinyTeX",
				perl: {
					version: "5.42.2.0",
					url: "https://github.com/skaji/relocatable-perl/releases/download/5.42.2.0/perl-linux-amd64.tar.gz",
					sha256: "18d9dc642abbf94bfb9871ae4dbddd8477984557c627a9ffcf83c834935f681f",
					bytes: 26_651_641,
					folder: "perl-linux-amd64",
				},
			},
			"win-x64": {
				url: "https://github.com/rstudio/tinytex-releases/releases/download/v2026.11/TinyTeX-1-windows-v2026.11.exe",
				sha256: "375e8adec0177cd9ec6a1f8c76efe0c22b1a0c260e76a00386bcea52d88e5354",
				bytes: 73_710_178,
				folder: "TinyTeX",
			},
		}),
	},
	uv: {
		version: "0.13.8",
		...forPlatform({
			"mac-arm64": {
				url: "https://github.com/astral-sh/uv/releases/download/0.13.8/uv-aarch64-apple-darwin.tar.gz",
				sha256: "6b71028a6b904f2ae3340ef52e595512de807d06c0a20eaef2f692581b246558",
				bytes: 14_375_545,
				file: "uv-aarch64-apple-darwin/uv",
			},
			"linux-x64": {
				url: "https://github.com/astral-sh/uv/releases/download/0.13.8/uv-x86_64-unknown-linux-gnu.tar.gz",
				sha256: "5acfd9177cfecf0bf87578f059728215ccc884388988f55f7a65041b57387d91",
				bytes: 16_855_069,
				file: "uv-x86_64-unknown-linux-gnu/uv",
			},
			"win-x64": {
				url: "https://github.com/astral-sh/uv/releases/download/0.13.8/uv-x86_64-pc-windows-msvc.zip",
				sha256: "529e78a9cec6cd7e3e014f7ecd8bda0c113969d4ed0f2efeedb85c30943325b8",
				bytes: 15_529_884,
				file: "uv.exe",
			},
		}),
	},
	// 3.14 for the animation env: ManimGX needs 3.13 or later, and Kokoro needs 3.12 or earlier.
	python: { versions: ["3.12.12", "3.14.10"], bytes: forPlatform({ "mac-arm64": 35_000_000, "linux-x64": 69_000_000, "win-x64": 45_000_000 }) },
	// Bytes: what each platform's lock downloads.
	videoEnv: { python: "3.12.12", bytes: { "mac-arm64": 360_000_000, "linux-x64": 515_000_000, "win-x64": 375_000_000 } },
	animEnv: { python: "3.14.10", bytes: { "mac-arm64": 73_000_000, "linux-x64": 112_000_000, "win-x64": 88_000_000 } },
	kokoro: { repo: "hexgrad/Kokoro-82M", revision: "f3ff3571791e39611d31c381e3a41a3af07b4987", bytes: 363_323_757 },
	// Static release builds with libass, fontconfig and x264: Martin Riedl's, and Gyan Doshi's for Windows.
	ffmpeg: {
		version: "9.1",
		archives: forPlatform<FfmpegPin["archives"]>({
			"mac-arm64": [
				{
					url: "https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1/ffmpeg.zip",
					sha256: "1f66e9a690a7f1c9e60b012379f8869c11818d1797f45b21dbb2f2564ba61ae1",
					bytes: 28_623_086,
					files: { ffmpeg: "ffmpeg" },
				},
				{
					url: "https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1/ffprobe.zip",
					sha256: "6ef2df5f575042923a28537ab37adf936f28bf3e7b85de23a1447ed447ec1dbd",
					bytes: 28_541_295,
					files: { ffprobe: "ffprobe" },
				},
			],
			"linux-x64": [
				{
					url: "https://ffmpeg.martin-riedl.de/download/linux/amd64/1795205506_9.1/ffmpeg.zip",
					sha256: "707d4fa675932cc310e39e1506ac9224049786119689e345fed1c453a8a0896e",
					bytes: 33_573_944,
					files: { ffmpeg: "ffmpeg" },
				},
				{
					url: "https://ffmpeg.martin-riedl.de/download/linux/amd64/1795205506_9.1/ffprobe.zip",
					sha256: "5e4c53c9c86d6371027efa83d62c2cea00e02ded0234d8cc952d06c9259e4b33",
					bytes: 33_467_313,
					files: { ffprobe: "ffprobe" },
				},
			],
			"win-x64": [
				{
					url: "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip",
					sha256: "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd",
					bytes: 119_467_219,
					files: { ffmpeg: "ffmpeg-9.1-essentials_build/bin/ffmpeg.exe", ffprobe: "ffmpeg-9.1-essentials_build/bin/ffprobe.exe" },
				},
			],
		}),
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
	// Windows and Linux use the same GGUFs with our own build of its C++ engine, committed in voice-engine/
	// (scripts/build-voice-engine.sh prints the numbers), and only SciPy beside the dictation env.
	zonos: {
		python: "3.12.12",
		envBytes: forPlatform({ "mac-arm64": 325_000_000, "linux-x64": 35_344_199, "win-x64": 36_658_278 }),
		engine: {
			"mac-arm64": null,
			"linux-x64": { archive: "linux-x64.tar.xz", sha256: "046ce4e9d1e741afc219945c7f631d75758efb38346e002be88693f5cd9203c9", bytes: 8_189_224 },
			"win-x64": { archive: "win-x64.tar.xz", sha256: "0ad6d709b5633889b61effa419f2da19180370c92d8898f0c80dcf64ab85a94e", bytes: 7_840_120 },
		},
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
	// Videos don't need these (ManimGX sets formulas with Typst); removing one changes TeX's version, which downloads it again.
	"standalone", "preview", "dvisvgm", "doublestroke", "relsize", "everysel", "setspace", "rsfs", "ragged2e",
	"fundus-calligra", "microtype", "wasysym", "wasy", "physics", "xcolor", "babel-english", "jknapltx",
	"mathastext", "cbfonts-fd",
	// captions
	"cm-unicode",
];
