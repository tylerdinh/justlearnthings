"""ZONOS3-Mini on Windows and Linux: the app's voice engine (scripts/voice-engine) on the GPU or the processor, and
faster-whisper to read takes back. Gives tts_zonos the same synth and hear as its own MLX engine on a Mac:

    from video_utils.zonos_engine import load
    synth, hear, close = load(model_dir, embedding, whisper_model, conditions,
                              {"program": ..., "device": "Vulkan0" or "cpu", "failed": file or None})

A GPU can run out of memory, drop out, or crash its driver. Then the take is made again on the processor, which
speaks the rest, and the reason goes into `failed`, where the app reads it before it uses that GPU again. A GPU can
also answer with silence or noise: synth.doubt, which tts_zonos calls when no take of a sentence sounds like its
text, asks the processor for the same sentence and leaves the GPU if that one is right.

Self-check, no model needed:  python -I zonos_engine.py --self-test
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import wave
from collections import deque
from concurrent.futures import Future
from concurrent.futures import TimeoutError as Late
from pathlib import Path

import numpy as np

if not __package__:  # run as a file (the self-test): import video_utils from the folder above
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

SR = 44100
START_S, TAKE_S = 300, 120  # a GPU slower than this has hung; the processor may take as long as it needs
SILENT = 1e-3               # a take whose peak is under this says nothing
BAD_TAKES = 2               # in a row: a single one can be the model's own doing (it may end a take at once)
WINDOW_S, GAP_S = 28.0, 0.8  # what Whisper reads at once, and the silence between the takes in it


class EngineError(RuntimeError):
    pass


def _command(program: str, model_dir: str, device: str) -> list[str]:
    return [program, "speak", model_dir, device]


class _Process:
    """One `voice-engine speak`: the model loaded once, any number of takes asked for from any thread."""

    def __init__(self, program: str, model_dir: str, device: str, voice: dict):
        self.device = device
        self._said = deque(maxlen=20)  # the end of its stderr, for the error message
        self._waiting: dict[int, Future] = {}
        self._lock = threading.Lock()
        self._next = 0
        self._ready: Future = Future()
        self._child = subprocess.Popen(_command(program, str(model_dir), device), cwd=str(Path(program).parent), stdin=subprocess.PIPE,
                                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        self._errors = threading.Thread(target=lambda: self._said.extend(self._child.stderr), daemon=True)
        self._errors.start()
        threading.Thread(target=self._read, daemon=True).start()
        self._write(voice)

    def _write(self, message: dict) -> None:
        with self._lock:
            try:
                self._child.stdin.write(json.dumps(message).encode() + b"\n")
                self._child.stdin.flush()
            except OSError:
                pass  # it is gone: _read says why

    def _read(self) -> None:
        stream = self._child.stdout
        try:
            while line := stream.readline():
                reply = json.loads(line)
                if "ready" in reply:
                    self._ready.set_result(None)
                    continue
                pcm = np.frombuffer(stream.read(4 * reply.get("samples", 0)), "<f4")
                with self._lock:
                    waiting = self._waiting.pop(reply.get("id"), None)
                if waiting:
                    waiting.set_result(pcm if len(pcm) == reply.get("samples", 0) else None)
        except ValueError:
            pass  # cut off in the middle of a reply
        code = self._child.wait()
        self._errors.join(5)
        last = next((s for s in reversed([b.decode(errors="replace").strip() for b in self._said]) if s), "")
        gone = EngineError(f"the voice engine stopped ({code}){f': {last}' if last else ''}")
        with self._lock:
            waiting, self._waiting = [self._ready, *self._waiting.values()], None
        for f in waiting:
            if not f.done():
                f.set_exception(gone)

    def _result(self, f: Future, limit: float):
        try:
            return f.result(None if self.device == "cpu" else limit)
        except Late:
            raise EngineError("the voice engine stopped answering") from None

    def say(self, text: str, seed: int) -> np.ndarray:
        self._result(self._ready, START_S)
        f: Future = Future()
        with self._lock:
            if self._waiting is None:
                raise EngineError("the voice engine stopped")
            self._next += 1
            number = self._next
            self._waiting[number] = f
        self._write({"id": number, "text": text, "seed": seed})
        pcm = self._result(f, TAKE_S)
        return np.zeros(0, dtype=np.float32) if pcm is None else pcm

    def stop(self) -> None:
        self._child.kill()


class _Voice:
    """synth(text, seed) -> a take, from the GPU while it works and from the processor after."""

    def __init__(self, program: str, model_dir, embedding: list, conditions: dict | None, device: str, failed):
        voice = {"embedding": list(embedding), "conditions": dict(conditions or {})}
        self._start = lambda d: _Process(program, model_dir, d, voice)
        self._failed, self._lock = failed, threading.Lock()
        self._bad, self._cleared = 0, False
        self._process = self._start(device)

    def __call__(self, text: str, seed: int) -> np.ndarray:
        process = self._process
        if process.device == "cpu":
            return process.say(text, seed)
        try:
            pcm = process.say(text, seed)
            if not np.isfinite(pcm).all():
                raise EngineError("it made sound that isn't a number")
            self._bad = 0 if len(pcm) and float(np.abs(pcm).max()) >= SILENT else self._bad + 1
            if self._bad < BAD_TAKES:
                return pcm
            raise EngineError("it made no sound")
        except EngineError as e:
            self._leave_gpu(process, str(e))
            return self._process.say(text, seed)

    def _leave_gpu(self, process: _Process, why: str, instead: _Process | None = None) -> None:
        with self._lock:
            if self._process is not process:
                return  # another thread already has
            print(f"  The graphics card failed ({why}); the processor carries on.", flush=True)
            self._process = instead or self._start("cpu")
        process.stop()
        if self._failed:
            Path(self._failed).write_text(json.dumps({"device": process.device, "why": why}), encoding="utf-8")

    def doubt(self, text: str, seed: int, listen) -> None:
        """No take of `text` sounded like it. `listen(pcm)` says how closely a take matches (0-1)."""
        gpu = self._process
        if gpu.device == "cpu" or self._cleared:
            return
        cpu = self._start("cpu")
        if listen(cpu.say(text, seed)) >= 0.8:
            self._leave_gpu(gpu, "it made noise", cpu)
        else:
            self._cleared = True  # the sentence is the hard part
            cpu.stop()

    def close(self) -> None:
        self._process.stop()


def pcm16(pcm: np.ndarray) -> bytes:
    return (np.clip(pcm, -1.0, 1.0) * 32767).astype("<i2").tobytes()


class _Ears:
    """hear(wav) -> [{"word", "start", "end"}]. Whisper reads 30 s at a time whatever a take's length, which takes
    longer on a processor than the GPU takes to speak, so the takes that are already made are read together."""

    def __init__(self, transcribe):
        self._transcribe = transcribe  # (wav path) -> the same list, for the whole file
        self._made: dict[bytes, float] = {}  # takes nobody has listened to yet -> seconds, in the order they were made
        self._heard: dict[bytes, list[dict]] = {}
        self._lock = threading.Lock()

    def made(self, pcm: np.ndarray) -> np.ndarray:
        with self._lock:
            self._made[pcm16(pcm)] = len(pcm) / SR
        return pcm

    def __call__(self, wav_path) -> list[dict]:
        with wave.open(str(wav_path), "rb") as f:
            take = f.readframes(f.getnframes())
        if take in self._heard:
            return self._heard.pop(take)
        if len(take) / 2 / SR < 0.1:
            return []
        with self._lock:
            self._made.pop(take, None)
            group, seconds = [take], len(take) / 2 / SR
            for other, length in list(self._made.items()):
                if seconds + GAP_S + length > WINDOW_S:
                    break
                group.append(other)
                seconds += GAP_S + length
                del self._made[other]
        if len(group) == 1:
            return self._transcribe(str(wav_path))
        together = Path(wav_path).with_suffix(".group.wav")
        gap = b"\x00\x00" * int(GAP_S * SR)
        with wave.open(str(together), "wb") as f:
            f.setnchannels(1)
            f.setsampwidth(2)
            f.setframerate(SR)
            f.writeframes(gap.join(group))
        words = self._transcribe(str(together))
        together.unlink()
        at = 0.0
        for part in group:
            length = len(part) / 2 / SR
            self._heard[part] = [{"word": w["word"], "start": max(0.0, w["start"] - at), "end": min(length, max(0.0, w["end"] - at))}
                                 for w in words if at - GAP_S / 2 <= (w["start"] + w["end"]) / 2 < at + length + GAP_S / 2]
            at += length + GAP_S
        mine = self._heard.pop(take)
        # Whisper can skip a sentence among others, so one that came out empty is read again on its own.
        for part in [p for p in group[1:] if not self._heard[p]]:
            del self._heard[part]
        return mine or self._transcribe(str(wav_path))


def _whisper(model_dir):
    from faster_whisper import WhisperModel

    threads = min(8, max(4, (os.cpu_count() or 8) // 2))
    model = WhisperModel(str(model_dir), device="cpu", compute_type="int8", cpu_threads=threads, local_files_only=True)

    def transcribe(path: str) -> list[dict]:
        segments, _ = model.transcribe(path, language="en", word_timestamps=True, beam_size=1, best_of=1, condition_on_previous_text=False)
        return [{"word": w.word.strip(), "start": float(w.start), "end": float(w.end)} for s in segments for w in s.words or []]

    return transcribe


def load(model_dir, embedding, whisper_model, conditions: dict | None, engine: dict):
    """tts_zonos._load's (synth, hear, close), plus synth.doubt and synth.at_once."""
    print(f"  Loading ZONOS3-Mini on {engine['device']}...")
    voice = _Voice(engine["program"], model_dir, embedding, conditions, engine["device"], engine.get("failed"))
    try:
        ears = _Ears(_whisper(whisper_model))
    except BaseException:
        voice.close()
        raise

    def synth(text: str, seed: int) -> np.ndarray:
        return ears.made(voice(text, seed))

    synth.doubt = voice.doubt
    synth.at_once = 1 if engine["device"] == "cpu" else 2  # 1.5 times faster on a GPU (M4), hardly on a processor
    return synth, ears, voice.close


