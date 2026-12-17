"""On-device dictation worker for Linux and Windows x64: Whisper on the CPU via faster-whisper (CTranslate2).

Started like the Mac's worker.py, with the same protocol:
    python -I worker_x64.py <model folder>
"""
import json
import os
import sys
import wave

import numpy as np
from faster_whisper import WhisperModel
from faster_whisper.vad import VadOptions, get_speech_timestamps

# On Windows, pipes default to a legacy code page; a path can hold any letter.
for stream in (sys.stdin, sys.stdout, sys.stderr):
    stream.reconfigure(encoding="utf-8")

MODEL = sys.argv[1]
# faster-whisper downloads a missing tokenizer.
if not os.path.isfile(os.path.join(MODEL, "tokenizer.json")):
    sys.exit("the dictation model has no tokenizer.json")

# About one thread per physical core; more than 8 gains little and slows the rest of the computer.
CPUS = os.cpu_count() or 4
model = WhisperModel(MODEL, device="cpu", compute_type="int8", cpu_threads=max(min(CPUS, 4), min(CPUS // 2, 8)), local_files_only=True)


def transcribe(audio, language):
    # Whisper hears "Thank you." in silence and noise, and takes seconds to; this model (in the wheel) takes none.
    if not get_speech_timestamps(audio, VadOptions(threshold=0.3)):
        return ""
    segments, _ = model.transcribe(
        audio,
        # `multilingual` detects the language from the same encoding; a language of None would encode twice.
        language=language or "en",
        multilingual=language is None,
        beam_size=1,
        best_of=1,
        condition_on_previous_text=False,
    )
    # Drop segments Whisper itself thinks are not speech (silence hallucinations).
    texts = [s.text.strip() for s in segments if s.no_speech_prob < 0.6]
    return " ".join(t for t in texts if t)


# Loads the speech detector too, so the first real request is fast.
transcribe(np.zeros(16000, dtype=np.float32), "en")
print(json.dumps({"ready": True}), flush=True)

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    req = json.loads(line)
    try:
        with wave.open(req["path"], "rb") as w:
            frames = w.readframes(w.getnframes())
        audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
        print(json.dumps({"id": req["id"], "text": transcribe(audio, req.get("language"))}), flush=True)
    except Exception as error:  # report, keep serving
        print(json.dumps({"id": req["id"], "error": str(error)}), flush=True)
