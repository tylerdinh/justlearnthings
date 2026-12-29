"""Narration by the narrator: Phonon 31m speaking as Preston, timed by Nano.

    from video_utils.tts_phonon import generate_and_save
    timing = generate_and_save(SCENES, AUDIO_DIR, short=False, model_dir=..., voice_file=..., speech_model=...,
                               respell={"Cauchy": "koh SHEE"})

Runs in the Speech Python (ptts, and transcribe.cpp for Cohere Transcribe 2 Nano) and writes durations.json.
Sentences are spoken a run at a time: consecutive sentences up to a {PAUSE} or RUN_CHARS, so a sentence's tone follows
from the one before. Inside a run the pause between sentences is Phonon's own; runs are GAP_MS apart. Phonon gives no
word times, so Nano reads each run back. It takes no script, so it writes a respelled name as it knows it ("Cauchy") or
as it sounds ("koh shee"); its words are matched to both, and time the script's words (_align). A word whose time spans
a pause is moved onto the sound after it (_off_pauses). Measured on 43 words after a pause: half start within 20 ms of
their sound, the worst within 70 ms. Each run is set to one loudness.

The pace comes from Phonon's own rate (duration_delta, from RATE: Preston's measured words a minute), so the
narration lands near 150 words a minute; video_utils.pace stretches only what still misses by over 8 %.

Self-check, no model needed:  python -I tts_phonon.py --self-test
"""
from __future__ import annotations

import difflib
import json
import re
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

if not __package__:  # run as a file (the self-test): import video_utils from the folder above
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from video_utils.loudness import normalize

VOICE = "Preston"
SR = 24000           # Phonon's rate (checked when it loads)
HEAR_SR = 16000      # Nano's
GAP_MS = 350         # silence between runs of sentences (inside a run, Phonon's own pauses)
SCENE_GAP_MS = 500   # silence between segments
SHORT_GAP_MS, SHORT_SCENE_GAP_MS = 250, 400
LEAD_MS = 60         # silence kept before a sentence's first word
TAIL_MS = 150        # silence kept after its last word (the word's decay)
RUN_CHARS = 320      # most characters spoken at once
PAUSE_CUE = "PAUSE"  # reserved cue: a thinking pause after the sentence it follows
PAUSE_MS = 3000      # its silence, on top of the normal gap
MATCH = 0.8          # a run Nano hears less like its script than this is reported
QUIET_DB = -40.0     # below the run's loudest 10 ms by this much is quiet
PAUSE_S = 0.15       # quiet this long inside a word's time is a pause, which no word holds
# Preston's words a minute of speech (a run from its first sound to its last) at each duration_delta. The rate
# levels off past 0.3; video_utils.pace stretches anything slower than the last row.
RATE = ((0.0, 202.9), (0.1, 190.4), (0.2, 179.0), (0.3, 170.9), (0.5, 166.1), (1.0, 162.6))


# ─── The script's text ─────────────────────────────────────────────────────

def _split_sentences(text: str) -> list[str]:
    """Clean text (no cue markers) as sentences, a short one joined to the next."""
    raw = re.split(r"(?<=[.!?])\s+", text.strip())
    merged, buf = [], ""
    for s in raw:
        buf = (buf + " " + s).strip() if buf else s
        if len(buf) >= 25 or s == raw[-1]:
            merged.append(buf)
            buf = ""
    if buf:
        merged.append(buf)
    return merged


def _extract_cues(text: str) -> tuple[str, list[dict]]:
    """The text without its {CUE_NAME} markers, and each marker's name and position in that text."""
    cues, clean, i = [], "", 0
    while i < len(text):
        if text[i] == "{":
            end = text.index("}", i)
            cues.append({"name": text[i + 1:end], "char_pos": len(clean)})
            i = end + 1
            while i < len(text) and text[i] == " ":
                i += 1
        else:
            clean += text[i]
            i += 1
    return clean.strip(), cues


