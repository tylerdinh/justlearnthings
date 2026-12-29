import type { FfmpegPin } from "./pieces/ffmpeg.ts";
import type { TexPin } from "./pieces/tex.ts";
import type { SpeechPin } from "./pieces/speech.ts";
import { forPlatform } from "./platform.ts";

// Its own module so own-tools.ts can name pinned model folders without loading the pieces.

// Dictation, and the narrator's word times: Cohere Transcribe 2 Nano (Apache 2.0), converted for transcribe.cpp.
// Q8, since coarser versions time words less exactly.
const NANO_REVISION = "e964315c3683c5c767418452ccce0819f455ac11";
const NANO_FILE = "cohere-transcribe-2.0-nano-Q8_0.gguf";
const NANO: SpeechPin["model"] = {
	file: NANO_FILE,
	revision: NANO_REVISION,
	url: `https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf/resolve/${NANO_REVISION}/${NANO_FILE}`,
	sha256: "2afb16bce03e75f2c25aefc3dbc0eaba8734a98a6ddb3bba50147d6b6fcbcd89",
	bytes: 527_797_280,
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
	python: { version: "3.12.12", bytes: forPlatform({ "mac-arm64": 17_000_000, "linux-x64": 34_000_000, "win-x64": 22_000_000 }) },
	// Bytes: what each platform's lock downloads.
	videoEnv: { python: "3.12.12", bytes: { "mac-arm64": 190_000_000, "linux-x64": 233_000_000, "win-x64": 195_000_000 } },
	// The narrator: Phonon 31m (gradium/phonon-31m-en, Apache 2.0) at the revision ptts 0.9.0 defaults to, and Preston's
	// voice from its catalog (gradium/phonon-voices). Model files in f32, the weights ptts loads on every device.
	narrator: {
		revision: "92741c5b07d085ff840e26fea8ce43110b87852f",
		voiceFile: "preston.safetensors",
		files: [
			{ url: "https://huggingface.co/gradium/phonon-31m-en/resolve/92741c5b07d085ff840e26fea8ce43110b87852f/config.json", sha256: "b5d0f88353638370d94035b7d73d7d6577c0554d78f8d7ecfd40490aae39ae85", bytes: 4634 },
			{ url: "https://huggingface.co/gradium/phonon-31m-en/resolve/92741c5b07d085ff840e26fea8ce43110b87852f/model.safetensors", sha256: "8a04cf833cfe69b67c2ec968b2d31244655b9accc84ade9c0ebcc176f2074607", bytes: 102_823_920 },
			{ url: "https://huggingface.co/gradium/phonon-31m-en/resolve/92741c5b07d085ff840e26fea8ce43110b87852f/tokenizer.json", sha256: "691a00068fa7b989f2f3e5ae5daa2d1a5bb319f2d5360deafcfb19a8bb6e7936", bytes: 277_967 },
			{ url: "https://huggingface.co/gradium/phonon-voices/resolve/48cc4f312168a83651a71485b58640f09ad4bc36/voices/qIxlZ7Ei8KvWlyQH.safetensors", sha256: "6e04b84d3ae8751b22bca0a4f63936f9cb648f4f2182b2d0788071ea1c0b68a1", bytes: 256_136, as: "preston.safetensors" },
		],
	},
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
	// envBytes: what each platform's lock downloads.
	speech: forPlatform<SpeechPin>({
		"mac-arm64": { python: "3.12.12", lock: "speech-requirements.lock", envBytes: 74_000_000, model: NANO },
		"linux-x64": { python: "3.12.12", lock: "speech-requirements-linux-x64.lock", envBytes: 111_000_000, model: NANO },
		"win-x64": { python: "3.12.12", lock: "speech-requirements-win-x64.lock", envBytes: 96_000_000, model: NANO },
	}),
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
