import {
  type BufferGeometry,
  Color,
  CylinderGeometry,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  ShaderMaterial,
  Sphere,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
} from "three";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { LAB, POOL } from "@/constants/lab";
import {
  reflectionQuality,
  roomProjection,
  type RoomProbe,
} from "@/world/summit/materials/reflections";
import type { FacilityView } from "@/world/summit/architecture/visibility";
import { props, type Model } from "./propBodies";
import { type PropWorld } from "./PropWorld";
import { crateFaces, crateHalf, thickness, type PanelState } from "./crate";
import { boltBatch, drumMesh, propGeometry } from "./models";
import { drumMaterials } from "./drum";
import { BlastEffects } from "./BlastEffects";
import { grainOffset } from "./plywood";
import { shadeWoodImpact } from "./woodImpact";
import { holeBatch } from "@/gameplay/impacts/bulletHoles";
import { GlassMarks } from "@/gameplay/impacts/glassMarks";
import { prewarmImpact } from "@/gameplay/impacts/prewarmImpact";
import { fitMark, WrappedMarks } from "@/gameplay/impacts/wrappedMarks";
import { breakDepth, stoneBreakBatch } from "@/gameplay/impacts/stoneBreaks";

function waterSurface(probe: RoomProbe) {
  const waves = Array.from({ length: 6 }, () => new Vector4(0, 0, -10, 0));
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      ...probe.uniforms,
      reflectionQuality,
      clockTime: { value: 0 },
      waves: { value: waves },
    },
    vertexShader: `
      varying vec3 surface;
      void main(){
        surface = (modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(surface,1.);
      }`,
    fragmentShader: `
      ${roomProjection}
      uniform vec4 waves[6];
      uniform float clockTime;
      varying vec3 surface;
      void main(){
        vec2 p=surface.xz;
        vec2 slope=.012*sin(p*vec2(5.,6.)+clockTime*1.75)+.009*cos(p.yx*9.-clockTime*2.2);
        float foam=0.;
        for(int i=0;i<6;i++){
          float age=clockTime-waves[i].z;
          if(age<0. || age>2.)continue;
          vec2 d=p-waves[i].xy;
          float r=length(d);
          float t=r-age*2.1;
          float strength=waves[i].w*exp(-t*t*4.-age*1.8);
          slope+=.21*d/max(.01,r)*sin(t*17.)*strength;
          foam+=strength*.47;
        }
        vec3 view=normalize(surface-cameraPosition);
        vec3 normal=normalize(vec3(slope.x,1.,slope.y));
        vec3 ray=reflect(view,normal);

        float fresnel=.09+.72*pow(1.-clamp(dot(-view,normal),0.,1.),3.);
        vec3 reflection=vec3(.075,.17,.22);
        if (reflectionQuality>0.) {
          vec2 uv=roomHit(surface,ray,.012).xy;
          reflection=textureLod(roomAtlas,uv,reflectionQuality<3.?3.:1.55).rgb;
        }
        vec3 tint=mix(vec3(.015,.18,.225),reflection*1.65,fresnel);
        gl_FragColor=vec4(tint+vec3(foam),.58+.38*fresnel);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(
    new PlaneGeometry(POOL.halfX * 2, POOL.halfZ * 2),
    material,
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(POOL.x, POOL.water, POOL.z);
  let slot = 0;
  function splash(p: Vector3, speed: number) {
    waves[slot++ % waves.length].set(
      p.x,
      p.z,
      material.uniforms.clockTime.value,
      Math.min(1, speed * 0.24),
    );
  }
  return { mesh, splash };
}

// Each model is uploaded once. A reset replaces the Rapier bodies while
// preserving all GPU resources, including the room's reflection atlas.
export function createDisplay(
  propsWorld: PropWorld,
  probe: RoomProbe,
  environment?: Texture,
) {
  const group = new Group();
  propsWorld.wood.prewarm(group);
  const water = waterSurface(probe);
  const holes = holeBatch(propsWorld.markLimit);
  const drums = drumMaterials();
  const blasts = new BlastEffects(
    propsWorld.parts.filter((p) => p.model === "explosive").length,
  );
  group.add(blasts);
  const batches = new Map<
    Model,
    InstancedMesh<ReturnType<typeof propGeometry>, MeshStandardMaterial>
  >();
  const distantDrums = new Map<
    Model,
    InstancedMesh<BufferGeometry, MeshStandardMaterial>
  >();
  const slots = propsWorld.parts.map(({ model, board }) => {
    let mesh = batches.get(model);
    if (!mesh) {
      const metal = model === "pendulum";
      const material =
        model === "drum" || model === "explosive"
          ? drums[model]
          : new MeshStandardMaterial({
              vertexColors: true,
              roughness: metal ? 0.36 : 0.77,
              metalness: metal ? 0.37 : 0,
              map:
                model === "brick"
                  ? probe.floor
                  : model === "crate" || board
                    ? propsWorld.wood.veneer
                    : null,
            });
      mesh = new InstancedMesh(
        propGeometry(model),
        material,
        propsWorld.parts.filter((p) => p.model === model).length,
      );
      mesh.name = "props:" + model;
      if (model === "drum" || model === "explosive") {
        const far = new InstancedMesh(drumMesh(true), material, mesh.count);
        far.name = mesh.name + ":distant";
        far.count = 0;
        distantDrums.set(model, far);
        group.add(far);
      }
      if (board || model === "crate") {
        material.normalMap = holes.material.normalMap;
        // Shift the grain by stable prop ID, even when a neighbour leaves
        // the batch after taking damage.
        material.onBeforeCompile = (shader) => {
          shader.vertexShader =
            "attribute vec2 grainOffset;\n" +
            shader.vertexShader.replace(
              "#include <uv_vertex>",
              "#include <uv_vertex>\nvMapUv += grainOffset;",
            );
          shadeWoodImpact(shader);
        };
        mesh.geometry.setAttribute(
          "grainOffset",
          new InstancedBufferAttribute(new Float32Array(mesh.count * 2), 2),
        );
      }
      mesh.count = 0;
      batches.set(model, mesh);
      group.add(mesh);
    }
    return mesh;
  });
  const allBatches = [...batches.values(), ...distantDrums.values()];
  const distant = new Set<number>();
  // Undamaged cases stay in the shared batch. Only rebuild an individual
  // shell on a hit, keeping its holes and fasteners attached as it moves.
  type Batch = (typeof slots)[number];
  const damaged = new Map<
    number,
    { mesh: Batch; revision: number; panels: PanelState[] }
  >();
  function refresh(mesh: Batch) {
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) return;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
  function clearDamage(id: number) {
    const item = damaged.get(id);
    if (!item) return;
    item.mesh.removeFromParent();
    item.mesh.geometry.dispose();
    item.mesh.dispose();
    damaged.delete(id);
  }
  function woodMesh(
    id: number,
    model: Model,
    panels: PanelState[],
    singleFace?: number,
  ) {
    const revision = panels.reduce((n, sheet) => n + sheet.damage, 0);
    const item = damaged.get(id);
    if (!revision) {
      if (item) clearDamage(id);
      return slots[id];
    }
    if (item?.revision === revision && item.panels === panels) return item.mesh;
    if (item) clearDamage(id);
    const mesh = new InstancedMesh(
      propGeometry(model, panels, singleFace),
      slots[propsWorld.sourceId(id)].material,
      1,
    );
    mesh.geometry.setAttribute(
      "grainOffset",
      new InstancedBufferAttribute(new Float32Array(2), 2),
    );
    mesh.name = "props:" + model + ":" + id;
    damaged.set(id, { mesh, revision, panels });
    group.add(mesh);
    return mesh;
  }
  const cable = new Mesh(
    new CylinderGeometry(0.041, 0.041, 1, 10),
    new MeshStandardMaterial({
      color: 0x28303c,
      roughness: 0.41,
      metalness: 0.52,
    }),
  );
  const pivot = new Vector3(...LAB.pivot);
  const up = new Vector3(0, 1, 0),
    axis = new Vector3();
  const pose = new Object3D();
  // The selected instance may move within its batch as neighbours are culled.
  const selected = {
    id: -1,
    geometry: null as BufferGeometry | null,
    matrix: new Matrix4(),
  };
  const shadows = new InstancedMesh(
    new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      vertexShader: `varying vec2 coord;void main(){
      coord=uv*2.-1.;
      gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
    }`,
      fragmentShader: `varying vec2 coord;void main(){
      gl_FragColor=vec4(.01,.018,.025,.48*pow(max(0.,1.-dot(coord,coord)),2.));
    }`,
    }),
    propsWorld.parts.length +
      2 * propsWorld.parts.filter((p) => p.data.panels).length,
  );
  shadows.frustumCulled = false;
  const neutral = new Color(0xffffff);
  const obsidianRim = new Color(0x647999);
  holes.name = "props:bullet-holes";
  const glass = new GlassMarks(propsWorld.markLimit, environment);
  const breaks = stoneBreakBatch(propsWorld.markLimit, environment);
  const wrapped = new WrappedMarks(holes.material, breaks.material);
  holes.setColorAt(0, neutral);
  for (const mesh of [holes, glass, breaks, wrapped.holes, wrapped.breaks])
    prewarmImpact(group, mesh);
  const recess = holes.geometry.getAttribute("recess");
  const wood = holes.geometry.getAttribute("woodPatch");
  const patch = breaks.geometry.getAttribute("stonePatch");
  const fixed: (Matrix4 | undefined)[] = [];
  const fixedBreaks: (Matrix4 | undefined)[] = [];
  const localMarks = new WeakMap<Vector3, ReturnType<typeof fitMark>>();
  // GPU slots change when the camera moves. Decals use the full world
  // transform of their owner even while the owner is outside the view.
  const poses = slots.map(() => new Matrix4());
  const matrix = new Matrix4();
  const fracturePose = new Matrix4(),
    scale = new Vector3();
  function drawMarks(state: PropWorld) {
    let dirty = false;
    let breaksDirty = false;
    holes.count = glass.count = breaks.count = 0;
    for (const [
      id,
      { point, normal, prop, surface, fracture },
    ] of state.marks) {
      let local = localMarks.get(point);
      if (local === undefined) {
        local = fitMark(
          id,
          point,
          normal,
          surface,
          fracture,
          prop === undefined
            ? undefined
            : new Mesh(slots[prop].geometry, slots[prop].material),
        );
        localMarks.set(point, local);
      }
      if (!local) continue;
      if (local.glass) {
        glass.mark(local.pose, local.glass, fracture);
        continue;
      }
      const transform = prop === undefined ? undefined : poses[prop];
      const { variant, obsidian, woodPatch } = local;
      const stone = variant >= 0;
      const tint = obsidian ? obsidianRim : neutral;
      if (local.wrap) {
        wrapped.add(local.wrap, transform, variant, tint, obsidian, woodPatch);
        continue;
      }
      const pose = transform
        ? matrix.multiplyMatrices(transform, local.pose)
        : local.pose;
      const stationary = transform ? undefined : local.pose;
      // Keep the breaks in a separate overlay. Overlapping losses of stone
      // can cover each other without erasing any of the individual bores.
      if (stone) {
        const index = breaks.count++;
        if (!stationary || fixedBreaks[index] !== stationary) {
          fixedBreaks[index] = stationary;
          breaks.setMatrixAt(
            index,
            fracturePose.copy(pose).scale(scale.setScalar(fracture)),
          );
          patch.setXY(index, variant, obsidian ? 1 : 0);
          breaksDirty = true;
        }
      }
      const index = holes.count++;
      if (stationary && fixed[index] === stationary) continue;
      fixed[index] = stationary;
      holes.setMatrixAt(index, pose);
      holes.setColorAt(index, tint);
      wood.setX(index, woodPatch);
      recess.setX(index, stone ? breakDepth * fracture : 0);
      dirty = true;
    }
    wrapped.finish();
    fixed.length = holes.count;
    fixedBreaks.length = breaks.count;
    if (dirty) {
      holes.instanceMatrix.needsUpdate =
        recess.needsUpdate =
        wood.needsUpdate =
          true;
      holes.instanceColor!.needsUpdate = true;
    }
    if (breaksDirty)
      breaks.instanceMatrix.needsUpdate = patch.needsUpdate = true;
    holes.visible = holes.count > 0;
    glass.finish();
    breaks.visible = breaks.count > 0;
  }
  const bolts = boltBatch(
    propsWorld.parts.reduce(
      (sum, p) => sum + (p.board?.sheet.fasteners.length ?? 0),
      0,
    ),
  );
  const boltPose = new Matrix4();
  const stain = new Color();
  const offset = new Vector2();
  group.add(
    cable,
    shadows,
    holes,
    glass,
    breaks,
    wrapped.holes,
    wrapped.breaks,
    bolts,
    water.mesh,
    propsWorld.wood.group,
  );
  const bounds = new Sphere();
  function draw(
    state: PropWorld,
    alpha: number,
    candidate: number,
    view?: FacilityView,
  ) {
    state.wood.draw(alpha, PHYSICS_STEP);
    selected.id = candidate;
    selected.geometry = null;
    shadows.count = 0;
    bolts.count = 0;
    for (const mesh of allBatches) mesh.count = 0;
    for (const p of state.bodies()) {
      const i = p.data.physicsProp;
      if (p.broken) {
        clearDamage(i);
        continue;
      }
      const pos = pose.position.lerpVectors(p.previous, p.position, alpha);
      pose.quaternion.slerpQuaternions(p.before, p.rotation, alpha);
      pose.scale.setScalar(1);
      pose.updateMatrix();
      let mesh = p.data.panels
        ? woodMesh(i, p.model, p.data.panels, p.singleFace)
        : slots[i];
      if (mesh !== slots[i]) mesh.count = 0;
      if (!p.data.panels) poses[i].copy(pose.matrix);
      if (p.model === "pendulum") {
        axis.copy(pivot).sub(pos);
        cable.position.lerpVectors(pos, pivot, 0.5);
        cable.scale.y = axis.length();
        cable.quaternion.setFromUnitVectors(up, axis.normalize());
      }
      const far = distantDrums.get(p.model);
      if (far && view) {
        if (view.detailDistance(pos) > (distant.has(i) ? 8 : 10)) {
          distant.add(i);
          mesh = far;
        } else distant.delete(i);
      }
      const { geometry } = mesh;
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      bounds.copy(geometry.boundingSphere!).applyMatrix4(pose.matrix);
      if (p.board) bounds.radius += 0.03;
      if (!view || view.seesSphere(bounds)) {
        const index = mesh.count++;
        mesh.setMatrixAt(index, pose.matrix);
        if (i === candidate) {
          selected.geometry = geometry;
          selected.matrix.copy(pose.matrix);
        }
        if (p.data.panels) {
          const grain = mesh.geometry.getAttribute("grainOffset");
          grainOffset(state.sourceId(i), offset);
          if (grain.getX(index) !== offset.x) {
            grain.setXY(index, offset.x, offset.y);
            grain.needsUpdate = true;
          }
        }
        if (p.board) {
          stain.setScalar(0.79 + ((i * 17) % 11) * 0.034);
          mesh.setColorAt(index, stain);
          for (const pin of p.board.pins) {
            if (pin.front !== p.board) continue;
            boltPose.makeTranslation(pin.head).premultiply(pose.matrix);
            bolts.setMatrixAt(bolts.count++, boltPose);
          }
        }
      }
      const [w, h, d] = props[p.model].size;
      if (p.singleFace !== undefined) {
        axis
          .copy(crateFaces[p.singleFace].normal)
          .applyQuaternion(pose.quaternion);
        pos.addScaledVector(axis, crateHalf - thickness / 2);
      }
      // Follow the length of a loose board as it tips onto the floor.
      let shadowW = w,
        shadowD = d,
        yaw = 0,
        height = h;
      if (p.board) {
        const rail = p.model === "rail";
        axis
          .set(0, rail ? 0 : 1, rail ? 1 : 0)
          .applyQuaternion(pose.quaternion);
        const flat = Math.hypot(axis.x, axis.z);
        const length = Math.max(d, h),
          width = Math.min(d, h);
        height = length * Math.abs(axis.y) + width * flat;
        if (flat > 0.08 || rail) {
          shadowW = width;
          shadowD = Math.max(w, length * flat);
          yaw = Math.atan2(axis.x, axis.z);
        }
      }
      if (
        pos.y > height * 0.5 + 0.32 ||
        pos.y < 0 ||
        (Math.abs(pos.x - POOL.x) < POOL.halfX &&
          Math.abs(pos.z - POOL.z) < POOL.halfZ &&
          Math.abs(pos.z - POOL.z + 2) > 1)
      )
        continue;
      pos.y = 0.004;
      pose.quaternion.setFromAxisAngle(up, yaw);
      pose.scale.set(shadowW * 1.96, 1, shadowD * 1.96);
      // A contact shadow can reach into view beyond the solid object.
      bounds.center.copy(pos);
      bounds.radius = Math.hypot(shadowW, shadowD);
      if (view && !view.seesSphere(bounds)) continue;
      pose.updateMatrix();
      shadows.setMatrixAt(shadows.count++, pose.matrix);
    }
    for (const [id, { mesh }] of damaged) {
      if (state.part(id)) refresh(mesh);
      else clearDamage(id);
    }
    for (const mesh of allBatches) refresh(mesh);
    refresh(bolts);
    drawMarks(state);
    shadows.visible = shadows.count > 0;
    if (shadows.visible) shadows.instanceMatrix.needsUpdate = true;
  }
  return {
    group,
    draw,
    selected,
    blasts,
    splash: water.splash,
    update(dt: number) {
      blasts.update(dt, propsWorld);
      water.mesh.material.uniforms.clockTime.value += dt;
    },
    dispose() {
      wrapped.dispose();
      glass.dispose();
      for (const id of damaged.keys()) clearDamage(id);
      drums.drum.map?.dispose();
      drums.explosive.map?.dispose();
      drums.drum.roughnessMap?.dispose();
      for (const mesh of [
        blasts,
        water.mesh,
        cable,
        shadows,
        bolts,
        holes,
        breaks,
        ...batches.values(),
      ]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      // Both distances share the same enamel material and texture maps.
      for (const mesh of distantDrums.values()) mesh.geometry.dispose();
      for (const mesh of allBatches) mesh.dispose();
      holes.material.map?.dispose();
      holes.material.normalMap?.dispose();
      breaks.material.normalMap?.dispose();
      holes.dispose();
      breaks.dispose();
      bolts.dispose();
      shadows.dispose();
    },
  };
}
