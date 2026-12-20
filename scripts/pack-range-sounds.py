"""Pack the dry mixes for positional playback. Run from the game repo with

../friendslop-audio/.venv/bin/python scripts/generate-impact-sounds.py
../friendslop-audio/.venv/bin/python scripts/pack-range-sounds.py ../friendslop-audio/v2/sounds

For court sounds, extract the approved Basketball-SFX pack into
bench/results/basketball-audio. The game build uses the packed files.
"""

import argparse
import json
from pathlib import Path
import subprocess

import numpy as np
import soundfile as sf

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("sounds", type=Path)
source = parser.parse_args().sounds
root = Path(__file__).resolve().parents[1]
bank = root / "src/audio/range.wav"
sheet = bank.with_suffix(".json")
rate = 44100
gap = np.zeros(rate // 100)
chunks = [gap]
cursor = len(gap)
cues = {}


def attack_db(mono):
    """Loudest 80 ms of K-weighted audio, in dBFS, before spatialization."""
    # BS.1770 shelf and high-pass at the bank's fixed 44.1 kHz. Measure a
    # short window so a long, quiet ring doesn't boost the initial strike.
    def biquad(samples, b0, b1, b2, a1, a2):
        out = np.empty_like(samples)
        x1 = x2 = y1 = y2 = 0.0
        for i, x in enumerate(samples):
            y = b0*x + b1*x1 + b2*x2 - a1*y1 - a2*y2
            out[i] = y
            x2, x1, y2, y1 = x1, x, y1, y
        return out

    shelf = biquad(mono, 1.53084123, -2.650979995, 1.16907908, -1.663655113, 0.712595428)
    weighted = biquad(shelf, 1, -2, 1, -1.989169674, 0.989199036)
    energy = np.r_[0.0, np.cumsum(weighted ** 2)]
    window = min(len(mono), round(rate * 0.08))
    return 10 * np.log10(np.max(energy[window:] - energy[:-window]) / window)


impacts = root / "bench/results/impact-audio/sounds"
court = root / "bench/results/basketball-audio/sounds"
basketball = {
    "floor": "bounce-A-maple.wav",
    "rim": "rim-A-clean-iron.wav",
    "backboard": "backboard-B-heavy-frame.wav",
}
# Append new categories so a rebuild preserves all existing weapon offsets.
original = "bolt brass ceramic concrete pistol plywood rifle shatter slide smg steel".split()
extra = "clatter drum glass metal padded soft splash splinter stone timber tink".split()
for name in original + extra + list(basketball):
    folder = source if name in original else impacts
    if name in basketball:
        folder = court
        takes = list(folder.glob(basketball[name]))
        expected = 1
    else:
        takes = sorted(folder.glob(f"{name}-*.wav"))
        expected = 8 if name in ("pistol", "smg", "rifle") else 3
    if len(takes) != expected:
        parser.error(f"Expected {expected} takes for {name} in {folder}")
    cues[name] = []
    for path in takes:
        samples, hz = sf.read(path, always_2d=True)
        if hz != rate or not len(samples) or not np.isfinite(samples).all():
            parser.error(f"Expected valid {rate} Hz audio in {path}")
        # Web Audio places each mono source in 3D. Preserve the mixer's peak.
        mono = samples.mean(axis=1)
        peak = np.abs(samples).max()
        if name == "brass":
            # Only the first strike. In-game collision times supply each bounce.
            mono = mono[:round(rate * 0.135)]
            t = np.arange(len(mono)) / rate
            # Bright attack, brief inharmonic ring, and no low thud.
            mono = mono - 0.87 * np.roll(mono, 1)
            mono *= 0.4 + 0.6 * np.exp(-t / 0.009)
            ring = np.sin(2 * np.pi * 4160 * t) + 0.43 * np.sin(2 * np.pi * 6385 * t)
            mono += 0.12 * ring * np.exp(-t / 0.022)
            mono[0] = 0
            mono[-441:] *= np.linspace(1, 0, 441)
        mono_peak = np.abs(mono).max()
        if peak >= 1 or not mono_peak:
            parser.error(f"Clipped or silent take in {path}")
        mono *= peak / mono_peak
        cues[name].append([
            round(cursor / rate, 7), round(len(mono) / rate, 7), round(attack_db(mono), 2)
        ])
        chunks.extend([mono, gap])
        cursor += len(mono) + len(gap)

formatted = subprocess.check_output(
    [root / "node_modules/.bin/prettier", "--stdin-filepath", sheet],
    input=json.dumps(cues), text=True,
)
sf.write(bank, np.concatenate(chunks), rate, subtype="PCM_16")
sheet.write_text(formatted)
print(f"Packed {sum(map(len, cues.values()))} takes into {bank.name} ({cursor / rate:.3f}s)")
