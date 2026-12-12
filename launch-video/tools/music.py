"""Banda sonora original de VETGUARD, sintetizada desde cero (sin samples ni música con licencia).

Estructura (segundos) pasada por JSON: secciones del guion. Genera music.wav y sfx.wav (48 kHz estéreo).
"""
import json, sys
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

SR = 48000
rng = np.random.default_rng(7)
T = json.load(open(sys.argv[1]))  # {"total":..,"acts":{...},"hits":[...],"whooshes":[...],"blips":[...],"offline":t,"online":t}
N = int(T["total"] * SR)

def tvec(d): return np.arange(int(d * SR)) / SR
def midi(n): return 440.0 * 2 ** ((n - 69) / 12)
def lp(x, f, o=2): return sosfilt(butter(o, f, "low", fs=SR, output="sos"), x)
def hp(x, f, o=2): return sosfilt(butter(o, f, "high", fs=SR, output="sos"), x)
def bp(x, lo, hi, o=2): return sosfilt(butter(o, [lo, hi], "band", fs=SR, output="sos"), x)
def env_adsr(n, a, r):
    e = np.ones(n); na, nr = int(a * SR), int(r * SR)
    if na: e[:na] = np.linspace(0, 1, na) ** 1.5
    if nr: e[-nr:] *= np.linspace(1, 0, nr) ** 1.5
    return e

def saw(f, t, detune=0.0):
    ph = (f * (1 + detune)) * t
    return 2 * (ph - np.floor(ph + 0.5))

def add(buf, x, start, gain=1.0):
    s = int(start * SR)
    if s >= len(buf): return
    e = min(len(buf), s + len(x))
    buf[s:e] += x[: e - s] * gain

def stereo_reverb(x, seconds=4.5, wet=0.35, seed=1):
    r = np.random.default_rng(seed)
    n = int(seconds * SR)
    decay = np.exp(-np.linspace(0, 7, n))
    irL = r.standard_normal(n) * decay; irR = r.standard_normal(n) * decay
    irL = lp(irL, 7000); irR = lp(irR, 7000)
    irL /= np.abs(irL).sum() ** 0.5 * 9; irR /= np.abs(irR).sum() ** 0.5 * 9
    L = fftconvolve(x, irL)[: len(x)]; R = fftconvolve(x, irR)[: len(x)]
    return np.stack([x * (1 - wet) + L * wet * 3, x * (1 - wet) + R * wet * 3])

A = T["acts"]
music = np.zeros(N)

# --- Progresión armónica (re menor -> fa mayor -> re mayor en el final) -------
prog_dark = [[50, 57, 62, 65], [46, 53, 58, 62], [43, 50, 55, 58], [45, 52, 57, 61]]       # Dm Bb Gm A
prog_hope = [[50, 57, 62, 65], [46, 53, 58, 65], [41, 48, 53, 57], [48, 55, 60, 64]]       # Dm Bb F C
prog_final = [[46, 53, 58, 62, 65], [41, 48, 53, 57, 60], [48, 55, 60, 64, 67], [50, 57, 62, 66, 69]]  # Bb F C D

def pad(chords, start, end, bar, gain, bright=1200, attack=2.0):
    t0 = start; i = 0
    while t0 < end - 0.05:
        d = min(bar, end - t0)
        t = tvec(d + 2.5)
        x = np.zeros(len(t))
        for n in chords[i % len(chords)]:
            f = midi(n)
            for dt in (-0.004, 0.0, 0.0045):
                x += saw(f, t, dt) * 0.18
            x += np.sin(2 * np.pi * f / 2 * t) * 0.25
        x = lp(x, bright)
        x *= env_adsr(len(t), attack if i == 0 else 0.9, 2.5)
        add(music, x, t0, gain)
        t0 += bar; i += 1

def drone(start, end, note, gain):
    t = tvec(end - start)
    f = midi(note)
    x = np.sin(2 * np.pi * f * t) + 0.5 * np.sin(2 * np.pi * f * 2 * t + 0.3) + 0.15 * saw(f, t)
    x = lp(x, 400) * (1 + 0.15 * np.sin(2 * np.pi * 0.07 * t))
    add(music, x * env_adsr(len(t), 4, 4), start, gain)

def pluck(note, start, gain, length=1.6):
    t = tvec(length); f = midi(note)
    x = (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2 * f * t) + 0.12 * np.sin(2 * np.pi * 3 * f * t))
    x *= np.exp(-t * 3.2) * env_adsr(len(t), 0.004, 0.2)
    add(music, x, start, gain)

