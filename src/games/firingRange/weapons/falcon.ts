import { shape, slot, WeaponMesh } from "./weaponMesh";
import { barrel, profile } from "./falconSlide";

export const hammerPivot: [number, number, number] = [
  0,
  -0.006,
  (profile.heel - 0.4) / 1000,
];

// Sweep horizontal oval sections down the grip. The flatter faces up by
// the frame give way to a broad, rounded palm swell below the thumb.
function palm([, w, lo, hi, corner]: number[]) {
  const r = w * corner;
  const arc = (i: number, x: number, z: number) => {
    const a = (Math.PI * i) / 16;
    return [x + r * Math.cos(a), z + r * Math.sin(a)];
  };
  const right = [
    ...Array.from({ length: 9 }, (_, i) => arc(i - 8, w - r, lo + r)),
    ...Array.from({ length: 9 }, (_, i) => arc(i, w - r, hi - r)),
  ];
  return [
    [0, lo],
    ...right,
    [0, hi],
    ...right.toReversed().map(([x, z]) => [-x, z]),
  ];
}

export function falcon(kit: WeaponMesh) {
  const { frameFront } = profile;
  // Wind the cutout opposite the frame so its walls face into the opening.
  const guard = shape([
    [-26, -21],
    [-28, -27, -24, -37],
    [-21, -50, -5, -47],
    [17, -43],
    [20, -39, 15, -28],
    [8, -20, -8, -21],
  ]);
  kit.side(
    "obsidian",
    shape(
      [
        [frameFront, -2],
        [61, -2],
        [58, -48],
        [32, -56],
        [19, -48, 14, -48],
        [-6, -51],
        [-26, -55, -31, -33],
        [-36, -22],
        [-38, -18, -42, -18],
        [frameFront + 4, -18],
        [frameFront, -16],
      ],
      [guard],
    ),
    21,
    1.45,
  );

  // Height below the slide, half-width, front and back depths, curvature.
  kit.shell(
    "obsidian",
    [
      [0.45, 14.1, 11.5, 68, 0.18],
      [1.0, 15.2, 11, 70, 0.19],
      [2.2, 15.9, 11.4, 72, 0.2],
      [5, 16.1, 12.4, 76.5, 0.21],
      [9, 16.3, 13.8, 83, 0.22],
      [12, 16.4, 14.8, 87.5, 0.23],
      [13, 16.4, 15.1, 88.4, 0.24],
      [15, 16.4, 15.7, 88.4, 0.26],
      [16.5, 16.4, 16.2, 87.6, 0.29],
      [18, 16.4, 16.7, 83.2, 0.33],
      [21, 16.4, 17.6, 77, 0.39],
      [25, 16.5, 18.8, 72.5, 0.46],
      [30, 16.6, 20.3, 70, 0.52],
      [36, 16.8, 22, 70, 0.58],
      [43, 17.1, 22.5, 72, 0.63],
      [48, 17.5, 21, 74.5, 0.67],
      [52, 18, 24, 77, 0.68],
      [57, 18.4, 28, 80, 0.69],
      [64, 18.9, 30, 84.5, 0.7],
      [73, 19.5, 30.5, 90, 0.71],
      [81, 19.9, 33, 94.5, 0.72],
      [88, 20, 37.5, 98, 0.72],
      [96, 20, 41, 101, 0.72],
      [106, 19.7, 43, 102, 0.72],
      [118, 19.3, 44, 102, 0.71],
      [128, 18.6, 44.5, 101, 0.68],
      [132, 18, 45, 100, 0.66],
      [133, 17, 46, 99, 0.65],
    ],
    palm,
    "-y",
  );
  kit.shell(
    "graphite",
    [
      [132.5, 17.6, 45.5, 99.5, 0.65],
      [134, 17.7, 45.7, 99, 0.65],
      [138, 17, 48, 96.5, 0.66],
      [140, 15.8, 51, 93, 0.67],
      [141, 14, 54, 90, 0.68],
    ],
    palm,
    "-y",
  );
  // The central silver inlay follows the sloping tail below the hammer.
  kit.side(
    "satin",
    shape([
      [67, -0.9],
      [69, -0.9],
      [88.6, -12.7],
      [88.6, -15.5],
      [86, -16.4],
      [68, -9],
    ]),
    16,
    0.48,
  );
  kit.side(
    "graphite",
    shape([
      [frameFront + 1, -1.5],
      [13, -1.5],
      [18, -14],
      [-26, -15],
      [-31, -19],
      [frameFront + 3, -19],
      [frameFront, -15],
    ]),
    28,
    1.1,
  );
  // One receiver crossing the guard. Its rear edge terminates inside
  // the grip, clear of the exposed side faces.
  kit.side(
    "obsidian",
    shape([
      [-46, -1.4],
      [13, -1.4],
      [34, -49],
      [23, -47],
      [17, -26],
      [12, -19, 2, -18],
      [-25, -18],
      [-25, -9],
      [-29, -5],
      [-46, -5],
    ]),
    28.8,
    0.5,
  );
  kit.side(
    "recess",
    slot(
      profile.guideEnd + 2,
      -2,
      profile.heel - profile.guideEnd - 4,
      1.96,
      0.25,
    ),
    24,
    0.15,
  );
  for (const s of [-1, 1]) {
    for (const z of [frameFront + 5, -49]) {
      kit.side("recess", slot(z, -18, 2.6, 17, 0.3), 1.2, 0.2, s * 14);
      kit.side("gold", slot(z + 0.4, -4, 1.8, 2.8, 0.2), 1, 0.1, s * 14.4);
    }
    kit.side("gold", slot(-25, -17, 5, 0.9), 1, 0.1, s * 15.3);
  }
  kit.side(
    "steel",
    shape([
      [-4, -19],
      [12, -19],
      [11, -27, 7, -30],
      [6, -38, 0, -42],
      [-2, -42],
      [5, -31, -4, -19],
    ]),
    7,
    0.6,
  );

  barrel(kit);
}

export function hammer() {
  const kit = new WeaponMesh({ smoothEdges: true });
  // Draw about the pin so recoil can fold the spur under the slide.
  kit.side(
    "silver",
    shape([
      [-3, 0],
      [-4, 23],
      [-1.5, 24, 0, 26],
      [2.2, 26],
      [6.6, 19],
      [6.6, 17],
      [3, 13],
      [2, 0],
    ]),
    8.1,
    0.75,
  );
  return kit.finish();
}
