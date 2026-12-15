"""Synthesise an original 46 s electronic tech track (120 BPM, A minor),
with hits aligned to the video's scene cuts. Pure numpy, no samples.

Run:  python3 scripts/make_music.py public/music.wav
"""
import sys
import wave

import numpy as np

SR = 44100
DUR = 46.0
BPM = 120
BEAT = 60 / BPM  # 0.5 s
N = int(SR * DUR)
rng = np.random.default_rng(7)

CUTS = [5, 12, 17, 22, 27, 34, 40]  # seconds — scene changes

L = np.zeros(N)
R = np.zeros(N)


def t_arr(n):
    return np.arange(n) / SR


def add(sig, start, gain=1.0, pan=0.0):
    i = int(start * SR)
    if i >= N:
        return
    sig = sig[: N - i]
    lg = gain * np.sqrt(0.5 * (1 - pan))
    rg = gain * np.sqrt(0.5 * (1 + pan))
    L[i : i + len(sig)] += sig * lg
    R[i : i + len(sig)] += sig * rg


def env_exp(n, decay):
    return np.exp(-t_arr(n) / decay)


def lowpass(x, width):
    if width <= 1:
        return x
    k = np.ones(width) / width
    return np.convolve(x, k, mode="same")


def saw(freq, n, harmonics=24, phase=0.0):
    t = t_arr(n)
    out = np.zeros(n)
    for h in range(1, harmonics + 1):
        if freq * h > SR / 2.2:
            break
        out += np.sin(2 * np.pi * freq * h * t + phase * h) / h
    return out * 0.6


def reverb(x, seconds=2.2, mix=0.3):
    n = int(SR * seconds)
    ir = rng.standard_normal(n) * np.exp(-t_arr(n) / (seconds / 5))
    ir = lowpass(ir, 6)
    ir /= np.sqrt(np.sum(ir**2))
    size = len(x) + n
    nfft = 1 << (size - 1).bit_length()
    wet = np.fft.irfft(np.fft.rfft(x, nfft) * np.fft.rfft(ir, nfft), nfft)[: len(x)]
    return x * (1 - mix) + wet * mix


# ---------------------------------------------------------------- drums
def kick():
    n = int(0.45 * SR)
    t = t_arr(n)
    f = 45 + 110 * np.exp(-t / 0.035)
    ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t / 0.22)
    click = rng.standard_normal(n) * np.exp(-t / 0.003) * 0.3
    return np.tanh((body + click) * 1.6)


def clap():
    n = int(0.3 * SR)
    noise = np.diff(rng.standard_normal(n + 1))
    e = np.zeros(n)
    for off in (0, 0.011, 0.022):
        i = int(off * SR)
        e[i:] += np.exp(-t_arr(n - i) / (0.012 if off < 0.02 else 0.09))
    return lowpass(noise * e, 3) * 0.6


def hat(open_=False):
    n = int((0.25 if open_ else 0.06) * SR)
    noise = np.diff(np.diff(rng.standard_normal(n + 2)))
    return noise * env_exp(n, 0.07 if open_ else 0.012) * 0.25


def tick():
    n = int(0.03 * SR)
    t = t_arr(n)
    return np.sin(2 * np.pi * 3200 * t) * np.exp(-t / 0.004)


def impact(length=2.5):
    n = int(length * SR)
    t = t_arr(n)
    f = 38 + 60 * np.exp(-t / 0.08)
    boom = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.7)
    crash = np.diff(rng.standard_normal(n + 1)) * np.exp(-t / 0.5) * 0.35
    return reverb(np.tanh(boom * 1.4) + crash, 2.5, 0.35)


def riser(length):
    n = int(length * SR)
    t = t_arr(n)
    p = t / length
    noise = rng.standard_normal(n)
    # brighten over time by mixing raw + smoothed noise
    sm = lowpass(noise, 40)
    nz = sm * (1 - p) + np.diff(np.append(noise, 0)) * p
    f = 200 * (2 ** (p * 4))
    tone = np.sin(2 * np.pi * np.cumsum(f) / SR) * 0.25
    return (nz * 0.35 + tone) * (p**2.2)


