"""Sound synthesis shared by the promo video and the website sounds (original, royalty-free)."""
import numpy as np
from scipy.signal import butter, sosfilt

SR = 48000
RNG = np.random.default_rng(7)


def t(n):  # seconds → samples
    return int(round(n * SR))


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], btype="band", fs=SR, output="sos"), x)


def hp(x, f, order=2):
    return sosfilt(butter(order, f, btype="high", fs=SR, output="sos"), x)


def lp(x, f, order=2):
    return sosfilt(butter(order, f, btype="low", fs=SR, output="sos"), x)


def decay(n, tau):
    return np.exp(-np.arange(n) / (tau * SR))


def bell(freq, dur=1.1, amp=1.0):
    n = t(dur); k = np.arange(n) / SR
    tone = (np.sin(2 * np.pi * freq * k) + 0.45 * np.sin(2 * np.pi * freq * 2.01 * k) * decay(n, 0.18)
            + 0.22 * np.sin(2 * np.pi * freq * 3.98 * k) * decay(n, 0.08))
    att = np.minimum(1, np.arange(n) / t(0.004))
    return amp * tone * decay(n, dur / 3.2) * att


def note(f):  # MIDI → Hz
    return 440 * 2 ** ((f - 69) / 12)


# ---------- effects ----------
def sfx_click():
    n = t(0.05)
    noise = bp(RNG.standard_normal(n), 1800, 6000) * decay(n, 0.006)
    k = np.arange(n) / SR
    thump = np.sin(2 * np.pi * 140 * k) * decay(n, 0.012)
    return 0.55 * noise + 0.5 * thump


def sfx_tap():
    n = t(0.08); k = np.arange(n) / SR
    f = 950 * np.exp(-k * 18) + 380
    return 0.3 * np.sin(2 * np.pi * np.cumsum(f) / SR) * decay(n, 0.02)


def sfx_key():
    n = t(0.03)
    g = RNG.uniform(0.7, 1.0)
    lo = RNG.uniform(2500, 3500)
    return 0.32 * g * bp(RNG.standard_normal(n), lo, lo * 2.2) * decay(n, 0.004)


def sfx_whoosh(dur=0.45, up=True, amp=0.35):
    n = t(dur)
    x = RNG.standard_normal(n)
    out = np.zeros(n)
    seg = t(0.02)
    for i in range(0, n, seg):  # sweeping band-pass, segment by segment
        p = i / n if up else 1 - i / n
        c = 400 + 4200 * p
        out[i:i + seg] = bp(x[i:i + seg + 400], c * 0.6, c * 1.4)[: len(out[i:i + seg])]
    env = np.sin(np.pi * np.linspace(0, 1, n)) ** 1.5
    return amp * out * env


def sfx_win():
    out = np.zeros(t(1.6))
    for i, m in enumerate([72, 76, 79, 84]):  # C E G C arpeggio
        b = bell(note(m), 1.2, 0.33)
        s = t(0.075 * i); out[s:s + len(b)] += b[: len(out) - s]
    for _ in range(14):  # sparkle
        s = t(RNG.uniform(0.15, 1.0)); f = RNG.uniform(2600, 5200)
        b = bell(f, 0.25, RNG.uniform(0.04, 0.09)); out[s:s + len(b)] += b[: len(out) - s]
    return out


def sfx_success():
    out = np.zeros(t(1.1))
    for i, m in enumerate([79, 84]):  # G → C "ding-ding"
        b = bell(note(m), 0.9, 0.36)
        s = t(0.11 * i); out[s:s + len(b)] += b[: len(out) - s]
    return out


def sfx_endcard():
    dur = 2.2; n = t(dur); k = np.arange(n) / SR
    pad = sum(np.sin(2 * np.pi * note(m) * k) for m in (48, 55, 60, 64, 67)) / 5
    env = np.minimum(1, k / 0.25) * np.exp(-k / 1.4)
    out = 0.32 * lp(pad, 2500) * env
    for i, m in enumerate([84, 88, 91]):
        b = bell(note(m), 1.4, 0.18); s = t(0.12 + 0.09 * i); out[s:s + len(b)] += b[: n - s]
    return out


def music(total):
    """Light, original 112 bpm groove: C–G–Am–F plucks, soft bass, kick, hats."""
    bpm = 112; beat = 60 / bpm; n = t(total); out = np.zeros(n)
    prog = [(48, [60, 64, 67, 72]), (43, [59, 62, 67, 71]), (45, [60, 64, 69, 72]), (41, [60, 65, 69, 72])]
    def add(sig, at):
        s = t(at)
        if s < n: out[s:s + len(sig)] += sig[: n - s]
    def pluck(f, d=0.32, a=0.11):
        m = t(d); k = np.arange(m) / SR
        w = np.sin(2 * np.pi * f * k) + 0.3 * np.sin(2 * np.pi * 2 * f * k)
        return a * w * decay(m, 0.11) * np.minimum(1, np.arange(m) / 60)
    def kick():
        m = t(0.22); k = np.arange(m) / SR
        f = 55 + 70 * np.exp(-k * 30)
        return 0.2 * np.sin(2 * np.pi * np.cumsum(f) / SR) * decay(m, 0.07)
    def hat():
        m = t(0.04); return 0.05 * hp(RNG.standard_normal(m), 7000) * decay(m, 0.012)
    bar = 4 * beat; i = 0; at = 0.0
    while at < total:
        root, chord = prog[i % 4]
        for b in range(4):
            bt = at + b * beat
            if b in (0, 2): add(kick(), bt)
            add(hat(), bt + beat / 2)
            add(pluck(note(root), 0.5, 0.14), bt) if b in (0, 2) else None
            for e in range(2):  # eighth-note arpeggio
                add(pluck(note(chord[(b * 2 + e) % 4] + 12 * (e % 2 == 1 and b == 3))), bt + e * beat / 2)
        at += bar; i += 1
    return lp(out, 6000)
