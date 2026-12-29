# python/

`video_utils/` is the Manim, TTS and caption toolkit the video pipeline imports (vendored from the notes-to-video skill). `video-requirements.in` and `speech-requirements.in` list the direct dependencies of the two Python envs: videos (Manim and the rest of the picture) and speech (dictation, and narration: the narrator, Phonon, timed by Cohere Transcribe 2 Nano); the `.lock` files pin every package with SHA-256 hashes for Python 3.12, and the runtime installer installs only from them.

The video env has one lock per platform: `video-requirements.lock` (Apple silicon), `video-requirements-linux-x64.lock` and `video-requirements-win-x64.lock`. To re-lock after editing `video-requirements.in`, run from this folder, the Mac first, since the other two take its versions (macOS 14 is needed for our pycairo wheel):

```
MACOSX_DEPLOYMENT_TARGET=14.0 uv pip compile --generate-hashes --python-version 3.12 --python-platform aarch64-apple-darwin video-requirements.in -o video-requirements.lock
uv pip compile --generate-hashes --python-version 3.12 --python-platform x86_64-manylinux_2_28 -c video-requirements.lock video-requirements.in -o video-requirements-linux-x64.lock
uv pip compile --generate-hashes --python-version 3.12 --python-platform x86_64-pc-windows-msvc -c video-requirements.lock video-requirements.in -o video-requirements-win-x64.lock
```

The speech env has the same three. To re-lock after editing `speech-requirements.in`:

```
MACOSX_DEPLOYMENT_TARGET=14.0 uv pip compile --no-config --generate-hashes --only-binary :all: --python-version 3.12 --python-platform aarch64-apple-darwin speech-requirements.in -o speech-requirements.lock
uv pip compile --no-config --generate-hashes --only-binary :all: --python-version 3.12 --python-platform x86_64-manylinux_2_28 speech-requirements.in -o speech-requirements-linux-x64.lock
uv pip compile --no-config --generate-hashes --only-binary :all: --python-version 3.12 --python-platform x86_64-pc-windows-msvc speech-requirements.in -o speech-requirements-win-x64.lock
```

Each lock's download size is in `src/server/runtime/pins.ts`. `npx tsx scripts/platform-checks/video-env.mts` installs the video env in a temp folder and makes a tiny video with it.

`wheels/` holds the wheels PyPI lacks, so the video env installs without a compiler or any system package; `video-requirements.in` finds them with `--find-links wheels`, and the licenses of the libraries inside them are in `wheels/LICENSES/`.

- srt, for every platform, and pycairo (manim's renderer) for macOS 14+, with cairo, pixman, FreeType and libpng built from pinned sources and bundled inside the wheel. To rebuild them, run `bash scripts/build-python-wheels.sh` on an Apple silicon Mac (Xcode command line tools, `uv` and `pkg-config` needed).
- pycairo and ManimPango (manim's text) for Linux x64 with glibc 2.28 or later, with cairo, pango, glib, HarfBuzz, fontconfig and the rest built and bundled the same way. They use the computer's own fonts and font settings. To rebuild them, run `bash scripts/build-python-wheels-linux.sh` (Docker needed).

A rebuilt wheel can have a new hash, so re-lock afterwards with the commands above plus `-P pycairo -P srt -P manimpango`. Windows needs no wheel of ours but srt: PyPI has the rest.

The narrator's model and voice and the speech model aren't Python packages: the runtime downloads them by SHA-256 (`narrator` and `speech` in `src/server/runtime/pins.ts`). `ptts`'s Windows and Linux wheels need a processor with AVX2. `npx tsx scripts/platform-checks/narration.mts` installs the speech env and the narrator in a temp folder and narrates a short with them.