# A stand-in engine for the self-test: speaks a tone as long as its seed says, and fails on the GPU the way argv says.
_FAKE = '''
import json, struct, sys, time
mode, device = sys.argv[1:]
read, out = sys.stdin.buffer.readline, sys.stdout.buffer
assert len(json.loads(read())["embedding"]) == 192
if device != "cpu" and mode == "start":
    sys.exit("the driver crashed")
print(json.dumps({"ready": True}), flush=True)
n = 0
while line := read():
    ask, n = json.loads(line), n + 1
    samples = [0.5] * (1000 + ask["seed"])
    if device != "cpu" and n > 1:
        if mode == "crash": sys.exit("device lost")
        if mode == "cut": out.write(b\'{"id": 2, "samples": 5000}\\n123\'); out.flush(); sys.exit(1)
        if mode == "hang": time.sleep(60)
        if mode == "silence": samples = [0.0] * len(samples)
        if mode == "nan": samples[5] = float("nan")
        if mode == "error": out.write(json.dumps({"id": ask["id"], "error": "out of memory"}).encode() + b"\\n"); out.flush(); continue
    out.write(json.dumps({"id": ask["id"], "samples": len(samples)}).encode() + b"\\n" + struct.pack(f"<{len(samples)}f", *samples))
    out.flush()
'''


