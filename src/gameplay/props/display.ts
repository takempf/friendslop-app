import {
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  Vector4,
} from "three";
import { PHYSICS_STEP } from "@/gameplay/frameOrder";
import { LAB, POOL } from "@/constants/lab";
import { roomProjection, type RoomProbe } from "@/level/reflections";
import { props, type PropWorld, type Model } from "./PropWorld";
import type { PanelState } from "./crate";
import { propGeometry } from "./models";

function waterSurface(probe: RoomProbe) {
  const waves = Array.from({ length: 6 }, () => new Vector4(0, 0, -10, 0));
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      ...probe.uniforms,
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
        vec2 uv=roomHit(surface,ray,.012).xy;
        float fresnel=.09+.72*pow(1.-clamp(dot(-view,normal),0.,1.),3.);
        vec3 reflection=textureLod(roomAtlas,uv,1.55).rgb;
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
export function createDisplay(propsWorld: PropWorld, probe: RoomProbe) {
  const group = new Group();
  const water = waterSurface(probe);
  const batches = new Map<
    Model,
    InstancedMesh<ReturnType<typeof propGeometry>, MeshStandardMaterial>
  >();
  const slots = propsWorld.parts.map(({ model }) => {
    let mesh = batches.get(model);
    if (!mesh) {
      const metal = model === "drum" || model === "pendulum";
      const material = new MeshStandardMaterial({
        vertexColors: true,
        roughness: metal ? 0.36 : 0.77,
        metalness: metal ? 0.37 : 0,
        map:
          model === "brick"
            ? probe.floor
            : model === "crate"
              ? propsWorld.wood.veneer
              : null,
      });
      mesh = new InstancedMesh(
        propGeometry(model),
        material,
        propsWorld.parts.filter((p) => p.model === model).length,
      );
      mesh.name = "props:" + model;
      mesh.count = 0;
      batches.set(model, mesh);
      group.add(mesh);
    }
    return mesh;
  });
  // Undamaged cases stay in the shared batch. Only rebuild an individual
  // shell on a hit, keeping its holes and fasteners attached as it moves.
  type Batch = (typeof slots)[number];
  const damaged = new Map<
    number,
    { mesh: Batch; revision: number; panels: PanelState[] }
  >();
  function refresh(mesh: Batch) {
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
  function crateMesh(id: number, panels: PanelState[]) {
    const revision = panels.reduce((n, sheet) => n + sheet.damage, 0);
    const item = damaged.get(id);
    if (!revision) {
      if (item) clearDamage(id);
      return slots[id];
    }
    if (item?.revision === revision && item.panels === panels) return item.mesh;
    if (item) clearDamage(id);
    const mesh = new InstancedMesh(
      propGeometry("crate", panels),
      slots[id].material,
      1,
    );
    mesh.name = "props:crate:" + id;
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
  const pose = new Object3D(),
    white = new Color(0xffffff),
    selected = new Color(0x83ffdc);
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
    propsWorld.parts.length,
  );
  shadows.frustumCulled = false;
  group.add(cable, shadows, water.mesh, propsWorld.wood.group);
  function draw(state: PropWorld, alpha: number, held: number) {
    state.wood.draw(alpha, PHYSICS_STEP);
    shadows.count = 0;
    for (const mesh of batches.values()) mesh.count = 0;
    for (const [i, p] of state.parts.entries()) {
      if (p.broken) {
        clearDamage(i);
        continue;
      }
      const pos = pose.position.lerpVectors(p.previous, p.position, alpha);
      pose.quaternion.slerpQuaternions(p.before, p.rotation, alpha);
      pose.scale.setScalar(1);
      pose.updateMatrix();
      const mesh = p.data.panels ? crateMesh(i, p.data.panels) : slots[i];
      if (mesh !== slots[i]) mesh.count = 0;
      const index = mesh.count++;
      mesh.setMatrixAt(index, pose.matrix);
      mesh.setColorAt(index, i === held ? selected : white);
      if (p.model === "pendulum") {
        axis.copy(pivot).sub(pos);
        cable.position.lerpVectors(pos, pivot, 0.5);
        cable.scale.y = axis.length();
        cable.quaternion.setFromUnitVectors(up, axis.normalize());
      }
      const [w, h, d] = props[p.model].size;
      if (
        pos.y > h * 0.5 + 0.32 ||
        pos.y < 0 ||
        (Math.abs(pos.x - POOL.x) < POOL.halfX &&
          Math.abs(pos.z - POOL.z) < POOL.halfZ &&
          Math.abs(pos.z - POOL.z + 2) > 1)
      )
        continue;
      pos.y = 0.004;
      pose.quaternion.identity();
      pose.scale.set(w * 1.96, 1, d * 1.96);
      pose.updateMatrix();
      shadows.setMatrixAt(shadows.count++, pose.matrix);
    }
    for (const { mesh } of damaged.values()) refresh(mesh);
    for (const mesh of batches.values()) refresh(mesh);
    shadows.instanceMatrix.needsUpdate = true;
  }
  return {
    group,
    draw,
    splash: water.splash,
    update(dt: number) {
      water.mesh.material.uniforms.clockTime.value += dt;
    },
    dispose() {
      for (const id of damaged.keys()) clearDamage(id);
      for (const mesh of [water.mesh, cable, shadows, ...batches.values()]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      for (const mesh of batches.values()) mesh.dispose();
      shadows.dispose();
    },
  };
}
