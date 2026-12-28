# One narrator, no voice picking or cloning

Every video is spoken by one narrator, Preston from Gradium's Phonon 31m, and there is no voice to pick: Kokoro's two voices and voice cloning (ZONOS3-Mini, with its own Python env on the Mac and a C++ engine for Windows and Linux) are gone. Phonon scored above Kokoro in Gradium's blind listening test and on hard-sentence word errors, runs many times faster on one CPU core, and is 100 MB rather than the gigabytes cloning and Kokoro's PyTorch took. One voice also means one engine to keep working on three systems instead of three. Supersedes decisions 81, 89 and 103 in `docs/superpowers/decisions.md`.

## Considered options

- **Phonon 13M** scores a little higher (Elo 1563 against 1512), but its download is gated behind a Hugging Face login and its licence is non-commercial; 31m is public and Apache 2.0, so setup stays automatic.
- **Caramel-2** may sound more human, but runs only on Macs (MLX), has no speed setting (it speaks at about 206 words a minute; narration is paced to 150), and misreads long passages and numbers more often.

## Consequences

- Phonon gives no word timings, so narration runs in the Speech Python and Whisper (dictation's model) times the words, prompted with the script. Videos now download the Speech Python and model too, and Phonon's Windows and Linux wheels need an AVX2 processor.
- Kokoro's phoneme codes don't apply: hard names are respelled in plain syllables, and only the ten the narrator says wrong are built in.
- Dictation stays on Whisper (until ADR 0005: Nano now runs dictation and times the words). Gradium's speech-to-text (Graphon) has no released weights, only a cloud API; switch to it if they release it.
- The first start of this version deletes Kokoro's model, the voice clone tools and saved voice fingerprints. Videos made with them keep their files; narrating one again uses the narrator.