def arp(chords, start, end, step, gain, bar, octave=12, pattern=(0, 1, 2, 3, 2, 1)):
    t0 = start; k = 0
    while t0 < end:
        ci = int((t0 - start) // bar) % len(chords)
        ch = chords[ci]
        n = ch[pattern[k % len(pattern)] % len(ch)] + octave
        pluck(n, t0, gain * (0.85 + 0.3 * rng.random()))
        t0 += step; k += 1

def pulse(chords, start, end, step, gain, bar, cutoff=900):
    t0 = start; k = 0
    while t0 < end:
        ci = int((t0 - start) // bar) % len(chords)
        f = midi(chords[ci][0] - 12)
        t = tvec(step * 0.95)
        x = saw(f, t) + saw(f, t, 0.006)
        x = lp(x, cutoff) * np.exp(-t * 6) * env_adsr(len(t), 0.003, 0.03)
        add(music, x, t0, gain * (1.0 if k % 2 == 0 else 0.7))
        t0 += step; k += 1

def timpani(start, gain, note=38):
    t = tvec(3.0); f0 = midi(note)
    f = f0 * (1 + 0.6 * np.exp(-t * 18))
    ph = 2 * np.pi * np.cumsum(f) / SR
    x = np.sin(ph) * np.exp(-t * 2.2) + 0.3 * lp(rng.standard_normal(len(t)), 300) * np.exp(-t * 9)
    add(music, x, start, gain)

def riser(start, dur, gain):
    t = tvec(dur); x = rng.standard_normal(len(t))
    out = np.zeros(len(t)); seg = int(0.05 * SR)
    for i in range(0, len(t), seg):
        fc = 200 + (6000 - 200) * (i / len(t)) ** 2
        out[i:i + seg] = bp(x[i:i + seg + 2000], fc * 0.7, min(fc * 1.3, 20000))[: len(out[i:i + seg])]
    add(music, out * (t / dur) ** 2, start, gain)

bar = 4.0  # 60 bpm, compás de 4 s
a = A
# Acto 1: drone + pad oscuro suave
drone(a["origin"][0] + 1.0, a["challenge"][1], 38, 0.22)
pad(prog_dark, a["origin"][0] + 2.0, a["origin"][1], bar, 0.10, bright=700, attack=4)
arp(prog_dark, a["origin"][0] + 8.0, a["origin"][1], 1.0, 0.05, bar, octave=24, pattern=(0, 2, 3, 1))
# Acto 2: tensión, pulso grave
pad(prog_dark, a["challenge"][0], a["challenge"][1], bar, 0.10, bright=900)
pulse(prog_dark, a["challenge"][0] + 2, a["challenge"][1], 0.5, 0.06, bar, cutoff=500)
riser(a["birth"][0] - 3.0, 3.0, 0.10)
# Acto 3: nacimiento: impacto + pad amplio
timpani(a["birth"][0] + 0.0, 0.55, 33)
pad(prog_hope, a["birth"][0] + 0.2, a["birth"][1], bar, 0.12, bright=1600, attack=1.2)
arp(prog_hope, a["birth"][0] + 3, a["birth"][1], 0.5, 0.05, bar, octave=24)
# Acto 4: ecosistema, ritmo tecnológico
pad(prog_hope, a["ecosystem"][0], a["ecosystem"][1], bar, 0.10, bright=1800)
pulse(prog_hope, a["ecosystem"][0], a["ecosystem"][1], 0.25, 0.05, bar, cutoff=1400)
arp(prog_hope, a["ecosystem"][0], a["ecosystem"][1], 0.25, 0.045, bar, octave=24, pattern=(0, 1, 2, 3))
for k in np.arange(a["ecosystem"][0], a["ecosystem"][1], bar): timpani(k, 0.18, 38)
# Acto 5: IA, más etéreo
pad(prog_hope, a["ai"][0], a["ai"][1], bar, 0.10, bright=2200, attack=1.5)
arp(prog_hope, a["ai"][0], a["ai"][1], 0.333, 0.05, bar, octave=36, pattern=(0, 2, 1, 3))
# Acto 6: desconexión -> la música se reduce a un latido; vuelve con la sincronización
off, on = T["offline"], T["online"]
pad(prog_dark, a["offline"][0], off, bar, 0.10, bright=1200)
pulse(prog_dark, a["offline"][0], off, 0.5, 0.05, bar, cutoff=900)
drone(off, on + 1, 38, 0.18)
for k in np.arange(off + 0.5, on, 1.0): timpani(k, 0.07, 45)
riser(on - 2.0, 2.0, 0.08)
timpani(on, 0.35, 38)
pad(prog_hope, on, a["offline"][1], bar, 0.12, bright=2000, attack=0.5)
pulse(prog_hope, on, a["offline"][1], 0.25, 0.05, bar, cutoff=1600)
arp(prog_hope, on, a["offline"][1], 0.25, 0.04, bar, octave=24)
# Acto 7: propósito, cálido
pad(prog_final, a["purpose"][0], a["purpose"][1], bar, 0.13, bright=2400, attack=1.0)
arp(prog_final, a["purpose"][0], a["purpose"][1], 0.5, 0.05, bar, octave=12)
for k in np.arange(a["purpose"][0], a["purpose"][1], 2.0): timpani(k, 0.15, 38)
# Acto 8: clímax y final
riser(a["finale"][0] - 2.5, 2.5, 0.12)
pad(prog_final, a["finale"][0], a["finale"][0] + 5.5, 1.5, 0.15, bright=3000, attack=0.3)
pulse(prog_final, a["finale"][0], a["finale"][0] + 5.5, 0.1875, 0.06, 1.5, cutoff=2200)
for k in np.arange(a["finale"][0], a["finale"][0] + 5.5, 0.75): timpani(k, 0.25, 38)
final_hit = T["logo_final"]
timpani(final_hit, 0.7, 33)
t = tvec(T["total"] - final_hit)
ch = np.zeros(len(t))
for n in [38, 50, 57, 62, 66, 69, 74]:
    for dt in (-0.003, 0, 0.003): ch += saw(midi(n), t, dt) * 0.07
ch = lp(ch, 2500) * np.exp(-t * 0.35) * env_adsr(len(t), 0.05, 3)
add(music, ch, final_hit, 0.5)

mix = stereo_reverb(music, 5.0, 0.35)
# fundido de salida
fade = int(2.5 * SR); mix[:, -fade:] *= np.linspace(1, 0, fade)
mix /= np.abs(mix).max() / 0.85

# --- Diseño sonoro ---------------------------------------------------------
sfx = np.zeros(N)
def whoosh(start, dur=1.1, gain=0.5):
    t = tvec(dur); x = rng.standard_normal(len(t))
    e = np.sin(np.pi * t / dur) ** 2
    seg = int(0.02 * SR); out = np.zeros(len(t))
    for i in range(0, len(t), seg):
        p = i / len(t); fc = 300 + 3500 * np.sin(np.pi * p)
        out[i:i + seg] = bp(x[i:i + seg + 1500], fc * 0.6, fc * 1.4)[: len(out[i:i + seg])]
    add(sfx, out * e, start - dur * 0.55, gain)
def boom(start, gain=0.8):
    t = tvec(3.0); f = 55 * (1 + 1.5 * np.exp(-t * 12)); ph = 2 * np.pi * np.cumsum(f) / SR
    x = np.sin(ph) * np.exp(-t * 1.6) + 0.4 * lp(rng.standard_normal(len(t)), 150) * np.exp(-t * 4)
    add(sfx, x, start, gain)
def blip(start, gain=0.12, f=1800):
    t = tvec(0.09); x = np.sin(2 * np.pi * f * t) * np.exp(-t * 45) + 0.5 * np.sin(2 * np.pi * f * 1.5 * t) * np.exp(-t * 60)
    add(sfx, x, start, gain)
def wind(start, end, gain):
    t = tvec(end - start); x = rng.standard_normal(len(t))
    x = lp(hp(x, 120), 900) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.09 * t) * np.sin(2 * np.pi * 0.023 * t + 1))
    add(sfx, x * env_adsr(len(t), 3, 3), start, gain)
def disconnect(start):
    t = tvec(0.6); f = 900 * np.exp(-t * 3); ph = 2 * np.pi * np.cumsum(f) / SR
    add(sfx, np.sin(ph) * np.exp(-t * 4), start, 0.18)
def connect(start):
    for i, f in enumerate([880, 1320, 1760]): blip(start + i * 0.09, 0.14, f)

wind(0.0, a["origin"][1] + 2, 0.5)
wind(a["purpose"][0], a["purpose"][1], 0.25)
wind(a["offline"][0], off + 3, 0.18)
for w in T["whooshes"]: whoosh(w, 1.0, 0.35)
for h in T["hits"]: boom(h, 0.7)
for b in T["blips"]: blip(b, 0.10, 1600 + 400 * rng.random())
disconnect(off); connect(on)
sfx_st = stereo_reverb(sfx, 2.5, 0.25, seed=3)
sfx_st /= max(np.abs(sfx_st).max() / 0.8, 1e-9)

import soundfile as sf
sf.write(sys.argv[2], mix.T.astype(np.float32), SR)
sf.write(sys.argv[3], sfx_st.T.astype(np.float32), SR)
print("ok", mix.shape)
