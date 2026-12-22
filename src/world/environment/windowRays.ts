import { glazing } from "@/world/summit/architecture/visibility";

export const windowUniforms = {
  paneMin: { value: glazing.map((box) => box.min) },
  paneMax: { value: glazing.map((box) => box.max) },
};

// Intersect the sight line with the window slabs. For precipitation, ray
// ends at the fragment (t = 1). Glass farther away cannot expose a drop.
export const windowRays = /* glsl */ `
  const int paneCount = ${glazing.length};
  uniform vec3 paneMin[paneCount], paneMax[paneCount];

  bool throughGlass(vec3 eye, vec3 ray, float limit, vec3 footprint) {
    vec3 inv = 1. / mix(ray,vec3(1.e-7),lessThan(abs(ray),vec3(1.e-7)));
    for(int i=0;i<paneCount;i++) {
      vec3 lo=paneMin[i]-eye, hi=paneMax[i]-eye;
      vec3 pad=footprint*length(max(abs(lo),abs(hi)));
      vec3 a=(lo-pad)*inv, b=(hi+pad)*inv;
      vec3 nearT=min(a,b), farT=max(a,b);
      float first=max(0.,max(nearT.x,max(nearT.y,nearT.z)));
      float last=min(limit,min(farT.x,min(farT.y,farT.z)));
      if(first<=last)return true;
    }
    return false;
  }
`;
