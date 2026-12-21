// Both stages use positive eye distance in metres. Read the actual projection
// (including zoom) so the search radius stays fixed as the player aims.
const depthGLSL = /* glsl */ `
  uniform highp sampler2D sceneDepth;
  uniform vec4 lens;
  uniform vec2 aoSize;
  float eyeDepth(vec2 uv) {
    return lens.w / (texture2D(sceneDepth, uv).r * 2. - 1. + lens.z);
  }
`;

export const horizonShader = /* glsl */ `
  varying vec2 vUv;
  uniform vec2 resolution;
  ${depthGLSL}

  vec3 eyePoint(vec2 uv) {
    return vec3((uv*2.-1.) * lens.xy, -1.) * eyeDepth(uv);
  }

  // Use the neighbour on the same surface at depth discontinuities.
  vec3 derivativeAt(vec3 p, vec2 uv, vec2 stepUV) {
    vec3 a = p - eyePoint(uv - stepUV);
    vec3 b = eyePoint(uv + stepUV) - p;
    return abs(a.z) < abs(b.z) ? a : b;
  }

  // Integral of (nv*cos(theta) + nt*sin(theta))*sin(theta) between
  // the visible horizon and the surface tangent in one half of a slice.
  float blocked(float nv, float nt, float tangent, float horizon) {
    float s0 = sqrt(max(0., 1.-tangent*tangent));
    float s1 = sqrt(max(0., 1.-horizon*horizon));
    float arc = acos(tangent) - acos(horizon);
    return 0.5 * (nv * (s0*s0-s1*s1) + nt * (arc + horizon*s1 - tangent*s0));
  }

  const float radius = .5;

  float horizonAt(vec3 p, vec3 v, vec2 pixel, float tangent) {
    vec3 delta = eyePoint((pixel+.5)/resolution) - p;
    float d2 = dot(delta, delta);
    float cosine = dot(delta, v) * inversesqrt(max(1e-8,d2));
    float falloff = max(0., 1.-d2/(radius*radius));
    return tangent + max(0., cosine - tangent - .025) * falloff;
  }

  float sliceAO(vec3 p, vec3 v, vec3 n, vec2 pixel, vec2 axis, float jitter) {
    vec3 dir = vec3(axis, 0.);
    vec3 t = normalize(dir - dot(dir, v)*v);
    float nv = max(.001,dot(n, v));
    float nt = dot(n, t);
    float tangent = clamp(-nt * inversesqrt(nv*nv+nt*nt), -1., 1.);
    float right = tangent;
    float left = -tangent;
    float reach = clamp(radius * resolution.y / (-2.*p.z*lens.y), 4., 128.);
    for (int i=0; i<4; i++) {
      float u = (float(i) + jitter) * .25;
      vec2 offset = round(axis * (1.5 + reach*u*u));
      right = max(right, horizonAt(p, v, pixel+offset, tangent));
      left = max(left, horizonAt(p, v, pixel-offset, -tangent));
    }
    return blocked(nv, nt, tangent, right) + blocked(nv, -nt, -tangent, left);
  }

  void main() {
    vec2 pixel = floor(vUv * resolution);
    vec2 uv = (pixel + .5) / resolution;
    vec3 p = eyePoint(uv);
    float z = -p.z;
    if (z >= 40.) {
      gl_FragColor = vec4(0., 1., 0., 1.);
      return;
    }
    vec3 dx = derivativeAt(p, uv, vec2(1./resolution.x,0.));
    vec3 dy = derivativeAt(p, uv, vec2(0.,1./resolution.y));
    vec3 n = normalize(cross(dx,dy));
    vec3 v = normalize(-p);
    // Screen-stable interleaving, with perpendicular slices at each pixel.
    float noise = fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
    float angle = noise * 1.57079633;
    vec2 axis = vec2(cos(angle), sin(angle));
    float jitter = fract(dot(floor(gl_FragCoord.xy),vec2(.25,.5))) + .125;
    float ao = .5*(sliceAO(p,v,n,pixel,axis,jitter) +
                   sliceAO(p,v,n,pixel,vec2(-axis.y,axis.x),1.-jitter));
    ao *= 1.-smoothstep(22.,40.,z);
    // Store depth beside AO in two UNORM8 channels for edge-aware upsampling.
    gl_FragColor = vec4(ao, floor(z*4.)/255., fract(z*4.), 1.);
  }
`;

// Resolve in the existing AA pass. Reject the other side of silhouettes
// and allow a little depth variation on receding floors and walls.
export const resolveOcclusion = /* glsl */ `
  #ifdef USE_OCCLUSION
  ${depthGLSL}
  uniform sampler2D tOcclusion;
  vec2 aoTap(vec2 pixel, float z, float weight) {
    vec3 tap = texture2D(tOcclusion, (pixel+.5)/aoSize).rgb;
    float dz = (dot(tap.gb, vec2(63.75,.25))-z)/(.018+.014*z);
    float w = weight/(1.+dz*dz);
    return vec2(tap.r*w,w);
  }

  vec3 shadeContacts(vec3 color, vec2 uv) {
    float z = eyeDepth(uv);
    if(z>=40.) return color;
    vec2 p = uv*aoSize-.5;
    vec2 f = fract(p);
    vec2 b = floor(p);
    vec2 sum = aoTap(b,z,(1.-f.x)*(1.-f.y))
             + aoTap(b+vec2(1.,0.),z,f.x*(1.-f.y))
             + aoTap(b+vec2(0.,1.),z,(1.-f.x)*f.y)
             + aoTap(b+vec2(1.,1.),z,f.x*f.y);
    float ao = min(.65,1.22*sum.x/max(.12,sum.y));
    // Let emissive panels and specular highlights shine through.
    ao *= 1.-smoothstep(.83,.99,min(color.r,min(color.g,color.b)));
    return color * (1.-vec3(1.,.975,.92)*ao);
  }
  #endif
`;

// Denoise at the small working resolution. The centre tap carries the
// unfiltered depth through to the final upsample.
export const filterShader = /* glsl */ `
  uniform sampler2D tRaw;
  uniform vec2 aoSize;
  varying vec2 vUv;
  const vec2 unpackZ = vec2(63.75,.25);
  void main() {
    vec3 center = texture2D(tRaw,vUv).rgb;
    float z = dot(center.gb,unpackZ);
    vec2 sum = vec2(0.);
    if(z < 40.) {
      for(int j=-2; j<=2; j++) for(int i=-2; i<=2; i++) {
        vec2 offset = vec2(float(i),float(j));
        vec3 tap = texture2D(tRaw,vUv+offset/aoSize).rgb;
        float delta = (dot(tap.gb,unpackZ)-z)/(.017+.018*z);
        float w = max(0.,1.-.102*dot(offset,offset))/(1.+delta*delta);
        sum += vec2(tap.r*w,w);
      }
    }
    gl_FragColor = vec4(sum.x/max(sum.y,1.),center.gb,1.);
  }
`;
