import type { FfmpegPin } from "./pieces/ffmpeg.ts";
import type { TexPin } from "./pieces/tex.ts";
import { forPlatform } from "./platform.ts";

// Its own module so own-tools.ts can name pinned model folders without loading the pieces.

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
	videoEnv: { python: "3.12.12", bytes: 400_000_000 },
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
	whisper: {
		python: "3.12.12",
		envBytes: 250_000_000,
		model: { repo: "mlx-community/whisper-large-v3-turbo", revision: "a4aaeec0636e6fef84abdcbe3544cb2bf7e9f6fb", bytes: 1_613_979_758 },
	},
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
