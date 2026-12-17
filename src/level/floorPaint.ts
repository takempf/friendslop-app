import { Color } from "three";
import {
  COURT,
  BOARD_FACE,
  RIM_OFFSET,
  THREE_POINT_ARC_RADIUS,
  THREE_POINT_CORNER,
} from "@/constants/basketball";
import { RANGE } from "@/constants/range";
import { gates } from "./fixtures";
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

    float stain = 0.14*step(key,0.)*(1.-ink);
    return vec4((${rgb("#17212e")}*ink + ${rgb("#8e4c19")}*stain) / max(ink+stain,1e-5),ink+stain);
  }
`;

const atrium = /* glsl */ `
  vec4 route(vec2 p, float span, vec3 color, bool ball) {
    float edge = stripe(p.y-span*0.5,span);
    float paint = edge*max(stripe(p.x,1.9),stripe(p.x+1.1475,0.065));
    float ticks = dashes(span-p.y-0.0725,0.095,0.25);
    paint = max(paint,ticks*rectInk(p-vec2(1.19,span-1.125),vec2(0.22,2.25)));

    float white = 0.;
    for (int i=0; i<3; ++i) {
      float offset = p.y-1.3-2.7*float(i);
      white = max(white,stripe(offset-abs(p.x)*0.885,0.187)*stripe(p.x,1.04));
    }
    vec2 q = (p-vec2(0.,span-1.22))/0.56;
    float r = length(q);
    float symbol = stripe(r-0.93,0.115);
    if (ball) {
      q = mat2(0.896,0.444,-0.444,0.896)*q;
      float seams = max(stripe(q.x,0.115),stripe(q.y,0.115));
      seams = max(seams,stripe(abs(q.x)-0.32-0.44*q.y*q.y,0.115));
      symbol = max(symbol,seams*step(r,0.93));
    } else {
      symbol = max(symbol,max(stripe(r-0.47,0.115),stripe(r,0.32)));
      symbol = max(symbol,rectInk(vec2(min(abs(q.x),abs(q.y)),max(abs(q.x),abs(q.y))-0.84),vec2(0.12,0.52)));
    }
    return vec4(mix(color,vec3(1.),max(white,symbol)),0.94*paint);
  }
  vec4 floorInk(vec2 point) {
    vec2 a = point-vec2(${gates.court.center[0].toFixed(2)},${gates.court.center[2].toFixed(2)});
    vec2 b = point-vec2(${gates.range.center[0].toFixed(2)},${gates.range.center[2].toFixed(2)});
    vec4 orange = route(-a,10.2,${rgb(signal.orange)},true);
    vec4 blue = route(vec2(-b.y,b.x),10.7,${rgb(signal.blue)},false);
    return orange.a > blue.a ? orange : blue;
  }
`;

const range = /* glsl */ `
  vec4 floorInk(vec2 point) {
    float x = ${RANGE.firingLine.toFixed(2)} - point.x;
    float z = point.y - (${RANGE.z.toFixed(2)});
    const float lane = ${RANGE.laneWidth};
    float u = mod(z + 0.5*lane, lane) - 0.5*lane;
    float inside = stripe(z, 3.*lane);
    float run = stripe(x-21.,41.5);
    // Metre ticks and five-metre crossbars along the edges of each lane.
    float border = dashes(z-0.5*lane,0.086,lane)*stripe(z,3.*lane+0.2);
    float ticks = max(dashes(x,0.045,1.)*stripe(abs(u)-1.84,0.24),
                      dashes(x,0.075,5.)*stripe(abs(u)-1.63,0.67));
    float chalk = ticks * inside * run;
    float track = border*stripe(x-19.65,44.7);
    float mark = dashes(z+0.85*x,0.21,0.46)*stripe(x+0.85,0.32);
    float warning = max(mark,stripe(x+0.6,0.065))*inside;
    // Two open chevrons lead from each stand to the firing position.
    float arrow = stripe(u,0.89)*max(stripe(x+3.34+abs(u)*0.68,0.11),
                                    stripe(x+2.97+abs(u)*0.68,0.11))*inside;
    vec3 color = mix(${rgb(signal.blue)},${rgb("#d9e5eb")},max(chalk,arrow));
    return vec4(mix(color,${rgb(signal.orange)},warning),
                max(max(track,warning),max(chalk,arrow)));
  }
`;

export const floorPaint = {
  court: strokes + court,
  atrium: strokes + atrium,
  range: strokes + range,
};
