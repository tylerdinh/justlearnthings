# Speech-to-text on Cohere Transcribe 2 Nano: plan

Status: **built** on `nano-speech` (2026-12-28), not merged. Checked on Linux; not yet on a Mac or Windows. Background: [the voice model research](../research/2026-12-28-voice-models.md).

Cohere Transcribe 2 Nano replaces Whisper Large v3 Turbo everywhere: dictation, and timing the narrator's words. Preston (Phonon 31m) stays the narrator.

## Decisions (confirmed)

| Question | Decision |
| --- | --- |
| The 45 dictation languages Nano lacks | Removed from the menu. A saved one goes back to English, the default |
| Timing the narrator's words | Nano does this too, so Whisper goes away entirely |
| Filler words in dictation | Dropped (um, uh, stuttered words; repeated phrases stay) |
| When | In 1.0, as its own branch and pull request from `main` |

## What the tests showed

On this Linux computer (20 CPU threads), with Nano's Q8 file (528 MB) and the app's current Whisper setup:

| | Nano | Whisper today |
| --- | --- | --- |
| A sentence of 5 to 11 s | 0.4 to 0.7 s | 6.5 to 7.2 s |
| 25 s of German | 2.2 s | 6.8 s |
| Narration, seconds of work per second of audio | 0.07 | 0.61 |
| Narrator's word starts after a pause: typical / worst error (43 pauses) | 20 / 70 ms | 150 / 490 ms |
| Lowest match to the script (10 passages; the app warns below 0.80) | 0.87 | 1.00 |

- The text of seven spoken maths sentences was the same or better ("Cauchy-Schwartz", where Whisper wrote "Kochie-Schwartz").
- Nano loads in 0.04 s and uses about 700 MB of memory.
- **Nano invents sentences in silence** when a language is set ("I'm gonna go ahead and do this"), so a silence check has to run first. The one below agreed with today's on all 60 clips tried.
- Whisper matches the script perfectly because it is shown the script. Nano can't be, so it writes what it hears: "Cauchy" for "koh shee", or "Lou Plaw C un" for a respelled "Laplacian".

Not tested: a Mac, Windows, a real microphone, or a finished video.

## Please check

Choices that weren't asked about. Approving the plan approves these.

1. **"Detect automatically" stays.** It got English right from 1.5 s and German from 12 s. Nano's makers say it is weaker on clips under 4 s.
2. **Regional variants stay** for the 14 languages (British English, Swiss German, Flemish, Taiwan Mandarin). Cantonese goes, because Nano doesn't have it.
3. **Existing installs update themselves.** The first start after the update downloads Nano and the new Speech Python in the background, as for any changed tool, and deletes the app's own Whisper files (1.6 GB). Dictation and narration wait until the download ends.
4. **People who pointed Settings → Tools at their own Whisper** see "no longer works" there until they switch to the download or point it at a folder with Nano's file. The app never touches their copy.
5. **Linux and Windows run Nano on the processor**, even with a graphics card, so every computer behaves the same. Macs use their GPU, as now.
6. **Silence check:** the same detector (Silero, MIT) and threshold as today on Linux and Windows. Its 1.2 MB file ships with the app, and Macs get it too; today a Mac can answer silence with "Thank you."
7. **Dictation pieces are sent one at a time.** Linux and Windows join waiting pieces today only because Whisper takes seconds for each.
8. **Narration keeps every word.** Dropping fillers applies to dictation only.
9. **Names in the code change from `whisper` to `speech`**, including the installer's piece names and folder. The installer's saved state is carried over.
10. **The research note** is committed in this pull request.

## Changes

**Python env** (`python/speech-requirements*.in` and three locks, replacing `whisper-requirements*`)
- Every system: `transcribe-cpp==0.6.0`, `onnxruntime`, `ptts==0.9.0`, `scipy`, plus `msvc-runtime` on Windows.
- Gone: mlx-whisper (with PyTorch and MLX), faster-whisper, CTranslate2 and PyAV.

**Installer** (`src/server/runtime/`)
- `pieces/speech.ts` replaces `pieces/whisper.ts`. The model is one file on every system: `cohere-transcribe-2.0-nano-Q8_0.gguf` from `handy-computer/cohere-transcribe-2.0-nano-gguf` at revision `e964315c`, checked by SHA-256.
- `pins.ts`, `paths.ts`, `manifest.ts`, `setup.ts`, `own-tools.ts`: new names, sizes and own-copy checks.
- `retired.ts`: deletes the two Whisper model folders and the old env, and renames the saved state's entries so dictation stays switched on.

**Dictation**
- One `src/server/speech/worker.py` for all three systems, with the same messages as today: silence check, then Nano with `transcript_style="clean"`.
- `src/server/speech.ts` replaces `whisper.ts`; `joinSegments` goes, here and in `components/dictation.tsx`.
- `src/core/dictation.ts`: the 14 languages. Settings shows "Cohere Transcribe 2 Nano".

**Narration** (`python/video_utils/tts_phonon.py`, `src/server/video-media.ts`)
- `hear` resamples the take to 16 kHz and returns Nano's word times.
- Each run is matched against both the script's spelling and the respelling, and the better match is used. The warning stays at 0.80.

**Words people read**
- The "about 2.3 GB" on the video setup cards and in the docs becomes the measured size, about 1.1 GB.
- `README.md`, `docs/getting-started.md` (it also still says "Multilingual"), `docs/videos.md`, `docs/architecture.md`, `docs/desktop-release.md`, `python/README.md`.
- A new decision record, `docs/adr/0005`, saying why Nano, what it cost (45 languages) and what would change it. ADR 0003's lines about Whisper point to it.

## Tests

- **Unit tests** (`tests/`): the language list, a removed saved language falling back to English, own-copy checks, and the state carry-over with Whisper's cleanup.
- **`tts_phonon.py --self-test`**, extended with a respelled name heard in its real spelling.
- **Platform checks**, on GitHub for Mac, Windows and Linux: `speech.mts` gains a removed language, and silence and noise returning nothing on every system. `narration.mts` also checks word starts against pauses in the audio, and that dictation leaves out fillers the narrator says.
- **On this computer:** install from scratch, update from a Whisper install, dictate through the app's own code, and render one short.
- **By you:** dictate with your microphone, and watch the short's captions.

## Risks

- **Windows.** transcribe.cpp has two open bugs: [empty text for valid speech](https://github.com/cjpais/Handy/issues/2648) and [files blocked by Smart App Control](https://github.com/handy-computer/transcribe.cpp/issues/331). The platform check can catch the first. GitHub's machines may not show the second.
- **If Mac or Windows fails its checks,** I stop and bring you the result. 1.0 can ship with Whisper.
- **Going back** after release means people download Whisper's 1.6 GB again. No lessons, videos or other saved work are affected.

## Order of work

1. Branch `nano-speech` from `main`.
2. Python locks, installer and cleanup.
3. Dictation.
4. Narration.
5. Wording, docs and the decision record.
6. All checks here, then show you the result. Committing, pushing and opening the pull request wait for your go-ahead; the Mac and Windows checks run once it is open.
