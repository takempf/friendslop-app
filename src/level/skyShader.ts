// Camera-centred box at far depth. Opaque terrain can reject sky fragments early.
export const skyVertex = /* glsl */ `
  varying vec3 vRay;
  void main() {
    vRay = position;
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
    gl_Position = clip.xyww;
  }
`;

export const skyFragment = /* glsl */ `
  uniform vec3 sun;
  uniform vec3 zenith;
  uniform vec3 horizon;
  uniform vec3 sunlight;
  varying vec3 vRay;

  float starSeed(vec3 p) {
    p = fract(p * vec3(.1031,.11369,.13787));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x+p.y)*p.z);
  }

  void main() {
    vec3 ray = normalize(vRay);
    float altitude = max(ray.y,0.);
    float haze = exp(-altitude*4.3);
    vec3 color = mix(zenith,horizon,haze);
    float facing = dot(ray,sun);
    float daylight = smoothstep(-.22,.3,sun.y);
    float glow = max(facing,0.);
    float sunUp = smoothstep(-0.12,0.035,sun.y);
    float moonUp = smoothstep(-0.04,0.09,-sun.y);

    color += sunlight * sunUp * (0.42*pow(glow,10.)+0.68*pow(glow,84.));
    color += sunlight * 4. * sunUp * (1.-smoothstep(.028,.032,length(ray-sun)));
    color += vec3(.16,.25,.5)*moonUp*pow(max(-facing,0.),80.);
    float disc = 1.-smoothstep(.030,.033,length(ray+sun));
    float shade = smoothstep(.026,.03,length(ray+sun-vec3(.018,.008,.012)));
    color += vec3(.81,.94,1.)*moonUp*disc*(.16+.95*shade);

    if(daylight < .99 && altitude > 0.){
      vec3 p = ray * 132.;
      vec3 cell = floor(p);
      float seed = starSeed(cell);
      float dotSize = length(fract(p)-.5);
      float stars = step(.982,seed) * (1.-smoothstep(.035,.21,dotSize));
      color += vec3(.74,.85,1.) * stars * (1.-daylight)*smoothstep(.04,.36,altitude);
    }
    gl_FragColor = vec4(color,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
