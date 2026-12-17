import { Color, Fog, MathUtils, Vector3 } from "three";

export const DAY_MS = 16 * 60 * 1000;

const nightHaze = new Color("#526783"),
  dayHaze = new Color("#c7e2ed"),
  duskHaze = new Color("#ffb178");
const nightBlue = new Color("#0b1230"),
  dayBlue = new Color("#1968cf"),
  duskBlue = new Color("#464887");
const afternoon = new Color("#fff5e6"),
  sunset = new Color("#ff8043"),
  moon = new Color("#a5beff");
const skyLight = new Color("#d6e8ff"),
  eveningLight = new Color("#ffd1b4");

/** Single source for the sky, cloud scattering, fog and scene lights.
 * Wall time gives late joiners the same orbit without any motion packets. */
export class Daylight {
  readonly sun = new Vector3();
  readonly lightDirection = new Vector3();
  readonly lightColor = new Color();
  readonly cloudLight = new Color();
  readonly cloudAmbient = new Color();
  readonly ambientColor = new Color();
  readonly fog = new Fog(0, 32, 155);
  readonly uniforms = {
    sun: { value: this.sun },
    horizon: { value: this.fog.color },
    zenith: { value: new Color() },
    sunlight: { value: new Color() },
  };
  intensity = 0;
  ambient = 0;

  update(epochMs: number) {
    const angle = ((epochMs % DAY_MS) * 2 * Math.PI) / DAY_MS;
    this.sun
      .set(
        Math.cos(angle),
        0.83 * Math.sin(angle) + 0.18,
        -0.52 * Math.sin(angle),
      )
      .normalize();
    const elevation = this.sun.y;
    const day = MathUtils.smoothstep(elevation, -0.22, 0.3);
    const dusk = 1 - MathUtils.smoothstep(Math.abs(elevation + 0.035), 0, 0.27);
    const direct = MathUtils.smoothstep(elevation, 0, 0.44);
    const moonlight = MathUtils.smoothstep(-elevation, 0, 0.4);
    this.fog.color
      .copy(nightHaze)
      .lerp(dayHaze, day)
      .lerp(duskHaze, dusk * 0.88);
    this.uniforms.zenith.value
      .copy(nightBlue)
      .lerp(dayBlue, day)
      .lerp(duskBlue, dusk * 0.57);
    this.uniforms.sunlight.value.copy(sunset).lerp(afternoon, direct);

    // A single shadow map follows the brighter body. Change over at zero intensity.
    this.lightDirection.copy(this.sun).multiplyScalar(elevation >= 0 ? 1 : -1);
    this.lightColor.copy(elevation >= 0 ? this.uniforms.sunlight.value : moon);
    this.intensity = direct * 2.45 + moonlight * 0.29;
    this.ambientColor
      .copy(moon)
      .lerp(skyLight, day)
      .lerp(eveningLight, dusk * 0.55);
    this.ambient = 0.89 + day * 1.08;
    this.cloudLight
      .copy(moon)
      .lerp(
        this.uniforms.sunlight.value,
        MathUtils.smoothstep(elevation, -0.2, 0),
      )
      .multiplyScalar(1.7 * direct + 0.105 * moonlight + dusk * 0.55);
    this.cloudAmbient.copy(this.fog.color).multiplyScalar(0.18 + day * 0.25);
  }
}
