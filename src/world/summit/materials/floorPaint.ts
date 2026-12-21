import { Color } from "three";
import {
  COURT,
  BOARD_FACE,
  RIM_OFFSET,
  THREE_POINT_ARC_RADIUS,
  THREE_POINT_CORNER,
} from "@/constants/basketball";
import { BLAST_BAY, PEGS, POOL } from "@/constants/lab";
import { RANGE } from "@/constants/range";
import { gates } from "@/world/summit/fixtures/fixtures";
import { signal } from "./markings";

// Distances in metres. The scoring boundary is the OUTSIDE of the stripe.
const foot = 0.3048;
const width = foot / 6;
export const courtLines = {
  width,
  baseline: COURT.baseline,
  sideline: COURT.sideline,
  lane: 8 * foot,
  freeThrow: BOARD_FACE - 15 * foot,
  restricted: 4 * foot,
  arc: THREE_POINT_ARC_RADIUS - width / 2,
  corner: THREE_POINT_CORNER - width / 2,
};

function rgb(hex: string) {
  return `vec3(${new Color(hex)
    .toArray()
    .map((v) => v.toFixed(6))
    .join(",")})`;
}

// Filter the signed distance *before* folding it into an outline. Cap the
// coverage of a subpixel stroke, so distant lines thin out without flicker.
const strokes = /* glsl */ `
  float strokeCoverage(float d, float w, float footprint) {
    float pixel = max(footprint, 1e-5);
    return clamp((0.5*w-abs(d))/pixel+0.5, 0., min(1.,w/pixel));
  }
  float stripe(float d, float w) {
    return strokeCoverage(d,w,fwidth(d));
  }
  // Measure the footprint before wrapping the distance at each repeat.
  float dashes(float d, float w, float period) {
    float offset = mod(d+0.5*period,period)-0.5*period;
    return strokeCoverage(offset,w,fwidth(d));
  }
  float rectInk(vec2 offset, vec2 size) {
    return stripe(offset.x,size.x)*stripe(offset.y,size.y);
  }
`;

