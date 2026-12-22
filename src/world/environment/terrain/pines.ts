import {
  Box3,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Vector3,
  type Camera,
} from "three";
import type { FacilityView } from "@/world/summit/architecture/visibility";
import { Weather } from "../weather/Weather";
import { landscapeHaze } from "./terrainFinish";
import { randomStream } from "@/world/summit/architecture/geometry";
import { pineAtlas, trunkX, varieties, whorls } from "./pineAtlas";

// The foreground mesh uses a tapering, bent stem and folded, drooping
// boughs. Blend crown and shoot directions for soft lighting across the
// folds. Darken the sheltered inner growth independently of the sun.
function pineGeometry(style: number, near: boolean) {
  const points: number[] = [],
    uvs: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    twigs: number[] = [],
    indices: number[] = [];
  const rand = randomStream(559 + style);
  function vertex(
    p: Vector3,
    normal: Vector3,
    u: number,
    v: number,
    gain: number,
  ) {
    points.push(p.x, p.y, p.z);
    normal.normalize();
    normals.push(normal.x, normal.y, normal.z);
    uvs.push(u, v);
    colors.push(gain, gain, gain);
  }
  function patch(a: number, b: number, c: number, d: number) {
    indices.push(a, b, c, c, b, d);
  }
  if (near) {
    const sides = 8;
    for (let row = 0; row <= 9; row++) {
      const y = row / 9;
      const radius = 0.0105 * (1.02 - y) ** 0.74 * (row === 0 ? 1.52 : 1);
      for (let i = 0; i <= sides; i++) {
        const a = (i * 2 * Math.PI) / sides;
        const d = new Vector3(Math.sin(a), 0, Math.cos(a));
        const p = new Vector3(trunkX(style, y), y, 0).addScaledVector(
          d,
          radius * (1 + 0.13 * Math.sin(3 * a)),
        );
        const k = points.length / 3;
        // Negative V keeps the bark opaque, independent of cutout mip levels.
        vertex(p, d, i / sides, -1 - y, 0.83 + rand() * 0.37);
        if (row && i) patch(k - sides - 2, k - sides - 1, k - 1, k);
      }
    }
    whorls(style, (y, a, span, slope, shade) => {
      const start = new Vector3(trunkX(style, y), y, 0);
      const radial = new Vector3(Math.cos(a), 0, Math.sin(a));
      const lateral = new Vector3(-radial.z, 0, radial.x);
      const curve = 0.05 + 0.2 * rand(),
        wind = 0.34 * (rand() - 0.5);
      const width = 0.36 + 0.22 * rand(),
        tilt = 0.69 * (rand() - 0.5);
      const tile = Math.floor(rand() * 4);
      for (let j = 0; j <= 2; j++) {
        const t = j / 2,
          k = points.length / 3;
        const p = start
          .clone()
          .addScaledVector(radial, span * t)
          .addScaledVector(lateral, span * t * t * wind);
        p.y += span * (slope * t - curve * t * (1 - t) * 2.6);
        for (const side of [-1, 0, 1]) {
          const tip = p
            .clone()
            .addScaledVector(lateral, side * span * width * (1 - 0.26 * t));
          tip.y +=
            span * (side * tilt - 0.31 * Math.abs(side)) * (1 - 0.48 * t);
          const normal = radial
            .clone()
            .multiplyScalar(0.49 + 0.42 * t)
            .addScaledVector(lateral, side * 0.63);
          normal.y = 0.36 + 0.49 * t + 0.25 * y - 0.28 * Math.abs(side);
          vertex(
            tip,
            normal,
            ((tile % 2) + t) * 0.5,
            (Math.floor(tile / 2) + 0.5 + 0.45 * side) * 0.5,
            shade * (0.39 + 0.94 * t + 0.12 * Math.abs(side)),
          );
        }
        if (j)
          for (let i = 0; i < 2; i++)
            patch(k + i - 3, k + i - 2, k + i, k + i + 1);
      }
      // Irregular secondary growth rises through the main frond. Offset
      // each shoot around and along the stem to break up the silhouette.
      const shoot = (twigs.length / 6) % 2 === 0 ? -1 : 1;
      for (const side of [-1, 1]) {
        const t = 0.14 + 0.44 * rand(),
          length = span * (0.37 + 0.35 * rand());
        const base = start.clone().addScaledVector(radial, t * span);
        base.y += span * (slope * t - curve * t * (1 - t) * 2.6);
        const axis = radial
          .clone()
          .addScaledVector(lateral, side * (0.38 + rand()));
        axis.y = slope + 0.67 * (rand() - 0.27);
        axis.normalize();
        const across = new Vector3(-axis.z, 0.84 + rand(), axis.x).normalize();
        const k = points.length / 3;
        for (const f of [0, 1])
          for (const s of [-1, 1]) {
            const point = base
              .clone()
              .addScaledVector(axis, length * f)
              .addScaledVector(across, length * s * 0.5);
            const normal = axis.clone().addScaledVector(across, s * 0.42);
            normal.y += 0.77;
            vertex(
              point,
              normal,
              ((tile % 2) + f) * 0.5,
              (Math.floor(tile / 2) + 0.5 + 0.45 * s) * 0.5,
              shade * (0.47 + 0.81 * f + 0.15 * s),
            );
          }
        // Keep half the shoots on the main mesh, alternating sides
        // up the trunk. Only the other half can fade out with distance.
        const list = side === shoot ? twigs : indices;
        list.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
      }
    });
  } else {
    // A shallow relief across the distant silhouette keeps a rounded light
    // response. These instances face the facility and need just four triangles.
    for (const s of [-1, 0, 1]) {
      const k = points.length / 3;
      for (const h of [0, 1]) {
        const p = new Vector3(s * 0.25, h, s === 0 ? 0 : -0.059);
        const n = new Vector3(s, 0.45 + h * 0.41, 0.84);
        vertex(p, n, (style + (s + 1) * 0.5) / varieties, h, 0.8 + h * 0.46);
      }
      if (k) patch(k - 2, k - 1, k, k + 1);
    }
  }
  const g = new BufferGeometry();
  for (const [name, array] of Object.entries({
    position: points,
    normal: normals,
    color: colors,
    uv: uvs,
  })) {
    g.setAttribute(
      name,
      new Float32BufferAttribute(array, name === "uv" ? 2 : 3),
    );
  }
  g.setIndex(indices.concat(twigs));
  return { geometry: g, base: indices.length, shoots: twigs.length / 6 };
}