def _split_at_pauses(clean_text: str, cues: list[dict]) -> tuple[list[str], list[int | None], int | None]:
    """Sentences of clean_text with every {PAUSE} at a sentence end (joining short sentences never swallows one).

    Returns:
        The sentences, the position of the pause after each sentence or None, and the position of a pause before the
        first sentence or None.
    """
    n = len(clean_text)
    cuts = sorted({min(c["char_pos"], n) for c in cues if c["name"] == PAUSE_CUE})
    if not cuts:
        sentences = _split_sentences(clean_text)
        return sentences, [None] * len(sentences), None
    sentences, pause_after, lead, lo = [], [], None, 0
    for cut in cuts:
        chunk = clean_text[lo:cut].strip()
        if chunk:
            part = _split_sentences(chunk)
            sentences += part
            pause_after += [None] * len(part)
        if sentences:
            pause_after[-1] = cut
        else:
            lead = cut
        lo = cut
    rest = clean_text[lo:].strip()
    if rest:
        part = _split_sentences(rest)
        sentences += part
        pause_after += [None] * len(part)
    return sentences, pause_after, lead


def _runs(sentences: list[str], pause_after: list[int | None]) -> list[list[int]]:
    """Indices of the sentences spoken together: consecutive ones up to a {PAUSE} or RUN_CHARS."""
    runs, cur, size = [], [], 0
    for i, s in enumerate(sentences):
        if cur and size + len(s) > RUN_CHARS:
            runs.append(cur)
            cur, size = [], 0
        cur.append(i)
        size += len(s) + 1
        if pause_after[i] is not None:
            runs.append(cur)
            cur, size = [], 0
    if cur:
        runs.append(cur)
    return runs


def planned_silence(narration: str, gap_ms: int) -> float:
    """Seconds of silence a segment gets on top of its speech: the gaps between runs and its {PAUSE} silences."""
    clean, cues = _extract_cues(narration)
    sentences, pause_after, lead = _split_at_pauses(clean, cues)
    pauses = sum(p is not None for p in pause_after) + (lead is not None)
    return (max(0, len(_runs(sentences, pause_after)) - 1) * gap_ms + pauses * PAUSE_MS) / 1000.0


def _script_words(sentence: str) -> list[str]:
    """The sentence's words as captions show them: split on spaces, outer punctuation stripped."""
    words = (t.strip(".,;:!?\"'()[]“”‘’…—–-") for t in sentence.split())
    return [w for w in words if re.search(r"\w", w)]


def _respell(text: str, respell: dict) -> str:
    """`text` with each respelled word swapped for its respelling, in lowercase so a stressed syllable in capitals
    ("koh SHEE") isn't read as letters."""
    for w in sorted(respell, key=len, reverse=True):
        text = re.sub(r"(?<!\w)" + re.escape(w) + r"(?!\w)", lambda m, w=w: respell[w].lower(), text)
    return text


# ─── Timing words from what Nano heard ────────────────────────────────────

_ONES = ("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen "
         "sixteen seventeen eighteen nineteen").split()
_TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()
_SCALES = ((10**9, "billion"), (10**6, "million"), (1000, "thousand"), (100, "hundred"))


