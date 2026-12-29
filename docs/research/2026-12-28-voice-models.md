# Voice and dictation models, December 2026

Read on 2026-12-28. Is there a better narrator than Phonon 31m (Preston), and a better speech-to-text model than
Whisper Large v3 Turbo? Nothing here was installed, run or listened to: this is published evidence only.

## Answer

- **Narrator: keep Preston for now.** No evidence shows another model that fits the app sounds better. Neuphonic's new
  NeuTTS Mini 1 misreads less, but it has a download login, no speed setting and a revenue-capped licence.
  tiny-voca-english is the one worth hearing next to Preston.
- **Narrator software: test `ptts` 0.10.2.** The app pins 0.9.0; 0.10.1 reads ranges, ratios, dates, times and
  fractions better.
- **Speech to text: trial Cohere Transcribe 2 Nano.** It is more accurate in English, a third of the size and several
  times faster on a CPU. It covers 14 of the 59 languages dictation offers, so it can't simply replace Whisper.

## What the app needs

Local on macOS arm64 and on ordinary CPUs under Linux and Windows x64; no login to download; a licence that suits a
public AGPL-3.0 app. The narrator also needs a speed setting (150 words a minute) and a small install.
[ADR 0003](../adr/0003-one-narrator-no-voice-cloning.md) has the reasons for Phonon.

## Narrators

