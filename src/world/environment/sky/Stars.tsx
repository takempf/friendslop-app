import { useFrame } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import {
  AdditiveBlending,
  type Points,
  BufferGeometry,
  Float32BufferAttribute,
} from "three";
import type { Daylight } from "./Daylight";
import catalog from "./stars.csv?raw";

// One point per star, with angular coordinates, magnitude and colour index.
// Draw before the cloud composite so transmission also attenuates the stars.
function starGeometry() {
  const geometry = new BufferGeometry();
  const data = catalog
    .trim()
    .split(/[,\s]+/)
    .map(Number);
  const positions: number[] = [],
    photometry: number[] = [];
  for (let i = 0; i < data.length; i += 4) {
    const a = (data[i] * Math.PI) / 1800000,
      d = (data[i + 1] * Math.PI) / 1800000;
    positions.push(
      Math.cos(d) * Math.cos(a),
      Math.cos(d) * Math.sin(a),
      Math.sin(d),
    );
    photometry.push(data[i + 2] * 0.01, data[i + 3] * 0.01);
  }
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute(
    "photometry",
    new Float32BufferAttribute(photometry, 2),
  );
  return geometry;
}

const vertexShader = /* glsl */ `
  uniform vec3 moon,sun;
  uniform vec2 skyTime;
  uniform vec4 weatherSky;
  attribute vec2 photometry;
  varying vec3 tint;
  void main(){
    float c=cos(skyTime.x),s=sin(skyTime.x);
    vec2 eq=mat2(c,s,-s,c)*position.xy;
    vec3 dir=vec3(.8,0.,.6)*eq.x+vec3(-.36,.8,.48)*eq.y+vec3(.48,.60,-.64)*position.z;
    vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*dir,1.);
    float bright=1.-smoothstep(.5,6.8,photometry.x);
    float dark=1.-smoothstep(-.2+.06*bright,-.055+.03*bright,sun.y);
    float altitude=smoothstep(.01,.16,dir.y);
    float lunar=length(dir-moon);
    float visible=altitude*dark*smoothstep(.018,.023,lunar);
    visible*=1.-(.5-.5*dot(sun,moon))*exp(-lunar*18.);
    float pulse=sin(dot(position,vec3(718.,153.,19.))+skyTime.y*50265.482);
    tint=mix(vec3(.68,.8,1.),vec3(1.,.74,.49),smoothstep(-.22,1.68,photometry.y));
    tint*=visible*(1.-weatherSky.x)*(.31+1.18*bright)*(.95+pulse*(.16-.09*altitude));
    gl_Position=clip.xyww;
    gl_PointSize=3.+bright*3.;
  }
`;
const fragmentShader = /* glsl */ `
  varying vec3 tint;
  void main(){
    vec2 delta=(gl_PointCoord-.5)*5.;
    float r=dot(delta,delta);
    gl_FragColor=vec4(tint*(exp(-1.65*r)+.06*exp(-.42*r)),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function Stars({ sky }: { sky: Daylight }) {
  const points = useRef<Points>(null);
  const [geometry] = useState(starGeometry);
  // Even the brightest star has faded completely by this solar elevation.
  useFrame(() => {
    if (points.current)
      points.current.visible =
        sky.sun.y < -0.055 + 0.03 && sky.weather.sky.x < 1;
  });
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <points
      ref={points}
      geometry={geometry}
      frustumCulled={false}
      renderOrder={-2}
    >
      <shaderMaterial
        uniforms={sky.uniforms}
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
      />
    </points>
  );
}
