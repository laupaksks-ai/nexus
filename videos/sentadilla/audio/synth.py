"""Música (120 BPM, Re menor) y efectos de sonido sintetizados para el video.

Genera music.wav y sfx.wav (48 kHz, estéreo, 58 s). Uso: python3 synth.py
"""
import wave
import numpy as np

SR = 48000
DUR = 58.0
N = int(SR * DUR)
BEAT = 0.5  # 120 BPM
rng = np.random.default_rng(3)


def t_arr(d):
    return np.arange(int(SR * d)) / SR


def lp(x, a):
    """Filtro paso bajo de un polo (a: 0..1, mayor = más brillante)."""
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc += a * (x[i] - acc)
        y[i] = acc
    return y


def lp_fast(x, cutoff):
    # paso bajo por FFT (rápido para señales largas)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= 1 / np.sqrt(1 + (f / cutoff) ** 4)
    return np.fft.irfft(X, len(x))


def hp_fast(x, cutoff):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= 1 - 1 / np.sqrt(1 + (f / cutoff) ** 4)
    return np.fft.irfft(X, len(x))


def bp_fast(x, lo, hi):
    return lp_fast(hp_fast(x, lo), hi)


def place(buf, sig, t, gain=1.0, pan=0.0):
    i = int(t * SR)
    if i >= len(buf):
        return
    j = min(len(buf), i + len(sig))
    s = sig[: j - i] * gain
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    buf[i:j, 0] += s * l * 1.41
    buf[i:j, 1] += s * r * 1.41


def env_adsr(n, a, d, s, r, sus_len):
    A, D, R = int(a * SR), int(d * SR), int(r * SR)
    S = max(0, n - A - D - R)
    e = np.concatenate([np.linspace(0, 1, A, False), np.linspace(1, s, D, False), np.full(S, s), np.linspace(s, 0, R)])
    return e[:n] if len(e) >= n else np.pad(e, (0, n - len(e)))


def midi(n):
    return 440 * 2 ** ((n - 69) / 12)


# ---------- instrumentos ----------
def kick(power=1.0):
    t = t_arr(0.45)
    f = 45 + 110 * np.exp(-t * 28)
    ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t * 7.5)
    click = rng.standard_normal(len(t)) * np.exp(-t * 300) * 0.25
    return np.tanh((body + click) * 1.8 * power) * 0.9


def clap():
    t = t_arr(0.35)
    n = rng.standard_normal(len(t))
    e = np.zeros(len(t))
    for k, off in enumerate([0, 0.011, 0.022]):
        i = int(off * SR)
        e[i:] += np.exp(-(t[: len(t) - i]) * (120 if k < 2 else 18))
    return bp_fast(n * e, 900, 5000) * 0.55


def hat(open_=False):
    t = t_arr(0.3 if open_ else 0.06)
    n = rng.standard_normal(len(t))
    return hp_fast(n * np.exp(-t * (14 if open_ else 70)), 7000) * (0.22 if open_ else 0.18)


def sub_note(f, d):
    t = t_arr(d)
    s = np.sin(2 * np.pi * f * t) + 0.25 * np.sin(4 * np.pi * f * t)
    e = env_adsr(len(t), 0.005, 0.08, 0.7, 0.06, d)
    return np.tanh(s * 1.5) * e * 0.55


def saw(f, t, detune=0.0):
    ph = (f * (1 + detune) * t) % 1.0
    return 2 * ph - 1


def pad_chord(notes, d, bright=1800):
    t = t_arr(d)
    s = np.zeros(len(t))
    for n in notes:
        f = midi(n)
        for dt in (-0.006, 0.0, 0.007):
            s += saw(f, t, dt)
    s /= len(notes) * 3
    s = lp_fast(s, bright)
    e = env_adsr(len(t), 0.4, 0.3, 0.85, 0.6, d)
    return s * e * 0.32


def pluck(f, d=0.22):
    t = t_arr(d)
    s = saw(f, t) * 0.6 + saw(f * 2, t, 0.003) * 0.3
    s = lp_fast(s * np.exp(-t * 14), 3200)
    return s * 0.22