Error rates and CPU speed are from Hugging Face's
[Open TTS Leaderboard](https://huggingface.co/spaces/hf-audio/open_tts_leaderboard), v1.11.1. It is independent of the
makers, but a program does the scoring, not listeners. "Hard" is Gradium's own set of numbers, dates and codes.

| Model | Errors, average / hard | CPU speed | Download | Licence | Speed setting | Word times |
|---|---|---|---|---|---|---|
| [Phonon 31m](https://huggingface.co/gradium/phonon-31m-en) (now) | 1.66% / 5.27% | 16x real time | about 100 MB | Apache 2.0 | yes | no |
| [NeuTTS Mini 1](https://huggingface.co/neuphonic/neutts-mini-1) | 1.07% / 2.46% | 20x | about 80 MB, login | NeuTTS Open 1.1 | no | yes |
| [tiny-voca-english](https://huggingface.co/oddadmix/tiny-voca-english) | 1.10% / 3.02% | 38x | about 27 MB | Apache 2.0 | yes | phoneme lengths only |
| [Pokka Mini](https://huggingface.co/bgub/pokka) | 1.50% / 4.24% | 10x | 162 MB | Apache 2.0, voices vary | [no](https://github.com/bgub/pokka/blob/main/docs/python.md) | none found |
| [Paradee-8M](https://huggingface.co/sahilmahendrakar/Paradee-8M-v1.3) | 1.93% / 6.98% | 33x | 8.5 MB | Apache 2.0 | yes | yes |

- The gaps are mostly the hard set. On ordinary sentences the first three are within 0.2 points.
- Phonon was scored on `ptts` 0.4.0 with its default voice, not Preston
  ([job script](https://github.com/huggingface/open-tts-leaderboard/blob/main/phonon/submit_jobs.sh)).
- Thread counts differ between rows, so compare speeds loosely.

**Listeners.** In [Artificial Analysis's](https://artificialanalysis.ai/text-to-speech/leaderboard) blind votes,
Phonon 31m scores 1107 and Kokoro 1062. None of the other models above is on that board. Its Neuphonic entry (941) is a
2024 cloud voice. Gradium's own test has Phonon ahead of "NeuTTS", but it predates Mini 1.

### Neuphonic

NeuTTS Mini 1 came out on 22 December. It is [gated](https://huggingface.co/api/models/neuphonic/neutts-mini-1), and its
[licence](https://github.com/neuphonic/neutts/blob/main/LICENSE) allows commercial use, including of the audio, only
under $1M annual revenue. It has two English stock voices and takes up to 30 s of speech a call. Its older open models
are gated too, larger, and need PyTorch.

### tiny-voca-english

Eight fixed voices, three of them plausible male narrators (`am6`, `nm2`, `sm3`), with
[samples on its page](https://huggingface.co/oddadmix/tiny-voca-english#samples). The risks: one author, a month old,
and its page doesn't say which model made its synthetic training audio. The model it builds on says its voice
["can sound slightly synthetic"](https://huggingface.co/n4ze3m/tiny-voca).

### Ruled out

- **Caramel-2:** the launch with the most visible X attention (about 595,000 views in a search snapshot). Mac only, and
  last on the leaderboard's hard set (41.9%). ADR 0003 already rejected it.
- **Phonon 4.5m, 6.8m, 13.3m, 40m:** gated and non-commercial.
- **[Drama 3](https://huggingface.co/fishaudio/drama-3):** best open model by votes (1285), but 41 GB with a revenue cap.
- **[Ming-3.0-tts-0.5B](https://huggingface.co/inclusionAI/Ming-3.0-tts-0.5B):** MIT and 1175 by votes, but 3 GB, and no
  CPU speed was found.
- **[Kitten TTS 2 Mini](https://huggingface.co/KittenML/kitten-tts-2-mini):** its page promises ONNX on a CPU without
  PyTorch. An [independent test](https://ai.satyajit.si/articles/tiny-tts-roundup) got 1.2x real time on one thread,
  1.9 GB of memory, and a package that installs PyTorch.

## Speech to text

English errors are from the [Open ASR Leaderboard](https://huggingface.co/spaces/hf-audio/open_asr_leaderboard),
v1.21.0. The private set can't have been trained on.

| Model | Average | Private, scripted | Download | Dictation languages kept | Licence |
|---|---|---|---|---|---|
| Whisper Large v3 Turbo (now) | 8.75% | 4.06% | 1.6 GB | 59 | MIT |
| [Cohere Transcribe 2 Nano](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano) | 5.77% | 3.10% | 528 MB | 14 | Apache 2.0 |
| [TheWhisper Turbo](https://huggingface.co/TheStageAI/thewhisper-large-v3-turbo) | 5.65% | 3.79% | 864 MB (Mac) | 38 | CC BY 4.0 |
| [Parakeet Ultra](https://huggingface.co/moondream/parakeet-ultra) | 6.56% | 3.62% | 740 MB | 24 | CC BY 4.0 |

### Cohere Nano

- **Speed against faster-whisper, which the app uses on Linux and Windows:** about 3 times faster on a 4-core server,
  with 14.38% errors against 19.66% on an English meeting
  ([test](https://computingforgeeks.com/cohere-transcribe-2-self-hosted/)); about 8 times faster on an Arm CPU, with
  accuracy tied, in Spanish ([test](https://jacar.es/en/cohere-transcribe-2-vs-whisper-spanish-cpu-benchmark/)).
- **A bigger gap you may see quoted:** an 11 s clip in 0.53 s against 9.85 s
  ([Nano](https://github.com/handy-computer/transcribe.cpp/blob/main/docs/models/cohere-transcribe-2.0-nano.md),
  [Turbo](https://github.com/handy-computer/transcribe.cpp/blob/main/docs/models/whisper-large-v3-turbo.md)). That runs
  both in transcribe.cpp, not in the app's engine.
- **Silence:** Cohere reports invented text on 0.61% of non-speech clips. The
  [benchmark's own page](https://huggingface.co/datasets/udgamlabs/hush-bench) has Turbo at about 7% with
  faster-whisper's silence filter.
- **Limits, from its page:** no prompt or word list; detecting the language is less reliable on clips under 4 s.
- **Languages kept:** Arabic, Chinese, Dutch, English, French, German, Greek, Italian, Japanese, Korean, Polish,
  Portuguese, Spanish, Vietnamese. Lost: 45, including Russian, Hindi, Turkish and Ukrainian.
- **Software risk:** transcribe.cpp has wheels for all three systems but is young. Two open reports matter on Windows:
  [empty transcripts on valid speech](https://github.com/cjpais/Handy/issues/2648) and
  [unsigned files blocked by Smart App Control](https://github.com/handy-computer/transcribe.cpp/issues/331).

### Keeping the other languages

- **Whisper as the second model:** loses nothing, but those learners still download 1.6 GB.
- **TheWhisper instead of Nano:** the same design as today's model and 38 languages, but no speed gain expected. No
  build for the app's Linux and Windows engine was found, so we would have to convert and host one.
- **[TinyASR](https://huggingface.co/TelegramMessenger/TinyASR) as the second model:** about 32 MB per language pack, 75
  languages. Weak in English (15%), but better than Turbo in Hindi (13% against 42%). It is GPL-3.0, which can be
  combined with an AGPL-3.0 app. No Python package was found.

### Timing the narrator's words

Nano can also time a script it is given, which is the job Whisper does now. On
[FA-Bench](https://www.olewave.com/en/leaderboard/fa-bench) (recorded human speech, run by a company that sells an
aligner) its average error is 17.5 ms, and Whisper Large v3's own word times are off by 148 ms. The app's figures, half
within 34 ms and nine in ten within 92 ms, come from its own data after its own corrections, so they can't be compared
directly. Nobody has tested Nano on Phonon's voice.

Gradium's Graphon still has no released weights, so ADR 0003's condition for switching isn't met.

## Suggested tests

1. Bump `ptts` to 0.10.2 and compare number-heavy lines. The app already uses its English reading rules (`lang="en"`).
2. Play the same two or three scripts, blind, in Preston and tiny-voca's male voices at 150 words a minute.
3. Time existing narration with Nano, using the check that produced the 34 ms and 92 ms figures.
4. Dictate maths and science answers into Whisper and Nano on each system, Windows especially.

## Not known

- How any challenger sounds beside Preston, or holds up over 1 to 10 minutes.
- How any of these models handles spoken maths: no benchmark was found.
- What was missed on X and Reddit. Neither could be read directly, only through search results and newsletters.

The two leaderboards' scores change often. The speech-to-text scores, licences, download gates, release notes, laptop
speeds and bug reports were checked at their sources; the narrator scores were read separately by two research agents
that agreed. The silence figure for Turbo and the 148 ms for Whisper's word times rest on one reading.
