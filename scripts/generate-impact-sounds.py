"""Render additional dry layers with the same offline model and v2 mixer as the weapons.

../friendslop-audio/.venv/bin/python scripts/generate-impact-sounds.py
../friendslop-audio/.venv/bin/python scripts/pack-range-sounds.py ../friendslop-audio/v2/sounds

The workshop, model cache and original v2 layers are only needed to rebuild the bank.
"""
from functools import lru_cache
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
WORKSHOP = ROOT.parent / "friendslop-audio"
OUT = ROOT / "bench/results/impact-audio"
sys.path[:0] = [str(WORKSHOP), str(WORKSHOP / "v2")]

import generate
import mix
import numpy as np

generate.ROOT = OUT
generate.BANK = {
    "glass": [1, "A single hard tap on a large thick window pane, short bright glass tick with a clear high ringing tone. The pane stays intact. Dry close mic."],
    "padded": [1, "One heavy sandbag landing on a padded rubber mat with a deep muffled thump, soft fabric movement. Close dry foley."],
    "clatter": [1, "A heavy steel hand tool drops onto a concrete floor once with a chunky metal clack and a brief rattle of loose parts. Close dry foley."],
    "drum": [1, "One hard blow on the side of an empty steel oil drum. Deep hollow metallic bonk with a short resonant tail. Isolated dry recording."],
    "splash": [1, "One small heavy stone plunges into still water with a sharp splash and a few drops falling back into the pool. Close isolated foley."],
    "splinter": [1, "A dry pine plank snaps in half with a sharp splintering crack followed by tearing wood fibers. Single isolated close sound."],
    "stone": [1, "A heavy brick hits a rough stone floor once, solid low clunk with a gritty gravel crunch. Clean dry close foley."],
    "pane": [1, "Resonant high crystalline glass clink as a glass tumbler is struck once, a bright sustained ringing note fading away. Close clean recording."],
    "tear": [1, "Thick dry branches bending and breaking, loud short crunchy crackling sound of wood ripping and splintering apart. Isolated dry foley."],
}


def render():
    sys.argv[1:] = ["--seed", "1261", "--takes", "3"]
    generate.main()


@lru_cache(maxsize=None)
def candidates(name):
    # The workshop keeps earlier prompts in the same preset directory.
    duration, description = generate.BANK[name]
    paths = []
    for info in (OUT / "renders" / name).glob("*/*.json"):
        data = json.loads(info.read_text())
        if (data["model"] == generate.MODEL and data["duration"] == duration
                and data["prompt"] == description + " TrackType: SFX"
                and data["seed"] >= 1261):
            paths.append((data["seed"], info.with_suffix(".wav")))
    return [path for _, path in sorted(paths)]


def source(name, i):
    if name in generate.BANK:
        path = candidates(name)[i]
    elif name == "steel":
        path = WORKSHOP / "v2/sounds" / f"steel-{302+i}.wav"
    else:
        path = mix.layer(name, i)
    return mix.read(path)


# Each contact has a single onset. Physics supplies any subsequent bounces.
# Layers specify source, equalisation, level, length and decay in ms.
BODY = [(0, -60), (70, -8), (190, 3), (640, 0), (3800, -3), (14000, -12)]
KNOCK = ("knock", mix.WEIGHT, -5, 85, 36)
CLICK = ("lock", mix.METAL, -6, 54, 18)
SNAP = ("snap", mix.BITE, -3, 28, 9)
MIXES = {
    "stone": [("stone", BODY, 0, 186, 76), KNOCK],
    "timber": [("timber", BODY, 0, 205, 94), KNOCK],
    "metal": [("steel", mix.METAL, 0, 390, 147), CLICK, KNOCK],
    "clatter": [("clatter", BODY, 0, 280, 109), CLICK, KNOCK],
    "drum": [("drum", BODY, 0, 390, 201), KNOCK],
    "padded": [("padded", BODY, 0, 235, 105), ("knock", mix.WEIGHT, -9, 68, 26)],
    "tink": [("pane", BODY, -7, 315, 145), ("glass", mix.METAL, 0, 150, 100), KNOCK],
    "glass": [("pane", BODY, -4, 410, 230), ("glass", mix.METAL, -2, 130, 90), SNAP, KNOCK],
    "soft": [("padded", BODY, 0, 184, 68), SNAP],
    "splinter": [("splinter", BODY, 0, 410, 202), ("timber", BODY, -4, 95, 35), ("tear", BODY, -3, 330, 201)],
    "splash": [("splash", BODY, 0, 585, None)],
}


def mix_takes():
    sounds = OUT / "sounds"
    sounds.mkdir(exist_ok=True)
    preview = []
    labels = []
    for name, layers in MIXES.items():
        labels.append(f"{sum(map(len, preview))/mix.RATE:.2f}s  {name}")
        for i in range(3):
            out = np.zeros((mix.frames(layers[0][3]), 2))
            for layer, eq, db, ms, decay in layers:
                raw = mix.eq(source(layer, i), eq)
                # Let the fracture propagate after the first crack.
                delay = 48 + 9 * i if layer == "tear" else 0
                mix.add(out, mix.cut(raw, 3, ms, decay), db, delay)
            take = mix.print_mix(out, .32, -3.5)
            mix.save(sounds / f"{name}-{i}.wav", take)
            if i == 0:
                preview.extend([take, np.zeros((mix.frames(330), 2))])
    mix.save(OUT / "preview.wav", np.concatenate(preview))
    (OUT / "preview.txt").write_text("\n".join(labels) + "\n")
    print(f"Mixed {3 * len(MIXES)} impacts in {sounds}")


if __name__ == "__main__":
    render()
    mix_takes()