def riser(d):
    t = t_arr(d)
    n = rng.standard_normal(len(t))
    out = np.zeros(len(t))
    # barrido de banda creciente en 8 tramos
    k = 8
    for i in range(k):
        a, b = i * len(t) // k, (i + 1) * len(t) // k
        out[a:b] = bp_fast(n, 400 + i * 700, 1500 + i * 1500)[a:b]
    return out * (t / d) ** 2 * 0.35


def impact():
    t = t_arr(2.2)
    f = 30 + 70 * np.exp(-t * 9)
    boom = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 2.2)
    noise = lp_fast(rng.standard_normal(len(t)), 1800) * np.exp(-t * 5) * 0.6
    return np.tanh((boom + noise) * 2.2) * 0.8


def whoosh(d=0.55):
    t = t_arr(d)
    n = rng.standard_normal(len(t))
    e = np.sin(np.pi * (t / d) ** 1.4) ** 2
    lo = bp_fast(n, 300, 1400)
    hi = bp_fast(n, 1800, 7000)
    mix = lo * (1 - t / d) + hi * (t / d)
    return mix * e * 0.55


def clank(base=380):
    t = t_arr(1.4)
    partials = [1.0, 2.76, 5.4, 8.93, 13.3]
    s = sum(np.sin(2 * np.pi * base * p * t + i) * np.exp(-t * (3 + i * 2.5)) / (1 + i * 0.6) for i, p in enumerate(partials))
    hit = rng.standard_normal(len(t)) * np.exp(-t * 200) * 0.5
    return (s * 0.35 + hit) * 0.5


def thud():
    t = t_arr(0.3)
    f = 60 + 60 * np.exp(-t * 30)
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 18) + lp_fast(rng.standard_normal(len(t)), 600) * np.exp(-t * 40) * 0.4) * 0.6


def buzzer():
    t = t_arr(0.42)
    s = np.sign(np.sin(2 * np.pi * 98 * t)) * 0.5 + np.sign(np.sin(2 * np.pi * 103 * t)) * 0.5
    s = lp_fast(s, 1600)
    e = env_adsr(len(t), 0.005, 0.05, 0.8, 0.12, 0.42)
    return s * e * 0.32


def ding():
    t = t_arr(1.0)
    s = (np.sin(2 * np.pi * 1318.5 * t) + 0.5 * np.sin(2 * np.pi * 1975.5 * t) * np.exp(-t * 4)) * np.exp(-t * 4.5)
    s2 = np.zeros_like(s)
    d = int(0.09 * SR)
    s2[d:] = (np.sin(2 * np.pi * 1760 * t) * np.exp(-t * 4.5))[: len(t) - d]
    return (s * 0.6 + s2 * 0.5) * 0.25


def tick():
    t = t_arr(0.05)
    return hp_fast(rng.standard_normal(len(t)) * np.exp(-t * 160), 3000) * 0.25


def breath(d=1.1):
    t = t_arr(d)
    n = bp_fast(rng.standard_normal(len(t)), 500, 3500)
    return n * np.sin(np.pi * t / d) ** 2 * 0.12


# ---------- música ----------
music = np.zeros((N, 2))
CHORDS = [[50, 57, 62, 65], [46, 53, 58, 62], [53, 57, 60, 65], [48, 55, 60, 64]]  # Dm Bb F C
ROOTS = [38, 34, 41, 36]
ARP = [[62, 65, 69, 74], [58, 62, 65, 70], [57, 60, 65, 69], [55, 60, 64, 67]]

KICK, CLAP, HAT_C, HAT_O = kick(), clap(), hat(), hat(True)
music_riser = riser(1.0)
place(music, music_riser, 0.0, 0.8)


def section_level(t):
    if t < 1.0:
        return 'pre'
    if t < 5.0:
        return 'intro'
    if t < 47.0:
        return 'full'
    if t < 52.0:
        return 'break'
    if t < 56.0:
        return 'outro'
    return 'end'


