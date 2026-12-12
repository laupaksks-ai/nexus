"""Voice for Creative Studio: synthesize each scene's line, then word timings.

    .venv/bin/python pipeline/voice.py synth  --project <resolved-input.json> --out <dir>
    .venv/bin/python pipeline/voice.py align  --timeline <timeline.json> --out <dir>

synth: Kokoro (local, free) renders one WAV per line -> durations.json
align: places the clips on the timeline (voice.wav, 48 kHz) and runs Whisper on
       each clip for word timestamps. When Whisper hears the same number of
       words as the script, the script's spelling is kept (brand names stay
       exact) with Whisper's timings -> words.json
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent.parent
MODELS = ROOT / "models"
SR_OUT = 48000


def resample(x: np.ndarray, sr_in: int, sr_out: int) -> np.ndarray:
    if sr_in == sr_out:
        return x
    from scipy.signal import resample_poly
    from math import gcd

    g = gcd(sr_in, sr_out)
    return resample_poly(x, sr_out // g, sr_in // g).astype(np.float32)


def synth(project: dict, out: Path) -> None:
    voice = project.get("voice", {})
    engine = voice.get("engine", "kokoro")
    out.mkdir(parents=True, exist_ok=True)
    durations = {}
    if engine == "none":
        (out / "durations.json").write_text(json.dumps({}))
        return
    if engine != "kokoro":
        sys.exit(f"voice engine {engine!r}: only 'kokoro' runs locally; ElevenLabs needs credits (see README)")
    from kokoro_onnx import Kokoro

    k = Kokoro(str(MODELS / "kokoro-v1.0.onnx"), str(MODELS / "voices-v1.0.bin"))
    lang = {"es": "es", "en": "en-us", "fr": "fr-fr", "it": "it", "pt": "pt-br"}.get(project.get("language", "es"), "es")
    for scene in project["scenes"]:
        text = (scene.get("vo") or "").strip()
        if not text:
            continue
        samples, sr = k.create(text, voice=voice.get("voice", "em_alex"), speed=float(voice.get("speed", 1.0)), lang=lang)
        samples = trim_silence(np.asarray(samples, dtype=np.float32), sr)
        samples = resample(samples, sr, SR_OUT)
        path = out / f"{scene['id']}.wav"
        sf.write(path, samples, SR_OUT, subtype="PCM_16")
        durations[scene["id"]] = round(len(samples) / SR_OUT, 3)
        print(f"  voice {scene['id']}: {durations[scene['id']]:.2f}s  “{text}”")
    (out / "durations.json").write_text(json.dumps(durations, indent=2))


def trim_silence(x: np.ndarray, sr: int, thresh_db: float = -45) -> np.ndarray:
    thr = 10 ** (thresh_db / 20)
    idx = np.where(np.abs(x) > thr)[0]
    if not len(idx):
        return x
    pad = int(0.04 * sr)
    return x[max(0, idx[0] - pad): min(len(x), idx[-1] + pad)]


def words_of(text: str) -> list[str]:
    return [w for w in re.split(r"\s+", text.strip()) if w]


def align(timeline: dict, out: Path) -> None:
    total = float(timeline["duration"])
    track = np.zeros(int(total * SR_OUT) + SR_OUT, dtype=np.float32)
    os.environ.setdefault("HF_HOME", str(MODELS / "hf"))
    words_out = []
    model = None
    try:
        from faster_whisper import WhisperModel

        dev = timeline.get("whisperDevice", "cpu")
        name = timeline.get("whisperModel", "small")
        try:
            model = WhisperModel(name, device=dev, compute_type="int8_float16" if dev == "cuda" else "int8")
        except Exception as exc:  # no CUDA / cuDNN on this machine: CPU is slower but identical output
            if dev == "cpu":
                raise
            print(f"  whisper on {dev} failed ({exc}); retrying on CPU")
            model = WhisperModel(name, device="cpu", compute_type="int8")
    except Exception as exc:  # model missing / offline: fall back to proportional timing
        print(f"  whisper unavailable ({exc}); using proportional word timing")

    for clip in timeline["clips"]:
        x, sr = sf.read(out / f"{clip['id']}.wav", dtype="float32")
        if x.ndim > 1:
            x = x.mean(axis=1)
        start = int(clip["start"] * SR_OUT)
        track[start: start + len(x)] += x[: max(0, len(track) - start)]
        dur = len(x) / SR_OUT
        script = words_of(clip["text"])
        timed = []
        if model is not None:
            segs, _ = model.transcribe(str(out / f"{clip['id']}.wav"), language=timeline.get("language", "es"),
                                       word_timestamps=True, initial_prompt=clip["text"])
            heard = [w for s in segs for w in (s.words or []) if w.word.strip()]
            if len(heard) == len(script):
                timed = [(script[i], w.start, w.end) for i, w in enumerate(heard)]
            elif heard:
                timed = [(w.word.strip(), w.start, w.end) for w in heard]
        if not timed:  # proportional to word length
            lens = np.array([max(2, len(w)) for w in script], dtype=float)
            edges = np.concatenate([[0], np.cumsum(lens) / lens.sum() * dur])
            timed = [(w, edges[i], edges[i + 1]) for i, w in enumerate(script)]
        for text, s, e in timed:
            words_out.append({"text": text, "start": round(clip["start"] + float(s), 3), "end": round(clip["start"] + float(e), 3)})

    peak = float(np.max(np.abs(track))) or 1.0
    track = track / peak * 0.89  # -1 dBFS headroom before mixing
    sf.write(out / "voice.wav", track, SR_OUT, subtype="PCM_16")
    (out / "words.json").write_text(json.dumps(words_out, indent=2, ensure_ascii=False))
    print(f"  aligned {len(words_out)} words -> words.json, voice.wav ({total:.2f}s)")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["synth", "align"])
    ap.add_argument("--project")
    ap.add_argument("--timeline")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    out = Path(a.out)
    if a.cmd == "synth":
        synth(json.loads(Path(a.project).read_text()), out)
    else:
        align(json.loads(Path(a.timeline).read_text()), out)


if __name__ == "__main__":
    main()
