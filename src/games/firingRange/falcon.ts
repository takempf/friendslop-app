import { shape, slot, WeaponMesh } from "./weaponMesh";

export function falcon(kit: WeaponMesh) {
  // The guard, undercut, backstrap and dust cover share one outline.
  const guard = shape([
    [-41, -20],
    [-35, -17],
    [8, -17],
    [14, -19, 15, -27],
    [18, -40],
    [18, -45, 12, -46],
    [-31, -46],
    [-41, -45, -41, -36],
  ]);
  kit.side(
    "carbon",
    shape(
      [
        [-122, -2],
        [68, -2],
        [75, -7, 77, -13],
        [59, -14],
        [49, -17, 53, -29],
        [72, -87, 81, -129],
        [24, -133],
        [17, -72],
        [12, -56, 6, -53],
        [-34, -53],
        [-46, -52, -48, -38],
        [-50, -23],
        [-56, -17, -68, -17],
        [-111, -17],
        [-122, -12],
      ],
      [guard],
    ),
    25,
    1.5,
  );
  kit.side(
    "iron",
    shape([
      [-122, -2],
      [66, -2],
      [72, -9],
      [32, -9],
      [23, -13],
      [-37, -13],
      [-49, -9],
      [-121, -9],
    ]),
    30,
    0.9,
  );
  kit.side(
    "steel",
    shape([
      [-12, -17],
      [0, -17],
      [-4, -31, -14, -38],
      [-17, -38],
      [-7, -25, -12, -17],
    ]),
    8,
    0.7,
  );
  kit.side(
    "iron",
    shape([
      [19, -132],
      [80, -129],
      [86, -135],
      [84, -140],
      [19, -140],
      [15, -136],
    ]),
    35,
    1,
  );
  for (const s of [-1, 1]) {
    kit.side(
      "rubber",
      shape([
        [25, -29],
        [39, -25, 48, -39],
        [68, -99, 74, -125],
        [29, -127],
        [24, -96, 20, -62],
        [17, -44, 25, -29],
      ]),
      6,
      2,
      s * 14,
    );
    kit.pin(33, -43, s * 17, 3.2);
    kit.pin(58, -116, s * 17, 3.2);
    kit.pin(-32, -6, s * 15, 2);
    kit.side(
      "recess",
      shape([
        [2, -8],
        [11, -13],
        [37, -12],
        [42, -6],
        [38, -4],
        [9, -5],
      ]),
      3,
      0.6,
      s * 15,
    );
    kit.side("steel", slot(18, -10, 18, 3), 2, 0.4, s * 17);
    kit.side("paint", slot(7, -9, 3, 2), 1, 0.1, s * 17);
  }
  kit.turned("iron", 16, [
    [-126, 5],
    [-140, 5],
    [-140, 8],
    [-138, 9],
    [-36, 9],
  ]);
  kit.turned("recess", 16, [
    [-135.2, 0],
    [-135.2, 5],
  ]);
}

export function slide() {
  const kit = new WeaponMesh();
  // Dropped shoulders leave a pocket for the darker chamber. The shoulder
  // tapers at the nose and again under the back sight.
  kit.shell("chrome", [
    [-135, 12, 3, 26, 3],
    [-131, 15, 1, 30, 5],
    [-113, 16, 0, 31, 5],
    [-47, 16, 0, 31, 5],
    [-44, 16, 0, 24, 3],
    [-6, 16, 0, 24, 3],
    [-3, 16, 0, 32, 5],
    [57, 16, 0, 32, 5],
    [65, 15, 1, 29, 4],
    [68, 13, 3, 25, 3],
  ]);
  kit.shell("steel", [
    [-46, 10, 17, 29, 2],
    [-42, 12, 17, 30, 3],
    [-7, 12, 17, 30, 3],
    [-4, 10, 17, 28, 2],
  ]);
  kit.shell("satin", [
    [-112, 5, 30, 31.8, 0.6],
    [-48, 5, 30, 31.8, 0.6],
  ]);
  const cuts = [];
  for (let z = 21; z <= 50; z += 5)
    cuts.push(
      shape([
        [z, 6],
        [z + 3.4, 6],
        [z + 6.6, 23],
        [z + 3.2, 23],
      ]),
    );
  const grip = shape(
    [
      [15, 4],
      [53, 4],
      [60, 23],
      [58, 25],
      [20, 25],
    ],
    cuts,
  );
  const channel = shape([
    [-124, 9],
    [-119, 19],
    [-59, 19],
    [-53, 13],
    [-58, 9],
  ]);
  for (const s of [-1, 1]) {
    kit.side(
      "iron",
      shape([
        [16, 4],
        [54, 4],
        [59, 24],
        [20, 24],
      ]),
      1.2,
      0.25,
      s * 16,
    );
    kit.side("chrome", grip, 1.25, 0.26, s * 16.8);
    kit.side("satin", channel, 0.6, 0.2, s * 16);
    kit.side("steel", slot(-116, 12, 50, 2), 0.6, 0.15, s * 16.4);
    kit.pin(4, 13, s * 16, 2.6);
  }
  // End plate, extractor and a scalloped notch read from behind.
  kit.rear(
    "iron",
    shape([
      [-10, 2],
      [10, 2],
      [10, 19],
      [6, 24],
      [-6, 24],
      [-10, 19],
    ]),
    3,
    68,
  );
  kit.rear("steel", slot(-7, 5, 14, 13, 3), 2, 69.5);
  kit.turned("recess", 12, [
    [70, 3],
    [71, 3],
    [71, 0],
  ]);
  kit.turned("satin", 12, [
    [70, 1.6],
    [71.6, 1.6],
    [71.6, 0],
  ]);
  kit.rear(
    "iron",
    shape([
      [-14, 30],
      [14, 30],
      [12, 41],
      [5, 41],
      [4, 35],
      [-4, 35],
      [-5, 41],
      [-12, 41],
    ]),
    13,
    52,
    0.8,
  );
  kit.rear(
    "iron",
    shape([
      [-4, 30],
      [4, 30],
      [2, 40],
      [-2, 40],
    ]),
    10,
    -120,
  );
  for (const s of [-1, 1])
    kit.turned(
      "sight",
      38,
      [
        [58, 1.55],
        [59.2, 1.55],
        [59.2, 0],
      ],
      s * 8,
    );
  kit.rear("paint", slot(-1, 34, 2, 5), 1, -114.7, 0.12);
  return kit.finish();
}