def _self_test() -> None:
    import tempfile

    global _command, TAKE_S
    TAKE_S = 3
    real = _command
    with tempfile.TemporaryDirectory() as d:
        fake, failed = Path(d) / "fake.py", Path(d) / "failed.json"
        fake.write_text(_FAKE, encoding="utf-8")

        def voice(mode: str, device: str = "Vulkan0") -> _Voice:
            global _command
            _command = lambda program, model_dir, dev: [sys.executable, "-I", str(fake), mode, dev]
            failed.unlink(missing_ok=True)
            return _Voice(sys.executable, "models", [0.0] * 192, {}, device, failed)

        # A GPU that works is used to the end; takes asked for together each come back to their own caller.
        from concurrent.futures import ThreadPoolExecutor
        v = voice("fine")
        with ThreadPoolExecutor(4) as pool:
            assert [len(p) for p in pool.map(lambda n: v("text", n), range(40))] == [1000 + n for n in range(40)]
        assert v._process.device == "Vulkan0" and not failed.exists()
        v.close()
        # Every way to fail ends with the same takes from the processor, and the reason noted.
        for mode, why in {"start": "driver crashed", "crash": "device lost", "cut": "stopped", "hang": "answering", "silence": "no sound", "nan": "number", "error": "no sound"}.items():
            v = voice(mode)
            takes = [v("text", n) for n in range(5)]
            assert v._process.device == "cpu" and why in json.loads(failed.read_text())["why"], (mode, failed.read_text())
            # The first silent or missing take goes back as it is: tts_zonos tries the next seed.
            assert all(len(t) == 1000 + n and t.max() == 0.5 for n, t in enumerate(takes) if not (n == 1 and mode in ("silence", "error"))), mode
            v.close()
        # The processor itself failing is an error.
        _command = lambda *_: [sys.executable, "-c", "import sys; sys.exit('no model')"]
        try:
            _Voice(sys.executable, "models", [0.0] * 192, {}, "cpu", failed)("text", 1)
            raise AssertionError("no error")
        except EngineError as e:
            assert "no model" in str(e), e
        # Noise: the processor's take sounds right, so it takes over. If that one is no better, the GPU stays and isn't doubted again.
        v = voice("fine")
        v.doubt("text", 1, lambda pcm: 0.95)
        assert v._process.device == "cpu" and "noise" in failed.read_text()
        v.close()
        v, listened = voice("fine"), []
        for _ in range(2):
            v.doubt("text", 1, lambda pcm: listened.append(pcm) or 0.2)
        assert v._process.device == "Vulkan0" and len(listened) == 1 and not failed.exists()
        v.close()
        _command = real

        # Takes that are ready are read together, and each gets its own words at its own times.
        read = []

        def transcribe(path: str) -> list[dict]:
            with wave.open(path, "rb") as f:
                read.append(round(f.getnframes() / SR, 1))
            return [{"word": str(i), "start": i * 2.8 + 0.5, "end": i * 2.8 + 1.0} for i in range(3) if i * 2.8 < read[-1]]

        from video_utils.tts_zonos import _write_wav
        ears, takes = _Ears(transcribe), [np.full(2 * SR, 0.1 * n, dtype=np.float32) for n in (1, 2, 3)]
        for t in takes:
            ears.made(t)
        for i, t in enumerate(takes):
            _write_wav(t, Path(d) / "t.wav")
            heard = ears(Path(d) / "t.wav")
            assert [w["word"] for w in heard] == [str(i)] and abs(heard[0]["start"] - 0.5) < 1e-6, heard
        assert read == [7.6], read
        ears = _Ears(transcribe)
        for n in range(10):  # 20 s, then no room for the next 10 s take
            ears.made(np.full(10 * SR, 0.05 * n, dtype=np.float32))
        _write_wav(np.full(10 * SR, 0.0, dtype=np.float32), Path(d) / "t.wav")
        ears(Path(d) / "t.wav")
        assert read[-1] == 20.8, read
    print("zonos_engine self-test: ok")


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        _self_test()
    else:
        print("usage: python -I zonos_engine.py --self-test", file=sys.stderr)
        sys.exit(2)
