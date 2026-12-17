import { shape, slot, WeaponMesh } from "./weaponMesh";

export function cmp(kit: WeaponMesh) {
  // Soft corners of the polymer shell roll into a narrower nose and tail.
  kit.shell(
    "shell",
    [
      [-256, 17, -6, 36, 8],
      [-246, 24, -14, 43, 13],
      [-227, 26, -16, 46, 15],
      [75, 26, -16, 46, 15],
      [92, 24, -14, 42, 13],
      [101, 18, -10, 36, 9],
    ],
    ([, w, b, t, r]) => {
      const inset = r * 0.29;
      return [
        [w - r, b],
        [w - inset, b + inset],
        [w, b + r],
        [w, t - r],
        [w - inset, t - inset],
        [w - r, t],
        [-w + r, t],
        [-w + inset, t - inset],
        [-w, t - r],
        [-w, b + r],
        [-w + inset, b + inset],
        [-w + r, b],
      ];
    },
  );
  kit.turned("iron", 16, [
    [-290, 6],
    [-315, 6],
    [-315, 12],
    [-312, 15],
    [-299, 15],
    [-298, 13],
    [-293, 13],
    [-291, 15],
    [-280, 15],
    [-276, 11],
    [-267, 11],
    [-264, 19],
    [-251, 19],
  ]);
  kit.turned("recess", 16, [
    [-293, 0],
    [-293, 7],
  ]);

  // Grip-fed silhouette, continuous guard, recessed finger rest and swept heel.
  const opening = shape([
    [-64, -26],
    [-54, -21],
    [1, -21],
    [9, -25],
    [14, -47],
    [14, -53, 9, -54],
    [-46, -54],
    [-54, -54, -58, -46],
  ]);
  kit.side(
    "carbon",
    shape(
      [
        [-240, -6],
        [83, -6],
        [76, -21, 54, -23],
        [47, -25, 52, -39],
        [75, -117],
        [18, -123],
        [15, -102],
        [11, -60, 2, -60],
        [-56, -60],
        [-69, -59, -77, -43],
        [-85, -34, -102, -34],
        [-206, -34],
        [-220, -36, -220, -48],
        [-234, -48],
        [-241, -30],
      ],
      [opening],
    ),
    35,
    2,
  );
  kit.side(
    "iron",
    shape([
      [-20, -21],
      [-5, -21],
      [-10, -38, -24, -44],
      [-27, -43],
      [-13, -30, -20, -21],
    ]),
    9,
    1,
  );
  kit.side(
    "recess",
    shape([
      [24, -114],
      [67, -111],
      [85, -177],
      [39, -181],
    ]),
    30,
    2,
  );
  kit.side(
    "carbon",
    shape([
      [35, -175],
      [85, -171],
      [90, -181],
      [39, -185],
    ]),
    35,
    1,
  );

  const vents = [];
  for (let z = -221; z < -115; z += 19)
    vents.push(
      shape([
        [z, 5],
        [z + 9, 5],
        [z + 15, 24],
        [z + 6, 24],
      ]),
    );
  const surround = shape(
    [
      [-230, 0],
      [-123, 0],
      [-109, 13],
      [-102, 28],
      [-224, 28],
      [-230, 20],
    ],
    vents,
  );
  const rail = shape(
    [
      [-100, 1],
      [-82, 28],
      [68, 28],
      [76, 21],
      [76, 4],
      [69, 1],
    ],
    [slot(-61, 10, 93, 10), slot(46, 10, 16, 10)],
  );
  for (const s of [-1, 1]) {
    kit.side("recess", slot(-224, 3, 116, 23, 3), 1, 0.2, s * 26);
    kit.side("shell", surround, 3.4, 1, s * 27);
    kit.side("recess", slot(-64, 8, 130, 14), 1, 0.2, s * 26);
    kit.side("carbon", rail, 2.8, 0.8, s * 27);
    kit.side("steel", slot(-49, 12, 60, 6), 1, 0.3, s * 26.6);
    kit.side("paint", slot(49, 13, 10, 4), 1, 0.2, s * 26.6);
    kit.pin(-79, 9, s * 28.6);
    kit.side(
      "rubber",
      shape([
        [27, -37],
        [41, -41],
        [60, -107],
        [26, -111],
        [19, -62],
      ]),
      6,
      1.6,
      s * 19,
    );
    kit.pin(36, -91, s * 22);
    kit.side(
      "rubber",
      shape([
        [-220, -17],
        [-98, -17],
        [-113, -30],
        [-210, -30],
      ]),
      5,
      1.5,
      s * 19,
    );
    for (let z = -206; z < -118; z += 12)
      kit.side("recess", slot(z, -27, 3, 7), 1, 0.2, s * 21.5);
  }
  kit.side(
    "steel",
    shape([
      [5, 11],
      [20, 11],
      [24, 16],
      [19, 21],
      [7, 21],
    ]),
    6,
    0.7,
    -28,
  );

  // The sight bridge is pierced all the way through. The rear aperture has
  // a narrow painted stripe either side of the opening.
  const slots = [];
  for (let z = -175; z < -65; z += 26) slots.push(slot(z, 48, 17, 5, 2));
  kit.side(
    "iron",
    shape(
      [
        [-216, 44],
        [-207, 55],
        [28, 55],
        [52, 44],
      ],
      slots,
    ),
    25,
    0.8,
  );
  kit.rear(
    "shell",
    shape(
      [
        [-21, 50],
        [21, 50],
        [21, 78],
        [15, 85],
        [-15, 85],
        [-21, 78],
      ],
      [slot(-16, 59, 32, 21, 6)],
    ),
    19,
    -21,
    1.1,
  );
  kit.rear("steel", slot(-11, 52, 22, 3), 2, -11, 0.25);
  for (const x of [-18, 18])
    kit.rear("sight", slot(x - 1, 60, 2, 7), 1.2, -11, 0.15);
  kit.rear(
    "iron",
    shape([
      [-10, 54],
      [10, 54],
      [4, 61],
      [2, 72],
      [-2, 72],
      [-4, 61],
    ]),
    11,
    -196,
    0.7,
  );
  kit.rear("paint", slot(-1.4, 65, 2.8, 6), 1, -190.25, 0.1);

  // Recessed return track down the spine, with a thumb pad on the tail.
  kit.top("recess", slot(-7, -192, 14, 175, 3), 1, 55.5, 0.25);
  kit.top("steel", slot(-2, -188, 4, 160), 1, 56, 0.25);
  kit.top(
    "carbon",
    shape(
      [
        [-11, -9],
        [11, -9],
        [11, 22],
        [7, 28],
        [-7, 28],
        [-11, 22],
      ],
      [slot(-6, 0, 12, 23, 3)],
    ),
    2,
    55.6,
    0.7,
  );
  kit.top("recess", slot(-5, 1, 10, 21, 2), 0.8, 55.5, 0.2);
  kit.top("paint", slot(-3, 12, 6, 8, 1), 0.7, 56, 0.15);
  kit.top(
    "rubber",
    shape([
      [-11, 49],
      [11, 49],
      [11, 77],
      [8, 82],
      [-8, 82],
      [-11, 77],
    ]),
    3,
    46,
    0.8,
  );
  for (const z of [55, 62, 69, 76])
    kit.top("carbon", slot(-8, z, 16, 2.7), 1.8, 47.8, 0.4);
  kit.rear("iron", slot(-14, 20, 28, 12, 3), 2, 101, 0.5);
  kit.rear("steel", slot(-9, 23, 18, 5, 2), 1, 102, 0.3);

  // Recessed telescoping arm and contoured butt pad.
  kit.side(
    "iron",
    shape(
      [
        [86, 21],
        [224, 21],
        [238, 9],
        [231, -19],
        [82, -9],
      ],
      [slot(116, 0, 90, 12)],
    ),
    24,
    1.8,
  );
  kit.side(
    "shell",
    shape([
      [211, 17],
      [225, 32],
      [240, 33],
      [255, -74],
      [239, -82],
      [224, -71],
    ]),
    37,
    3,
  );
  kit.side(
    "rubber",
    shape([
      [241, 34],
      [251, 34],
      [268, -75],
      [257, -78],
    ]),
    42,
    1.6,
  );
}