const court = /* glsl */ `
  uniform sampler2D courtLogo;
  uniform sampler2D courtLettering;

  // Take gradients before branching so the mip level stays continuous
  // across the transparent edges, even when looking along the floor.
  vec4 courtDecal(sampler2D image, vec2 offset, vec2 size) {
    vec2 uv = offset/size;
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    if (any(greaterThan(abs(uv),vec2(0.5)))) return vec4(0.);
    return textureGrad(image,uv+0.5,dx,dy);
  }

  vec4 floorInk(vec2 point) {
    const float ft = ${foot};
    const float w = ${courtLines.width};
    const float base = ${courtLines.baseline.toFixed(6)};
    const float side = ${courtLines.sideline};
    const float lane = ${courtLines.lane};
    const float free = ${courtLines.freeThrow};
    const float restricted = ${courtLines.restricted};
    // Fold across midcourt so both keys and arcs share the same distances.
    vec2 local = point-vec2(${COURT.x.toFixed(6)},${COURT.z.toFixed(6)});
    float x = abs(local.y);
    float z = abs(local.x);
    float inbound = base-z;
    float along = step(-0.5*w,inbound);

    float bounds = max(x-side,z-base);
    float key = max(x-lane,max(z-base,free-z));
    float ink = max(stripe(bounds,w),stripe(key,w));
    ink = max(ink,stripe(local.x,w)*step(x,side));
    float center = length(local);
    ink = max(ink,max(stripe(center-6.*ft,w),stripe(center-2.*ft,w)));

    // Intersect the three-point circle with the two corner straights.
    float dz = z-${RIM_OFFSET};
    float radius = length(vec2(x,dz));
    float three = max(radius-${courtLines.arc}, x-${courtLines.corner});
    ink = max(ink,along*stripe(three,w));
    float noCharge = length(vec2(x,min(0.,dz)))-restricted;
    ink = max(ink,stripe(noCharge,w)*step(z,${BOARD_FACE}));

    // The half inside the key has thirteen equal dashes and twelve gaps.
    float angle = atan(z-free,max(x,1e-5));
    float dash = dashes(angle-0.5*PI/25.,PI/25.,2.*PI/25.);
    float circle = stripe(length(vec2(x,z-free))-6.*ft,w);
    ink = max(ink,circle*max(step(z,free),dash));

    vec2 marks = vec2(x-lane,inbound);
    ink = max(ink,rectInk(marks-vec2(0.25,7.5)*ft,vec2(0.5,1.)*ft));
    for(int i=0; i<3; ++i) {
      ink = max(ink,rectInk(marks-vec2(0.25,11.+3.*float(i))*ft,vec2(0.5*ft,w)));
    }
    ink = max(ink,rectInk(marks-vec2(3.,0.25)*ft,vec2(w,0.5*ft)));
    ink = max(ink,rectInk(marks-vec2(3.25,13.)*ft,vec2(0.5*ft,w)));
    ink = max(ink,rectInk(vec2(x-side+1.5*ft,inbound-28.*ft),vec2(3.*ft,w)));

    // Nine feet of paint outside the playing lines, with maple beyond it.
    const float apron = 9.*ft;
    float border = stripe(bounds-0.5*apron,apron);
    float disk = stripe(center,12.*ft);
    float trim = max(stripe(bounds-apron+0.16,2.*w),stripe(center-6.*ft+0.10,w));
    vec3 blue = mix(${rgb("#123975")},${rgb("#ff8024")},trim);
    blue = mix(blue,${rgb("#fffaf1")},stripe(bounds-0.075,w));

    // Face the logo towards the low-Z entrance. Rotate each baseline name
    // to read from midcourt and leave room for the post behind the basket.
    vec4 logo = courtDecal(courtLogo,vec2(-local.x,local.y),vec2(6.4,3.36));
    vec2 end = vec2(sign(local.x)*local.y,z-base-1.46);
    vec4 name = courtDecal(courtLettering,end,vec2(14.,1.92));
    blue = mix(blue,name.rgb,name.a);

    // Composite in premultiplied color, then return straight alpha.
    vec4 paint = vec4(${rgb("#8e4c19")},1.) * (0.14*step(key,0.));
    paint = mix(paint,vec4(blue,1.),0.98*max(border,disk));
    paint = mix(paint,vec4(${rgb("#17212e")},1.),ink);
    paint = mix(paint,vec4(logo.rgb,1.),logo.a);
    return vec4(paint.rgb/max(paint.a,1e-5),paint.a);
  }
`;

const atrium = /* glsl */ `
  vec4 route(vec2 p, float span, vec3 color, int icon) {
    float edge = stripe(p.y-span*0.5,span);
    float paint = edge*stripe(p.x,1.36);

    float white = 0.;
    for (int i=0; i<3; ++i) {
      float offset = p.y-1.3-2.7*float(i);
      white = max(white,stripe(offset-abs(p.x)*0.8,0.11)*stripe(p.x,.78));
    }
    vec2 q = (p-vec2(0.,span-1.22))/0.48;
    float r = length(q);
    float symbol = stripe(r-0.93,0.115);
    if (icon==0) {
      q = mat2(0.896,0.444,-0.444,0.896)*q;
      float seams = max(stripe(q.x,0.115),stripe(q.y,0.115));
      seams = max(seams,stripe(abs(q.x)-0.32-0.44*q.y*q.y,0.115));
      symbol = max(symbol,seams*step(r,0.93));
    } else if(icon==2) {
      vec2 axle = q-vec2(0.,-.92);
      float cable = stripe(dot(axle,vec2(.935,.354)),.082)*stripe(q.y+.39,1.06);
      symbol = max(symbol,max(cable,stripe(length(q-vec2(-.41,.14)),.54)));
    } else {
      symbol = max(symbol,max(stripe(r-0.47,0.115),stripe(r,0.32)));
      symbol = max(symbol,rectInk(vec2(min(abs(q.x),abs(q.y)),max(abs(q.x),abs(q.y))-0.84),vec2(0.12,0.52)));
    }
    return vec4(mix(color,vec3(1.),max(white,symbol)),0.94*paint);
  }
  vec4 floorInk(vec2 point) {
    vec2 a = point-vec2(${gates.court.center[0].toFixed(2)},${gates.court.center[2].toFixed(2)});
    vec2 b = point-vec2(${gates.range.center[0].toFixed(2)},${gates.range.center[2].toFixed(2)});
    vec4 orange = route(-a,9.4,${rgb(signal.orange)},0);
    vec4 blue = route(b,9.4,${rgb(signal.blue)},1);
    vec2 c=point-vec2(${gates.lab.center[0].toFixed(2)},${gates.lab.center[2].toFixed(2)});
    vec4 green=route(vec2(-c.y,c.x),6.65,${rgb(signal.green)},2);
    return green.a>max(orange.a,blue.a)?green:(orange.a > blue.a ? orange : blue);
  }
`;