export interface Pine {
  x: number;
  y: number;
  z: number;
  height: number;
  near: boolean;
}
export function plantPines(sites: Pine[], weather = new Weather()) {
  const random = randomStream(97);
  const meshes: InstancedMesh<BufferGeometry, MeshLambertMaterial>[] = [];
  const updates: ((camera: Camera, view: FacilityView) => void)[] = [];
  const materials = [false, true].map((near) => {
    const leaves = new MeshLambertMaterial({
      map: pineAtlas(!near),
      side: DoubleSide,
      alphaTest: near ? 0.42 : 0.28,
      vertexColors: true,
    });
    leaves.onBeforeCompile = (shader) => {
      landscapeHaze(shader, weather);
      shader.uniforms.windMotion = { value: weather.motion };
      shader.vertexShader =
        "uniform vec4 windMotion, surfaceWeather;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `
       #include <begin_vertex>
       vec2 root=instanceMatrix[3].xz;
       float phase=dot(root,vec2(.28,.19))+windMotion.x*1.6689711;
       float gust=sin(phase)+.45*sin(2.*phase+position.y*6.);
       // Bend in world space, regardless of each instance's rotation.
       vec2 wind=vec2(1.,.25)*mat2(normalize(instanceMatrix[0].xz),normalize(instanceMatrix[2].xz));
       transformed.xz+=wind*(.001+.007*surfaceWeather.z)*position.y*position.y*(.55+gust);
     `,
        );
      // Preserve outward foliage normals on the back of a two-sided spray.
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
        vec4 spray=texture2D(map,vMapUv);
        float grooves=sin(102.*vMapUv.x + 3.*vMapUv.y);
        vec4 bark=vec4(vec3(.11,.072,.047)*(.9+.18*grooves),1.);
        float snow=surfaceWeather.y*smoothstep(.18,.73,spray.g+.23*grooves);
        spray.rgb=mix(spray.rgb,vec3(.71,.79,.84),snow*.68);
        diffuseColor *= vMapUv.y<0. ? bark : spray;
      `,
        )
        .replace(
          "#include <normal_fragment_begin>",
          "#include <normal_fragment_begin>\n normal *= faceDirection;",
        );
    };
    return leaves;
  });
  const poses = sites.map(({ near, x, y, z, height }) => {
    const width = height * (0.87 + 0.4 * random());
    const angle = near ? random() * Math.PI * 2 : Math.atan2(6 - x, -16 - z);
    const pose = new Matrix4()
      .makeRotationY(angle)
      .scale(new Vector3(width, height, width))
      .setPosition(x, y, z);
    const tint = new Color(0xc8e4ff)
      .lerp(new Color(0xffe8a8), random())
      .multiplyScalar(0.87 + 0.49 * random());
    return { pose, near, tint, style: Math.floor(random() * varieties), x, z };
  });
  for (const near of [false, true])
    for (let style = 0; style < varieties; style++) {
      const batch = poses.filter((p) => p.near === near && p.style === style);
      if (!batch.length) continue;
      const { geometry, base, shoots } = pineGeometry(style, near);
      const trees = new InstancedMesh(
        geometry,
        materials[Number(near)],
        batch.length,
      );
      // Individual crowns by the glass, small stands on the slopes.
      // Keep one instanced draw per style even when several stands show.
      geometry.computeBoundingBox();
      const cells = new Map<
        string,
        { box: Box3; sites: typeof batch; visible: boolean }
      >();
      const box = new Box3();
      batch.forEach((site, i) => {
        const { pose, tint, x, z } = site;
        trees.setMatrixAt(i, pose);
        trees.setColorAt(i, tint);
        const span = Math.hypot(x, z) > 300 ? 120 : 32;
        const key = near
          ? String(i)
          : Math.floor(x / span) + "/" + Math.floor(z / span) + "/" + span;
        let cell = cells.get(key);
        if (!cell)
          cells.set(
            key,
            (cell = { box: new Box3(), sites: [], visible: true }),
          );
        cell.sites.push(site);
        cell.box.union(
          box
            .copy(geometry.boundingBox!)
            .expandByScalar(0.02)
            .applyMatrix4(pose),
        );
      });
      trees.computeBoundingSphere();
      trees.boundingSphere!.radius += 0.5;
      updates.push((camera, view) => {
        let dirty = false,
          nearest = Infinity;
        for (const cell of cells.values()) {
          const visible = view.frustum.intersectsBox(cell.box);
          if (cell.visible !== visible) dirty = true;
          cell.visible = visible;
          // A closer tree leaving the view must not change the detail
          // of the other trees of this species.
          if (near)
            nearest = Math.min(
              nearest,
              cell.box.distanceToPoint(camera.position),
            );
        }
        // Progressively thin just the small secondary shoots. The trunk
        // and all silhouette-forming main boughs remain at every distance.
        if (near) {
          const fraction = Math.max(
            0,
            Math.min(1, (65 - nearest * view.distanceScale) / 32),
          );
          geometry.setDrawRange(0, base + 6 * Math.round(shoots * fraction));
        }
        if (!dirty) return;
        trees.count = 0;
        for (const cell of cells.values())
          if (cell.visible)
            for (const { pose, tint } of cell.sites) {
              trees.setMatrixAt(trees.count, pose);
              trees.setColorAt(trees.count++, tint);
            }
        trees.visible = trees.count > 0;
        trees.instanceMatrix.needsUpdate = true;
        trees.instanceColor!.needsUpdate = true;
      });
      meshes.push(trees);
    }
  return {
    meshes,
    update(camera: Camera, view: FacilityView) {
      for (const update of updates) update(camera, view);
    },
    dispose() {
      for (const mesh of meshes) {
        mesh.dispose();
        mesh.geometry.dispose();
      }
      for (const m of materials) {
        m.map?.dispose();
        m.dispose();
      }
    },
  };
}
