import {
  type Box3,
  DataArrayTexture,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  type Matrix4,
  PlaneGeometry,
  RedFormat,
  ShaderMaterial,
  type Texture,
  Vector3,
} from "three";
import { boreRatio, glassFractureMap } from "./glassFracture";

// Size the entire fracture around a 30 mm opening before per-shot variation.
const span = 0.03 / (2 * boreRatio);

// An adjacent hit can cut through several existing cracks. Rasterize the
// openings in each decal's UV space only when the set of marks changes.
// A low-resolution distance ramp keeps this a single lookup per fragment,
// even if a whole magazine lands on one pane.
const maskSize = 32;
type Stamp = {
  pose: Matrix4;
  bounds: Box3;
  center: Vector3;
  inverse: Matrix4;
  width: number;
};

function maskOpenings(data: Uint8Array, stamps: Stamp[]) {
  const p = new Vector3();
  data.fill(255, 0, stamps.length * maskSize * maskSize);
  for (const [index, stamp] of stamps.entries()) {
    for (const other of stamps) {
      if (stamp === other || stamp.bounds !== other.bounds) continue;
      p.copy(other.center).applyMatrix4(stamp.inverse);
      if (Math.abs(p.z) > 0.001) continue;
      const r = maskSize * boreRatio * (other.width / stamp.width);
      const cx = maskSize * (p.x / span + 0.5) - 0.5;
      const cy = maskSize * (p.y / span + 0.5) - 0.5;
      const pad = r * 1.6;
      for (
        let y = Math.max(0, Math.ceil(cy - pad));
        y <= cy + pad && y < maskSize;
        y++
      )
        for (
          let x = Math.max(0, Math.ceil(cx - pad));
          x <= cx + pad && x < maskSize;
          x++
        ) {
          const i = (index * maskSize + y) * maskSize + x;
          const d = ((x - cx) ** 2 + (y - cy) ** 2) / (r * r);
          data[i] = Math.min(data[i], 255 * Math.max(0, d - 1.16));
        }
    }
  }
}

export class GlassMarks extends InstancedMesh<PlaneGeometry, ShaderMaterial> {
  private readonly stamps: Stamp[] = [];
  private readonly openings: DataArrayTexture;
  private readonly mask: Uint8Array;
  private dirty = false;
  private readonly min: InstancedBufferAttribute;
  private readonly max: InstancedBufferAttribute;

  constructor(capacity: number, environment?: Texture) {
    const map = glassFractureMap();
    const mask = new Uint8Array(maskSize * maskSize * capacity);
    const openings = new DataArrayTexture(mask, maskSize, maskSize, capacity);
    openings.format = RedFormat;
    openings.minFilter = openings.magFilter = LinearFilter;
    openings.needsUpdate = true;
    super(
      new PlaneGeometry(span, span),
      new ShaderMaterial({
        name: "Fractured glass",
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        forceSinglePass: true,
        uniforms: {
          fractureMap: { value: map },
          room: { value: environment ?? null },
          openings: { value: openings },
        },
        vertexShader: /* glsl */ `
        attribute vec3 paneMin, paneMax;
        varying vec3 paneCoord, eye;
        varying vec3 coord;
        varying mat3 frame;
        void main() {
          mat4 pose = modelMatrix * instanceMatrix;
          vec4 p = pose * vec4(position,1.);
          paneCoord = (2.*p.xyz - paneMin - paneMax)/(paneMax - paneMin + .002);
          coord = vec3(uv,float(gl_InstanceID));
          eye = cameraPosition - p.xyz;
          frame = mat3(pose) / length(pose[0].xyz);
          gl_Position = projectionMatrix * viewMatrix * p;
        }`,
        fragmentShader: /* glsl */ `
        #include <common>
        uniform sampler2D fractureMap, room;
        uniform highp sampler2DArray openings;
        varying vec3 paneCoord, eye;
        varying vec3 coord;
        varying mat3 frame;
        void main() {
          vec4 sampleData = texture2D(fractureMap,coord.xy);
          if (sampleData.a < .004 || any(greaterThan(abs(paneCoord),vec3(1.)))) discard;
          float mask = texture(openings,coord).r;
          vec3 face = sampleData.rgb/sampleData.a;
          vec2 tilt = 2.*face.rg-1.;
          vec3 n = normalize(frame * vec3(tilt,sqrt(max(.001,1.-dot(tilt,tilt)))));
          vec3 view = normalize(eye);
          vec3 ray = reflect(-view,n);
          vec3 light = textureLod(room,equirectUv(ray),0.).rgb;
          float roughness = face.b;
          float fresnel = pow(1.-min(1.,abs(dot(n,view))), 4.);
          vec3 shine = vec3(.012,.038,.05) + light*light*(.76 + fresnel);
          vec3 frost = vec3(.91,.96,1.)*(1.03+.47*light);
          gl_FragColor = vec4(mix(shine,frost,roughness),sampleData.a*mask);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      }),
      capacity,
    );
    this.name = "props:glass-marks";
    this.openings = openings;
    this.mask = mask;
    this.renderOrder = 1;
    this.visible = false;
    this.count = 0;
    this.min = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.max = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.geometry.setAttribute("paneMin", this.min);
    this.geometry.setAttribute("paneMax", this.max);
  }

  mark(pose: Matrix4, bounds: Box3, fracture: number) {
    const i = this.count++;
    if (this.stamps[i]?.pose === pose) return;
    const matrix = pose
      .clone()
      .scale(new Vector3().setScalar(0.6 + 0.4 * fracture));
    this.setMatrixAt(i, matrix);
    this.stamps[i] = {
      pose,
      bounds,
      center: new Vector3().setFromMatrixPosition(matrix),
      width: span * matrix.getMaxScaleOnAxis(),
      inverse: matrix.invert(),
    };
    const { min, max } = bounds;
    this.min.setXYZ(i, min.x, min.y, min.z);
    this.max.setXYZ(i, max.x, max.y, max.z);
    this.dirty = true;
  }

  finish() {
    this.visible = this.count > 0;
    if (!this.dirty && this.stamps.length === this.count) return;
    this.stamps.length = this.count;
    this.dirty = false;
    if (!this.visible) return;
    this.computeBoundingSphere();
    maskOpenings(this.mask, this.stamps);
    this.openings.needsUpdate = true;
    this.instanceMatrix.needsUpdate = true;
    this.min.needsUpdate = this.max.needsUpdate = true;
  }

  dispose() {
    this.material.uniforms.fractureMap.value.dispose();
    this.openings.dispose();
    this.material.dispose();
    this.geometry.dispose();
    return super.dispose();
  }
}
