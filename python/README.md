# python/

`video_utils/` is the ManimGX, TTS and caption toolkit the video pipeline imports (vendored from the notes-to-video skill). `video-requirements.in`, `anim-requirements.in`, `whisper-requirements.in` and `zonos-requirements.in` list the direct dependencies of the four Python envs (videos, animation, dictation, voice cloning); the `.lock` files pin every package with SHA-256 hashes, and the runtime installer installs only from them. The animation env is Python 3.14, since ManimGX needs 3.13 or later and Kokoro 3.12 or earlier; the rest are 3.12.

The video env has one lock per platform: `video-requirements.lock` (Apple silicon), `video-requirements-linux-x64.lock` and `video-requirements-win-x64.lock`. To re-lock after editing `video-requirements.in`, run from this folder, the Mac first, since the other two take its versions (macOS 14 is needed for the torch wheel):

```
MACOSX_DEPLOYMENT_TARGET=14.0 uv pip compile --generate-hashes --python-version 3.12 --python-platform aarch64-apple-darwin video-requirements.in -o video-requirements.lock
uv pip compile --generate-hashes --python-version 3.12 --python-platform x86_64-manylinux_2_28 -c video-requirements.lock video-requirements.in -o video-requirements-linux-x64.lock
uv pip compile --generate-hashes --python-version 3.12 --python-platform x86_64-pc-windows-msvc -c video-requirements.lock video-requirements.in -o video-requirements-win-x64.lock
```

The animation env is locked the same way, binary wheels only, from `anim-requirements.in` into `anim-requirements.lock`, `anim-requirements-linux-x64.lock` and `anim-requirements-win-x64.lock`, with `--only-binary :all: --python-version 3.14` (no `MACOSX_DEPLOYMENT_TARGET`).

`whisper-requirements.lock` (Apple silicon, MLX) is locked like the first. Windows and Linux run Whisper on the processor with faster-whisper instead, from `whisper-requirements-x64.in`, whose first lines have the commands for its two locks. Each video and animation lock's download size is in `src/server/runtime/pins.ts`. `npx tsx scripts/platform-checks/video-env.mts` installs both envs in a temp folder and makes a tiny video with them.

`wheels/` holds the wheels PyPI lacks, so the envs install without a compiler or any system package; `video-requirements.in` finds them with `--find-links wheels`, and the licenses of the libraries inside them are in `wheels/LICENSES/`. The video env's only one is docopt: to rebuild it, run `bash scripts/build-python-wheels.sh` on an Apple silicon Mac (Xcode command line tools and `uv` needed), then re-lock with the commands above plus `-P docopt`.

On Windows and Linux, narration in a cloned voice runs in the dictation env, with SciPy from `zonos-requirements-x64.lock` in a folder of its own, and the voice comes from `voice-engine/` (see `scripts/voice-engine/README.md`). The rest of this section is about the Mac.

The voice clone env (`zonos-requirements`) installs ZONOS3-Mini's own packages (zonos3, zonos3-mlx, fusealign-hub), which are not on PyPI and can't be hash-locked from git, plus argbind, julius and randomname, which PyPI has only as source. `bash scripts/build-python-wheels.sh zonos` builds all six as wheels into `wheels/` from ZONOS3-Mini at the pinned commit (and from the hash-checked sdists), with reproducible timestamps, and re-locks `zonos-requirements.lock` with the versions ZONOS3-Mini's own `uv.lock` pins; their licenses are in `wheels/LICENSES/zonos3-mini/`. To move to a newer ZONOS3-Mini, change `ZONOS_COMMIT` in the script (and the commit named in `zonos-requirements.in`) and run it again.
