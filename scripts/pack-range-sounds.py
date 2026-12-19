"""Pack the dry mixes for positional playback. Run from the game repo with

../friendslop-audio/.venv/bin/python scripts/pack-range-sounds.py ../friendslop-audio/v2/sounds

Only needed when updating the audio. The game build uses the packed files.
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

# Keep the categories in sync with the game mix, even if a take goes missing.
for name in sorted(json.loads(sheet.read_text())):
    takes = sorted(source.glob(f"{name}-*.wav"))
    if len(takes) < 2:
        parser.error(f"Expected at least two takes for {name} in {source}")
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
        cues[name].append([round(cursor / rate, 7), round(len(mono) / rate, 7)])
        chunks.extend([mono, gap])
        cursor += len(mono) + len(gap)

formatted = subprocess.check_output(
    [root / "node_modules/.bin/prettier", "--stdin-filepath", sheet],
    input=json.dumps(cues), text=True,
)
sf.write(bank, np.concatenate(chunks), rate, subtype="PCM_16")
sheet.write_text(formatted)
print(f"Packed {sum(map(len, cues.values()))} takes into {bank.name} ({cursor / rate:.3f}s)")
