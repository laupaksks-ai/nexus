"""Procedural score and sound design for Creative Studio (original, royalty-free).

    .venv/bin/python pipeline/audio_synth.py --timeline timeline.json --out <dir>

Writes music.wav and sfx.wav (48 kHz stereo). The score is arranged from the
scene list: each scene kind sets the section's density, and every cut gets a
sound matched to its transition (impact, whoosh, glitch, swell). Moods:
dark-pulse (default), luxury-ambient, energy-drive, viral-bounce.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, fftconvolve, sosfilt

SR = 48000
RNG = np.random.default_rng(7)


# ---------- primitives ----------

def t_axis(dur: float) -> np.ndarray:
    return np.arange(int(dur * SR)) / SR


def env_adsr(n: int, a: float, d: float, s: float, r: float) -> np.ndarray:
    a_n, d_n, r_n = int(a * SR), int(d * SR), int(r * SR)
    s_n = max(0, n - a_n - d_n - r_n)
    e = np.concatenate([
        np.linspace(0, 1, max(1, a_n)),
        np.linspace(1, s, max(1, d_n)),
        np.full(s_n, s),
        np.linspace(s, 0, max(1, r_n)),
    ])
    return np.pad(e, (0, max(0, n - len(e))))[:n]


def saw(freq: float | np.ndarray, t: np.ndarray, detune_cents: float = 0) -> np.ndarray:
    f = freq * (2 ** (detune_cents / 1200))
    phase = np.cumsum(np.broadcast_to(f, t.shape) / SR)
    return 2 * (phase - np.floor(phase + 0.5))


def sine_sweep(f0: float, f1: float, dur: float, curve: float = 3.0) -> np.ndarray:
    t = t_axis(dur)
    f = f1 + (f0 - f1) * np.exp(-curve * t / max(dur, 1e-6) * 3)
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def lp(x: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    return sosfilt(butter(order, min(cutoff, SR / 2 - 100), "low", fs=SR, output="sos"), x)


def hp(x: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    return sosfilt(butter(order, cutoff, "high", fs=SR, output="sos"), x)


def bp(x: np.ndarray, lo: float, hi: float) -> np.ndarray:
    return sosfilt(butter(2, [lo, min(hi, SR / 2 - 100)], "band", fs=SR, output="sos"), x)


def svf_sweep(noise: np.ndarray, f_start: float, f_end: float, q: float = 2.0) -> np.ndarray:
    """State-variable band-pass with an exponential cutoff sweep (per sample)."""
    n = len(noise)
    f = f_start * (f_end / f_start) ** (np.arange(n) / max(1, n - 1))
    g = np.tan(np.pi * np.clip(f, 20, SR * 0.45) / SR)
    k = 1 / q
    out = np.zeros(n)
    ic1 = ic2 = 0.0
    for i in range(n):
        gi = g[i]
        a1 = 1 / (1 + gi * (gi + k))
        v3 = noise[i] - ic2
        v1 = a1 * ic1 + gi * a1 * v3
        v2 = ic2 + gi * v1
        ic1 = 2 * v1 - ic1
        ic2 = 2 * v2 - ic2
        out[i] = v1
    return out


def reverb(x: np.ndarray, seconds: float = 2.2, mix: float = 0.3) -> np.ndarray:
    n = int(seconds * SR)
    ir = RNG.standard_normal(n) * np.exp(-np.linspace(0, 7, n))
    ir = lp(ir, 6000)
    ir /= np.sqrt(np.sum(ir ** 2))
    wet = fftconvolve(x, ir)[: len(x)]
    return x * (1 - mix) + wet * mix


def place(buf: np.ndarray, sig: np.ndarray, at: float, gain: float = 1.0, pan: float = 0.0) -> None:
    """Mix mono `sig` into stereo `buf` at time `at` (seconds)."""
    i = int(at * SR)
    if i >= buf.shape[0] or i + len(sig) <= 0:
        return
    if i < 0:
        sig, i = sig[-i:], 0
    sig = sig[: buf.shape[0] - i]
    l = math.cos((pan + 1) * math.pi / 4)
    r = math.sin((pan + 1) * math.pi / 4)
    buf[i: i + len(sig), 0] += sig * gain * l * 1.414
    buf[i: i + len(sig), 1] += sig * gain * r * 1.414


# ---------- instruments ----------

def kick(dur: float = 0.45) -> np.ndarray:
    s = sine_sweep(150, 42, dur, 2.5) * env_adsr(int(dur * SR), 0.002, 0.08, 0.5, dur - 0.1)
    click = hp(RNG.standard_normal(int(0.01 * SR)), 2000) * 0.3
    s[: len(click)] += click
    return np.tanh(s * 1.6)


def hat(dur: float = 0.06, open_: bool = False) -> np.ndarray:
    d = 0.25 if open_ else dur
    return hp(RNG.standard_normal(int(d * SR)), 8000) * env_adsr(int(d * SR), 0.001, d * 0.4, 0.15, d * 0.5) * 0.5


def clap(dur: float = 0.3) -> np.ndarray:
    n = int(dur * SR)
    x = bp(RNG.standard_normal(n), 900, 4000)
    e = np.zeros(n)
    for k in range(3):
        o = int(k * 0.011 * SR)
        e[o:] += np.exp(-np.arange(n - o) / (0.012 * SR if k < 2 else 0.09 * SR))
    return reverb(x * e * 0.6, 0.8, 0.25)


def impact(dur: float = 2.6) -> np.ndarray:
    n = int(dur * SR)
    boom = sine_sweep(90, 28, dur, 1.2) * np.exp(-np.arange(n) / (0.7 * SR))
    crack = lp(RNG.standard_normal(n), 3500) * np.exp(-np.arange(n) / (0.06 * SR))
    return reverb(np.tanh((boom * 1.4 + crack * 0.5) * 1.3), 2.5, 0.35)


def whoosh(dur: float = 0.9, up: bool = True) -> np.ndarray:
    n = int(dur * SR)
    noise = RNG.standard_normal(n)
    x = svf_sweep(noise, 300 if up else 6000, 6000 if up else 300, q=1.6)
    shape = np.sin(np.linspace(0, np.pi, n)) ** 2
    return x * shape * 0.9


def riser(dur: float = 2.0) -> np.ndarray:
    n = int(dur * SR)
    t = t_axis(dur)
    noise = svf_sweep(RNG.standard_normal(n), 200, 9000, q=3)
    tone = np.sin(2 * np.pi * np.cumsum(110 * 2 ** (3 * t / dur)) / SR) * 0.25
    e = (t / dur) ** 2.2
    return (noise * 0.7 + tone) * e


def glitch(dur: float = 0.35) -> np.ndarray:
    n = int(dur * SR)
    out = np.zeros(n)
    pos = 0
    while pos < n:
        seg = int(RNG.uniform(0.008, 0.04) * SR)
        f = RNG.choice([220, 440, 880, 1760, 3520])
        t = np.arange(seg) / SR
        sq = np.sign(np.sin(2 * np.pi * f * t))
        sq = np.round(sq * 4) / 4
        out[pos: pos + seg] = sq[: n - pos] * RNG.uniform(0.2, 0.6)
        pos += seg + int(RNG.uniform(0, 0.02) * SR)
    return hp(out, 300) * 0.5


def tick(dur: float = 0.03) -> np.ndarray:
    t = t_axis(dur)
    return np.sin(2 * np.pi * 2600 * t) * np.exp(-t / 0.006) * 0.4


def swell(dur: float = 1.6) -> np.ndarray:
    t = t_axis(dur)
    chord = sum(saw(f, t, d) for f, d in [(220, -7), (220, 7), (329.6, 0), (440, 4)])
    return reverb(lp(chord, 2500) * np.sin(np.pi * t / dur) ** 2 * 0.25, 2.0, 0.5)


# ---------- score ----------

PROG = {  # chord roots (Hz) per bar, minor-key cinematic progressions
    "dark-pulse": [55.0, 43.65, 65.41, 49.0],  # A  F  C  G
    "energy-drive": [55.0, 65.41, 49.0, 43.65],
    "luxury-ambient": [65.41, 55.0, 43.65, 49.0],
    "viral-bounce": [55.0, 49.0, 43.65, 49.0],
}

SECTION = {  # kind -> (pad, bass pulse, kick, hats, clap)
    "hook": (0.6, 0.0, 0.0, 0.0, 0.0),
    "reveal": (0.8, 0.8, 1.0, 0.4, 0.0),
    "feature": (0.7, 0.9, 1.0, 0.6, 0.6),
    "macro": (0.7, 0.9, 1.0, 0.8, 0.6),
    "energy": (0.8, 1.0, 1.0, 1.0, 1.0),
    "title": (0.7, 0.6, 0.6, 0.4, 0.0),
    "media": (0.7, 0.7, 0.8, 0.6, 0.5),
    "endcard": (0.9, 0.0, 0.0, 0.0, 0.0),
}


def score(tl: dict) -> np.ndarray:
    dur = float(tl["duration"]) + 2.5
    bpm = float(tl.get("bpm", 100))
    mood = tl.get("mood", "dark-pulse")
    prog = PROG.get(mood, PROG["dark-pulse"])
    beat = 60 / bpm
    bar = beat * 4
    out = np.zeros((int(dur * SR), 2))
    scenes = tl["scenes"]

    def section_at(time: float):
        for s in scenes:
            if s["start"] <= time < s["end"]:
                return s
        return scenes[-1]

    # Pad: detuned saws per bar, low-passed, with section-dependent level.
    n_bars = int(math.ceil(dur / bar))
    for b in range(n_bars):
        t0 = b * bar
        s = section_at(t0 + 0.01)
        pad_lvl = SECTION.get(s["kind"], SECTION["feature"])[0]
        if s["kind"] == "endcard" and t0 > s["start"] + bar:
            pad_lvl *= 0.6
        root = prog[b % len(prog)]
        t = t_axis(bar + 0.4)
        voices = [(root * 2, -9), (root * 2, 9), (root * 3, 0), (root * 4 * 1.189, -4), (root * 4 * 1.5, 5)]
        x = sum(saw(f, t, d) for f, d in voices) / len(voices)
        cutoff = 900 if s["kind"] == "hook" else 1800
        x = lp(x, cutoff, 2) * env_adsr(len(t), 0.25, 0.3, 0.8, 0.4)
        sub = np.sin(2 * np.pi * root * t) * env_adsr(len(t), 0.1, 0.2, 0.9, 0.3)
        place(out, x * 0.22 * pad_lvl, t0, pan=-0.2)
        place(out, x * 0.22 * pad_lvl, t0 + 0.012, pan=0.2)
        place(out, sub * 0.35 * pad_lvl, t0)

    # Rhythm on a 16th grid.
    steps = int(dur / (beat / 4))
    k = kick()
    for i in range(steps):
        time = i * beat / 4
        s = section_at(time)
        _, bass_l, kick_l, hat_l, clap_l = SECTION.get(s["kind"], SECTION["feature"])
        if time < s["start"] + 0.05:
            continue  # leave the downbeat of each cut to the impact
        root = prog[int(time // bar) % len(prog)]
        if bass_l and i % 2 == 0:
            n = int(beat / 4 * SR * 0.9)
            tt = np.arange(n) / SR
            note = saw(root * (2 if (i // 2) % 4 else 1), tt) * env_adsr(n, 0.003, 0.08, 0.3, 0.05)
            note = lp(note, 700 + 900 * bass_l)
            place(out, note * 0.28 * bass_l, time)
        if kick_l and i % 4 == 0 and (mood != "luxury-ambient"):
            place(out, k * 0.7 * kick_l, time)
        if hat_l and (i % 2 == 1 or (hat_l > 0.9 and i % 1 == 0)):
            place(out, hat() * 0.22 * hat_l, time, pan=0.35 if i % 4 == 1 else -0.35)
        if clap_l and i % 16 in (4, 12):
            place(out, clap() * 0.5 * clap_l, time)
    for ch in range(2):
        out[:, ch] = reverb(out[:, ch], 1.4, 0.15)
    return out


def sound_design(tl: dict) -> np.ndarray:
    dur = float(tl["duration"]) + 3.0
    out = np.zeros((int(dur * SR), 2))
    scenes = tl["scenes"]
    # Opening sub swell.
    place(out, swell(2.4) * 0.6, 0.0)
    for i, s in enumerate(scenes[:-1]):
        cut = s["end"]
        kind = s.get("transitionOut", "flash")
        nxt = scenes[i + 1]
        if kind in ("flash", "cut"):
            place(out, whoosh(0.7) * 0.5, cut - 0.6, pan=-0.3)
            place(out, impact() * 0.85, cut)
        elif kind == "glitch":
            place(out, glitch(0.4) * 0.8, cut - 0.2)
            place(out, impact(1.6) * 0.5, cut)
        elif kind == "whip":
            place(out, whoosh(0.5) * 0.9, cut - 0.3, pan=0.5)
            place(out, whoosh(0.4, up=False) * 0.5, cut, pan=-0.5)
        elif kind == "wipe":
            place(out, whoosh(0.9) * 0.7, cut - 0.5)
            place(out, tick() * 0.6, cut)
        elif kind in ("light-leak", "fade"):
            place(out, swell(1.6) * 0.5, cut - 0.8)
        if nxt["kind"] == "reveal":
            place(out, riser(1.8) * 0.55, cut - 1.8)
        if nxt.get("stat"):
            for j in range(10):  # counter ticks while the number runs up
                place(out, tick() * 0.25, cut + 0.1 + j * 0.07, pan=(j % 2) * 0.4 - 0.2)
        if nxt["kind"] == "endcard":
            place(out, riser(2.2) * 0.5, cut - 2.2)
    end = scenes[-1]
    place(out, impact(3.0) * 1.0, end["start"])
    return out


def write(path: Path, x: np.ndarray, peak_db: float = -3.0) -> None:
    peak = np.max(np.abs(x)) or 1.0
    x = x / peak * (10 ** (peak_db / 20))
    sf.write(path, x.astype(np.float32), SR, subtype="PCM_16")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--timeline", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    tl = json.loads(Path(a.timeline).read_text())
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    if tl.get("music", "procedural") == "procedural":
        write(out / "music.wav", score(tl))
        print("  music.wav")
    write(out / "sfx.wav", sound_design(tl), -1.5)
    print("  sfx.wav")


if __name__ == "__main__":
    main()