def _number_words(n: int) -> list[str]:
    if n < 20:
        return [_ONES[n]]
    if n < 100:
        return [_TENS[n // 10]] + ([_ONES[n % 10]] if n % 10 else [])
    for size, name in _SCALES:
        if n >= size:
            q, r = divmod(n, size)
            return _number_words(q) + [name] + (_number_words(r) if r else [])
    return []


def _normalize(text: str) -> list[str]:
    """Lowercase words without punctuation; digits as number words ("21" and "twenty-one" match)."""
    out = []
    for t in re.findall(r"[^\W\d_]+|\d+", re.sub(r"(?<=\d),(?=\d{3})", "", text.lower())):
        if not t.isdigit():
            out.append(t)
        elif len(t) <= 12:
            out += _number_words(int(t))
        else:
            out += [_ONES[int(c)] for c in t]
    return out


def _align(words: list[str], heard: list[dict], duration: float, said: list[str] | None = None) -> tuple[float, list[dict]]:
    """How closely `heard` matches the script's `words` (0 to 1), and each script word timed from what was heard.

    Args:
        words: The script's words, as captions show them.
        heard: Nano's words, each {"word", "start", "end"}.
        duration: Seconds of the audio Nano heard.
        said: Each word as it was spoken (its respelling), compared in its place when that matches more of what was heard.

    Returns:
        The match ratio and [{"text", "start", "end"}] for every script word. Words Nano missed share the time
        between their timed neighbours.
    """
    if said and said != words:
        ratio, timed = max(_align(words, heard, duration), _align(said, heard, duration), key=lambda r: r[0])
        return ratio, [{**t, "text": w} for t, w in zip(timed, words)]
    a, a_word, b, b_word = [], [], [], []
    for i, w in enumerate(words):
        for t in _normalize(w):
            a.append(t)
            a_word.append(i)
    for j, h in enumerate(heard):
        for t in _normalize(h["word"]):
            b.append(t)
            b_word.append(j)
    matcher = difflib.SequenceMatcher(None, a, b, autojunk=False)
    spans: list[tuple[float, float] | None] = [None] * len(words)

    def link(ai: int, bj: int) -> None:
        h, i = heard[b_word[bj]], a_word[ai]
        s, e = spans[i] or (h["start"], h["end"])
        spans[i] = (min(s, h["start"]), max(e, h["end"]))

    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                link(i1 + k, j1 + k)
        elif tag == "replace":
            for k in range(i1, i2):
                link(k, j1 + (k - i1) * (j2 - j1) // (i2 - i1))

    i = 0
    while i < len(spans):
        if spans[i] is not None:
            i += 1
            continue
        j = i
        while j < len(spans) and spans[j] is None:
            j += 1
        lo = spans[i - 1][1] if i else 0.0
        hi = max(lo, spans[j][0] if j < len(spans) else duration)
        step = (hi - lo) / (j - i)
        for k in range(i, j):
            spans[k] = (lo + step * (k - i), lo + step * (k - i + 1))
        i = j
    timed = [{"text": w, "start": float(s), "end": float(e)} for w, (s, e) in zip(words, spans)]
    return matcher.ratio(), timed


def _quiet_runs(pcm: np.ndarray) -> list[tuple[float, float]]:
    """(start, end) seconds of each stretch of quiet at least PAUSE_S long."""
    n = int(SR * 0.01)
    frames = pcm[: len(pcm) // n * n].reshape(-1, n)
    if not len(frames):
        return []
    level = 20 * np.log10(np.sqrt((frames ** 2).mean(1)) + 1e-9)
    quiet = level < level.max() + QUIET_DB
    runs, i = [], 0
    while i < len(quiet):
        if not quiet[i]:
            i += 1
            continue
        j = i
        while j < len(quiet) and quiet[j]:
            j += 1
        if (j - i) / 100 >= PAUSE_S:
            runs.append((i / 100, j / 100))
        i = j
    return runs


def _off_pauses(timed: list[dict], pcm: np.ndarray) -> list[dict]:
    """The words with none holding a pause. A word heard as stretched back across the pause before it would show its
    caption early, so a word whose time spans a pause starts where the pause ends, and the word before ends where it starts."""
    timed = [dict(w) for w in timed]
    for qs, qe in _quiet_runs(pcm):
        for k, w in enumerate(timed):
            if w["start"] < qs + 0.05 and w["end"] > qe:
                w["start"] = qe
                if k and timed[k - 1]["end"] < qs + 0.05:
                    timed[k - 1]["end"] = max(timed[k - 1]["start"], qs)
                break
    return timed


def _word_char_starts(sentence: str, words: list[dict]) -> list[int | None]:
    """Where each timed word is in the sentence's text (None if it isn't found)."""
    starts, cursor = [], 0
    for w in words:
        pos = sentence.find(w["text"], cursor)
        if pos == -1:
            starts.append(None)
        else:
            starts.append(pos)
            cursor = pos + len(w["text"])
    return starts


def _cue_time(offset: int, sentence: dict) -> float:
    """Time (within the segment) of the first word at or after `offset` characters into the sentence."""
    for w, pos in zip(sentence["words"], _word_char_starts(sentence["text"], sentence["words"])):
        if pos is not None and pos >= offset:
            return round(sentence["start"] + w["start"], 3)
    ratio = min(offset / max(len(sentence["text"]), 1), 0.95)
    return round(sentence["start"] + ratio * sentence["duration"], 3)


# ─── Audio ────────────────────────────────────────────────────────────────

def _write_wav(pcm: np.ndarray, path) -> None:
    with wave.open(str(path), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes((np.clip(pcm, -1.0, 1.0) * 32767).astype("<i2").tobytes())


def _write_mp3(pcm: np.ndarray, path) -> None:
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "pipe:0", str(path)],
                   input=pcm.astype("<f4").tobytes(), check=True, capture_output=True)


def _silence(ms: float) -> np.ndarray:
    return np.zeros(int(round(SR * ms / 1000)), dtype=np.float32)


def duration_delta(scenes: dict, gap_ms: int, segment_gap_ms: int) -> float:
    """Phonon's duration_delta that lands the narration near 150 words a minute with the planned silences, read off
    RATE (straight lines between its rows)."""
    from video_utils.pace import WPM, spoken_words
    segs = [t for sc in scenes.values() for t in sc["segments"].values()]
    words = sum(spoken_words(_extract_cues(t)[0]) for t in segs)
    silence = sum(planned_silence(t, gap_ms) for t in segs)
    silence += sum(max(0, len(sc["segments"]) - 1) for sc in scenes.values()) * segment_gap_ms / 1000.0
    speech = words * 60.0 / WPM - silence
    if words <= 0 or speech <= 0:
        return RATE[0][0]
    wpm = words / speech * 60.0
    if wpm >= RATE[0][1]:
        return RATE[0][0]
    for (d0, w0), (d1, w1) in zip(RATE, RATE[1:]):
        if w1 <= wpm <= w0:
            return round(d0 + (d1 - d0) * (w0 - wpm) / (w0 - w1), 2)
    return RATE[-1][0]


# ─── Speaking ─────────────────────────────────────────────────────────────

def _load(model_dir, voice_file, speech_model, delta: float):
    """Phonon speaking as the narrator, and Nano to time its words, loaded once per narration.

    Returns:
        synth(text) -> float pcm at SR, and hear(pcm at SR) -> [{"word", "start", "end"}].
    """
    import os

    import ptts
    import transcribe_cpp
    from scipy.signal import resample_poly

    print("  Loading Phonon...")
    tts = ptts.TTS(str(model_dir), lang="en", conditions={"duration_delta": delta})
    assert tts.sample_rate == SR, tts.sample_rate
    tts.add_voice(VOICE, str(voice_file))

    def synth(text: str) -> np.ndarray:
        return np.asarray(tts.synth(text, voice=VOICE), dtype=np.float32).reshape(-1)

    # Like dictation's worker: the Mac's GPU, elsewhere the processor on 4 threads.
    transcribe_cpp.set_log_callback(lambda level, message: level == 3 and print(message.strip(), file=sys.stderr, flush=True))
    model = transcribe_cpp.Model(str(speech_model), backend="auto" if sys.platform == "darwin" else "cpu")
    session = model.session(n_threads=min(os.cpu_count() or 4, 4))

    def hear(pcm: np.ndarray) -> list[dict]:
        audio = resample_poly(pcm, HEAR_SR, SR).astype(np.float32)
        words = session.run(audio, language="en", timestamps="word", transcript_style="verbatim").words
        return [{"word": w.text.strip(), "start": w.t0_ms / 1000, "end": w.t1_ms / 1000} for w in words]

    return synth, hear


def _speak_run(texts: list[str], synth, hear, respell: dict) -> list[tuple[np.ndarray, list[dict], float]]:
    """Speak sentences at once and cut the take at their words.

    Returns:
        Per sentence: its audio, its words timed from its own start, and where it starts in the run. Each cut keeps up
        to LEAD_MS before the first word and TAIL_MS after the last, never past the middle of the pause beside it.
    """
    run_text = " ".join(texts)
    said_text = _respell(run_text, respell)
    pcm = normalize(synth(said_text), SR)
    heard = hear(pcm)
    per = [_script_words(t) for t in texts]
    words = [w for ws in per for w in ws]
    ratio, timed = _align(words, heard, len(pcm) / SR, [_respell(w, respell) for w in words])
    if ratio < MATCH:
        print(f"    Nano heard this run unlike its script (match {ratio:.2f}): {run_text[:65]}")
    timed = _off_pauses(timed, pcm)
    spans, k = [], 0
    for ws in per:
        spans.append(timed[k:k + len(ws)])
        k += len(ws)
    end = len(pcm) / SR
    cuts = []
    for j, inside in enumerate(spans):
        first, last = inside[0]["start"], inside[-1]["end"]
        a = max(0.0, first - LEAD_MS / 1000.0)
        if j:
            a = max(a, (spans[j - 1][-1]["end"] + first) / 2)
        b = min(end, last + TAIL_MS / 1000.0)
        if j + 1 < len(spans):
            b = min(b, (last + spans[j + 1][0]["start"]) / 2)
        cuts.append((a, max(a, b)))
    base = cuts[0][0]
    return [(pcm[int(round(a * SR)):int(round(b * SR))],
             [{"text": w["text"], "start": round(w["start"] - a, 3), "end": round(w["end"] - a, 3)} for w in inside],
             a - base)
            for (a, b), inside in zip(cuts, spans)]


def _segment(seg_key: str, narration: str, audio_dir: Path, gap_ms: int, synth, hear, respell: dict) -> tuple[dict, np.ndarray]:
    """One segment's audio and its entry in durations.json.

    Its sentences are spoken a run at a time (_runs) and saved one per file (<seg>_s<i>.wav, which video_utils.pace
    stretches). A {PAUSE} ends a run and adds PAUSE_MS of silence after it; its cue is where that silence starts. Every
    other cue is the time of the first word at or after it.
    """
    clean_text, cues = _extract_cues(narration)
    sentences, pause_after, lead_pause = _split_at_pauses(clean_text, cues)
    sentence_data, parts = [], []
    cumulative, char_cursor = 0.0, 0
    pause_times = {}  # pause position in clean_text -> where its silence starts

    def add(pcm: np.ndarray) -> None:
        nonlocal cumulative
        parts.append(pcm)
        cumulative += len(pcm) / SR

    if lead_pause is not None:
        pause_times[lead_pause] = 0.0
        add(_silence(PAUSE_MS))
    for r, run in enumerate(_runs(sentences, pause_after)):
        texts = [sentences[i] for i in run]
        if all(_script_words(t) for t in texts):
            pieces = _speak_run(texts, synth, hear, respell)
        else:  # a sentence with no word to cut by: each is spoken alone
            pieces = [_speak_run([t], synth, hear, respell)[0] if _script_words(t)
                      else (_silence(0), [], 0.0) for t in texts]
        if r > 0:
            add(_silence(gap_ms))
        run_start = cumulative
        for (pcm, words, at), i in zip(pieces, run):
            # The run's own pause before this sentence, kept exactly.
            add(_silence(max(0.0, (run_start + at - cumulative) * 1000)))
            _write_wav(pcm, audio_dir / f"{seg_key}_s{i}.wav")
            start = cumulative
            add(pcm)
            sent = sentences[i]
            sent_start = clean_text.find(sent, char_cursor)
            if sent_start == -1:
                sent_start = char_cursor
            sentence_data.append({"text": sent, "start": round(start, 3), "end": round(cumulative, 3),
                                  "duration": round(len(pcm) / SR, 3), "words": words, "_char_start": sent_start})
            char_cursor = sent_start + len(sent)
            print(f"    [{start:5.1f}s-{cumulative:5.1f}s] {sent[:65]}")
            if pause_after[i] is not None:
                pause_times[pause_after[i]] = round(cumulative, 3)
                add(_silence(PAUSE_MS))

    cue_times = {}
    for cue in cues:
        if cue["name"] == PAUSE_CUE:
            cue_times[PAUSE_CUE] = pause_times.get(min(cue["char_pos"], len(clean_text)), round(cumulative, 3))
            continue
        for sd in sentence_data:
            lo, hi = sd["_char_start"], sd["_char_start"] + len(sd["text"])
            if lo <= cue["char_pos"] < hi:
                cue_times[cue["name"]] = _cue_time(cue["char_pos"] - lo, sd)
                break
        else:  # between sentences, or at the very end: the start of the next sentence
            nxt = [sd for sd in sentence_data if sd["_char_start"] >= cue["char_pos"]]
            cue_times[cue["name"]] = nxt[0]["start"] if nxt else round(cumulative, 3)

    audio = np.concatenate(parts) if parts else _silence(0)
    seg_file = audio_dir / f"{seg_key}.mp3"
    _write_mp3(audio, seg_file)
    for sd in sentence_data:
        del sd["_char_start"]
    return {"duration": round(len(audio) / SR, 3), "sentences": sentence_data, "cues": cue_times, "file": str(seg_file)}, audio


def generate_and_save(scenes: dict, audio_dir, short: bool = False, *, model_dir, voice_file, speech_model,
                      respell: dict | None = None) -> dict:
    """Narrate every scene and save durations.json.

    Args:
        scenes: {scene name: {"segments": {segment key: narration with {CUE} markers}}}.
        audio_dir: Where the audio and durations.json go.
        short: Pace for a short (shorter gaps).
        model_dir: Phonon 31m's folder.
        voice_file: The narrator's voice (.safetensors).
        speech_model: Nano's file (.gguf).
        respell: {word: how to say it in plain syllables}.

    Returns:
        The timing written to durations.json.
    """
    respell = respell or {}
    audio_dir = Path(audio_dir)
    audio_dir.mkdir(parents=True, exist_ok=True)
    gap_ms, segment_gap_ms = (SHORT_GAP_MS, SHORT_SCENE_GAP_MS) if short else (GAP_MS, SCENE_GAP_MS)
    delta = duration_delta(scenes, gap_ms, segment_gap_ms)
    print(f"  duration_delta {delta} for 150 words a minute")
    synth, hear = _load(model_dir, voice_file, speech_model, delta)
    all_timing, flat_seg = {}, {}
    for scene_name, scene_data in scenes.items():
        print(f"\n=== {scene_name} ===")
        parts, seg_results = [], {}
        for i, (seg_key, narration) in enumerate(scene_data["segments"].items()):
            print(f"  {seg_key}:")
            result, audio = _segment(seg_key, narration, audio_dir, gap_ms, synth, hear, respell)
            if i > 0:
                parts.append(_silence(segment_gap_ms))
            parts.append(audio)
            seg_results[seg_key] = result
            flat_seg[seg_key] = result["duration"]
        scene_audio = np.concatenate(parts) if parts else _silence(0)
        scene_file = audio_dir / f"{scene_name}.mp3"
        _write_mp3(scene_audio, scene_file)
        all_timing[scene_name] = {"scene_duration": round(len(scene_audio) / SR, 3), "scene_file": str(scene_file), "segments": seg_results}
    all_timing["segments"] = flat_seg
    all_timing["meta"] = {"sentence_gap": gap_ms / 1000.0, "segment_gap": segment_gap_ms / 1000.0, "speed": 1.0, "voice": VOICE,
                          "duration_delta": delta}
    with open(audio_dir / "durations.json", "w", encoding="utf-8") as f:
        json.dump(all_timing, f, indent=2)
    return all_timing


# ─── Self-test ────────────────────────────────────────────────────────────

def _tone(seconds: float) -> np.ndarray:
    return (0.3 * np.sin(2 * np.pi * 220 * np.arange(int(SR * seconds)) / SR)).astype(np.float32)


def _self_test() -> None:
    import tempfile

    global _load, _write_mp3
    _write_mp3 = lambda pcm, path: Path(path).write_bytes(b"mp3")  # noqa: E731 (no ffmpeg needed)

    # "always" is heard stretched back across the pause before it; it moves onto the sound after the pause.
    take = np.concatenate([_tone(1.0), np.zeros(SR // 2, dtype=np.float32), _tone(1.0)])
    timed = [{"text": "it", "start": 0.0, "end": 0.6}, {"text": "is", "start": 0.6, "end": 0.9},
             {"text": "always", "start": 0.9, "end": 2.0}, {"text": "real", "start": 2.0, "end": 2.5}]
    moved = _off_pauses(timed, take)
    assert moved[2]["start"] == 1.5 and moved[1]["end"] == 1.0, moved  # "is" ends where its sound does
    assert moved[0] == timed[0] and moved[3] == timed[3], moved

    # Nano writes a respelled name as it knows it, or as it sounds; either way the name takes its time.
    words, said_words = ["By", "Cauchy", "here"], ["By", "koh shee", "here"]
    for name in (["Cauchy"], ["koh", "shee"]):
        heard = [{"word": w, "start": 0.5 * i, "end": 0.5 * i + 0.4} for i, w in enumerate(["By", *name, "here"])]
        ratio, spans = _align(words, heard, 3.0, said_words)
        assert ratio == 1.0 and [w["text"] for w in spans] == words, (ratio, spans)
        assert spans[1]["start"] == 0.5 and spans[2]["start"] == heard[-1]["start"], spans

    # One run of two sentences, a respelled word, and a {PAUSE}: the run is spoken respelled and whole, cut at its
    # words, and timed under the script's spelling; the pause's silence follows the run, its cue where it starts.
    said = []

    def fake_load(model_dir, voice_file, speech_model, delta):
        def synth(text):
            said.append(text)
            return np.concatenate([_tone(1.0), np.zeros(SR // 2, dtype=np.float32), _tone(1.0)])

        def hear(pcm):
            heard = [w.strip(".,?") for w in said[-1].split()]
            first = len(heard) if len(heard) < 6 else 7  # the first sentence fills the first tone
            return [{"word": w, "start": 0.1 + 0.12 * i if i < first else 1.5 + 0.2 * (i - first),
                     "end": 0.2 + 0.12 * i if i < first else 1.65 + 0.2 * (i - first)} for i, w in enumerate(heard)]

        return synth, hear

    _load = fake_load
    scenes = {"Scene1_A": {"segments": {"s1_seg1": "{START} By the theorem of Cauchy here. Why is it {MID} always real? {PAUSE} {NEXT} So it is."}}}
    with tempfile.TemporaryDirectory() as d:
        timing = generate_and_save(scenes, d, model_dir="m", voice_file="v", speech_model="s", respell={"Cauchy": "koh SHEE"})
        saved = json.loads((Path(d) / "durations.json").read_text())
        files = sorted(p.name for p in Path(d).iterdir())
    assert saved == json.loads(json.dumps(timing)), "durations.json holds what was returned"
    assert said[0] == "By the theorem of koh shee here. Why is it always real?", said
    assert "s1_seg1_s0.wav" in files and "s1_seg1_s2.wav" in files, files
    seg = saved["Scene1_A"]["segments"]["s1_seg1"]
    a, b, c = seg["sentences"]
    assert [w["text"] for w in a["words"]] == ["By", "the", "theorem", "of", "Cauchy", "here"], a
    assert [w["text"] for w in b["words"]] == ["Why", "is", "it", "always", "real"], b
    for s in seg["sentences"]:
        assert all(0.0 <= w["start"] <= w["end"] <= s["duration"] + 1e-3 for w in s["words"]), s
    assert a["end"] <= b["start"], (a, b)
    assert seg["cues"]["PAUSE"] == b["end"], seg["cues"]
    assert abs(c["start"] - (b["end"] + (PAUSE_MS + GAP_MS) / 1000)) < 2e-3, (b, c)
    assert seg["cues"]["START"] == round(a["start"] + a["words"][0]["start"], 3), seg["cues"]
    assert seg["cues"]["MID"] == round(b["start"] + b["words"][3]["start"], 3), seg["cues"]
    assert seg["cues"]["NEXT"] >= c["start"], seg["cues"]
    assert saved["segments"] == {"s1_seg1": seg["duration"]} and saved["meta"]["voice"] == VOICE

    # The rate asked of Phonon: 30 words in one run should take 12 s, so 12 s of speech, 150 words a minute of speech:
    # slower than RATE reaches, so its last row (pace.py stretches the rest). 30 words in 9.5 s of speech is between rows.
    words = " ".join(["word"] * 14) + ". " + " ".join(["word"] * 16) + "."
    assert duration_delta({"S": {"segments": {"s1_seg1": words}}}, GAP_MS, SCENE_GAP_MS) == RATE[-1][0]
    two = {"S": {"segments": {"s1_seg1": words + " {PAUSE} " + words}}}  # 60 words, two runs: 0.35 + 3 s of silence
    wpm = 60 / (60 * 60 / 150 - 3.35) * 60
    d = duration_delta(two, GAP_MS, SCENE_GAP_MS)
    (d0, w0), (d1, w1) = next(((r0, r1) for r0, r1 in zip(RATE, RATE[1:]) if r1[1] <= wpm <= r0[1]))
    assert d == round(d0 + (d1 - d0) * (w0 - wpm) / (w0 - w1), 2), (d, wpm)
    print("tts_phonon self-test: ok")


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        _self_test()
    else:
        print("usage: python -I tts_phonon.py --self-test", file=sys.stderr)
        sys.exit(2)
