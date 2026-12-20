import {
  Color,
  MathUtils,
  Vector3,
  type MeshStandardMaterial,
  type RectAreaLight,
} from "three";
import {
  BACKBOARD_SQUARE_HEIGHT,
  BACKBOARD_SQUARE_STROKE,
  BACKBOARD_SQUARE_WIDTH,
  BALL_COUNT,
  BALL_RADIUS,
  BOARD_HEIGHT,
  BOARD_THICKNESS,
  BOARD_WIDTH,
  BOARD_Y,
  RIM_Y,
} from "@/constants/basketball";
import { getPlayerColor, getPlayerLightColor } from "@/utils/colors";

const inset = 0.04;
const width = BOARD_WIDTH - 2 * inset;
const height = BOARD_HEIGHT - 2 * inset;
const corner = 0.045;
const goalY = RIM_Y - BOARD_Y;
const reach = Math.hypot(width / 2, height / 2 - goalY);
const hitDuration = 0.9;
const fillDuration = 0.72;
const scoreDuration = 2.5;

// Let the fill light the bottom of the board before the first dark ring.
const ringDelay = 0.3;
const ringSpeed = 20; // LED cells per second

function easeInOutCirc(t: number) {
  return t < 0.5
    ? (1 - Math.sqrt(1 - (2 * t) ** 2)) / 2
    : (1 + Math.sqrt(1 - (2 * t - 2) ** 2)) / 2;
}

// Use the same local metres as the board collider. A cell switches as a unit,
// while light scattered through the smoked cover varies continuously.
const leds = /* glsl */ `
  uniform int hitCount;
  uniform vec3 hits[${BALL_COUNT}]; // centre.xy, brightness
  uniform vec3 hitColors[${BALL_COUNT}];
  uniform vec3 scoreColor;
  uniform float ringCount;
  uniform float ringRadius;
  uniform float fillRadius;
  uniform float night;

  float roundedEdge(vec2 p, vec2 halfSize, float radius) {
    vec2 q = abs(p) - (halfSize - radius);
    return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - radius;
  }

  // Fit the grid to the paint centreline. Each side runs halfway between
  // two rows or columns, keeping the bottom of the paint at rim height.
  const vec2 target = vec2(0., ${goalY + BACKBOARD_SQUARE_HEIGHT / 2});
  const vec2 targetCell = vec2(0., -4.5);
  const vec2 span = vec2(13., 10.);
  const vec2 pitch = vec2(${BACKBOARD_SQUARE_WIDTH - BACKBOARD_SQUARE_STROKE},
                          ${BACKBOARD_SQUARE_HEIGHT - BACKBOARD_SQUARE_STROKE}) / span;

  float cellsFromPaint(vec2 grid) {
    vec2 sides = abs(grid - targetCell) - .5 * span;
    return abs(max(sides.x, sides.y));
  }

  bool scoreRing(vec2 id) {
    // Measure from the bottom centre LED. Each dark row trails the previous
    // one by four cells, leaving three lit cells between successive rings.
    const float spacing = 4.;
    float behind = floor(ringRadius - distance(id, vec2(0., -11.)) + .5);
    return behind >= 0. && behind < spacing * ringCount && mod(behind, spacing) == 0.;
  }

  vec3 boardLight(vec2 p, vec2 cell, float lens, float halo, float screen, float housing) {
    if (hitCount == 0 && fillRadius == 0.) return vec3(0.);
    vec3 light = vec3(0.);
    vec3 bounce = vec3(0.);
    float bloom = mix(.13, .25, night) * halo;
    if (fillRadius > 0.) {
      vec2 goal = vec2(0., ${goalY});
      float wave = fillRadius - distance(cell, goal);
      float fill = smoothstep(-.055, .055, wave);
      float crest = 1. - smoothstep(0., .19, abs(wave));
      float front = fillRadius - distance(p, goal);
      float wash = smoothstep(-.18, .1, front);
      light = scoreColor * (.2 * scoreColor * wash + fill * (lens * (.86 + .85 * crest) + bloom));
      bounce = scoreColor * smoothstep(-.35, .13, front);
    }
    for (int i = 0; i < ${BALL_COUNT}; ++i) {
      if (i >= hitCount) break;
      float d = distance(cell, hits[i].xy) / ${BALL_RADIUS};
      float spot = 1. - smoothstep(.75, .99, d);
      vec2 offset = (p - hits[i].xy) / ${BALL_RADIUS};
      float d2 = dot(offset, offset);
      float wash = .62 * exp(-1.32 * d2) + mix(.065, .14, night) * exp(-.52 * d2);
      vec3 tint = hitColors[i];
      light += hits[i].z * (tint * tint * wash + ((1.12 * tint + .065) * lens + tint * bloom) * spot);
      bounce += hits[i].z * tint * exp(-.29 * d2);
    }
    return screen * light + housing * bounce * mix(.017, .05, night);
  }
`;