bar_len = 4 * BEAT
nbeats = int(DUR / BEAT)
for b in range(nbeats):
    t = b * BEAT
    sec = section_level(t)
    chord_i = int(t // (2 * bar_len)) % 4
    if sec == 'pre' or sec == 'end':
        continue
    if sec == 'intro':
        if b % 2 == 0:
            place(music, KICK, t, 0.9)
        place(music, HAT_C, t + 0.25, 0.6, 0.3)
    elif sec in ('full', 'outro'):
        dark = 32 <= t < 47
        place(music, KICK, t, 1.0)
        if b % 2 == 1:
            place(music, CLAP, t, 0.85, -0.1)
        place(music, HAT_C, t, 0.5, 0.35)
        place(music, HAT_O if b % 4 == 3 else HAT_C, t + 0.25, 0.8, -0.35)
        place(music, HAT_C, t + 0.375, 0.35, 0.4)
        # bajo en corcheas
        r = midi(ROOTS[chord_i])
        place(music, sub_note(r, 0.22), t, 0.9)
        place(music, sub_note(r * (2 if b % 2 else 1), 0.2), t + 0.25, 0.65)
        # arpegio
        if not dark or b % 2 == 0:
            for k in range(2):
                n = ARP[chord_i][(b * 2 + k) % 4]
                place(music, pluck(midi(n + 12 * (1 if k else 0))), t + k * 0.25, 0.9 if not dark else 0.6, -0.5 + k)
    elif sec == 'break':
        if b % 2 == 0:
            place(music, KICK, t, 0.75)
            place(music, KICK, t + 0.18, 0.4)

# pads cada 2 compases (4 s)
for c in range(int(DUR // 4) + 1):
    t = c * 4.0
    sec = section_level(t + 0.1)
    if sec in ('pre', 'end'):
        continue
    bright = {'intro': 900, 'full': 2200, 'break': 700, 'outro': 1500}[sec]
    if 32 <= t < 47:
        bright = 1300
    pc = pad_chord(CHORDS[c % 4], 4.2, bright)
    place(music, pc, t, 1.0, -0.2)
    place(music, pc, t + 0.012, 0.7, 0.4)
# risers antes de las secciones
for t in (4.0, 14.0, 31.0, 46.0, 51.0):
    place(music, riser(1.0), t, 0.7)
# subgraves de impacto musicales
for t in (1.0, 5.0, 15.0, 32.0, 47.0, 52.1, 53.7):
    place(music, impact(), t, 0.6 if t not in (52.1, 53.7) else 0.85)
# fundido final
fade = np.ones(N)
a, b = int(55.5 * SR), int(58.0 * SR)
fade[a:b] = np.linspace(1, 0, b - a) ** 1.5
fade[b:] = 0
music *= fade[:, None]

# ---------- efectos ----------
sfx = np.zeros((N, 2))
for c in (1.5, 2.5, 3.5, 5.0, 15.0, 32.0, 36.6, 41.6, 47.0):
    w = whoosh(0.5)
    place(sfx, w, c - 0.42, 0.8, 0.4 if int(c) % 2 else -0.4)
place(sfx, clank(310), 0.25, 0.9, 0.3)
place(sfx, clank(420), 1.62, 0.7, -0.3)
place(sfx, clank(360), 1.85, 0.5, 0.3)
place(sfx, thud(), 2.72, 0.9, -0.3)
place(sfx, thud(), 3.0, 0.9, 0.3)
place(sfx, impact(), 1.0, 0.7)
place(sfx, impact(), 32.05, 0.55)
place(sfx, impact(), 52.1, 0.6)
place(sfx, impact(), 53.7, 0.6)
for t in (33.5, 38.1, 43.2):
    place(sfx, buzzer(), t, 0.9)
for t in (34.9, 40.0, 45.1):
    place(sfx, ding(), t, 0.9)
for t in (5.4, 8.5, 10.6, 13.2, 15.4, 17.9, 18.6, 20.8, 22.3, 24.1, 28.0):
    place(sfx, tick(), t, 0.8, 0.5)
place(sfx, breath(1.1), 15.25, 1.0)
place(sfx, breath(1.0), 47.0, 0.8)
# golpe de barra al subir (sutil) y pisadas del cierre
place(sfx, clank(300), 29.9, 0.25)


def write(name, x):
    x = np.clip(x, -1, 1)
    data = (x * 32767).astype(np.int16)
    with wave.open(name, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())


m = music / (np.abs(music).max() + 1e-9) * 0.8
s = sfx / (np.abs(sfx).max() + 1e-9) * 0.8
write('music.wav', m)
write('sfx.wav', s)
print('ok', m.shape)
