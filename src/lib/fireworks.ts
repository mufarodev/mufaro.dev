// WebGL2 HDR Kawase-bloom + 4x4 Bayer-dithered pixel fireworks engine
// Built on the same 3px celestial pixel grid as PixelStars and HeroArtwork,
// with automatic Canvas 2D fallback if WebGL2 is unavailable.

import type { Rgb, ThemeConfig } from './theme';

export const CELL = 3;

type Color3 = readonly [number, number, number];

type ShellKind =
	| 'chrysanthemum'
	| 'willow'
	| 'saturn'
	| 'crossette'
	| 'palm'
	| 'strobe'
	| 'starburst';

type TrailPoint = {
	x: number;
	y: number;
	size: number;
	at: number;
};

type Rocket = {
	x: number;
	y: number;
	z: number;
	vx: number;
	vy: number;
	vz: number;
	targetY: number;
	gravity: number;
	age: number;
	wobbleAmp: number;
	wobbleFreq: number;
	wobblePhase: number;
	primary: Color3;
	secondary: Color3;
	kind: ShellKind;
	thickTail: boolean;
	shedCarry: number;
	trail: TrailPoint[];
};

type SparkKind = 'normal' | 'star' | 'glitter' | 'ember' | 'comet';

type Spark = {
	x: number;
	y: number;
	z: number;
	vx: number;
	vy: number;
	vz: number;
	drag: number;
	gravity: number;
	age: number;
	life: number;
	color: Color3;
	endColor: Color3;
	colorShift: number;
	size: number;
	brightness: number;
	kind: SparkKind;
	strobeRate: number;
	strobePhase: number;
	crackle: boolean;
	splitAt: number;
	shedRate: number;
	shedCarry: number;
	tailSpan: number;
	trail: TrailPoint[];
};

type Flash = {
	x: number;
	y: number;
	z: number;
	radius: number;
	age: number;
	life: number;
	color: Color3;
	strength: number;
	shockwave: boolean;
};

type Smoke = {
	x: number;
	y: number;
	z: number;
	vx: number;
	vy: number;
	radius: number;
	grow: number;
	age: number;
	life: number;
	seed: number;
	baseColor: Color3;
	baseGlow: number;
};

type FboTarget = {
	fbo: WebGLFramebuffer;
	tex: WebGLTexture;
	width: number;
	height: number;
};

export type SafeRect = {
	left: number;
	top: number;
	right: number;
	bottom: number;
};

export type FireworksEngine = {
	resize: (cssWidth: number, cssHeight: number) => void;
	setSafeRect: (rect: SafeRect | null) => void;
	step: (dt: number, now: number) => void;
	launchAt: (screenX: number, screenY: number) => void;
	launchSalute: () => void;
	resetSchedule: (delayMs: number, now: number) => void;
	clear: () => void;
	destroy: () => void;
};

const TWINKLE_ARMS = [0, 1, 2, 2, 1, 2, 1, 0];

// Warm starlight gold & ember colors harmonized with mufaro.dev's pastel sky
const GOLD_LINEAR: Color3 = [1.0, 0.72, 0.28];
const CHAMPAGNE_LINEAR: Color3 = [1.0, 0.88, 0.58];
const WARM_EMBER: Color3 = [1.0, 0.48, 0.2];
const WHITE_HOT: Color3 = [1.0, 0.98, 0.95];

function srgbToLinearRich(rgb: Rgb, boost = 0.22): Color3 {
	const r = Math.pow(rgb[0] / 255, 2.2);
	const g = Math.pow(rgb[1] / 255, 2.2);
	const b = Math.pow(rgb[2] / 255, 2.2);
	const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
	const sr = Math.max(0.03, lum + (r - lum) * (1 + boost));
	const sg = Math.max(0.03, lum + (g - lum) * (1 + boost));
	const sb = Math.max(0.03, lum + (b - lum) * (1 + boost));
	const peak = Math.max(sr, sg, sb, 0.001);
	return [sr / peak, sg / peak, sb / peak];
}

function lerpColor(a: Color3, b: Color3, t: number): [number, number, number] {
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function rand(min: number, max: number) {
	return min + Math.random() * (max - min);
}

// ---------------------------------------------------------------------------
// WebGL2 HDR Bloom + Bayer-Dithered Pixel Renderer (CELL = 3 grid)
// ---------------------------------------------------------------------------

const FULLSCREEN_VS = `#version 300 es
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
	vUv = aPos * 0.5 + 0.5;
	gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const RIBBON_VS = `#version 300 es
in vec2 aPos;
in vec2 aUv;
in vec4 aColor;
uniform vec2 uViewport;
out vec2 vUv;
out vec4 vColor;
void main() {
	vUv = aUv;
	vColor = aColor;
	vec2 ndc = (aPos / uViewport) * 2.0 - 1.0;
	gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}`;

const RIBBON_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
out vec4 outColor;
void main() {
	float d = abs(vUv.x);
	float outer = exp(-d * d * 3.4);
	float core = exp(-d * d * 12.0);
	float along = pow(clamp(vUv.y, 0.0, 1.0), 1.45);
	float tip = smoothstep(0.0, 0.08, vUv.y);
	vec3 col = mix(vColor.rgb, vec3(1.0, 0.98, 0.95), core * 0.45 * along);
	float energy = (outer * 0.62 + core * 0.95) * along * tip * vColor.a;
	outColor = vec4(col * energy, 0.0);
}`;

const QUAD_VS = `#version 300 es
in vec2 aPos;
in vec2 aUv;
in vec4 aColor;
in vec2 aMeta;
uniform vec2 uViewport;
out vec2 vUv;
out vec4 vColor;
out vec2 vMeta;
void main() {
	vUv = aUv;
	vColor = aColor;
	vMeta = aMeta;
	vec2 ndc = (aPos / uViewport) * 2.0 - 1.0;
	gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}`;

const QUAD_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
in vec2 vMeta;
out vec4 outColor;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	float a = hash21(i);
	float b = hash21(i + vec2(1.0, 0.0));
	float c = hash21(i + vec2(0.0, 1.0));
	float d = hash21(i + vec2(1.0, 1.0));
	return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
	float v = 0.0;
	float amp = 0.55;
	mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
	for (int i = 0; i < 3; i++) {
		v += amp * vnoise(p);
		p = rot * p * 2.05 + vec2(3.7, 1.9);
		amp *= 0.5;
	}
	return v;
}

void main() {
	vec2 p = vUv;
	float r = length(p);
	float kind = vMeta.x;

	if (kind < 0.5) {
		// 0: Crisp hot pixel spark head
		if (r >= 1.0) discard;
		float edge = smoothstep(1.0, 0.35, r);
		float halo = exp(-r * r * 5.2);
		float core = exp(-r * r * 22.0);
		vec3 col = mix(vColor.rgb, vec3(1.0, 0.98, 0.95), clamp(core * 0.9, 0.0, 1.0));
		float energy = (halo * 0.65 + core * 1.85) * edge * vColor.a;
		outColor = vec4(col * energy, 0.0);
		return;
	}

	if (kind < 1.5) {
		// 1: Crisp 4-arm pixel cross star (exact silhouette of PixelStars & .greet-star)
		float arms = vMeta.y;
		vec2 cell = abs(p) * 3.0;
		bool isCenter = cell.x < 0.62 && cell.y < 0.62;
		bool onH = cell.y < 0.62 && cell.x < (arms + 0.62);
		bool onV = cell.x < 0.62 && cell.y < (arms + 0.62);
		bool isDiag = arms >= 1.9 && cell.x < 1.48 && cell.y < 1.48;

		float shape = 0.0;
		vec3 col = vColor.rgb;
		if (isCenter) {
			shape = 1.85;
			col = mix(vColor.rgb, vec3(1.0, 0.99, 0.97), arms > 0.5 ? 0.92 : 0.45);
		} else if (onH || onV) {
			float dist = max(cell.x, cell.y);
			shape = dist > 1.55 ? 0.62 : 1.05;
		} else if (isDiag) {
			shape = 0.36;
		} else {
			// Tiny soft halo inside quad to feed Kawase bloom smoothly
			float halo = exp(-r * r * 6.5) * 0.24 * smoothstep(1.0, 0.5, r);
			outColor = vec4(vColor.rgb * halo * vColor.a, 0.0);
			return;
		}
		outColor = vec4(col * shape * vColor.a, 0.0);
		return;
	}

	if (kind < 2.5) {
		// 2: Champagne pixel glitter glint (snaps between 1px core and crisp + cross)
		float arms = vMeta.y;
		vec2 cell = abs(p) * 2.2;
		bool isCenter = cell.x < 0.62 && cell.y < 0.62;
		bool onArm = arms > 0.5 && ((cell.y < 0.62 && cell.x < 1.62) || (cell.x < 0.62 && cell.y < 1.62));
		if (isCenter) {
			outColor = vec4(vec3(1.0, 0.99, 0.96) * 2.0 * vColor.a, 0.0);
			return;
		}
		if (onArm) {
			outColor = vec4(vColor.rgb * 0.95 * vColor.a, 0.0);
			return;
		}
		float halo = exp(-r * r * 7.5) * 0.22 * smoothstep(1.0, 0.45, r);
		outColor = vec4(vColor.rgb * halo * vColor.a, 0.0);
		return;
	}

	if (kind < 3.5) {
		// 3: Burst sky flash + expanding shockwave ring (dithered in composite)
		if (r >= 1.0) discard;
		float ageT = abs(vMeta.y);
		float hasWave = vMeta.y >= 0.0 ? 1.0 : 0.0;
		float glow = pow(max(0.0, 1.0 - r), 2.35);
		float hot = exp(-r * r * 12.0) * (1.0 - ageT);
		float ringR = 0.16 + 0.78 * sqrt(ageT);
		float ring = hasWave * exp(-pow((r - ringR) * 16.0, 2.0)) * (1.0 - ageT) * (1.0 - ageT) * 0.34;
		vec3 col = mix(vColor.rgb, vec3(1.0, 0.98, 0.94), clamp(hot * 0.72, 0.0, 1.0));
		float energy = (glow * 0.85 + hot * 0.95 + ring) * vColor.a;
		outColor = vec4(col * energy, 0.0);
		return;
	}

	// 4: Illuminated smoke puff (rendered as delicate Bayer-dithered wisps in composite)
	if (r >= 1.0) discard;
	float seed = vMeta.y;
	vec2 np = p * 2.0 + vec2(seed * 7.13, seed * 3.91);
	float n = fbm(np);
	float mask = exp(-r * r * 2.9) * smoothstep(1.0, 0.3, r);
	float cloud = mask * smoothstep(0.22, 0.84, n);
	outColor = vec4(vColor.rgb * cloud * vColor.a, cloud * vColor.a * 0.6);
}`;

const BLOOM_DOWN_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uThreshold;
in vec2 vUv;
out vec4 outColor;

vec3 softThresh(vec3 c, float thresh) {
	if (thresh <= 0.0) return c;
	float br = max(c.r, max(c.g, c.b));
	float knee = thresh * 0.55;
	float soft = clamp(br - thresh + knee, 0.0, 2.0 * knee);
	soft = (soft * soft) / max(4.0 * knee, 0.0001);
	float contrib = max(soft, br - thresh) / max(br, 0.0001);
	return c * contrib;
}

void main() {
	vec2 d = uTexel;
	vec3 c = texture(uSrc, vUv).rgb * 4.0;
	c += texture(uSrc, vUv + vec2(-d.x, -d.y)).rgb;
	c += texture(uSrc, vUv + vec2( d.x, -d.y)).rgb;
	c += texture(uSrc, vUv + vec2(-d.x,  d.y)).rgb;
	c += texture(uSrc, vUv + vec2( d.x,  d.y)).rgb;
	c *= 0.125;
	outColor = vec4(softThresh(c, uThreshold), 1.0);
}`;

