import { Color, FogExp2, MathUtils, Vector2, Vector3 } from "three";

export const DAY_MS = 16 * 60 * 1000;
const cycle = 12 * DAY_MS;
const tau = Math.PI * 2;
const { smoothstep } = MathUtils;
const east = new Vector3(0.8, 0, 0.6);
const meridian = new Vector3(-0.36, 0.8, 0.48);
const lunarMeridian = new Vector3(-0.42, Math.sqrt(0.51), 0.56);
const nightHaze = new Color("#384b6c"),
  dayHaze = new Color("#c7e2ed"),
  duskHaze = new Color("#f09275");
const afternoon = new Color("#fff5e6"),
  sunset = new Color("#ff803d"),
  moonlight = new Color("#a5beff");
const skyLight = new Color("#d6e8ff"),
  eveningLight = new Color("#ffc299");

/** A shared game clock drives the atmosphere, luminaires and cloud motion.
 * Keep GPU time small even after a long session. */
export class Daylight {
  readonly sun = new Vector3();
  readonly moon = new Vector3();
  readonly lightDirection = new Vector3();
  readonly lightColor = new Color();
  readonly cloudLight = new Color();
  readonly cloudAmbient = new Color();
  readonly ambientColor = new Color();
  // The shared atmosphere stays present at night and with clouds disabled.
  readonly fog = new FogExp2(0, 0.00066);
  readonly uniforms = {
    sun: { value: this.sun },
    moon: { value: this.moon },
    horizon: { value: this.fog.color },
    sunlight: { value: new Color() },
    // A vector keeps the same reference when R3F copies uniform descriptors.
    skyTime: { value: new Vector2() },
  };
  intensity = 0;
  ambient = 0;
  night = 0;

  update(epochMs: number) {
    const angle = ((epochMs % DAY_MS) * tau) / DAY_MS;
    const phase = (epochMs % cycle) / cycle;
    this.uniforms.skyTime.value.set(angle, phase);
    this.sun
      .copy(east)
      .multiplyScalar(Math.cos(angle))
      .addScaledVector(meridian, Math.sin(angle));
    const lunar = angle + Math.PI - tau * phase;
    this.moon
      .copy(east)
      .multiplyScalar(Math.cos(lunar))
      .addScaledVector(lunarMeridian, Math.sin(lunar));
    const elevation = this.sun.y;
    const day = smoothstep(elevation, -0.18, 0.24);
    this.night = 1 - day;
    const twilight = 1 - smoothstep(Math.abs(elevation + 0.035), 0, 0.26);
    const direct = smoothstep(elevation, 0, 0.4);
    const litFraction = (1 - this.sun.dot(this.moon)) * 0.5;
    const silver = smoothstep(this.moon.y, 0, 0.32) * litFraction * this.night;
    this.fog.color
      .copy(nightHaze)
      .lerp(dayHaze, day)
      .lerp(duskHaze, twilight * 0.78);
    this.uniforms.sunlight.value
      .copy(sunset)
      .lerp(afternoon, smoothstep(elevation, 0.005, 0.31));

    // One shadow map follows the dominant source. The solar and lunar
    // orbits have different inclinations and meet once per twelve days.
    if (elevation > 0) this.lightDirection.copy(this.sun);
    else if (this.moon.y > 0) this.lightDirection.copy(this.moon);
    else this.lightDirection.set(0, 1, 0);
    this.lightColor.copy(
      elevation > 0 ? this.uniforms.sunlight.value : moonlight,
    );
    this.intensity =
      direct * 2.4 + silver * 0.34 * (1 - smoothstep(elevation, -0.11, 0));
    this.ambientColor
      .copy(moonlight)
      .lerp(skyLight, day)
      .lerp(eveningLight, twilight * 0.43);
    this.ambient = 0.46 + silver * 0.19 + day * 1.22;
    this.cloudLight
      .copy(this.uniforms.sunlight.value)
      .multiplyScalar(1.65 * direct + twilight * 0.88);
    this.cloudLight.lerp(
      moonlight,
      silver * 0.15 * (1 - smoothstep(elevation, -0.22, -0.12)),
    );
    this.cloudAmbient.copy(this.fog.color).multiplyScalar(0.17 + day * 0.28);
  }
}