def whoosh(length=0.8):
    n = int(length * SR)
    p = np.linspace(0, 1, n)
    noise = rng.standard_normal(n)
    shape = np.sin(np.pi * p) ** 2
    return lowpass(noise, 8) * shape * 0.5


# ---------------------------------------------------------------- harmony
CHORDS = [  # (bass root Hz, chord tones in Hz) — Am F C G
    (55.00, [220.00, 261.63, 329.63]),
    (43.65, [174.61, 220.00, 261.63]),
    (65.41, [261.63, 329.63, 392.00]),
    (49.00, [196.00, 246.94, 293.66]),
]
BAR = 4 * BEAT  # 2 s


def chord_at(time):
    return CHORDS[int(time // BAR) % 4]


def bass_note(freq, length):
    n = int(length * SR)
    sig = saw(freq, n, harmonics=10) + np.sin(2 * np.pi * freq * t_arr(n)) * 0.8
    a = np.minimum(1, t_arr(n) / 0.005)
    return np.tanh(sig * 1.4) * a * env_exp(n, length * 0.9)


def pluck(freq, length=0.22, bright=14):
    n = int(length * SR)
    sig = saw(freq, n, harmonics=bright) + saw(freq * 1.006, n, harmonics=bright) * 0.6
    return sig * env_exp(n, 0.07) * np.minimum(1, t_arr(n) / 0.002)


def pad(freqs, length):
    n = int(length * SR)
    t = t_arr(n)
    sig = np.zeros(n)
    for f in freqs:
        for det in (-0.004, 0.0, 0.005):
            sig += saw(f * (1 + det), n, harmonics=6)
    a = np.minimum(1, t / 0.6) * np.minimum(1, (length - t) / 0.6)
    return sig * a * 0.12


def drone(length):
    n = int(length * SR)
    t = t_arr(n)
    sig = saw(55, n, harmonics=8) + saw(55.3, n, harmonics=8) + np.sin(2 * np.pi * 27.5 * t)
    lfo = 0.6 + 0.4 * np.sin(2 * np.pi * 0.3 * t)
    return lowpass(sig, 30) * lfo * np.minimum(1, t / 1.0)


# ---------------------------------------------------------------- arrangement
# Intro 0-5: drone, ticking clock, heartbeat sub pulse, riser into 5s
add(drone(5.2), 0, 0.35)
for i in range(10):
    add(tick(), i * BEAT, 0.12, pan=-0.3 if i % 2 else 0.3)
for b in range(0, 8, 2):  # heartbeat
    add(kick() * 0.5, b * BEAT, 0.35)
    add(kick() * 0.4, b * BEAT + 0.22, 0.25)
add(riser(2.5), 2.5, 0.6)

# Sections with drums
def drum_section(t0, t1, full=True, half=False):
    t = t0
    while t < t1 - 1e-6:
        beat_idx = round((t - t0) / BEAT)
        if not half or beat_idx % 2 == 0:
            add(kick(), t, 0.95)
        if full:
            add(hat(open_=True), t + BEAT / 2, 0.55, pan=0.2)
            for s in range(4):
                add(hat(), t + s * BEAT / 4, 0.35 if s % 2 else 0.2, pan=-0.25)
            if beat_idx % 2 == 1:
                add(clap(), t, 0.7)
        t += BEAT


def bass_section(t0, t1):
    t = t0
    while t < t1 - 1e-6:
        root, _ = chord_at(t)
        add(bass_note(root, BEAT * 0.45), t + BEAT / 2, 0.55)
        add(bass_note(root * 2, BEAT * 0.2), t + BEAT * 0.75, 0.3)
        t += BEAT


def arp_section(t0, t1, octave=1.0, gain=0.22, bright=14):
    step = BEAT / 4
    t = t0
    i = 0
    while t < t1 - 1e-6:
        _, tones = chord_at(t)
        seq = tones + [f * 2 for f in tones]
        f = seq[[0, 1, 2, 3, 4, 5, 4, 2][i % 8]] * octave
        add(pluck(f, bright=bright), t, gain, pan=0.45 if i % 2 else -0.45)
        add(pluck(f, bright=bright) * 0.35, t + BEAT * 0.75, gain, pan=-0.45 if i % 2 else 0.45)  # echo
        t += step
        i += 1


def pad_section(t0, t1, gain=1.0):
    t = t0
    while t < t1 - 1e-6:
        _, tones = chord_at(t)
        add(pad(tones, BAR + 0.3), t, gain)
        t += BAR


def lead(t0, t1, gain=0.18):
    melody = [4, 3, 2, 3, 4, 5, 4, 2]  # indexes in chord tones*2
    t = t0
    i = 0
    while t < t1 - 1e-6:
        _, tones = chord_at(t)
        seq = tones + [f * 2 for f in tones]
        f = seq[melody[i % 8]] * 2
        n = int(BEAT * SR)
        tt = t_arr(n)
        vib = np.sin(2 * np.pi * 5.5 * tt) * 0.004
        sig = np.sin(2 * np.pi * f * tt * (1 + vib)) + 0.4 * np.sin(4 * np.pi * f * tt)
        sig *= np.minimum(1, tt / 0.02) * env_exp(n, 0.35)
        add(reverb(sig, 1.2, 0.35), t, gain, pan=0.1)
        t += BEAT
        i += 1


# 5-27 main groove
add(impact(), 5.0, 0.9)
drum_section(5, 27)
bass_section(5, 27)
arp_section(5, 27)
pad_section(5, 27, 0.8)
lead(12, 27, 0.12)
for c in (12, 17, 22):
    add(whoosh(0.7), c - 0.6, 0.6)
    add(impact(1.2) * 0.5, c, 0.4)

# 27-34 AI section: half-time, glittery high arps, filtered
add(impact(), 27, 0.6)
drum_section(27, 32, full=False, half=True)
arp_section(27, 34, octave=2.0, gain=0.14, bright=6)
pad_section(27, 34, 1.1)
bass_section(29, 32)
# build to 34
for k in range(16):
    add(clap() * 0.6, 32 + k * BEAT / 8, 0.25 + k * 0.03)
add(riser(2.0), 32.0, 0.7)

# 34-40 peak
add(impact(), 34, 1.0)
drum_section(34, 40)
bass_section(34, 40)
arp_section(34, 40, gain=0.24)
pad_section(34, 40, 1.0)
lead(34, 40, 0.16)
add(riser(1.5), 38.5, 0.55)

# 40-45 final hit + outro
add(impact(4.0), 40, 1.1)
drum_section(40, 42)
bass_section(40, 42)
arp_section(40, 43, octave=2.0, gain=0.12, bright=8)
add(pad(CHORDS[0][1], 5.0), 40, 1.3)
add(bass_note(55, 3.5) * np.linspace(1, 0, int(3.5 * SR)), 42, 0.5)

# ---------------------------------------------------------------- master
# sidechain ducking from kicks in sections with drums
duck = np.ones(N)
for t0, t1, half in ((5, 27, False), (27, 32, True), (34, 42, False)):
    t = t0
    k = 0
    while t < t1 - 1e-6:
        if not half or k % 2 == 0:
            i = int(t * SR)
            n = min(int(0.25 * SR), N - i)
            duck[i : i + n] = np.minimum(duck[i : i + n], 0.45 + 0.55 * (np.arange(n) / n) ** 0.6)
        t += BEAT
        k += 1
# Apply ducking only to non-kick content: approximation — duck the whole mix lightly
L *= 0.75 + 0.25 * duck
R *= 0.75 + 0.25 * duck

mix = np.stack([L, R], axis=1)
mix /= np.max(np.abs(mix)) + 1e-9
mix = np.tanh(mix * 1.8) / np.tanh(1.8)
fade = np.minimum(1, (N - np.arange(N)) / (SR * 1.5))
mix *= fade[:, None]
mix *= 0.89  # ≈ -1 dBFS

out = sys.argv[1] if len(sys.argv) > 1 else "music.wav"
with wave.open(out, "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix * 32767).astype(np.int16).tobytes())
print("wrote", out)