const BLOOM_UP_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uWeight;
in vec2 vUv;
out vec4 outColor;

void main() {
	vec2 d = uTexel;
	vec3 sum = vec3(0.0);
	sum += texture(uSrc, vUv + vec2(-d.x * 2.0, 0.0)).rgb;
	sum += texture(uSrc, vUv + vec2( d.x * 2.0, 0.0)).rgb;
	sum += texture(uSrc, vUv + vec2(0.0, -d.y * 2.0)).rgb;
	sum += texture(uSrc, vUv + vec2(0.0,  d.y * 2.0)).rgb;
	sum += texture(uSrc, vUv + vec2(-d.x, -d.y)).rgb * 2.0;
	sum += texture(uSrc, vUv + vec2( d.x, -d.y)).rgb * 2.0;
	sum += texture(uSrc, vUv + vec2(-d.x,  d.y)).rgb * 2.0;
	sum += texture(uSrc, vUv + vec2( d.x,  d.y)).rgb * 2.0;
	outColor = vec4((sum / 12.0) * uWeight, 1.0);
}`;

const COMPOSITE_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uBloomStrength;
uniform float uExposure;
uniform vec2 uSafeCenter;
uniform vec2 uSafeHalf;
in vec2 vUv;
out vec4 outColor;

const float BAYER[16] = float[16](
	0., 8., 2., 10.,
	12., 4., 14., 6.,
	3., 11., 1., 9.,
	15., 7., 13., 5.
);

vec3 aces(vec3 x) {
	return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
	// Softly attenuate fireworks behind the readable text column so copy stays crisp
	float readMask = 1.0;
	if (uSafeHalf.x > 0.5 && uSafeHalf.y > 0.5) {
		vec2 q = abs(gl_FragCoord.xy - uSafeCenter) - uSafeHalf;
		float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
		readMask = mix(0.22, 1.0, smoothstep(-6.0, 26.0, dist));
	}

	vec4 sc = texture(uScene, vUv);
	vec3 bl = texture(uBloom, vUv).rgb;
	// Suppress wide bloom haze more strongly than crisp sparks behind text
	float bloomMask = mix(readMask * readMask, readMask, 0.35);
	vec3 hdr = (sc.rgb * readMask + bl * uBloomStrength * bloomMask) * uExposure;

	vec3 mapped = aces(hdr);
	vec3 srgb = pow(mapped, vec3(1.0 / 2.15));

	float peak = max(srgb.r, max(srgb.g, srgb.b));
	float smoke = clamp(sc.a * 0.45 * bloomMask, 0.0, 0.2);
	float vis = max(peak, smoke);
	if (vis < 0.015) {
		outColor = vec4(0.0);
		return;
	}

	// Exact 4x4 Bayer matrix used by HeroArtwork & band.ts
	ivec2 px = ivec2(gl_FragCoord.xy);
	float threshold = (BAYER[(px.y & 3) * 4 + (px.x & 3)] + 0.5) / 16.0;

	// Bayer-dithered stepped alpha: outer bloom, flashes, and smoke dissolve into crisp ordered stipples
	const float ALPHA_STEPS = 10.0;
	float qAlpha = floor(vis * ALPHA_STEPS + threshold) / ALPHA_STEPS;
	if (qAlpha <= 0.0) {
		outColor = vec4(0.0);
		return;
	}

	// Stepped celestial color quantization (harmonizes with band.ts palette)
	vec3 hue = srgb / max(peak, 0.0001);
	const float COLOR_STEPS = 6.0;
	vec3 qHue = clamp(floor(hue * COLOR_STEPS + threshold) / COLOR_STEPS, 0.0, 1.0);
	float qPeak = max(qHue.r, max(qHue.g, qHue.b));
	if (qPeak > 0.001) {
		qHue /= qPeak;
	} else {
		qHue = hue;
	}

	// Premultiplied output strictly bounded by qAlpha (zero browser clamping)
	float colorLum = min(qAlpha, qAlpha * (peak / max(vis, 0.0001)));
	outColor = vec4(qHue * colorLum, qAlpha);
}`;

function compileProgram(
	gl: WebGL2RenderingContext,
	vsSource: string,
	fsSource: string
): WebGLProgram | null {
	const program = gl.createProgram();
	if (!program) return null;
	const shaders: WebGLShader[] = [];
	for (const [type, source] of [
		[gl.VERTEX_SHADER, vsSource],
		[gl.FRAGMENT_SHADER, fsSource]
	] as const) {
		const shader = gl.createShader(type);
		if (!shader) {
			shaders.forEach((s) => gl.deleteShader(s));
			gl.deleteProgram(program);
			return null;
		}
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
			gl.deleteShader(shader);
			shaders.forEach((s) => gl.deleteShader(s));
			gl.deleteProgram(program);
			return null;
		}
		gl.attachShader(program, shader);
		shaders.push(shader);
	}
	gl.linkProgram(program);
	shaders.forEach((s) => gl.deleteShader(s));
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		gl.deleteProgram(program);
		return null;
	}
	return program;
}

class WebGLFireworksRenderer {
	private gl: WebGL2RenderingContext;
	private useHalfFloat: boolean;

	private ribbonProg: WebGLProgram;
	private quadProg: WebGLProgram;
	private downProg: WebGLProgram;
	private upProg: WebGLProgram;
	private compProg: WebGLProgram;

	private fsVao: WebGLVertexArrayObject;
	private fsBuf: WebGLBuffer;

	private ribbonVao: WebGLVertexArrayObject;
	private ribbonBuf: WebGLBuffer;
	private ribbonData: Float32Array;
	private ribbonCount = 0;

	private quadVao: WebGLVertexArrayObject;
	private quadBuf: WebGLBuffer;
	private quadData: Float32Array;
	private quadCount = 0;

	private sceneTarget: FboTarget | null = null;
	private bloomTargets: FboTarget[] = [];

	private ribbonViewportLoc: WebGLUniformLocation | null;
	private quadViewportLoc: WebGLUniformLocation | null;
	private downSrcLoc: WebGLUniformLocation | null;
	private downTexelLoc: WebGLUniformLocation | null;
	private downThreshLoc: WebGLUniformLocation | null;
	private upSrcLoc: WebGLUniformLocation | null;
	private upTexelLoc: WebGLUniformLocation | null;
	private upWeightLoc: WebGLUniformLocation | null;
	private compSceneLoc: WebGLUniformLocation | null;
	private compBloomLoc: WebGLUniformLocation | null;
	private compBloomStrengthLoc: WebGLUniformLocation | null;
	private compExposureLoc: WebGLUniformLocation | null;
	private compSafeCenterLoc: WebGLUniformLocation | null;
	private compSafeHalfLoc: WebGLUniformLocation | null;

	private cols = 1;
	private rows = 1;
	private safeCx = 0;
	private safeCy = 0;
	private safeHx = 0;
	private safeHy = 0;
	private fboReady = false;

	private static readonly MAX_RIBBON_VERTS = 96_000;
	private static readonly MAX_QUAD_VERTS = 36_000;
	private static readonly RIBBON_STRIDE = 8;
	private static readonly QUAD_STRIDE = 10;

	static tryCreate(canvas: HTMLCanvasElement): WebGLFireworksRenderer | null {
		const gl = canvas.getContext('webgl2', {
			alpha: true,
			premultipliedAlpha: true,
			antialias: false,
			depth: false,
			stencil: false,
			powerPreference: 'high-performance'
		});
		if (!gl) return null;
		try {
			return new WebGLFireworksRenderer(gl);
		} catch {
			return null;
		}
	}

	private constructor(gl: WebGL2RenderingContext) {
		this.gl = gl;
		this.useHalfFloat = Boolean(
			gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
		);

		const ribbonProg = compileProgram(gl, RIBBON_VS, RIBBON_FS);
		const quadProg = compileProgram(gl, QUAD_VS, QUAD_FS);
		const downProg = compileProgram(gl, FULLSCREEN_VS, BLOOM_DOWN_FS);
		const upProg = compileProgram(gl, FULLSCREEN_VS, BLOOM_UP_FS);
		const compProg = compileProgram(gl, FULLSCREEN_VS, COMPOSITE_FS);
		if (!ribbonProg || !quadProg || !downProg || !upProg || !compProg) {
			throw new Error('Shader compilation failed');
		}
		this.ribbonProg = ribbonProg;
		this.quadProg = quadProg;
		this.downProg = downProg;
		this.upProg = upProg;
		this.compProg = compProg;

		this.ribbonViewportLoc = gl.getUniformLocation(ribbonProg, 'uViewport');
		this.quadViewportLoc = gl.getUniformLocation(quadProg, 'uViewport');
		this.downSrcLoc = gl.getUniformLocation(downProg, 'uSrc');
		this.downTexelLoc = gl.getUniformLocation(downProg, 'uTexel');
		this.downThreshLoc = gl.getUniformLocation(downProg, 'uThreshold');
		this.upSrcLoc = gl.getUniformLocation(upProg, 'uSrc');
		this.upTexelLoc = gl.getUniformLocation(upProg, 'uTexel');
		this.upWeightLoc = gl.getUniformLocation(upProg, 'uWeight');
		this.compSceneLoc = gl.getUniformLocation(compProg, 'uScene');
		this.compBloomLoc = gl.getUniformLocation(compProg, 'uBloom');
		this.compBloomStrengthLoc = gl.getUniformLocation(compProg, 'uBloomStrength');
		this.compExposureLoc = gl.getUniformLocation(compProg, 'uExposure');
		this.compSafeCenterLoc = gl.getUniformLocation(compProg, 'uSafeCenter');
		this.compSafeHalfLoc = gl.getUniformLocation(compProg, 'uSafeHalf');

		// Fullscreen quad VAO (layout(location = 0) across all fullscreen passes)
		this.fsVao = gl.createVertexArray()!;
		this.fsBuf = gl.createBuffer()!;
		gl.bindVertexArray(this.fsVao);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.fsBuf);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