type Impact = { x: number; y: number; color: Color; age: number };

// Approximate all lit patches with one rectangle. Weight by emitted power so
// an old impact fades out of the light smoothly, even during a bank shot.
function createEmitter() {
  const color = new Color(0);
  let flux = 0,
    x = 0,
    y = 0,
    xx = 0,
    yy = 0;

  function add(
    cx: number,
    cy: number,
    radius: number,
    tint: Color,
    intensity: number,
  ) {
    const left = Math.max(-width / 2, cx - radius);
    const right = Math.min(width / 2, cx + radius);
    const bottom = Math.max(-height / 2, cy - radius);
    const top = Math.min(height / 2, cy + radius);
    const w = right - left,
      h = top - bottom;
    const u = (right + left) / 2,
      v = (top + bottom) / 2;
    const weight = intensity * w * h;
    flux += weight;
    color.r += weight * tint.r;
    color.g += weight * tint.g;
    color.b += weight * tint.b;
    x += weight * u;
    y += weight * v;
    // A uniform rectangle has variance width² / 12 along its horizontal axis.
    xx += weight * (w * w + 12 * u * u);
    yy += weight * (h * h + 12 * v * v);
  }

  function apply(lamp: RectAreaLight) {
    lamp.intensity = 0;
    if (!flux) return;
    x /= flux;
    y /= flux;
    lamp.width = Math.min(width, Math.sqrt(xx / flux - 12 * x * x));
    lamp.height = Math.min(height, Math.sqrt(yy / flux - 12 * y * y));
    const dx = (width - lamp.width) / 2,
      dy = (height - lamp.height) / 2;
    lamp.position.x = MathUtils.clamp(x, -dx, dx);
    lamp.position.y = MathUtils.clamp(y, -dy, dy);
    lamp.color.copy(color).multiplyScalar(1 / flux);
    lamp.intensity = Math.min(12, flux / (lamp.width * lamp.height));
    flux = x = y = xx = yy = 0;
    color.setRGB(0, 0, 0);
  }
  return { add, apply };
}

