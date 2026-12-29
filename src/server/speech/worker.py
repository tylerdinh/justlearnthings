"""On-device dictation worker (Just Learn Things): Cohere Transcribe 2 Nano in transcribe.cpp.

Started by src/server/speech.ts with the runtime's speech env, as
    python -I worker.py <model file>
Reads one JSON request per line on stdin: {"id": str, "path": str, "language": str | null}
(path is a 16 kHz mono 16-bit WAV; null detects the language). Writes one JSON reply per line on stdout:
{"id": str, "text": str} or {"id": str, "error": str}. The first line written is
{"ready": true}, after the model has loaded.
"""
import json
import os
import sys
import wave
from pathlib import Path

import numpy as np
import onnxruntime
import transcribe_cpp

# On Windows, pipes default to a legacy code page; a path can hold any letter.
for stream in (sys.stdin, sys.stdout, sys.stderr):
    stream.reconfigure(encoding="utf-8")

# The library writes every step to stderr, where speech.ts looks for the reason a worker stopped. 3 is its error level.
transcribe_cpp.set_log_callback(lambda level, message: level == 3 and print(message.strip(), file=sys.stderr, flush=True))
# The Mac's GPU; elsewhere the processor even beside a graphics card, so every computer behaves the same. More than 4
# threads gain little, and can be slower on processors with two kinds of core.
model = transcribe_cpp.Model(sys.argv[1], backend="auto" if sys.platform == "darwin" else "cpu")
session = model.session(n_threads=min(os.cpu_count() or 4, 4))

# Silero's speech detector, v6 (MIT), in the export faster-whisper ships: 32 ms frames, each with the 4 ms before it.
FRAME, BEFORE = 512, 64
SPEECH = 0.3  # a frame at least this likely to be speech counts
options = onnxruntime.SessionOptions()
options.intra_op_num_threads = 1
detector = onnxruntime.InferenceSession(str(Path(__file__).with_name("silero_vad_v6.onnx")), options, providers=["CPUExecutionProvider"])


def has_speech(audio):
    frames = np.pad(audio, (0, -len(audio) % FRAME)).reshape(-1, FRAME)
    before = np.zeros((len(frames), BEFORE), dtype=np.float32)
    before[1:] = frames[:-1, -BEFORE:]
    start = np.zeros((1, 1, 128), dtype=np.float32)
    speech = detector.run(None, {"input": np.concatenate([before, frames], axis=1), "h": start, "c": start})[0]
    return bool((speech >= SPEECH).any())


def transcribe(audio, language):
    # Given a language, Nano hears whole sentences in silence.
    if not has_speech(audio):
        return ""
    # "clean" leaves out fillers (um, uh) and stuttered words, and keeps repeated phrases.
    return session.run(audio, language=language, timestamps="none", transcript_style="clean").text.strip()


# Nano's first run sets up its buffers, so the first real request is fast.
session.run(np.zeros(16000, dtype=np.float32), language="en", timestamps="none")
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
