"""
Builds the site's game sounds (same synth as the promo video) into public/assets/audio/.
  python3 tools/make-sounds.py
Needs numpy, scipy and ffmpeg. Output: music-loop.mp3, sfx-click.mp3, sfx-win.mp3, sfx-claim.mp3
"""
import os, subprocess, sys
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import synth as S  # same functions used for the promo video

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "assets", "audio")
SR = S.SR

def write_mp3(x, name, kbps=96):
    x = x / max(1e-9, np.abs(x).max()) * 0.89
    raw = x.astype(np.float32).tobytes()
    path = os.path.join(OUT, name)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-",
                    "-c:a", "libmp3lame", "-b:a", f"{kbps}k", "-ar", "44100", path], input=raw, check=True)
    print(name, f"{os.path.getsize(path)/1024:.0f} KB")

# Seamless music loop: 8 bars at 112 bpm. Render with extra tail, then fold the
# tail back onto the start so notes ringing over the loop point continue naturally.
bars = 8
L = bars * 4 * 60 / 112
full = S.music(L + 2.0)
n = S.t(L)
loop = full[:n].copy()
loop[: len(full) - n] += full[n:]
write_mp3(loop, "music-loop.mp3", 112)

pad = lambda x, s=0.05: np.concatenate([x, np.zeros(S.t(s))])
write_mp3(pad(S.sfx_click()), "sfx-click.mp3", 64)
write_mp3(S.sfx_win(), "sfx-win.mp3", 96)
write_mp3(S.sfx_success(), "sfx-claim.mp3", 96)
print("loop length", round(L, 4), "s")
