"""Pack the dry mixes for positional playback. Run from the game repo with

../friendslop-audio/.venv/bin/python scripts/generate-impact-sounds.py
../friendslop-audio/.venv/bin/python scripts/pack-range-sounds.py ../friendslop-audio/v2/sounds

For court sounds, extract the approved Basketball-SFX pack into
art/audio/basketball-audio. The game build uses the packed files.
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
bank = root / "src/assets/audio/range.wav"
sheet = bank.with_suffix(".json")
rate = 44100
gap = np.zeros(rate // 100)
chunks = [gap]
cursor = len(gap)
cues = {}


def biquad(samples, b0, b1, b2, a1, a2):
    out = np.empty_like(samples)
    x1 = x2 = y1 = y2 = 0.0
    for i, x in enumerate(samples):
        y = b0*x + b1*x1 + b2*x2 - a1*y1 - a2*y2
        out[i] = y
        x2, x1, y2, y1 = x1, x, y1, y
    return out


def attack_db(mono):
    """Loudest 80 ms of K-weighted audio, in dBFS, before spatialization."""
    # BS.1770 shelf and high-pass at the bank's fixed 44.1 kHz. Measure a
    # short window so a long, quiet ring doesn't boost the initial strike.
    shelf = biquad(mono, 1.53084123, -2.650979995, 1.16907908, -1.663655113, 0.712595428)
    weighted = biquad(shelf, 1, -2, 1, -1.989169674, 0.989199036)
    energy = np.r_[0.0, np.cumsum(weighted ** 2)]
    window = min(len(mono), round(rate * 0.08))
    return 10 * np.log10(np.max(energy[window:] - energy[:-window]) / window)


def append(name, mono, peak=0.85):
    global cursor
    mono *= peak / np.abs(mono).max()
    cues.setdefault(name, []).append([
        round(cursor / rate, 7), round(len(mono) / rate, 7), round(attack_db(mono), 2)
    ])
    chunks.extend([mono, gap])
    cursor += len(mono) + len(gap)


impacts = root / "art/audio/impact-audio/sounds"
court = root / "art/audio/basketball-audio/sounds"
basketball = {
    "floor": "bounce-A-maple.wav",
    "rim": "rim-A-clean-iron.wav",
    "backboard": "backboard-B-heavy-frame.wav",
}
# Append new categories so a rebuild preserves all existing weapon offsets.
original = "bolt brass ceramic concrete pistol plywood rifle shatter slide smg steel".split()
extra = "clatter drum glass metal padded soft splash splinter stone timber tink".split()
rifles = []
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
        if peak >= 1 or not np.abs(mono).max():
            parser.error(f"Clipped or silent take in {path}")
        append(name, mono, peak)
        if name == "rifle":
            rifles.append(mono / peak)
        if name == "tink" and path == takes[0]:
            tink = mono / peak


# Rebuild the Summit reel effects dry. The game supplies the room response,
# impact sounds and positioning for every event at playback time.
rng = np.random.default_rng(122619)
# Keep the added high band independent of the other cues' seeded noise.
cracks = np.random.default_rng(122620)


def times(duration):
    return np.arange(round(duration * rate)) / rate


def envelope(t, attack, decay):
    return np.minimum(1, t / attack) * np.exp(-t / decay) * np.minimum(1, (t[-1] - t) / .008)


def sine(cycles):
    return np.sin(2 * np.pi * cycles)


def noise(t, low, high, generator=rng):
    # Second-order Butterworth prototype transformed to a bandpass. Each
    # conjugate pole pair has zeros at DC and Nyquist. Normalize after both.
    lo, hi = np.tan(np.pi * np.array([low, high]) / rate)
    poles = np.roots([1, (hi - lo) * (1 - 1j) / np.sqrt(2), lo * hi])
    samples = generator.standard_normal(len(t))
    for pole in (1 + poles) / (1 - poles):
        samples = biquad(samples, 1, 0, -1, -2 * pole.real, abs(pole)**2)
    return samples / samples.std()


def explosion():
    t = times(2.22)
    low = noise(t, 38, 155)
    mid = noise(t, 155, 950)
    high = noise(t, 950, 8500, cracks)

    # A hard snap and a short tearing sound, then space for the boom.
    crack = (1.6 * high + 1.25 * mid) * envelope(t, .0002, .009)
    crack += .75 * mid * envelope(t, .001, .016)
    crack += .46 * high * envelope(np.maximum(0, t - .011), .0003, .006)

    # Let the pressure wave hit separately. Sweep 136 down to 46 Hz and
    # keep some harmonics and midrange roar audible on small speakers.
    u = np.maximum(0, t - .076)
    phase = 46 * u + 5 * (1 - np.exp(-18 * u))
    body = sine(phase) + .37 * sine(2 * phase) + .18 * sine(3 * phase)
    boom = body * envelope(u, .004, .26)
    boom += .90 * low * envelope(u, .009, .48)
    boom += .65 * mid * envelope(u, .003, .26)
    boom += .18 * high * envelope(u, .002, .12)
    return np.tanh(1.65 * (crack + boom))


def drahov(rifle, generator):
    t = times(.28)
    # The two pressure edges of a short N-wave cut through the muzzle blast.
    width = generator.uniform(.00034, .00046)
    shock = np.where(t < width, 1 - 2 * t / width, 0)
    high = noise(t, 1600, 8800, generator)
    mid = noise(t, 550, 2700, generator)
    crack = 1.3 * shock + high * envelope(t, .00018, .006)
    crack += .55 * mid * envelope(t, .00035, .012)
    crack += .48 * high * envelope(np.maximum(0, t - .004), .0002, .008)

    # Let the crack lead the pitched rifle take, then bring in the low punch.
    blast = np.interp((t - .005) * rate * .84, np.arange(len(rifle)), rifle, left=0, right=0)
    u = np.maximum(0, t - .018)
    phase = 42 * u + 4.1 * (1 - np.exp(-20 * u))
    body = (sine(phase) + .13 * sine(3 * phase)) * envelope(u, .003, .043)
    return np.tanh(crack + 1.05 * blast + .72 * body)


def whoosh(peak):
    t = times(peak + .3)
    air = noise(t, 95, 1700) + .2 * noise(t, 2600, 12000)
    return air * np.exp(-((t - peak) / .09)**2) * np.minimum(1, t / .008)


def pluck(note, duration=.64):
    t = times(duration)
    phase = 440 * 2**((note - 69) / 12) * t
    wave = sine(phase + .34 * sine(2 * phase) * np.exp(-12 * t))
    wave += .35 * sine(2.002 * phase) + .19 * sine(3 * phase) + .14 * sine(4.009 * phase)
    return wave * envelope(t, .005, .125)


def basket():
    cue = np.zeros_like(times(1.69))
    swish = whoosh(.13)
    cue[:len(swish)] += .14 * swish
    for i, note in enumerate([77, 84, 89]):
        tone = pluck(note)
        for delay, level in [(0, 1), (.375, .24), (.75, .115)]:
            start = round((.14 + i * .076 + delay) * rate)
            cue[start:start + len(tone)] += .118 * level * tone
    return cue


for _ in range(3):
    append("explosion", explosion())
    append("throw", whoosh(.075))
append("basket", basket())
tick = pluck(84, .18)
strike = np.interp(np.arange(len(tick)) * 1.96, np.arange(len(tink)), tink, right=0)
append("menu", .057 * tick + .084 * strike)
bolt_shots = np.random.default_rng(122621)
for rifle in rifles:
    append("heavy", drahov(rifle, bolt_shots))

formatted = subprocess.check_output(
    [root / "node_modules/.bin/prettier", "--stdin-filepath", sheet],
    input=json.dumps(cues), text=True,
)
sf.write(bank, np.concatenate(chunks), rate, subtype="PCM_16")
sheet.write_text(formatted)
print(f"Packed {sum(map(len, cues.values()))} takes into {bank.name} ({cursor / rate:.3f}s)")
