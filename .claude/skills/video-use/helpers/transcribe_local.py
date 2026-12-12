"""Transcribe a video locally with Whisper (faster-whisper), no API key needed.

Drop-in replacement for transcribe.py (ElevenLabs Scribe, paid). Writes the
same Scribe-shaped JSON to <edit_dir>/transcripts/<video_stem>.json, so
pack_transcripts.py, timeline_view.py and render.py work unchanged.

Added by Creative Studio. Run it with the studio's Python environment:

    creative-studio/.venv/bin/python helpers/transcribe_local.py <video>
    ... --language es --model small --device auto --prompt "TecnoLau"

On a GTX 1660 Ti use --device cuda --compute-type int8_float16 (falls back to
CPU int8 automatically when CUDA is not available).
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path


def extract_audio(video: Path, out_wav: Path) -> None:
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", str(video), "-vn", "-ac", "1",
         "-ar", "16000", "-c:a", "pcm_s16le", str(out_wav)],
        check=True,
    )


def load_model(name: str, device: str, compute_type: str | None):
    from faster_whisper import WhisperModel

    attempts = []
    if device in ("auto", "cuda"):
        attempts.append(("cuda", compute_type or "int8_float16"))
    if device in ("auto", "cpu"):
        attempts.append(("cpu", compute_type if device == "cpu" and compute_type else "int8"))
    last = None
    for dev, ct in attempts:
        try:
            return WhisperModel(name, device=dev, compute_type=ct), dev
        except Exception as exc:  # CUDA libraries missing, etc.
            last = exc
    raise RuntimeError(f"could not load Whisper model {name!r}: {last}")


def to_scribe(segments, info) -> dict:
    words = []
    prev_end = None
    for seg in segments:
        for w in seg.words or []:
            text = w.word.strip()
            if not text:
                continue
            if prev_end is not None:
                words.append({"text": " ", "start": prev_end, "end": w.start,
                              "type": "spacing", "speaker_id": "speaker_0"})
            words.append({"text": text, "start": round(w.start, 3), "end": round(w.end, 3),
                          "type": "word", "speaker_id": "speaker_0",
                          "logprob": round(w.probability, 4)})
            prev_end = round(w.end, 3)
    return {
        "language_code": info.language,
        "language_probability": round(info.language_probability, 3),
        "text": " ".join(w["text"] for w in words if w["type"] == "word"),
        "words": words,
        "engine": "faster-whisper",
    }


def main() -> None:
    ap = argparse.ArgumentParser(description="Transcribe a video locally with Whisper")
    ap.add_argument("video", type=Path)
    ap.add_argument("--edit-dir", type=Path, default=None)
    ap.add_argument("--language", default=None, help="ISO code, e.g. es. Default: autodetect")
    ap.add_argument("--model", default="small", help="tiny|base|small|medium|large-v3")
    ap.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"])
    ap.add_argument("--compute-type", default=None)
    ap.add_argument("--prompt", default=None,
                    help="Vocabulary hint: brand and product names, e.g. 'TecnoLau'")
    args = ap.parse_args()

    video = args.video.resolve()
    if not video.exists():
        sys.exit(f"not found: {video}")
    edit_dir = (args.edit_dir or video.parent / "edit").resolve()
    out_path = edit_dir / "transcripts" / f"{video.stem}.json"
    if out_path.exists():
        print(f"cached: {out_path}")
        return
    out_path.parent.mkdir(parents=True, exist_ok=True)

    t0 = time.time()
    model, dev = load_model(args.model, args.device, args.compute_type)
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "audio.wav"
        extract_audio(video, wav)
        segments, info = model.transcribe(str(wav), language=args.language,
                                          word_timestamps=True, vad_filter=True,
                                          initial_prompt=args.prompt)
        payload = to_scribe(list(segments), info)
    out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False))
    n = sum(1 for w in payload["words"] if w["type"] == "word")
    print(f"saved: {out_path} ({n} words, {payload['language_code']}, {dev}) in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
