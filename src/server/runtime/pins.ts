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
	whisper: forPlatform<WhisperPin>({
		"mac-arm64": {
			python: "3.12.12",
			lock: "whisper-requirements.lock",
			envBytes: 259_000_000,
			model: { repo: "mlx-community/whisper-large-v3-turbo", revision: "a4aaeec0636e6fef84abdcbe3544cb2bf7e9f6fb", bytes: 1_613_979_758 },
		},
		"linux-x64": { python: "3.12.12", lock: "whisper-requirements-linux-x64.lock", envBytes: 166_000_000, model: WHISPER_CT2 },
		"win-x64": { python: "3.12.12", lock: "whisper-requirements-win-x64.lock", envBytes: 139_000_000, model: WHISPER_CT2 },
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