		// Ribbon VAO
		this.ribbonData = new Float32Array(
			WebGLFireworksRenderer.MAX_RIBBON_VERTS * WebGLFireworksRenderer.RIBBON_STRIDE
		);
		this.ribbonVao = gl.createVertexArray()!;
		this.ribbonBuf = gl.createBuffer()!;
		gl.bindVertexArray(this.ribbonVao);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonBuf);
		gl.bufferData(gl.ARRAY_BUFFER, this.ribbonData.byteLength, gl.DYNAMIC_DRAW);
		const rPos = gl.getAttribLocation(ribbonProg, 'aPos');
		const rUv = gl.getAttribLocation(ribbonProg, 'aUv');
		const rCol = gl.getAttribLocation(ribbonProg, 'aColor');
		const rBytes = WebGLFireworksRenderer.RIBBON_STRIDE * 4;
		gl.enableVertexAttribArray(rPos);
		gl.vertexAttribPointer(rPos, 2, gl.FLOAT, false, rBytes, 0);
		gl.enableVertexAttribArray(rUv);
		gl.vertexAttribPointer(rUv, 2, gl.FLOAT, false, rBytes, 8);
		gl.enableVertexAttribArray(rCol);
		gl.vertexAttribPointer(rCol, 4, gl.FLOAT, false, rBytes, 16);

		// Quad particle VAO
		this.quadData = new Float32Array(
			WebGLFireworksRenderer.MAX_QUAD_VERTS * WebGLFireworksRenderer.QUAD_STRIDE
		);
		this.quadVao = gl.createVertexArray()!;
		this.quadBuf = gl.createBuffer()!;
		gl.bindVertexArray(this.quadVao);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
		gl.bufferData(gl.ARRAY_BUFFER, this.quadData.byteLength, gl.DYNAMIC_DRAW);
		const qPos = gl.getAttribLocation(quadProg, 'aPos');
		const qUv = gl.getAttribLocation(quadProg, 'aUv');
		const qCol = gl.getAttribLocation(quadProg, 'aColor');
		const qMeta = gl.getAttribLocation(quadProg, 'aMeta');
		const qBytes = WebGLFireworksRenderer.QUAD_STRIDE * 4;
		gl.enableVertexAttribArray(qPos);
		gl.vertexAttribPointer(qPos, 2, gl.FLOAT, false, qBytes, 0);
		gl.enableVertexAttribArray(qUv);
		gl.vertexAttribPointer(qUv, 2, gl.FLOAT, false, qBytes, 8);
		gl.enableVertexAttribArray(qCol);
		gl.vertexAttribPointer(qCol, 4, gl.FLOAT, false, qBytes, 16);
		gl.enableVertexAttribArray(qMeta);
		gl.vertexAttribPointer(qMeta, 2, gl.FLOAT, false, qBytes, 32);

		gl.bindVertexArray(null);
		gl.disable(gl.DEPTH_TEST);
		gl.disable(gl.CULL_FACE);
		gl.clearColor(0, 0, 0, 0);
	}

	private createFbo(width: number, height: number, halfFloat: boolean): FboTarget | null {
		const gl = this.gl;
		const tex = gl.createTexture();
		const fbo = gl.createFramebuffer();
		if (!tex || !fbo) return null;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			halfFloat ? gl.RGBA16F : gl.RGBA8,
			width,
			height,
			0,
			gl.RGBA,
			halfFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
			null
		);
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
		const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		if (!ok) {
			gl.deleteFramebuffer(fbo);
			gl.deleteTexture(tex);
			return null;
		}
		return { fbo, tex, width, height };
	}

	private destroyTargets() {
		const gl = this.gl;
		if (this.sceneTarget) {
			gl.deleteFramebuffer(this.sceneTarget.fbo);
			gl.deleteTexture(this.sceneTarget.tex);
			this.sceneTarget = null;
		}
		for (const t of this.bloomTargets) {
			gl.deleteFramebuffer(t.fbo);
			gl.deleteTexture(t.tex);
		}
		this.bloomTargets = [];
		this.fboReady = false;
	}

	resize(cols: number, rows: number) {
		const w = Math.max(1, cols);
		const h = Math.max(1, rows);
		if (this.fboReady && w === this.cols && h === this.rows) return;
		this.cols = w;
		this.rows = h;
		this.destroyTargets();

		let halfFloat = this.useHalfFloat;
		let scene = this.createFbo(w, h, halfFloat);
		if (!scene && halfFloat) {
			halfFloat = false;
			this.useHalfFloat = false;
			scene = this.createFbo(w, h, false);
		}
		if (!scene) return;
		this.sceneTarget = scene;

		let bw = w;
		let bh = h;
		for (let i = 0; i < 3; i++) {
			bw = Math.max(2, bw >> 1);
			bh = Math.max(2, bh >> 1);
			const t = this.createFbo(bw, bh, halfFloat);
			if (!t) {
				this.destroyTargets();
				return;
			}
			this.bloomTargets.push(t);
		}
		this.fboReady = true;
	}

	setSafeBox(cx: number, cyTopDown: number, hx: number, hy: number) {
		this.safeCx = cx;
		this.safeCy = this.rows - cyTopDown;
		this.safeHx = hx;
		this.safeHy = hy;
	}

	beginFrame() {
		this.ribbonCount = 0;
		this.quadCount = 0;
	}

	pushQuad(
		cx: number,
		cy: number,
		radius: number,
		r: number,
		g: number,
		b: number,
		intensity: number,
		kind: number,
		meta: number
	) {
		if (this.quadCount + 6 > WebGLFireworksRenderer.MAX_QUAD_VERTS) return;
		if (intensity <= 0.002 || radius <= 0.2) return;
		const d = this.quadData;
		let o = this.quadCount * WebGLFireworksRenderer.QUAD_STRIDE;
		// Snap pixel-sprite stars to integer cell centers for crisp pixel arms
		const px = kind >= 0.5 && kind < 2.5 ? Math.round(cx) + 0.5 : cx;
		const py = kind >= 0.5 && kind < 2.5 ? Math.round(cy) + 0.5 : cy;
		const x0 = px - radius;
		const y0 = py - radius;
		const x1 = px + radius;
		const y1 = py + radius;

		d[o++] = x0;
		d[o++] = y0;
		d[o++] = -1;
		d[o++] = -1;
		d[o++] = r;
		d[o++] = g;
		d[o++] = b;
		d[o++] = intensity;
		d[o++] = kind;
		d[o++] = meta;

		d[o++] = x1;
		d[o++] = y0;
		d[o++] = 1;
		d[o++] = -1;
		d[o++] = r;
		d[o++] = g;
		d[o++] = b;
		d[o++] = intensity;
		d[o++] = kind;
		d[o++] = meta;

		d[o++] = x0;
		d[o++] = y1;
		d[o++] = -1;
		d[o++] = 1;
		d[o++] = r;
		d[o++] = g;
		d[o++] = b;
		d[o++] = intensity;
		d[o++] = kind;
		d[o++] = meta;

		d[o++] = x0;
		d[o++] = y1;
		d[o++] = -1;
		d[o++] = 1;
		d[o++] = r;
		d[o++] = g;
		d[o++] = b;
		d[o++] = intensity;
		d[o++] = kind;
		d[o++] = meta;

		d[o++] = x1;
		d[o++] = y0;
		d[o++] = 1;
		d[o++] = -1;
		d[o++] = r;
		d[o++] = g;
		d[o++] = b;
		d[o++] = intensity;
		d[o++] = kind;
		d[o++] = meta;

		d[o++] = x1;
		d[o++] = y1;
		d[o++] = 1;
		d[o++] = 1;
		d[o++] = r;
		d[o++] = g;
		d[o++] = b;
		d[o++] = intensity;
		d[o++] = kind;
		d[o++] = meta;

		this.quadCount += 6;
	}

	pushRibbon(
		points: readonly TrailPoint[],
		nowSec: number,
		tailSpan: number,
		r: number,
		g: number,
		b: number,
		intensity: number,
		baseWidth: number
	) {
		const n = points.length;
		if (n < 2 || intensity <= 0.002 || tailSpan <= 0.001) return;
		const needed = (n - 1) * 6;
		if (this.ribbonCount + needed > WebGLFireworksRenderer.MAX_RIBBON_VERTS) return;

		const d = this.ribbonData;
		let o = this.ribbonCount * WebGLFireworksRenderer.RIBBON_STRIDE;
		const invSpan = 1 / tailSpan;

		let prevNx = 0;
		let prevNy = 1;

		for (let i = 0; i < n - 1; i++) {
			const a = points[i];
			const bPt = points[i + 1];
			const segDx = bPt.x - a.x;
			const segDy = bPt.y - a.y;
			const segLen = Math.hypot(segDx, segDy);
			if (segLen < 0.05) continue;

			let nAx: number;
			let nAy: number;
			if (i === 0) {
				nAx = -segDy / segLen;
				nAy = segDx / segLen;
			} else {
				const tx = bPt.x - points[i - 1].x;
				const ty = bPt.y - points[i - 1].y;
				const tl = Math.hypot(tx, ty);
				if (tl > 0.05) {
					nAx = -ty / tl;
					nAy = tx / tl;
				} else {
					nAx = prevNx;
					nAy = prevNy;
				}
			}

			let nBx: number;
			let nBy: number;
			if (i === n - 2) {
				nBx = -segDy / segLen;
				nBy = segDx / segLen;
			} else {
				const tx = points[i + 2].x - a.x;
				const ty = points[i + 2].y - a.y;
				const tl = Math.hypot(tx, ty);
				if (tl > 0.05) {
					nBx = -ty / tl;
					nBy = tx / tl;
				} else {
					nBx = -segDy / segLen;
					nBy = segDx / segLen;
				}
			}

			if (nAx * nBx + nAy * nBy < 0) {
				nBx = -nBx;
				nBy = -nBy;
			}
			prevNx = nBx;
			prevNy = nBy;

			const vA = Math.max(0, Math.min(1, 1 - (nowSec - a.at) * invSpan));
			const vB = Math.max(0, Math.min(1, 1 - (nowSec - bPt.at) * invSpan));
			const wA = Math.max(0.55, baseWidth * a.size * (0.45 + 0.55 * vA));
			const wB = Math.max(0.55, baseWidth * bPt.size * (0.45 + 0.55 * vB));

			const ax0 = a.x - nAx * wA;
			const ay0 = a.y - nAy * wA;
			const ax1 = a.x + nAx * wA;
			const ay1 = a.y + nAy * wA;
			const bx0 = bPt.x - nBx * wB;
			const by0 = bPt.y - nBy * wB;
			const bx1 = bPt.x + nBx * wB;
			const by1 = bPt.y + nBy * wB;

			d[o++] = ax0;
			d[o++] = ay0;
			d[o++] = -1;
			d[o++] = vA;
			d[o++] = r;
			d[o++] = g;
			d[o++] = b;
			d[o++] = intensity;

			d[o++] = ax1;
			d[o++] = ay1;
			d[o++] = 1;
			d[o++] = vA;
			d[o++] = r;
			d[o++] = g;
			d[o++] = b;
			d[o++] = intensity;

			d[o++] = bx0;
			d[o++] = by0;
			d[o++] = -1;
			d[o++] = vB;
			d[o++] = r;
			d[o++] = g;
			d[o++] = b;
			d[o++] = intensity;

			d[o++] = bx0;
			d[o++] = by0;
			d[o++] = -1;
			d[o++] = vB;
			d[o++] = r;
			d[o++] = g;
			d[o++] = b;
			d[o++] = intensity;

			d[o++] = ax1;
			d[o++] = ay1;
			d[o++] = 1;
			d[o++] = vA;
			d[o++] = r;
			d[o++] = g;
			d[o++] = b;
			d[o++] = intensity;

			d[o++] = bx1;
			d[o++] = by1;
			d[o++] = 1;
			d[o++] = vB;
			d[o++] = r;
			d[o++] = g;
			d[o++] = b;
			d[o++] = intensity;

			this.ribbonCount += 6;
		}
	}

	flush() {
		const gl = this.gl;
		if (!this.fboReady || !this.sceneTarget) return;

		if (this.ribbonCount === 0 && this.quadCount === 0) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			gl.viewport(0, 0, this.cols, this.rows);
			gl.clear(gl.COLOR_BUFFER_BIT);
			return;
		}

		// 1. Render crisp pixel-grid HDR scene
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneTarget.fbo);
		gl.viewport(0, 0, this.sceneTarget.width, this.sceneTarget.height);
		gl.clear(gl.COLOR_BUFFER_BIT);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE);

		if (this.ribbonCount > 0) {
			gl.useProgram(this.ribbonProg);
			gl.uniform2f(this.ribbonViewportLoc, this.cols, this.rows);
			gl.bindVertexArray(this.ribbonVao);
			gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonBuf);
			gl.bufferSubData(
				gl.ARRAY_BUFFER,
				0,
				this.ribbonData.subarray(0, this.ribbonCount * WebGLFireworksRenderer.RIBBON_STRIDE)
			);
			gl.drawArrays(gl.TRIANGLES, 0, this.ribbonCount);
		}

		if (this.quadCount > 0) {
			gl.useProgram(this.quadProg);
			gl.uniform2f(this.quadViewportLoc, this.cols, this.rows);
			gl.bindVertexArray(this.quadVao);
			gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
			gl.bufferSubData(
				gl.ARRAY_BUFFER,
				0,
				this.quadData.subarray(0, this.quadCount * WebGLFireworksRenderer.QUAD_STRIDE)
			);
			gl.drawArrays(gl.TRIANGLES, 0, this.quadCount);
		}

		// 2. Dual-filter Kawase bloom downsample pyramid
		gl.disable(gl.BLEND);
		gl.useProgram(this.downProg);
		gl.bindVertexArray(this.fsVao);
		gl.activeTexture(gl.TEXTURE0);
		gl.uniform1i(this.downSrcLoc, 0);

		let src = this.sceneTarget;
		for (let i = 0; i < this.bloomTargets.length; i++) {
			const dst = this.bloomTargets[i];
			gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
			gl.viewport(0, 0, dst.width, dst.height);
			gl.bindTexture(gl.TEXTURE_2D, src.tex);
			gl.uniform2f(this.downTexelLoc, 1 / src.width, 1 / src.height);
			gl.uniform1f(this.downThreshLoc, i === 0 ? 0.14 : 0.0);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
			src = dst;
		}

		// 3. Dual-filter Kawase bloom additive upsample pyramid
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE);
		gl.useProgram(this.upProg);
		gl.uniform1i(this.upSrcLoc, 0);
		const upWeights = [0.76, 0.7];
		for (let i = this.bloomTargets.length - 1; i > 0; i--) {
			const lower = this.bloomTargets[i];
			const upper = this.bloomTargets[i - 1];
			gl.bindFramebuffer(gl.FRAMEBUFFER, upper.fbo);
			gl.viewport(0, 0, upper.width, upper.height);
			gl.bindTexture(gl.TEXTURE_2D, lower.tex);
			gl.uniform2f(this.upTexelLoc, 1 / lower.width, 1 / lower.height);
			gl.uniform1f(this.upWeightLoc, upWeights[this.bloomTargets.length - 1 - i] ?? 0.7);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		}

		// 4. Bayer-dithered celestial composite to CELL=3 pixel grid
		gl.disable(gl.BLEND);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.viewport(0, 0, this.cols, this.rows);
		gl.useProgram(this.compProg);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, this.sceneTarget.tex);
		gl.uniform1i(this.compSceneLoc, 0);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, this.bloomTargets[0].tex);
		gl.uniform1i(this.compBloomLoc, 1);
		gl.uniform1f(this.compBloomStrengthLoc, this.useHalfFloat ? 0.5 : 0.62);
		gl.uniform1f(this.compExposureLoc, this.useHalfFloat ? 0.98 : 1.08);
		gl.uniform2f(this.compSafeCenterLoc, this.safeCx, this.safeCy);
		gl.uniform2f(this.compSafeHalfLoc, this.safeHx, this.safeHy);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		gl.bindVertexArray(null);
	}

	clear() {
		const gl = this.gl;
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.viewport(0, 0, this.cols, this.rows);
		gl.clear(gl.COLOR_BUFFER_BIT);
	}

	destroy() {
		const gl = this.gl;
		this.destroyTargets();
		gl.deleteProgram(this.ribbonProg);
		gl.deleteProgram(this.quadProg);
		gl.deleteProgram(this.downProg);
		gl.deleteProgram(this.upProg);
		gl.deleteProgram(this.compProg);
		gl.deleteBuffer(this.fsBuf);
		gl.deleteBuffer(this.ribbonBuf);
		gl.deleteBuffer(this.quadBuf);
		gl.deleteVertexArray(this.fsVao);
		gl.deleteVertexArray(this.ribbonVao);
		gl.deleteVertexArray(this.quadVao);
		gl.getExtension('WEBGL_lose_context')?.loseContext();
	}
}