const range = /* glsl */ `
  vec4 floorInk(vec2 point) {
    float down = ${RANGE.firingLine.toFixed(2)} - point.y;
    float across = point.x - ${RANGE.x.toFixed(2)};
    const float lane = ${RANGE.laneWidth.toFixed(2)};
    const float span = ${(RANGE.firingLine - RANGE.back).toFixed(2)};
    float u = mod(across + 0.5*lane, lane) - 0.5*lane;
    float inside = stripe(across, 3.*lane);
    float run = stripe(down-span*0.5,span-0.5);
    float border = dashes(across-0.5*lane,0.09,lane)*stripe(across,3.*lane+0.2);
    float gapToEdge = 0.5*lane-abs(u);
    float ticks = max(dashes(down,0.05,1.)*stripe(gapToEdge-0.28,0.24),
                      dashes(down,0.09,5.)*stripe(gapToEdge-0.56,0.8));
    return vec4(${rgb("#303a41")},max(ticks*inside,border)*run);
  }
`;

const lab = /* glsl */ `
  vec4 floorInk(vec2 point) {
    vec2 p=point-vec2(${POOL.x.toFixed(2)},${POOL.z.toFixed(2)});
    vec2 edge=abs(p)-vec2(${POOL.halfX.toFixed(2)},${POOL.halfZ.toFixed(2)});
    float d=max(edge.x,edge.y);
    float opening=max(stripe(p.y+2.,2.1)*step(edge.y,0.),stripe(p.x,3.1)*step(edge.x,0.));
    float warning=(1.-opening)*max(stripe(d-.38,.045),stripe(d-.18,.22)*dashes(p.x+p.y,.16,.32));
    vec2 drop = vec2(point.x - ${(PEGS.wall + PEGS.length + 0.6).toFixed(2)},
                     abs(p.y) - ${((PEGS.columns / 2) * PEGS.pitch).toFixed(2)});
    float limit = max(drop.x,drop.y);
    float landing = max(stripe(limit, .05),stripe(limit+.21,.22)*dashes(point.x+point.y,.16,.32));
    vec2 bay = abs(point - vec2(${BLAST_BAY.x.toFixed(2)},${BLAST_BAY.z.toFixed(2)})) - vec2(2.8,5.95);
    float rim = max(bay.x,bay.y);
    float hazard = max(stripe(rim,.05),stripe(rim+.21,.22)*dashes(point.x+point.y,.16,.32));
    if(hazard>0.) return vec4(${rgb("#f77520")},hazard);
    return vec4(${rgb(signal.green)},max(warning,landing));
  }
`;
export const floorPaint = {
  lab: strokes + lab,
  court: strokes + court,
  atrium: strokes + atrium,
  range: strokes + range,
};
