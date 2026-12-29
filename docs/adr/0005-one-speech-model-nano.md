# One speech model: Cohere Transcribe 2 Nano

Dictation and the narrator's word times run on Cohere Transcribe 2 Nano (450M, Apache 2.0) in transcribe.cpp, on every system; Whisper Large v3 Turbo is gone. On the same Linux computer Nano takes about half a second for a sentence where Whisper took seven, starts the narrator's words after a pause within 70 ms of their sound where Whisper was up to 490 ms off, and is a 0.5 GB download instead of 1.6 GB. It also makes fewer errors on the Open ASR Leaderboard's English average (5.77 % against 8.75 %). One engine replaces two (MLX on the Mac, CTranslate2 elsewhere), and PyTorch leaves the Mac's download. The research is in `docs/research/2026-12-28-voice-models.md`.

## Considered options

- **Keeping Whisper for the languages Nano lacks**, as a second download, loses nobody a language but keeps two engines working on three systems.
- **Nano for dictation only**, with Whisper still timing the narrator, makes anyone who uses both download both.

## Consequences

- Dictation knows 14 languages, not 59: Arabic, Chinese (Mandarin), Dutch, English, French, German, Greek, Italian, Japanese, Korean, Polish, Portuguese, Spanish and Vietnamese. A saved choice of another falls back to English. A model this small that adds the rest would be a reason to switch.
- Nano invents sentences in silence when it is given a language, so Silero's speech detector (MIT, shipped with the app, run by ONNX Runtime) hears every clip first. ONNX Runtime reports to Microsoft unless `ORT_DISABLE_TELEMETRY` is set, which `runtimeEnv` does for every tool.
- Nano can't be shown the narration's script, so a respelled name comes back as Nano knows it or as it sounds. The words are matched to both.
- Linux and Windows run it on the processor even beside a graphics card, so every computer behaves the same.
- The first start of this version deletes the app's Whisper files and downloads Nano. A person's own copy of Whisper is left alone, and Settings → Tools says it no longer works.