// ---------------------------------------------------------------------------
// Pixel-Grid Canvas 2D Fallback Renderer (same CELL = 3 grid)
// ---------------------------------------------------------------------------

class Canvas2DFireworksRenderer {
	private ctx: CanvasRenderingContext2D;
	private cols = 1;
	private rows = 1;
	private safeCx = 0;
	private safeCy = 0;
	private safeHx = 0;
	private safeHy = 0;

	static tryCreate(canvas: HTMLCanvasElement): Canvas2DFireworksRenderer | null {
		const ctx = canvas.getContext('2d');
		return ctx ? new Canvas2DFireworksRenderer(ctx) : null;
	}

	private constructor(ctx: CanvasRenderingContext2D) {
		this.ctx = ctx;
	}

	resize(cols: number, rows: number) {
		this.cols = Math.max(1, cols);
		this.rows = Math.max(1, rows);
	}

	setSafeBox(cx: number, cyTopDown: number, hx: number, hy: number) {
		this.safeCx = cx;
		this.safeCy = cyTopDown;
		this.safeHx = hx;
		this.safeHy = hy;
	}

	private maskAt(x: number, y: number): number {
		if (this.safeHx <= 0.5 || this.safeHy <= 0.5) return 1;
		const qx = Math.abs(x - this.safeCx) - this.safeHx;
		const qy = Math.abs(y - this.safeCy) - this.safeHy;
		const dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
		const t = Math.max(0, Math.min(1, (dist + 6) / 32));
		const smooth = t * t * (3 - 2 * t);
		return 0.22 + 0.78 * smooth;
	}

	beginFrame() {
		const ctx = this.ctx;
		ctx.clearRect(0, 0, this.cols, this.rows);
		ctx.globalCompositeOperation = 'lighter';
	}

