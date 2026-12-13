// Custom component "Fairy Light Strands" from the Shaders shader "Fairy Lights · Landing page / reflected light". Edit freely.
// shaders:type Custom:FairyLightStrands_9ef89cf4
// Each row is an independent chain. The rest catenary sets the cable length;
// only contact and the end of the staggered release wake the Verlet solver.
import { defineShader, wgsl, simulate, op, pass } from 'shaders/std';
import { hash11 } from 'shaders/std/wgsl';
const ROWS = 8;
const COLS = 768;
const LINKS = 24;
const LAST = 48;
const CHUNKS = 8;
const STEP = 6;
// Curve, clock, pointer, 25 Verlet nodes, sleep/step, impulse and saved layout.
const STATE = 3;
const SLEEP = 28;
const TOUCH = 29;
const LAYOUT = 30;
const PRESET = 31;
const POINT = 52;
const BOX = 101;
const BULB = 112;
const LIMIT = 208;
// Two extra cells per icicle hold the horizontal direction of links 1–3 and 4–6.
// They share the existing Verlet history and dispatch, not a second simulation.
const JOINT = BULB + LIMIT;
const prepare = op.kernel(wgsl`
  let j = cell.x;
  let r = cell.y;
  if (r >= spanCount()) { return vec4f(0.0); }
  if (j == 0) {
    // The half arc length is independent of the on-screen motion.
    let left = hook(r);
    let halfW = max(0.5 * (hook(r+1) - left), 0.0001);
    let depth = min(min(drop * 0.01,0.82) * fullness(r), halfW * 6.0);
    let before = read(vec2i(${LAYOUT},r));
    if (before.x == left && before.y == halfW && before.z == depth) { return read(cell); }
    var lo = 0.0;
    var hi = 5.0;
    for (var k = 0; k < 18; k++) {
      let u = 0.5 * (lo + hi);
      if (halfW * (cosh(u) - 1.0) < depth * u) { lo = u; } else { hi = u; }
    }
    let a = halfW / hi;
    return vec4f(left + halfW, a, a * sinh(hi), depth);
  }
  // Restart the stagger in place, without recreating the canvas or GPU pipelines.
  // The dial, power and resize change other uniforms, never this preset key.
  if (j == ${PRESET}) { return vec4f(presetKey,0.0,0.0,0.0); }
  if (j == 1) {
    let samePreset = read(vec2i(${PRESET},r)).x == presetKey;
    let age = select(0.0, min(2.0, read(cell).x + clamp(dt,0.0,0.05)), entrance > 0.5 && samePreset);
    return vec4f(age, hangFraction(age,r), read(cell).zw);
  }
  if (j == 2) { return vec4f(pointer, pointerOver, interactive); }
  if (j != ${SLEEP} && j != ${TOUCH} && j != ${LAYOUT}) { return read(cell); }
  let left = hook(r);
  let halfW = max(0.5 * (hook(r+1) - left), 0.0001);
  let depth = min(min(drop * 0.01,0.82) * fullness(r),halfW * 6.0);
  let shape = vec4f(left,halfW,depth,icicles);
  if (j == ${LAYOUT}) { return shape; }
  let lastShape = read(vec2i(${LAYOUT},r));
  let old = read(vec2i(${SLEEP},r));
  let h = clamp(dt,0.0,0.033333);
  let clock = read(vec2i(1,r));
  let fall = hangFraction(clock.x + clamp(dt,0.0,0.05),r);
  if (read(vec2i(${PRESET},r)).x != presetKey || any(shape != lastShape) || fall < 1.0 || speed < 0.0001) { return vec4f(0.0); }
  // Release the cord again on the first still frame after adjusting the drop.
  let release = (clock.y < 1.0 && entrance > 0.5) || (old.y == 0.0 && clock.x > 0.95 && interactive > 0.5);
  let prev = read(vec2i(2,r));
  let scaleXY = vec2f(aspect,1.0);
  let origin = prev.xy * scaleXY;
  let delta = (pointer - prev.xy) * scaleXY;
  let d2 = dot(delta,delta);
  var hit = vec4f(0.0);
  if (interactive > 0.5 && prev.w > 0.5 && pointerOver > 0.5 && prev.z > 0.5 && h > 0.00001 && d2 > 0.0000001 && d2 < 2.25) {
    // Sweep against the actual displaced wire. Spread a single contact along
    // material coordinates, never pull a vertex to a pointer position.
    let bounds = read(vec2i(${BOX}+${CHUNKS},r));
    let tail = select(0.0,pitchRatio*6.0,icicles > 0.5);
    let lo = min(origin,origin+delta);
    let hi = max(origin,origin+delta);
    if (hi.x > bounds.x-0.13 && lo.x < bounds.z+0.13 && lo.y < bounds.w+tail+0.13) {
      var best = 0.13;
      var contactT = 0.0;
      for (var i = 1; i < ${LAST}; i++) {
        let p = read(vec2i(${POINT}+i,r)).xy;
        let q = origin + delta * clamp(dot(p-origin,delta)/d2,0.0,1.0);
        let rel = q-p;
        let dist = length(vec2f(rel.x,rel.y-clamp(rel.y,0.0,tail)));
        if (dist < best) { best = dist; contactT = f32(i)/f32(${LAST}); }
      }
      let strength = 1.0-smoothstep(0.01,0.13,best);
      let vel = delta * min(1.0/h,5.5/sqrt(d2));
      hit = vec4f(vel,contactT,strength);
    }
  }
  if (j == ${TOUCH}) { return hit; }
  // At the end of the quiet interval, blend out any subpixel solver residue.
  var awake = max(0.0,old.x-h);
  if (release || hit.w > 0.0001) { awake = 3.2; }
  // Negative flag: already asleep on the preceding frame. Reuse its geometry.
  let sleeping = awake <= 0.0 && old.x <= 0.0 && clock.y >= 1.0;
  return vec4f(awake,h,old.y,select(select(0.0,1.0,release),-1.0,sleeping));
`);
const predict = op.kernel(wgsl`
  let i = cell.x - ${STATE};
  let r = cell.y;
  if (r >= spanCount() || i < 0 || i > ${LINKS}) { return read(cell); }
  let t = f32(i) / f32(${LINKS});
  let clock = read(vec2i(1,r));
  let motion = read(vec2i(${SLEEP},r));
  if (motion.w < 0.0) { return read(cell); }
  let h = motion.y;
  let curve = read(vec2i(0,r));
  if (i == 0 || i == ${LINKS} || motion.x <= 0.0 || motion.w > 0.5) {
    let rest = drape(curve,t,r,clock.y);
    // The hooks stop feeding cord at full length. Release the residual lateral
    // motion into the constrained chain, not a repeating animation.
    let kick = vec2f(0.17 * cos(2.7*f32(r)),0.05) * (4.0*t*(1.0-t)*motion.w*h);
    return vec4f(rest,rest-kick);
  }
  let v = read(cell);
  if (h < 0.00001) { return v; }
  let p = v.xy;
  let hh = max(motion.z,0.00001);
  var vel = (p-v.zw) / hh;
  // Viscous damping removes high-frequency folds faster than the broad swing.
  let l = read(cell-vec2i(1,0));
  let u = read(cell+vec2i(1,0));
  vel += ((l.xy-l.zw + u.xy-u.zw)*0.5/hh-vel) * (1.0-exp(-19.0*h));
  let touch = read(vec2i(${TOUCH},r));
  if (touch.w > 0.0) {
    let width = clamp(0.33/max(curve.z,0.1),0.14,0.42);
    let weight = 1.0-smoothstep(0.0,width,abs(t-touch.z));
    // A taut span has much less room for a sideways excursion than a deep one.
    let slack = smoothstep(0.08,0.55,curve.w/max(curve.z,0.0001));
    let push = vec2f(touch.x*mix(0.13,0.83,slack),touch.y*0.63-0.085*abs(touch.x));
    vel = mix(vel,push,weight*touch.w*(1.0-exp(-26.0*h)));
  }
  vel *= exp(-3.65*h);
  let stepLen = 2.0*curve.z / f32(${LINKS});
  var travel = (vel+vec2f(0.0,8.5*h))*h;
  // Resist sharp bends in slack wire before projecting the link lengths.
  let bend = 0.5*(l.xy+u.xy)-p;
  let crease = smoothstep(0.08,0.27,length(bend)/max(stepLen,0.00001));
  travel += bend * crease * min(0.34,920.0*h*h);
  travel *= min(1.0,0.75*stepLen/max(length(travel),0.000001));
  return vec4f(p+travel,p);
`);
// Linearised distance constraints form a tridiagonal system. Eliminate the
// links from both fixed ends towards this node, then solve the remaining pair.
// A correction reaches the *whole* rope in one pass, not one neighbour per pass.
const constrain = op.kernel(
	wgsl`
  let r = cell.y;
  let j = cell.x - ${STATE};
  let v = read(cell);
  if (j <= 0 || j >= ${LINKS} || r >= spanCount()) { return v; }
  let motion = read(vec2i(${SLEEP},r));
  if (motion.x <= 0.0 || motion.y < 0.00001) { return v; }
  let seg = 2.0 * read(vec2i(0,r)).z / f32(${LINKS});
  var ends: array<vec4f,2>;
  for (var side = 0; side < 2; side++) {
    let dir = 1-2*side;
    var k = side * ${LINKS};
    var p = read(vec2i(${STATE}+k,r)).xy;
    var axis = vec2f(0.0);
    var rhs = 0.0;
    var diag = 1.0;
    for (var i = 0; i < ${LINKS}; i++) {
      if (k == j) { break; }
      k += dir;
      let q = read(vec2i(${STATE}+k,r)).xy;
      let d = max(length(p-q),0.000001);
      let nextAxis = (p-q)/d;
      let cosA = clamp(dot(axis,nextAxis),-1.0,1.0);
      let factor = cosA/diag;
      rhs = (d-seg) + factor*rhs;
      diag = max(1.0,select(2.0,1.0,i==0)-cosA*factor);
      axis = nextAxis;
      p = q;
    }
    ends[side] = vec4f(axis,rhs,diag);
  }
  let a = ends[0];
  let b = ends[1];
  let crossTerm = dot(a.xy,b.xy);
  let det = max(a.w*b.w-crossTerm*crossTerm,0.00001);
  let correction = (a.xy*(a.z*b.w-b.z*crossTerm) + b.xy*(b.z*a.w-a.z*crossTerm))/det;
  let q = v.xy + correction * min(1.0,seg/max(length(correction),0.000001));
  return vec4f(q,v.zw);
`,
	{ iterations: 3 }
);
const place = op.kernel(wgsl`
  let j = cell.x - ${POINT};
  let r = cell.y;
  if (r >= spanCount()) { return vec4f(0.0); }
  if (cell.x != 1 && (j < 0 || j > ${LAST})) { return read(cell); }
  let curve = read(vec2i(0,r));
  if (cell.x == 1) {
    let timing = read(cell);
    let count = clamp(round(2.0 * curve.z / max(0.01, bulbSpacing)), 1.0, f32(${LIMIT}));
    var first = 0.0;
    for (var i = 0; i < r; i++) {
      first += clamp(round(2.0 * read(vec2i(0,i)).z / max(0.01, bulbSpacing)), 1.0, f32(${LIMIT}));
    }
    return vec4f(timing.xy, count, first);
  }
  let t = f32(j)/f32(${LAST});
  let sleepState = read(vec2i(${SLEEP},r));
  if (sleepState.w < 0.0) { return read(cell); }
  let awake = sleepState.x;
  let clock = read(vec2i(1,r));
  if (awake <= 0.0) { return vec4f(drape(curve,t,r,clock.y),0.0,0.0); }
  // Smooth half-link samples keep the wire and lamp attachment points together.
  let k = ${STATE} + j/2;
  var p = read(vec2i(k,r)).xy;
  if ((j & 1) != 0) {
    let q = read(vec2i(k+1,r)).xy;
    let l = read(vec2i(max(${STATE},k-1),r)).xy;
    let u = read(vec2i(min(${STATE}+${LINKS},k+2),r)).xy;
    let bend = select(p+q-l-u,vec2f(0.0),j == 1 || j == ${LAST}-1);
    p = 0.5*(p+q)+bend*0.0625;
  }
  if (awake < 0.65) { p = mix(drape(curve,t,r,1.0),p,smoothstep(0.0,0.65,awake)); }
  return vec4f(p,0.0,0.0);
`);
// Each box encloses six consecutive segments, including both endpoints.
// Bake lamp tilt and intensity here so the entire halo shares one light sample.
const bake = op.kernel(wgsl`
  let r = cell.y;
  let j = cell.x;
  if (j < ${BOX} || r >= spanCount()) { return read(cell); }
  if (j < ${BULB} && read(vec2i(${SLEEP},r)).w < 0.0) { return read(cell); }
  if (j == ${BOX} + ${CHUNKS}) {
    var lo = read(vec2i(${POINT},r)).xy;
    var hi = lo;
    for (var i = 1; i <= ${LAST}; i++) {
      let p = read(vec2i(${POINT}+i,r)).xy;
      lo = min(lo,p);
      hi = max(hi,p);
    }
    return vec4f(lo,hi);
  }
  if (j < ${BOX} + ${CHUNKS}) {
    let start = ${POINT} + (j - ${BOX}) * ${STEP};
    var lo = read(vec2i(start,r)).xy;
    var hi = lo;
    for (var i = 1; i <= ${STEP}; i++) {
      let p = read(vec2i(start+i,r)).xy;
      lo = min(lo,p);
      hi = max(hi,p);
    }
    return vec4f(lo,hi);
  }
  let rowInfo = read(vec2i(1,r));
  let joint = j >= ${JOINT};
  let motion = read(vec2i(${SLEEP},r));
  if (joint && (icicles < 0.5 || motion.x <= 0.0)) { return vec4f(0.0); }
  let slot = select(j - ${BULB},(j - ${JOINT})/2,joint);
  if (slot < 0 || slot >= i32(rowInfo.z)) { return vec4f(0.0); }
  let u = (f32(slot) + 0.5) * f32(${LAST}) / rowInfo.z;
  let ix = ${POINT} + min(i32(u), ${LAST}-1);
  let p = mix(read(vec2i(ix,r)), read(vec2i(ix+1,r)), fract(u));
  let id = rowInfo.w + f32(slot);
  let jitter = (hash11(id * 3.17 + 1.3) - 0.5) * select(0.4,0.055,icicles > 0.5);
  // Each socket carries a separate damped pendulum. Use the two preceding
  // attachment positions for acceleration so the swing trails the rope.
  var tilt = sin(jitter);
  let lampCell = vec2i(${BULB}+slot,r);
  if (motion.x > 0.0 && motion.y > 0.00001 && motion.z > 0.00001 && motion.w < 0.5) {
    let prev = read(lampCell);
    let older = readPrev(lampCell);
    let h = motion.y;
    let ratio = min(2.0,h/motion.z);
    let impulse = (p.x-prev.x)-(prev.x-older.x)*ratio;
    let touch = read(vec2i(${TOUCH},r));
    let brush = (1.0-smoothstep(0.0,0.095,abs(u/f32(${LAST})-touch.z))) * touch.w;
    let kick = touch.x * brush * h * min(1.0,21.0*h);
    let fade = smoothstep(0.0,0.45,motion.x);
    let swing = prev.z - tilt;
    let inertia = (prev.z-older.z)*ratio*exp(-4.7*h);
    let omega = select(14.5,11.5,icicles > 0.5) + 3.5*hash11(id+0.5);
    let force = clamp(impulse*select(15.0,6.0,icicles > 0.5),-0.15,0.15);
    let depth = max(0.0,pointer.y-p.y-1.95*bulbSize);
    let tap = select(3.7,1.6*(1.0-smoothstep(0.0,2.5*pitchRatio,depth)),icicles > 0.5);
    let next = swing + inertia - swing*omega*omega*h*h - force + kick*tap;
    tilt = clamp(tilt + next*fade,-0.86,0.86);
    if (joint) {
      // Gravity gives each segment tension proportional to the number of
      // lamps below it. Integrate the difference between the accelerations
      // at its two ends. Project back to exact link lengths when drawing.
      let n = 1 + min(5,i32(hash11(id*5.72+4.3)*6.0));
      let start = ((j-${JOINT}) & 1)*3;
      if (start >= n) { return vec4f(0.0); }
      let addr = vec2i(${JOINT}+2*slot,r);
      let top = read(addr).xyz;
      let bot = read(addr+vec2i(1,0)).xyz;
      let angles = array<f32,8>(0.0,top.x,top.y,top.z,bot.x,bot.y,bot.z,0.0);
      let prior = readPrev(cell);
      let pitch = max(pitchRatio,0.005);
      let response = min(0.135,8.8*h*h/pitch);
      let pivot = impulse + 1.95*bulbSize*((tilt-prev.z)-(prev.z-older.z)*ratio);
      let anchorStep = clamp(pivot/pitch,-0.17,0.17);
      var outAngles = vec4f(0.0);
      for (var k=0; k<3; k++) {
        let i = start+k;
        if (i >= n) { break; }
        let mass = f32(n-i);
        let a = angles[i+1];
        let load = mass*a;
        let upper = select(load-(mass+1.0)*angles[i],0.0,i==0);
        let lower = (mass-1.0)*angles[i+2]-load;
        let velocity = (a-prior[k])*ratio*exp(-4.0*h);
        let dist = (depth/pitch-f32(i+1))*0.49;
        let direct = 2.5*kick*(exp(-dist*dist)-select(exp(-(dist+0.49)*(dist+0.49)),0.0,i==0));
        let bend = a + velocity + response*(lower-upper) - select(0.0,anchorStep,i==0) + direct;
        outAngles[k] = clamp(bend,-0.59,0.59)*fade;
      }
      return outAngles;
    }
  }
  if (joint) { return vec4f(0.0); }
  return vec4f(p.xy, tilt, lampLevel(id));
`);
export const FairyLightStrands = defineShader({
	name: 'FairyLightStrands_9ef89cf4',
	description: 'Draped glass lights with a staggered entrance. Brush a cord to set it swinging.',
	animatedTime: { speed: 'speed' },
	props: {
		presetKey: { default: 1 },
		pitchRatio: { default: 0.058 },
		power: { default: 1, ui: { type: 'range', min: 0, max: 1, step: 0.01, label: 'Power' } },
		strands: {
			default: 5,
			ui: { type: 'range', min: 1, max: 8, step: 1, label: 'Strands', group: 'Hanging' }
		},
		drop: {
			default: 78,
			ui: { type: 'range', min: 6, max: 82, step: 1, label: 'Drop (%)', group: 'Hanging' },
			description:
				'Depth of the deepest loop as a percentage of the frame. Icicles reserve space for their tails.'
		},
		variation: {
			default: 1,
			ui: { type: 'range', min: 0, max: 1, step: 0.01, label: 'Unevenness', group: 'Hanging' },
			description: 'From matching scallops to a hand-hung string.'
		},
		icicles: { default: false, ui: { type: 'checkbox', label: 'Icicles', group: 'Hanging' } },
		bulbA: { default: '#ff4a3a', ui: { type: 'color', label: 'Bulb A', group: 'Bulb colors' } },
		bulbB: { default: '#ffb02e', ui: { type: 'color', label: 'Bulb B', group: 'Bulb colors' } },
		bulbC: { default: '#38d47a', ui: { type: 'color', label: 'Bulb C', group: 'Bulb colors' } },
		bulbD: { default: '#3d8bff', ui: { type: 'color', label: 'Bulb D', group: 'Bulb colors' } },
		bulbSize: {
			default: 0.0165,
			ui: {
				type: ['range', 'map'],
				min: 0.008,
				max: 0.025,
				step: 0.0005,
				label: 'Bulb size',
				group: 'Lights'
			}
		},
		bulbSpacing: {
			default: 0.072,
			ui: { type: 'range', min: 0.045, max: 0.18, step: 0.001, label: 'Spacing', group: 'Lights' }
		},
		glow: {
			default: 0.5,
			ui: { type: ['range', 'map'], min: 0, max: 1.6, step: 0.01, label: 'Glow', group: 'Lights' }
		},
		spill: {
			default: 0.86,
			ui: {
				type: ['range', 'map'],
				min: 0,
				max: 2,
				step: 0.01,
				label: 'Wall light',
				group: 'Lights'
			},
			description: 'Reflected bulb color behind the cable. Set to zero for just the bulbs.'
		},
		spread: {
			default: 0.16,
			ui: {
				type: 'range',
				min: 0.08,
				max: 0.26,
				step: 0.005,
				label: 'Wall distance',
				group: 'Lights'
			}
		},
		wireColor: { default: '#333333', ui: { type: 'color', label: 'Wire', group: 'Lights' } },
		twinkleMode: {
			default: 'twinkle',
			ui: {
				type: 'select',
				label: 'Pattern',
				group: 'Motion',
				options: [
					{ value: 'steady', label: 'Steady' },
					{ value: 'twinkle', label: 'Twinkle' },
					{ value: 'chase', label: 'Chase' }
				]
			}
		},
		entrance: { default: true, ui: { type: 'checkbox', label: 'Hang on start', group: 'Motion' } },
		interactive: {
			default: true,
			ui: { type: 'checkbox', label: 'Brush to swing', group: 'Motion' }
		},
		speed: {
			default: 1,
			ui: { type: 'range', min: 0, max: 2, step: 0.05, label: 'Speed', group: 'Motion' }
		}
	},
	helpers: wgsl`
    fn spanCount() -> i32 { return clamp(i32(round(strands)),1,${ROWS}); }
    fn hook(i:i32) -> f32 {
      let n = spanCount();
      let even = f32(i) / f32(n);
      if (i == 0 || i == n) { return even * aspect; }
      var pos = even + 0.155 * sin(4.1 * f32(i)) / f32(n);
      if (n == 5) {
        const hooks = array<f32,6>(0.0,0.1792,0.33,0.6315,0.8036,1.0);
        pos = hooks[clamp(i,0,5)];
      }
      return mix(even,pos,variation) * aspect;
    }
    fn fullness(i:i32) -> f32 {
      const depths = array<f32,8>(0.437,1.0,0.974,0.786,0.514,0.84,0.62,0.92);
      if (spanCount() == 1) { return 1.0; }
      return mix(1.0,depths[clamp(i,0,7)],variation);
    }
    fn hangFraction(age:f32,r:i32) -> f32 {
      if (entrance < 0.5 || speed < 0.0001) { return 1.0; }
      let delay = 0.34*f32(r)/max(1.0,f32(spanCount()-1));
      return 0.31 + 0.69*smoothstep(0.0,0.60,age-delay);
    }
    fn drape(curve:vec4f,t:f32,r:i32,fall:f32) -> vec2f {
      if (t <= 0.0) { return vec2f(hook(r),0.0); }
      if (t >= 1.0) { return vec2f(hook(r+1),0.0); }
      let arc = (2.0*t-1.0)*curve.z;
      let a = curve.y;
      var x = curve.x + a*asinh(arc/a);
      if (fall < 1.0) { x = mix(mix(hook(r),hook(r+1),t),x,fall); }
      return vec2f(x,max(0.0,curve.w+a-length(vec2f(a,arc)))*fall);
    }
    fn direction(x:f32) -> vec2f { return vec2f(x,sqrt(max(0.0,1.0-x*x))); }
    fn lampLevel(id:f32) -> f32 {
      if (twinkleMode < 0.5) { return 1.0; }
      if (twinkleMode < 1.5) {
        let h1 = hash11(id * 1.618 + 0.37);
        let h2 = hash11(id * 2.414 + 7.1);
        let w1 = 0.5 + 0.5 * sin(time * (0.8 + 1.86 * h1) + 6.2832 * h2);
        let w2 = 0.5 + 0.5 * sin(time * (2.26 + 1.46 * h2) + 6.2832 * h1);
        return 0.045 + 0.955 * smoothstep(0.0,0.35,w1*w2);
      }
      let phase = fract(id / 15.0 - time * 0.48);
      if (icicles > 0.5) { return phase; }
      return 0.14 + 0.86 * smoothstep(0.0,0.14,phase) * (1.0 - smoothstep(0.2,0.77,phase));
    }
  `,
	inputs: {
		hash11,
		rope: simulate.grid({
			resolution: [COLS, ROWS],
			precision: 'full',
			history: 2,
			init: wgsl`return vec4f(0.0);`,
			step: [prepare, predict, constrain, place, bake]
		}),
		// Four irradiance channels, one per palette entry. Project point sources
		// straight from the rope simulation; no extra full-frame color target.
		wall: pass(
			wgsl`
      if (power <= 0.0 || spill <= 0.0) { return vec4f(0.0); }
      let q = vec2f(uv.x*aspect,uv.y*0.78+0.115);
      let reach = max(0.06,spread);
      let inv = 1.0/(reach*reach);
      let ice = icicles > 0.5;
      let tail = select(0.0,pitchRatio*6.0,ice);
      var energy = vec4f(0.0);
      for (var r = 0; r < ${ROWS}; r++) {
        if (r >= spanCount()) { break; }
        let row = (f32(r)+0.5)/f32(${ROWS});
        let box = rope(vec2f((f32(${BOX}+${CHUNKS})+0.5)/f32(${COLS}),row));
        let gap = max(box.xy-q,q-box.zw);
        if (max(gap.x,gap.y)>4.0*reach+tail) { continue; }
        let info = rope(vec2f(1.5/f32(${COLS}),row));
        for (var i = 0; i < ${LIMIT}; i++) {
          if (i >= i32(info.z)) { break; }
          let lamp = rope(vec2f((f32(${BULB}+i)+0.5)/f32(${COLS}),row));
          let id = i32(info.w)+i;
          let dir = direction(lamp.z);
          let d = q-lamp.xy-dir*(1.95*bulbSize);
          if (!ice) {
            let u = dot(d,d)*inv;
            energy[id & 3] += lamp.w*exp(-0.5*u);
          } else {
            let end = 1 + min(5,i32(hash11(f32(id)*5.72+4.3)*6.0));
            var delta = d;
            var jointData = vec4f(0.0);
            for (var b = 0; b <= end; b++) {
              if (b > 0) {
                if (b==1 || b==4) {
                  let addr = ${JOINT}+2*i+(b-1)/3;
                  jointData = rope(vec2f((f32(addr)+0.5)/f32(${COLS}),row));
                }
                delta -= direction(jointData[(b-1)%3])*pitchRatio;
              }
              var intensity = lamp.w;
              if (twinkleMode > 1.5) {
                let phase = fract(lamp.w+f32(b)*0.096);
                intensity = 0.10 + 0.9*smoothstep(0.0,0.09,phase)*(1.0-smoothstep(0.10,0.42,phase));
              }
              energy[(id+b)&3] += intensity*exp(-0.5*dot(delta,delta)*inv)*0.36;
            }
          }
        }
      }
      let radiance = energy.x*bulbA.rgb + energy.y*bulbB.rgb + energy.z*bulbC.rgb + energy.w*bulbD.rgb;
      let hue = radiance - vec3f(0.78*min(radiance.r,min(radiance.g,radiance.b)));
      let bounce = hue * (power*0.142*0.15/reach);
      return vec4f(bounce,1.0);
    `,
			{ scale: 0.0625 }
		)
	},
	paint: wgsl`
    let p = uv * vec2f(aspect,1.0);
    let px = 1.0 / max(viewport.y,1.0);
    let ice = icicles > 0.5;
    let br = max(bulbSize,0.002);
    let halo = min(br * 7.6,select(0.2,0.085,ice));
    let wire = select(0.00139,0.00105,ice);
    let w = max(wire,0.5*px);
    let aa = wire / w;
    let pad = halo + br * 2.0 + px;
    let tail = select(0.0,pitchRatio*6.0,ice);
    let sidePad = pad + tail * 0.60;
    let n = spanCount();
    let invHalo = 1.0 / (halo * halo);
    let invCore = -1.0 / (br*br*2.25);
    let bodyRange = (br*2.0+px)*(br*2.0+px);
    var cable = 0.0;
    var glass = 0.0;
    var bulb = vec3f(0.0);
    var light = vec3f(0.0);
    for (var r = 0; r < ${ROWS}; r++) {
      if (r >= n) { break; }
      let row = (f32(r)+0.5) / f32(${ROWS});
      let bounds = rope(vec2f((f32(${BOX}+${CHUNKS})+0.5)/f32(${COLS}),row));
      if (p.y > bounds.w + pad + tail || p.x < bounds.x-sidePad || p.x > bounds.z+sidePad) { continue; }
      let rowInfo = rope(vec2f(1.5 / f32(${COLS}),row));
      let per = rowInfo.z / f32(${CHUNKS});
      for (var k = 0; k < ${CHUNKS}; k++) {
        let box = rope(vec2f((f32(${BOX}+k)+0.5)/f32(${COLS}),row));
        let gap = max(box.xy-p,p-box.zw);
        if (gap.x > sidePad || box.y-p.y > pad || p.y-box.w > pad + tail) { continue; }
        if (max(gap.x,gap.y) <= w + px) {
          let j = ${POINT} + k * ${STEP};
          var a = rope(vec2f((f32(j)+0.5)/f32(${COLS}),row)).xy;
          for (var i = 1; i <= ${STEP}; i++) {
            let b = rope(vec2f((f32(j+i)+0.5)/f32(${COLS}),row)).xy;
            let ab = b-a;
            let d = length(p-a-ab*clamp(dot(p-a,ab)/max(dot(ab,ab),1e-10),0.0,1.0));
            cable = max(cable,aa * clamp(0.5+(w-d)/px,0.0,1.0));
            a = b;
          }
        }
        let begin = i32(ceil(f32(k)*per-0.5));
        let end = i32(ceil(f32(k+1)*per-0.5));
        for (var s = begin; s < end; s++) {
          let lamp = rope(vec2f((f32(${BULB}+s)+0.5)/f32(${COLS}),row));
          let rel = p - lamp.xy;
          if (abs(rel.x) > sidePad) { continue; }
          let id = rowInfo.w + f32(s);
          let head = 1.95*br;
          var last = 0;
          if (ice) { last = 1 + min(5,i32(hash11(id*5.72+4.3)*6.0)); }
          let reach = pitchRatio*f32(last);
          if (rel.y < -halo || rel.y > head+reach+halo || abs(rel.x) > head+halo+reach*0.60) { continue; }
          var offset = rel;
          var jointData = vec4f(0.0);
          for (var b=0; b<=last; b++) {
            var dir = direction(lamp.z);
            var len = head;
            if (b>0) {
              if (b==1 || b==4) {
                let addr = ${JOINT}+2*s+(b-1)/3;
                jointData = rope(vec2f((f32(addr)+0.5)/f32(${COLS}),row));
              }
              dir = direction(jointData[(b-1)%3]);
              len = pitchRatio;
            }
            let across = dot(offset,vec2f(dir.y,-dir.x));
            let along = dot(offset,dir);
            let stemD = max(abs(across)-w,max(-along,along-len));
            cable = max(cable,aa * clamp(0.5-stemD/px,0.0,1.0));
            offset -= len*dir;
            let local = vec2f(across,along-len);
            let d2 = dot(local,local);
            if (d2 >= halo*halo) { continue; }
            var level = lamp.w;
            if (ice && twinkleMode > 1.5) {
              let wave = fract(level + f32(b)*0.096);
              level = 0.10 + 0.9 * smoothstep(0.0,0.09,wave) * (1.0-smoothstep(0.10,0.42,wave));
            }
            level *= power;
            let channel = (i32(id)+b) & 3;
            let tint = select(select(bulbA.rgb,bulbB.rgb,channel==1),select(bulbC.rgb,bulbD.rgb,channel==3),channel>=2);
            let hf = 1.0 - d2 * invHalo;
            light += tint * level * glow * (hf*hf*hf*hf*0.1 + exp(d2*invCore)*0.45);
            if (d2 > bodyRange) { continue; }
            let capD = max(abs(across)-br*0.32,abs(local.y+br*1.17)-br*0.26);
            cable = max(cable,clamp(0.5-capD/px,0.0,1.0));
            let e = local / (br * vec2f(0.8,1.05));
            let rr = dot(e,e);
            let cov = clamp(0.5-(sqrt(rr)-1.0)*br*0.85/px,0.0,1.0);
            if (cov <= 0.0) { continue; }
            let spec = e + vec2f(0.35,0.4);
            let unlit = tint * mix(0.036,0.05,power) + vec3f(0.012);
            let core = mix(tint,vec3f(1.0),0.65)*exp(-rr/0.12)*1.6;
            let col = unlit + (tint * max(0.0,1.0-0.33*rr) + core)*2.24*level + vec3f(exp(-dot(spec,spec)/0.02)*mix(0.16,0.35,power));
            bulb = mix(bulb,col, cov);
            glass += (1.0-glass)*cov;
          }
        }
      }
    }
    let base = (wireColor.rgb + 0.25*light)*cable;
    var col = bulb + (base + light)*(1.0-glass);
    let lit = clamp(max(light.r,max(light.g,light.b)),0.0,1.0);
    var alpha = 1.0 - (1.0-cable)*(1.0-glass)*(1.0-lit);
    if (power > 0.0 && spill > 0.0) {
      let bounce = wall(uv).rgb * (spill*(1.0-smoothstep(0.57,0.995,uv.y)));
      let peak = max(bounce.r,max(bounce.g,bounce.b));
      let gain = (1.0-alpha)*0.27/(0.27+peak);
      col += bounce*gain;
      alpha += peak*gain;
    }
    if (alpha < 0.0001) { return vec4f(0.0); }
    return vec4f(col/alpha,alpha);
  `
});
export default FairyLightStrands;