export function createBackboardDisplay() {
  const emitter = createEmitter();
  const impacts: Impact[] = [];
  const hits = Array.from({ length: BALL_COUNT }, () => new Vector3());
  const hitColors = Array.from({ length: BALL_COUNT }, () => new Color());
  const hitCount = { value: 0 };
  const fillRadius = { value: 0 };
  const ringCount = { value: 0 };
  const ringRadius = { value: 0 };
  const night = { value: 0 };
  const scoreColor = new Color(0);
  const scorer = new Color();
  let scoreAge = scoreDuration;

  function compile(
    shader: Parameters<MeshStandardMaterial["onBeforeCompile"]>[0],
  ) {
    Object.assign(shader.uniforms, {
      hits: { value: hits },
      hitColors: { value: hitColors },
      hitCount,
      fillRadius,
      ringCount,
      ringRadius,
      night,
      scoreColor: { value: scoreColor },
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBoard;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvBoard = position;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vBoard;
        ${leds}`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        vec2 p = vBoard.xy;
        float edge = roundedEdge(p, vec2(${width / 2}, ${height / 2}), ${corner});
        float aa = max(.0001, .5 * fwidth(edge));
        float front = step(vBoard.z, 0.);
        float screen = front * (1. - smoothstep(-aa, aa, edge));
        float rail = smoothstep(.028-aa, .031+aa, edge);
        // Light leaks softly around the lip, dying away across the back cover.
        float housing = (1. - screen) * (1. - smoothstep(.025, .26, abs(edge)))
                      * mix(.45, 1., rail) * (1. - .65 * smoothstep(0., .057, vBoard.z));
        float seal = 1. - smoothstep(.002-aa, .006+aa, abs(edge));
        diffuseColor.rgb *= 1. - .8 * seal * front;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.086,.104,.132), rail);
        float joint = abs(vBoard.z - ${BOARD_THICKNESS * 0.44});
        diffuseColor.rgb *= 1. - .78 * rail * (1. - smoothstep(.001,.003+fwidth(joint),joint));

        // Keep the diffuser continuous across all 41 by 23 cells.
        vec2 grid = (p - target) / pitch + targetCell;
        vec2 id = clamp(floor(grid + .5), vec2(-20., -11.), vec2(20., 11.));
        vec2 cell = target + (id - targetCell) * pitch;
        // Omit whole LEDs and let light from their neighbours spill into the gap.
        float diode = step(1., cellsFromPaint(id));
        float spread = smoothstep(0., 1.5, cellsFromPaint(grid));
        float r = length((p - cell) / pitch.y);
        vec2 footprint = fwidth(grid);
        float pixel = max(footprint.x, footprint.y);
        float blur = .075 + .45 * pixel;
        float lens = 1. - smoothstep(.303 - blur, .303 + blur, r);
        // A second, wider lobe spreads each active LED into its surroundings.
        // Filter both lobes together when a lens is smaller than a pixel.
        float distant = smoothstep(.25, .65, pixel);
        lens = diode * mix(lens, .29, distant);
        float halo = diode * mix(1. - smoothstep(.19, .61, r), .51, distant);
        vec3 smoke = vec3(.013, .015, .013) + vec3(.018,.022,.022) * smoothstep(-.35, .5, p.y);
        diffuseColor.rgb += screen * (smoke + lens * vec3(.044,.049,.05));`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, .36, rail);`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, .45, rail);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        // Keep the dark lenses and diffuser visible beneath the score.
        if (ringCount > 0. && scoreRing(id)) screen = 0.;
        totalEmissiveRadiance += boardLight(p, cell, lens, halo, screen * spread, housing);`,
      );
  }

  function hit(x: number, y: number, index: number) {
    if (impacts.length === BALL_COUNT) impacts.pop();
    impacts.unshift({ x, y, color: new Color(getPlayerColor(index)), age: 0 });
  }

  function score(index: number, points?: 2 | 3) {
    scoreAge = 0;
    scorer.set(getPlayerLightColor(index));
    ringCount.value = points ?? 0;
  }

  function clear() {
    impacts.length = 0;
    scoreAge = scoreDuration;
  }

  function update(dt: number, spill: RectAreaLight, darkness = 0) {
    if (
      !impacts.length &&
      !hitCount.value &&
      scoreAge >= scoreDuration &&
      !fillRadius.value
    )
      return;
    night.value = darkness;
    for (let i = 0; i < impacts.length; i++) {
      const impact = impacts[i];
      impact.age += dt;
      if (impact.age >= hitDuration) {
        impacts.length = i;
        break;
      }
      hits[i].set(
        impact.x,
        impact.y,
        1 - MathUtils.smoothstep(impact.age, 0.14, hitDuration),
      );
      hitColors[i].copy(impact.color);
      emitter.add(
        impact.x,
        impact.y,
        BALL_RADIUS * 1.2,
        impact.color,
        (6 + 3 * night.value) * hits[i].z,
      );
    }
    hitCount.value = impacts.length;
    scoreAge += dt;
    if (scoreAge < scoreDuration) {
      const radius = MathUtils.lerp(
        0.04,
        reach + 0.2,
        easeInOutCirc(MathUtils.clamp(scoreAge / fillDuration, 0, 1)),
      );
      const power = 1 - MathUtils.smoothstep(scoreAge, 1.25, scoreDuration);
      fillRadius.value = radius;
      ringRadius.value = (scoreAge - ringDelay) * ringSpeed;
      scoreColor.copy(scorer).multiplyScalar(power);
      emitter.add(0, goalY, radius, scorer, (3.1 + 1.5 * night.value) * power);
    } else {
      fillRadius.value = 0;
      ringCount.value = 0;
    }
    emitter.apply(spill);
  }

  return { compile, hit, score, clear, update };
}