	private cssColor(r: number, g: number, b: number, a: number) {
		const sr = Math.min(255, Math.round(Math.pow(Math.min(1, r), 1 / 2.2) * 255));
		const sg = Math.min(255, Math.round(Math.pow(Math.min(1, g), 1 / 2.2) * 255));
		const sb = Math.min(255, Math.round(Math.pow(Math.min(1, b), 1 / 2.2) * 255));
		return `rgba(${sr},${sg},${sb},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
	}

	pushRibbon(
		points: readonly TrailPoint[],
		nowSec: number,
		tailSpan: number,
		r: number,
		g: number,
		b: number,
		intensity: number,
		baseWidth: number
	) {
		if (points.length < 2 || intensity <= 0.01 || tailSpan <= 0.001) return;
		const ctx = this.ctx;
		const invSpan = 1 / tailSpan;
		for (let i = 0; i < points.length - 1; i++) {
			const frac = Math.max(0, Math.min(1, 1 - (nowSec - points[i + 1].at) * invSpan));
			const m = this.maskAt(points[i + 1].x, points[i + 1].y);
			const a = Math.min(0.8, intensity * frac * frac * 0.42 * m);
			if (a <= 0.01) continue;
			ctx.strokeStyle = this.cssColor(r, g, b, a);
			ctx.lineWidth = Math.max(0.8, baseWidth * points[i + 1].size * frac);
			ctx.beginPath();
			ctx.moveTo(points[i].x, points[i].y);
			ctx.lineTo(points[i + 1].x, points[i + 1].y);
			ctx.stroke();
		}
	}

	pushQuad(
		cx: number,
		cy: number,
		radius: number,
		r: number,
		g: number,
		b: number,
		intensity: number,
		kind: number,
		meta: number
	) {
		if (intensity <= 0.01 || radius <= 0.2) return;
		const ctx = this.ctx;
		const ix = Math.round(cx);
		const iy = Math.round(cy);
		const masked = intensity * this.maskAt(ix, iy);

		if (kind >= 2.5) {
			const grad = ctx.createRadialGradient(ix, iy, 0, ix, iy, radius);
			grad.addColorStop(0, this.cssColor(r, g, b, Math.min(0.28, masked * 0.22)));
			grad.addColorStop(1, 'rgba(0,0,0,0)');
			ctx.fillStyle = grad;
			ctx.beginPath();
			ctx.arc(ix, iy, radius, 0, Math.PI * 2);
			ctx.fill();
			return;
		}

		const a = Math.min(1, masked * 0.72);
		ctx.fillStyle = this.cssColor(1, 0.98, 0.95, a);
		ctx.fillRect(ix, iy, 1, 1);

		if (kind >= 0.5 && meta >= 1) {
			const arms = Math.round(meta);
			for (let k = 1; k <= arms; k++) {
				ctx.fillStyle = this.cssColor(r, g, b, k === arms && arms > 1 ? a * 0.55 : a * 0.85);
				ctx.fillRect(ix + k, iy, 1, 1);
				ctx.fillRect(ix - k, iy, 1, 1);
				ctx.fillRect(ix, iy + k, 1, 1);
				ctx.fillRect(ix, iy - k, 1, 1);
			}
		} else {
			ctx.fillStyle = this.cssColor(r, g, b, a * 0.55);
			ctx.fillRect(ix + 1, iy, 1, 1);
			ctx.fillRect(ix - 1, iy, 1, 1);
			ctx.fillRect(ix, iy + 1, 1, 1);
			ctx.fillRect(ix, iy - 1, 1, 1);
		}
	}

	flush() {
		// Direct draw
	}

	clear() {
		this.ctx.clearRect(0, 0, this.cols, this.rows);
	}

	destroy() {
		this.clear();
	}
}

type RendererBackend = WebGLFireworksRenderer | Canvas2DFireworksRenderer;

// ---------------------------------------------------------------------------
// 3D Ballistic Pyrotechnics Simulation & NYE Choreographer (in CELL=3 space)
// ---------------------------------------------------------------------------

export function createFireworks(
	canvas: HTMLCanvasElement,
	getActiveTheme: () => ThemeConfig
): FireworksEngine | null {
	const renderer: RendererBackend | null =
		WebGLFireworksRenderer.tryCreate(canvas) ?? Canvas2DFireworksRenderer.tryCreate(canvas);
	if (!renderer) return null;

	let cols = 1;
	let rows = 1;
	let cssWidth = 1;
	let cssHeight = 1;
	let scale = 1;
	let focal = 260;
	let safeRect: SafeRect | null = null;

	function syncSafeBox() {
		if (!safeRect) {
			renderer!.setSafeBox(0, 0, 0, 0);
			return;
		}
		const left = safeRect.left / CELL;
		const right = safeRect.right / CELL;
		const top = safeRect.top / CELL;
		const bottom = safeRect.bottom / CELL;
		renderer!.setSafeBox(
			(left + right) * 0.5,
			(top + bottom) * 0.5,
			(right - left) * 0.5,
			(bottom - top) * 0.5
		);
	}

	const rockets: Rocket[] = [];
	const sparks: Spark[] = [];
	const flashes: Flash[] = [];
	const smokes: Smoke[] = [];
	const pendingQueue: Array<{ at: number; run: () => void }> = [];

	let nextBeat = Infinity;
	let beatCount = 0;
	let windPhase = Math.random() * Math.PI * 2;
	let simTime = 0;
	let qualityScale = 1;
	let avgDt = 1 / 60;

	const MAX_SPARKS = 2200;
	const MAX_SMOKES = 32;

	function project(x: number, y: number, z: number): { sx: number; sy: number; p: number } {
		const p = focal / Math.max(45, focal + z);
		return {
			sx: cols * 0.5 + x * p,
			sy: rows * 0.5 + y * p,
			p
		};
	}

	function recordTrail(trail: TrailPoint[], sx: number, sy: number, size: number, maxSpan: number) {
		const n = trail.length;
		if (n === 0) {
			trail.push({ x: sx, y: sy, size, at: simTime });
			return;
		}
		const prev = trail[n - 1];
		const dtPt = simTime - prev.at;
		const dist = Math.hypot(sx - prev.x, sy - prev.y);
		if (n === 1 || dtPt >= 0.015 || dist >= 1.5) {
			trail.push({ x: sx, y: sy, size, at: simTime });
		} else {
			prev.x = sx;
			prev.y = sy;
			prev.size = size;
			prev.at = simTime;
		}
		const cutoff = simTime - maxSpan;
		while (trail.length > 2 && trail[1].at < cutoff) {
			trail.shift();
		}
	}

	function pickPalette(): [Color3, Color3] {
		const theme = getActiveTheme();
		// Stay strictly inside the site's active theme palette (+ champagne gold on default theme)
		const base = theme.sparks.map((rgb) => srgbToLinearRich(rgb, theme.stops ? 0.2 : 0.28));
		const pool: Color3[] = theme.stops ? base : [...base, CHAMPAGNE_LINEAR];
		const idxA = Math.floor(Math.random() * pool.length);
		const a = pool[idxA] ?? CHAMPAGNE_LINEAR;
		let idxB = Math.floor(Math.random() * pool.length);
		if (pool.length > 1 && idxB === idxA) {
			idxB = (idxA + 1 + Math.floor(Math.random() * (pool.length - 1))) % pool.length;
		}
		const b = pool[idxB] ?? GOLD_LINEAR;
		return [a, b];
	}

	function pickShellKind(): ShellKind {
		const r = Math.random();
		if (r < 0.24) return 'chrysanthemum';
		if (r < 0.44) return 'willow';
		if (r < 0.58) return 'saturn';
		if (r < 0.71) return 'strobe';
		if (r < 0.81) return 'crossette';
		if (r < 0.9) return 'palm';
		return 'starburst';
	}

	function pickOpenSkyTarget(): { fx: number; fy: number } {
		const wide = cssWidth >= 960;
		if (!wide || !safeRect) {
			return {
				fx: wide ? (Math.random() < 0.78 ? rand(0.45, 0.93) : rand(0.14, 0.36)) : rand(0.14, 0.86),
				fy: rand(0.09, wide ? 0.28 : 0.32)
			};
		}

		const rightGap = cssWidth - safeRect.right;
		const topGap = safeRect.top;
		const roll = Math.random();

		// 1. Open right sky beside the content column (wide viewports)
		if (rightGap >= 110 && roll < 0.48) {
			const minX = Math.min(cssWidth - 48, safeRect.right + Math.min(72, rightGap * 0.28));
			const maxX = Math.max(minX + 12, cssWidth - 42);
			return {
				fx: rand(minX, maxX) / cssWidth,
				fy: rand(0.12, 0.52)
			};
		}

		// 2. Open sky crowning the top above the greeting
		if (topGap >= 64 && roll < 0.82) {
			const minX = Math.max(cssWidth * 0.34, safeRect.left - 40);
			const maxX = Math.min(cssWidth - 48, safeRect.right + Math.max(40, rightGap * 0.65));
			const maxY = Math.min(cssHeight * 0.22, Math.max(cssHeight * 0.1, topGap + 18));
			return {
				fx: rand(minX, maxX) / cssWidth,
				fy: rand(cssHeight * 0.07, maxY) / cssHeight
			};
		}

		// 3. Upper-right sky corner & feathered left-hero upper rim
		if (Math.random() < 0.72) {
			const minX = Math.max(cssWidth * 0.72, safeRect.right - 64);
			return {
				fx: rand(minX, cssWidth - 42) / cssWidth,
				fy: rand(0.08, 0.26)
			};
		}
		return {
			fx: rand(0.28, 0.46),
			fy: rand(0.08, 0.22)
		};
	}

	function launchShell(opts?: {
		screenX?: number;
		screenY?: number;
		kind?: ShellKind;
		primary?: Color3;
		secondary?: Color3;
		force?: boolean;
	}) {
		if (!opts?.force && (rockets.length >= 6 || sparks.length > MAX_SPARKS * 0.85)) return;
		if (rockets.length >= 10) return;

		const open =
			opts?.screenX === undefined || opts?.screenY === undefined ? pickOpenSkyTarget() : null;
		const fx = opts?.screenX !== undefined ? opts.screenX / Math.max(1, cssWidth) : open!.fx;
		const fy =
			opts?.screenY !== undefined
				? Math.min(0.76, Math.max(0.08, opts.screenY / Math.max(1, cssHeight)))
				: open!.fy;

		const z = rand(-36, 40) * scale;
		const pTarget = focal / Math.max(45, focal + z);
		const targetX = (fx * cols - cols * 0.5) / pTarget;
		const targetY = (fy * rows - rows * 0.5) / pTarget;
		const startY = (rows + 6 - rows * 0.5) / pTarget;
		const startX = targetX + rand(-18, 18) * scale;

		const kind = opts?.kind ?? pickShellKind();
		const [palA, palB] = pickPalette();
		const isPride = getActiveTheme().stops !== null;
		let primary = opts?.primary ?? palA;
		const secondary = opts?.secondary ?? palB;
		if (
			!opts?.primary &&
			!isPride &&
			(kind === 'willow' || kind === 'palm') &&
			Math.random() < 0.78
		) {
			primary = Math.random() < 0.55 ? GOLD_LINEAR : CHAMPAGNE_LINEAR;
		}

		const riseDist = Math.max(40 * scale, startY - targetY);
		const gravity = 138 * scale;
		const flightTime = Math.sqrt((2 * riseDist) / gravity);
		const vy = -gravity * flightTime * rand(0.99, 1.03);
		const vx = (targetX - startX) / Math.max(0.45, flightTime);

		rockets.push({
			x: startX,
			y: startY,
			z,
			vx,
			vy,
			vz: rand(-6, 6) * scale,
			targetY,
			gravity,
			age: 0,
			wobbleAmp: rand(4, 9.5) * scale,
			wobbleFreq: rand(7.5, 13),
			wobblePhase: rand(0, Math.PI * 2),
			primary,
			secondary,
			kind,
			thickTail: kind === 'palm' || kind === 'willow',
			shedCarry: 0,
			trail: []
		});
	}

	function spawnSpark(s: Spark) {
		if (sparks.length >= MAX_SPARKS) return;
		sparks.push(s);
	}

	function spawnSmokeCluster(x: number, y: number, z: number, color: Color3, big: boolean) {
		const count = big ? 3 : 2;
		for (let i = 0; i < count; i++) {
			if (smokes.length >= MAX_SMOKES) smokes.shift();
			smokes.push({
				x: x + rand(-8, 8) * scale,
				y: y + rand(-6, 6) * scale,
				z: z + rand(-9, 9) * scale,
				vx: rand(-3.5, 4.5) * scale,
				vy: rand(-4, -1) * scale,
				radius: rand(big ? 16 : 12, big ? 26 : 19) * scale,
				grow: rand(5, 8.5) * scale,
				age: 0,
				life: rand(3.5, 5.2),
				seed: Math.random() * 100,
				baseColor: color,
				baseGlow: big ? 0.34 : 0.24
			});
		}
	}

	function spawnCracklePop(x: number, y: number, z: number, color: Color3) {
		const count = 4 + Math.floor(Math.random() * 3);
		flashes.push({
			x,
			y,
			z,
			radius: 9 * scale,
			age: 0,
			life: 0.13,
			color: WHITE_HOT,
			strength: 0.55,
			shockwave: false
		});
		for (let i = 0; i < count; i++) {
			const theta = rand(0, Math.PI * 2);
			const phi = Math.acos(rand(-1, 1));
			const spd = rand(15, 32) * scale;
			spawnSpark({
				x,
				y,
				z,
				vx: Math.sin(phi) * Math.cos(theta) * spd,
				vy: Math.sin(phi) * Math.sin(theta) * spd,
				vz: Math.cos(phi) * spd,
				drag: 4.4,
				gravity: 30 * scale,
				age: 0,
				life: rand(0.15, 0.26),
				color: WHITE_HOT,
				endColor: color,
				colorShift: 0.5,
				size: 1.0,
				brightness: 2.1,
				kind: 'glitter',
				strobeRate: 0,
				strobePhase: 0,
				crackle: false,
				splitAt: 0,
				shedRate: 0,
				shedCarry: 0,
				tailSpan: 0.07,
				trail: []
			});
		}
	}

	function burst(rocket: Rocket) {
		const { x, y, z, primary, secondary, kind } = rocket;
		const density = (cssWidth < 768 ? 0.72 : 1.0) * qualityScale;
		const isBig = kind === 'willow' || kind === 'chrysanthemum' || kind === 'strobe';

		// Bayer-dithered atmospheric burst flash + expanding shockwave ring
		flashes.push({
			x,
			y,
			z,
			radius: (isBig ? 82 : 66) * scale,
			age: 0,
			life: isBig ? 0.54 : 0.44,
			color: primary,
			strength: isBig ? 0.92 : 0.78,
			shockwave: true
		});

		flashes.push({
			x,
			y,
			z,
			radius: 24 * scale,
			age: 0,
			life: 0.14,
			color: WHITE_HOT,
			strength: 1.5,
			shockwave: false
		});

		spawnSmokeCluster(x, y, z, primary, isBig);

		const goldenAngle = Math.PI * (3 - Math.sqrt(5));

		if (kind === 'chrysanthemum') {
			const count = Math.round(rand(108, 138) * density);
			const baseSpeed = rand(72, 92) * scale;
			const colorChanging = Math.random() < 0.55;
			const hasPistil = Math.random() < 0.6;
			const crackleTips = Math.random() < 0.34;

			for (let i = 0; i < count; i++) {
				const u = 1 - (2 * (i + 0.5)) / count;
				const ringR = Math.sqrt(Math.max(0, 1 - u * u));
				const theta = goldenAngle * i + rand(-0.14, 0.14);
				const spd = baseSpeed * rand(0.86, 1.12);
				spawnSpark({
					x,
					y,
					z,
					vx: Math.cos(theta) * ringR * spd,
					vy: u * spd,
					vz: Math.sin(theta) * ringR * spd,
					drag: rand(1.95, 2.35),
					gravity: 32 * scale,
					age: 0,
					life: rand(1.55, 2.25),
					color: primary,
					endColor: colorChanging ? secondary : WARM_EMBER,
					colorShift: colorChanging ? 0.92 : 0.25,
					size: rand(0.85, 1.15),
					brightness: rand(1.85, 2.4),
					kind: Math.random() < 0.18 ? 'star' : 'normal',
					strobeRate: 0,
					strobePhase: 0,
					crackle: crackleTips && Math.random() < 0.22,
					splitAt: 0,
					shedRate: 0,
					shedCarry: 0,
					tailSpan: 0.26,
					trail: []
				});
			}

			if (hasPistil) {
				const inner = Math.round(rand(34, 48) * density);
				const innerSpd = baseSpeed * 0.44;
				for (let i = 0; i < inner; i++) {
					const u = 1 - (2 * (i + 0.5)) / inner;
					const ringR = Math.sqrt(Math.max(0, 1 - u * u));
					const theta = goldenAngle * i + rand(-0.2, 0.2);
					const spd = innerSpd * rand(0.82, 1.15);
					spawnSpark({
						x,
						y,
						z,
						vx: Math.cos(theta) * ringR * spd,
						vy: u * spd,
						vz: Math.sin(theta) * ringR * spd,
						drag: 2.4,
						gravity: 26 * scale,
						age: 0,
						life: rand(1.2, 1.75),
						color: secondary,
						endColor: WHITE_HOT,
						colorShift: 0.18,
						size: 0.95,
						brightness: 2.2,
						kind: i % 2 === 0 ? 'star' : 'normal',
						strobeRate: rand(14, 22),
						strobePhase: rand(0, Math.PI * 2),
						crackle: false,
						splitAt: 0,
						shedRate: 0,
						shedCarry: 0,
						tailSpan: 0.14,
						trail: []
					});
				}
			}
		} else if (kind === 'willow') {
			// Grand Golden Kamuro / Brocade Crown
			const count = Math.round(rand(98, 128) * density);
			const baseSpeed = rand(70, 88) * scale;
			const isPride = getActiveTheme().stops !== null;
			const tipColor = isPride ? secondary : WARM_EMBER;

			for (let i = 0; i < count; i++) {
				const u = 1 - (2 * (i + 0.5)) / count;
				const ringR = Math.sqrt(Math.max(0, 1 - u * u));
				const theta = goldenAngle * i + rand(-0.18, 0.18);
				const spd = baseSpeed * rand(0.72, 1.16);
				spawnSpark({
					x,
					y,
					z,
					vx: Math.cos(theta) * ringR * spd,
					vy: u * spd - 7.5 * scale,
					vz: Math.sin(theta) * ringR * spd,
					drag: rand(1.5, 1.85),
					gravity: 46 * scale,
					age: 0,
					life: rand(2.35, 3.35),
					color: primary,
					endColor: tipColor,
					colorShift: 0.72,
					size: rand(0.8, 1.05),
					brightness: rand(1.75, 2.3),
					kind: Math.random() < 0.14 ? 'glitter' : 'normal',
					strobeRate: rand(18, 30),
					strobePhase: rand(0, Math.PI * 2),
					crackle: Math.random() < 0.2,
					splitAt: 0,
					shedRate: 0,
					shedCarry: 0,
					tailSpan: 0.44,
					trail: []
				});
			}
		} else if (kind === 'saturn') {
			// 3D tilted equatorial ring + contrasting spherical core
			const pitch = rand(-0.85, 0.85);
			const roll = rand(-0.65, 0.65);
			const cosP = Math.cos(pitch);
			const sinP = Math.sin(pitch);
			const cosR = Math.cos(roll);
			const sinR = Math.sin(roll);

			const rotate3D = (lx: number, ly: number, lz: number): [number, number, number] => {
				const y1 = ly * cosP - lz * sinP;
				const z1 = ly * sinP + lz * cosP;
				const x2 = lx * cosR - y1 * sinR;
				const y2 = lx * sinR + y1 * cosR;
				return [x2, y2, z1];
			};

			const ringCount = Math.round(rand(64, 84) * density);
			const ringSpd = rand(78, 95) * scale;
			for (let i = 0; i < ringCount; i++) {
				const a = (i / ringCount) * Math.PI * 2 + rand(-0.03, 0.03);
				const spd = ringSpd * rand(0.95, 1.05);
				const [vx, vy, vz] = rotate3D(Math.cos(a) * spd, rand(-2, 2) * scale, Math.sin(a) * spd);
				spawnSpark({
					x,
					y,
					z,
					vx,
					vy,
					vz,
					drag: 2.15,
					gravity: 29 * scale,
					age: 0,
					life: rand(1.45, 1.95),
					color: primary,
					endColor: secondary,
					colorShift: 0.45,
					size: 1.0,
					brightness: 2.3,
					kind: i % 5 === 0 ? 'star' : 'normal',
					strobeRate: 0,
					strobePhase: 0,
					crackle: false,
					splitAt: 0,
					shedRate: 0,
					shedCarry: 0,
					tailSpan: 0.22,
					trail: []
				});
			}

			const coreCount = Math.round(rand(42, 56) * density);
			const coreSpd = ringSpd * 0.46;
			for (let i = 0; i < coreCount; i++) {
				const u = 1 - (2 * (i + 0.5)) / coreCount;
				const rr = Math.sqrt(Math.max(0, 1 - u * u));
				const theta = goldenAngle * i;
				const spd = coreSpd * rand(0.75, 1.1);
				spawnSpark({
					x,
					y,
					z,
					vx: Math.cos(theta) * rr * spd,
					vy: u * spd,
					vz: Math.sin(theta) * rr * spd,
					drag: 2.25,
					gravity: 28 * scale,
					age: 0,
					life: rand(1.25, 1.7),
					color: secondary,
					endColor: WHITE_HOT,
					colorShift: 0.15,
					size: 0.95,
					brightness: 2.15,
					kind: i % 3 === 0 ? 'glitter' : 'normal',
					strobeRate: rand(16, 26),
					strobePhase: rand(0, Math.PI * 2),
					crackle: false,
					splitAt: 0,
					shedRate: 0,
					shedCarry: 0,
					tailSpan: 0.15,
					trail: []
				});
			}
		} else if (kind === 'crossette') {
			const count = Math.round(rand(11, 15) * Math.max(0.8, density));
			const baseSpeed = rand(72, 88) * scale;
			for (let i = 0; i < count; i++) {
				const u = 1 - (2 * (i + 0.5)) / count;
				const rr = Math.sqrt(Math.max(0, 1 - u * u));
				const theta = goldenAngle * i + rand(-0.15, 0.15);
				const spd = baseSpeed * rand(0.88, 1.12);
				spawnSpark({
					x,
					y,
					z,
					vx: Math.cos(theta) * rr * spd,
					vy: u * spd,
					vz: Math.sin(theta) * rr * spd,
					drag: 1.45,
					gravity: 30 * scale,
					age: 0,
					life: rand(0.46, 0.6),
					color: primary,
					endColor: secondary,
					colorShift: 0,
					size: 1.35,
					brightness: 2.6,
					kind: 'comet',
					strobeRate: 0,
					strobePhase: 0,
					crackle: false,
					splitAt: 1,
					shedRate: 26,
					shedCarry: 0,
					tailSpan: 0.26,
					trail: []
				});
			}
		} else if (kind === 'palm') {
			const fronds = Math.round(rand(8, 11));
			const baseSpeed = rand(72, 88) * scale;
			for (let i = 0; i < fronds; i++) {
				const a = (i / fronds) * Math.PI * 2 + rand(-0.18, 0.18);
				const elev = rand(-0.45, 0.45);
				const spd = baseSpeed * rand(0.82, 1.12);
				spawnSpark({
					x,
					y,
					z,
					vx: Math.cos(a) * Math.cos(elev) * spd,
					vy: Math.sin(a) * Math.cos(elev) * spd - 12 * scale,
					vz: Math.sin(elev) * spd,
					drag: 1.25,
					gravity: 55 * scale,
					age: 0,
					life: rand(1.75, 2.35),
					color: primary,
					endColor: WARM_EMBER,
					colorShift: 0.6,
					size: 1.4,
					brightness: 2.6,
					kind: 'comet',
					strobeRate: 0,
					strobePhase: 0,
					crackle: true,
					splitAt: 0,
					shedRate: 44 * density,
					shedCarry: 0,
					tailSpan: 0.4,
					trail: []
				});
			}
			const crown = Math.round(26 * density);
			for (let i = 0; i < crown; i++) {
				const a = rand(0, Math.PI * 2);
				const spd = rand(17, 38) * scale;
				spawnSpark({
					x,
					y,
					z,
					vx: Math.cos(a) * spd,
					vy: Math.sin(a) * spd,
					vz: rand(-20, 20) * scale,
					drag: 2.5,
					gravity: 32 * scale,
					age: 0,
					life: rand(0.9, 1.45),
					color: secondary,
					endColor: primary,
					colorShift: 0.3,
					size: 0.95,
					brightness: 2.1,
					kind: 'glitter',
					strobeRate: rand(20, 34),
					strobePhase: rand(0, Math.PI * 2),
					crackle: false,
					splitAt: 0,
					shedRate: 0,
					shedCarry: 0,
					tailSpan: 0.12,
					trail: []
				});
			}
		} else if (kind === 'strobe') {
			const count = Math.round(rand(96, 128) * density);
			const baseSpeed = rand(65, 85) * scale;
			for (let i = 0; i < count; i++) {
				const u = 1 - (2 * (i + 0.5)) / count;
				const rr = Math.sqrt(Math.max(0, 1 - u * u));
				const theta = goldenAngle * i + rand(-0.22, 0.22);
				const spd = baseSpeed * rand(0.62, 1.15);
				const useSec = i % 3 === 0;
				spawnSpark({
					x,
					y,
					z,
					vx: Math.cos(theta) * rr * spd,
					vy: u * spd,
					vz: Math.sin(theta) * rr * spd,
					drag: rand(2.1, 2.65),
					gravity: 25 * scale,
					age: 0,
					life: rand(1.9, 2.85),
					color: useSec ? secondary : primary,
					endColor: CHAMPAGNE_LINEAR,
					colorShift: 0.35,
					size: 1.0,
					brightness: rand(2.05, 2.6),
					kind: 'glitter',
					strobeRate: rand(16, 30),
					strobePhase: rand(0, Math.PI * 2),
					crackle: false,
					splitAt: 0,
					shedRate: 0,
					shedCarry: 0,
					tailSpan: 0.15,
					trail: []
				});
			}
		} else {
			// Signature mufaro.dev Celestial Pixel-Star Burst
			const points = Math.random() < 0.68 ? 4 : 5;
			const perArm = Math.round(rand(11, 15) * density);
			const outerSpd = rand(75, 92) * scale;
			const innerSpd = outerSpd * 0.42;
			const tiltY = rand(-0.42, 0.42);
			const rotZ = rand(-0.22, 0.22);
			const cosY = Math.cos(tiltY);
			const sinY = Math.sin(tiltY);
			const cosZ = Math.cos(rotZ);
			const sinZ = Math.sin(rotZ);

			const total = points * 2;
			for (let seg = 0; seg < total; seg++) {
				const a0 = (seg / total) * Math.PI * 2 - Math.PI * 0.5;
				const a1 = ((seg + 1) / total) * Math.PI * 2 - Math.PI * 0.5;
				const r0 = seg % 2 === 0 ? outerSpd : innerSpd;
				const r1 = seg % 2 === 0 ? innerSpd : outerSpd;
				const x0 = Math.cos(a0) * r0;
				const y0 = Math.sin(a0) * r0;
				const x1 = Math.cos(a1) * r1;
				const y1 = Math.sin(a1) * r1;

				for (let k = 0; k < perArm; k++) {
					const frac = k / perArm;
					const lx = x0 + (x1 - x0) * frac + rand(-1.8, 1.8) * scale;
					const ly = y0 + (y1 - y0) * frac + rand(-1.8, 1.8) * scale;
					const lz = rand(-4, 4) * scale;
					const rx = lx * cosZ - ly * sinZ;
					const ry = lx * sinZ + ly * cosZ;
					const fx = rx * cosY + lz * sinY;
					const fz = -rx * sinY + lz * cosY;

					const isTip = seg % 2 === 0 && k < 2;
					spawnSpark({
						x,
						y,
						z,
						vx: fx,
						vy: ry,
						vz: fz,
						drag: 2.25,
						gravity: 22 * scale,
						age: 0,
						life: rand(1.55, 2.2),
						color: isTip ? WHITE_HOT : k % 3 === 0 ? secondary : primary,
						endColor: primary,
						colorShift: 0.2,
						size: isTip ? 1.25 : 1.0,
						brightness: isTip ? 2.65 : 2.15,
						kind: 'star',
						strobeRate: rand(8, 15),
						strobePhase: rand(0, Math.PI * 2),
						crackle: false,
						splitAt: 0,
						shedRate: 0,
						shedCarry: 0,
						tailSpan: 0.17,
						trail: []
					});
				}
			}
		}
	}

	function splitCrossette(s: Spark) {
		flashes.push({
			x: s.x,
			y: s.y,
			z: s.z,
			radius: 19 * scale,
			age: 0,
			life: 0.22,
			color: s.endColor,
			strength: 0.82,
			shockwave: false
		});

		const len = Math.hypot(s.vx, s.vy, s.vz) || 1;
		const dx = s.vx / len;
		const dy = s.vy / len;
		const dz = s.vz / len;
		const upX = Math.abs(dy) > 0.85 ? 1 : 0;
		const upY = Math.abs(dy) > 0.85 ? 0 : 1;
		let ux = -dz * upY;
		let uy = dz * upX;
		let uz = dx * upY - dy * upX;
		const ul = Math.hypot(ux, uy, uz) || 1;
		ux /= ul;
		uy /= ul;
		uz /= ul;
		const vx = dy * uz - dz * uy;
		const vy = dz * ux - dx * uz;
		const vz = dx * uy - dy * ux;

		const subSpd = rand(40, 52) * scale;
		const dirs: readonly [number, number][] = [
			[1, 0],
			[-1, 0],
			[0, 1],
			[0, -1]
		];
		for (const [cu, cv] of dirs) {
			spawnSpark({
				x: s.x,
				y: s.y,
				z: s.z,
				vx: (ux * cu + vx * cv) * subSpd + s.vx * 0.28,
				vy: (uy * cu + vy * cv) * subSpd + s.vy * 0.28,
				vz: (uz * cu + vz * cv) * subSpd + s.vz * 0.28,
				drag: 2.05,
				gravity: 32 * scale,
				age: 0,
				life: rand(0.95, 1.4),
				color: s.endColor,
				endColor: WARM_EMBER,
				colorShift: 0.35,
				size: 1.0,
				brightness: 2.3,
				kind: 'star',
				strobeRate: 0,
				strobePhase: 0,
				crackle: false,
				splitAt: 0,
				shedRate: 0,
				shedCarry: 0,
				tailSpan: 0.22,
				trail: []
			});
		}
	}

	function scheduleAction(delayMs: number, now: number, run: () => void) {
		pendingQueue.push({ at: now + delayMs, run });
	}

	function triggerOpeningSalute(now: number) {
		const wide = cssWidth >= 960;
		const rightSkyX =
			wide && safeRect && cssWidth - safeRect.right >= 110
				? (safeRect.right + cssWidth - 42) * 0.5
				: cssWidth * (wide ? 0.86 : 0.72);
		const topSkyY =
			wide && safeRect
				? Math.min(cssHeight * 0.18, Math.max(cssHeight * 0.09, safeRect.top * 0.75))
				: cssHeight * 0.16;

		launchShell({
			screenX: rightSkyX,
			screenY: cssHeight * (wide ? 0.22 : 0.2),
			kind: 'chrysanthemum',
			force: true
		});
		scheduleAction(380, now, () => {
			launchShell({
				screenX: cssWidth * (wide ? 0.58 : 0.32),
				screenY: topSkyY,
				kind: 'willow',
				force: true
			});
		});
		scheduleAction(800, now, () => {
			launchShell({
				screenX: wide ? Math.min(cssWidth - 52, rightSkyX + 24) : cssWidth * 0.78,
				screenY: cssHeight * (wide ? 0.38 : 0.28),
				kind: Math.random() < 0.6 ? 'starburst' : 'saturn',
				force: true
			});
		});
		nextBeat = now + 3800;
	}

	function triggerChoreographyBeat(now: number) {
		beatCount++;
		const wide = cssWidth >= 960;

		if (beatCount % 8 === 0) {
			const [colA, colB] = pickPalette();
			const leftToRight = Math.random() < 0.5;
			const rightEdge =
				wide && safeRect && cssWidth - safeRect.right >= 110
					? ((safeRect.right + cssWidth - 36) * 0.5) / cssWidth
					: 0.88;
			const topBand =
				wide && safeRect
					? Math.min(0.18, Math.max(0.09, safeRect.top / Math.max(1, cssHeight)))
					: 0.16;
			const xs = wide ? [0.42, 0.68, rightEdge] : [0.2, 0.5, 0.8];
			if (!leftToRight) xs.reverse();
			const kinds: ShellKind[] = ['chrysanthemum', 'willow', 'starburst'];
			xs.forEach((fx, i) => {
				scheduleAction(i * 290, now, () => {
					launchShell({
						screenX: cssWidth * (fx + rand(-0.025, 0.025)),
						screenY: cssHeight * (i === 2 && wide ? rand(0.24, 0.42) : topBand + rand(-0.02, 0.04)),
						kind: kinds[i],
						primary: i === 1 ? undefined : colA,
						secondary: colB
					});
				});
			});
			nextBeat = now + rand(4800, 5800);
			return;
		}

		launchShell();
		if (Math.random() < 0.3) {
			scheduleAction(rand(280, 480), now, () => launchShell());
			nextBeat = now + rand(3400, 4600);
		} else {
			nextBeat = now + rand(2350, 3600);
		}
	}

	function step(rawDt: number, now: number) {
		const dt = Math.min(0.05, Math.max(0.001, rawDt));
		simTime += dt;
		avgDt = avgDt * 0.94 + dt * 0.06;
		qualityScale =
			avgDt > 0.026
				? Math.max(0.55, qualityScale - dt * 0.2)
				: Math.min(1, qualityScale + dt * 0.1);

		windPhase += dt * 0.45;
		const windX = Math.sin(windPhase) * 4.8 * scale;

		for (let i = pendingQueue.length - 1; i >= 0; i--) {
			if (now >= pendingQueue[i].at) {
				const fn = pendingQueue[i].run;
				pendingQueue.splice(i, 1);
				fn();
			}
		}

		if (now >= nextBeat) {
			triggerChoreographyBeat(now);
		}

		// Update rockets
		for (let i = rockets.length - 1; i >= 0; i--) {
			const r = rockets[i];
			r.age += dt;
			const wobble = Math.sin(r.age * r.wobbleFreq + r.wobblePhase) * r.wobbleAmp;
			r.vy += r.gravity * dt;
			r.x += (r.vx + wobble) * dt;
			r.y += r.vy * dt;
			r.z += r.vz * dt;

			const proj = project(r.x, r.y, r.z);
			recordTrail(r.trail, proj.sx, proj.sy, proj.p, r.thickTail ? 0.3 : 0.22);

			r.shedCarry += dt * (r.thickTail ? 48 : 22) * qualityScale;
			while (r.shedCarry >= 1) {
				r.shedCarry -= 1;
				spawnSpark({
					x: r.x + rand(-0.8, 0.8),
					y: r.y + rand(0, 1.4),
					z: r.z,
					vx: r.vx * 0.12 + rand(-9, 9) * scale,
					vy: rand(6, 22) * scale,
					vz: rand(-7, 7) * scale,
					drag: 3.2,
					gravity: 38 * scale,
					age: 0,
					life: rand(0.25, r.thickTail ? 0.58 : 0.42),
					color: CHAMPAGNE_LINEAR,
					endColor: WARM_EMBER,
					colorShift: 0.8,
					size: 0.75,
					brightness: r.thickTail ? 1.35 : 0.95,
					kind: 'ember',
					strobeRate: 0,
					strobePhase: 0,
					crackle: false,
					splitAt: 0,
					shedRate: 0,
					shedCarry: 0,
					tailSpan: 0.06,
					trail: []
				});
			}

			if (r.vy >= -7 * scale || r.y <= r.targetY) {
				rockets.splice(i, 1);
				burst(r);
			}
		}

		// Update sparks
		for (let i = sparks.length - 1; i >= 0; i--) {
			const s = sparks[i];
			s.age += dt;
			if (s.age >= s.life) {
				if (s.splitAt > 0) {
					splitCrossette(s);
				} else if (s.crackle) {
					spawnCracklePop(s.x, s.y, s.z, s.color);
				}
				sparks.splice(i, 1);
				continue;
			}

			const damping = Math.exp(-s.drag * dt);
			s.vx = s.vx * damping + windX * dt * (s.kind === 'ember' ? 1.1 : 0.32);
			s.vy = s.vy * damping + s.gravity * dt;
			s.vz *= damping;
			s.x += s.vx * dt;
			s.y += s.vy * dt;
			s.z += s.vz * dt;

			const proj = project(s.x, s.y, s.z);
			recordTrail(s.trail, proj.sx, proj.sy, proj.p, s.tailSpan);

			if (s.shedRate > 0) {
				s.shedCarry += dt * s.shedRate * qualityScale;
				while (s.shedCarry >= 1) {
					s.shedCarry -= 1;
					spawnSpark({
						x: s.x,
						y: s.y,
						z: s.z,
						vx: s.vx * 0.14 + rand(-7.5, 7.5) * scale,
						vy: s.vy * 0.14 + rand(-6, 7.5) * scale,
						vz: s.vz * 0.14 + rand(-7.5, 7.5) * scale,
						drag: 3.4,
						gravity: 28 * scale,
						age: 0,
						life: rand(0.24, 0.5),
						color: s.color,
						endColor: WARM_EMBER,
						colorShift: 0.7,
						size: 0.75,
						brightness: 1.15,
						kind: 'ember',
						strobeRate: 0,
						strobePhase: 0,
						crackle: false,
						splitAt: 0,
						shedRate: 0,
						shedCarry: 0,
						tailSpan: 0.06,
						trail: []
					});
				}
			}
		}

		// Update flashes
		for (let i = flashes.length - 1; i >= 0; i--) {
			flashes[i].age += dt;
			if (flashes[i].age >= flashes[i].life) {
				flashes.splice(i, 1);
			}
		}

		// Update smokes
		for (let i = smokes.length - 1; i >= 0; i--) {
			const sm = smokes[i];
			sm.age += dt;
			if (sm.age >= sm.life) {
				smokes.splice(i, 1);
				continue;
			}
			sm.x += (sm.vx + windX * 0.55) * dt;
			sm.y += sm.vy * dt;
			sm.radius += sm.grow * dt;
		}

		// ---------------- Render Pass ----------------
		renderer!.beginFrame();

		// 1. Bayer-dithered illuminated smoke wisps
		for (let i = 0; i < smokes.length; i++) {
			const sm = smokes[i];
			const t = sm.age / sm.life;
			const fade = t < 0.08 ? t / 0.08 : Math.pow(1 - (t - 0.08) / 0.92, 1.55);
			const linger = Math.exp(-sm.age * 2.1) * sm.baseGlow;

			let lr = sm.baseColor[0] * linger;
			let lg = sm.baseColor[1] * linger;
			let lb = sm.baseColor[2] * linger;

			for (let j = 0; j < flashes.length; j++) {
				const f = flashes[j];
				const ft = f.age / f.life;
				const fEnv = (1 - ft) * (1 - ft) * f.strength;
				const dist = Math.hypot(sm.x - f.x, sm.y - f.y, (sm.z - f.z) * 0.5);
				const reach = f.radius * 2.35;
				if (dist < reach) {
					const atten = Math.pow(1 - dist / reach, 1.8) * fEnv * 0.24;
					lr += f.color[0] * atten;
					lg += f.color[1] * atten;
					lb += f.color[2] * atten;
				}
			}

			const ambient = 0.015 * fade;
			lr = (lr + ambient * 0.72) * fade;
			lg = (lg + ambient * 0.74) * fade;
			lb = (lb + ambient * 0.95) * fade;

			const intensity = Math.max(lr, lg, lb);
			if (intensity > 0.004) {
				const proj = project(sm.x, sm.y, sm.z);
				renderer!.pushQuad(
					proj.sx,
					proj.sy,
					sm.radius * proj.p,
					lr / intensity,
					lg / intensity,
					lb / intensity,
					Math.min(0.28, intensity),
					4.0,
					sm.seed + sm.age * 0.14
				);
			}
		}

		// 2. Bayer-dithered sky flashes & expanding shockwave halos
		for (let i = 0; i < flashes.length; i++) {
			const f = flashes[i];
			const t = f.age / f.life;
			const env = (1 - t) * (1 - t) * f.strength;
			const proj = project(f.x, f.y, f.z);
			const rad = f.radius * (0.45 + 0.7 * Math.sqrt(t)) * proj.p;
			renderer!.pushQuad(
				proj.sx,
				proj.sy,
				rad,
				f.color[0],
				f.color[1],
				f.color[2],
				env * 0.3,
				3.0,
				f.shockwave ? t : -t
			);
		}

		// 3. Rising rockets (crisp pixel ribbon + twinkling pixel star head)
		for (let i = 0; i < rockets.length; i++) {
			const r = rockets[i];
			if (r.trail.length >= 2) {
				renderer!.pushRibbon(
					r.trail,
					simTime,
					r.thickTail ? 0.3 : 0.22,
					CHAMPAGNE_LINEAR[0],
					CHAMPAGNE_LINEAR[1],
					CHAMPAGNE_LINEAR[2],
					r.thickTail ? 1.55 : 1.15,
					r.thickTail ? 1.25 : 0.85
				);
			}
			const proj = project(r.x, r.y, r.z);
			renderer!.pushQuad(
				proj.sx,
				proj.sy,
				3.2,
				WHITE_HOT[0],
				WHITE_HOT[1],
				WHITE_HOT[2],
				r.thickTail ? 2.4 : 1.9,
				1.0,
				r.thickTail ? 2 : 1
			);
		}

		// 4. Sparks, continuous pixel ribbons & signature 4-arm pixel stars
		for (let i = 0; i < sparks.length; i++) {
			const s = sparks[i];
			const t = s.age / s.life;
			const proj = project(s.x, s.y, s.z);
			const depthFade = 0.68 + 0.34 * Math.min(1.25, proj.p);
			const env = t < 0.06 ? t / 0.06 : t > 0.52 ? Math.pow((1 - t) / 0.48, 1.55) : 1.0;

			let cr: number;
			let cg: number;
			let cb: number;
			if (t < 0.1) {
				[cr, cg, cb] = lerpColor(WHITE_HOT, s.color, t / 0.1);
			} else if (s.colorShift > 0 && t > 0.38) {
				const shiftT = Math.min(1, (t - 0.38) / 0.45) * s.colorShift;
				[cr, cg, cb] = lerpColor(s.color, s.endColor, shiftT);
			} else {
				cr = s.color[0];
				cg = s.color[1];
				cb = s.color[2];
			}

			let pulse = 1.0;
			if (s.strobeRate > 0 && t > 0.24) {
				const wave = 0.5 + 0.5 * Math.sin(s.age * s.strobeRate + s.strobePhase);
				pulse = s.kind === 'glitter' ? 0.18 + 1.4 * Math.pow(wave, 3.0) : 0.6 + 0.5 * wave;
			}

			const energy = s.brightness * env * depthFade * pulse;
			if (energy <= 0.01) continue;

			if (s.trail.length >= 2) {
				const trailEnergy = s.kind === 'glitter' ? energy * 0.36 : energy * 0.72;
				const ribbonWidth = (s.kind === 'comet' ? 1.2 : s.kind === 'ember' ? 0.58 : 0.78) * s.size;
				renderer!.pushRibbon(s.trail, simTime, s.tailSpan, cr, cg, cb, trailEnergy, ribbonWidth);
			}

			if (s.kind === 'star') {
				const arms = TWINKLE_ARMS[Math.floor(t * TWINKLE_ARMS.length)] ?? 0;
				renderer!.pushQuad(proj.sx, proj.sy, 3.2, cr, cg, cb, energy, 1.0, arms);
			} else if (s.kind === 'glitter') {
				const arms = pulse > 0.95 ? 1 : 0;
				renderer!.pushQuad(proj.sx, proj.sy, 2.3, cr, cg, cb, energy, 2.0, arms);
			} else {
				const headRadius =
					(s.kind === 'comet' ? 2.4 : s.kind === 'ember' ? 1.2 : 1.75) * s.size * proj.p;
				renderer!.pushQuad(proj.sx, proj.sy, headRadius, cr, cg, cb, energy, 0.0, 0);
			}
		}

		renderer!.flush();
	}

	return {
		resize(w, h) {
			cssWidth = Math.max(1, w);
			cssHeight = Math.max(1, h);
			cols = Math.max(1, Math.ceil(cssWidth / CELL));
			rows = Math.max(1, Math.ceil(cssHeight / CELL));
			scale = Math.min(1.16, Math.max(0.56, Math.min(cols, rows) / 320));
			focal = Math.max(180, rows * 0.85);
			if (canvas.width !== cols || canvas.height !== rows) {
				canvas.width = cols;
				canvas.height = rows;
			}
			renderer.resize(cols, rows);
			syncSafeBox();
		},
		setSafeRect(rect) {
			safeRect = rect;
			syncSafeBox();
		},
		step,
		launchAt(screenX, screenY) {
			launchShell({ screenX, screenY, force: true });
		},
		launchSalute() {
			triggerOpeningSalute(performance.now());
		},
		resetSchedule(delayMs, now) {
			pendingQueue.length = 0;
			nextBeat = now + delayMs;
		},
		clear() {
			rockets.length = 0;
			sparks.length = 0;
			flashes.length = 0;
			smokes.length = 0;
			pendingQueue.length = 0;
			renderer.clear();
		},
		destroy() {
			rockets.length = 0;
			sparks.length = 0;
			flashes.length = 0;
			smokes.length = 0;
			pendingQueue.length = 0;
			renderer.destroy();
		}
	};
}
