// Band profile & cosine palette adapted from glimm (MIT, https://glimm.dev).

import type { Rgb } from './theme';

export function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
	const bez = (a: number, b: number, t: number) =>
		3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
	const slope = (t: number) =>
		3 * (1 - 4 * t + 3 * t * t) * x1 + 3 * (2 * t - 3 * t * t) * x2 + 3 * t * t;
	return (x: number) => {
		if (x <= 0) return 0;
		if (x >= 1) return 1;
		let t = x;
		for (let i = 0; i < 8; i++) {
			const dx = bez(x1, x2, t) - x;
			if (Math.abs(dx) < 1e-6 || Math.abs(slope(t)) < 1e-6) break;
			t -= dx / slope(t);
		}
		return bez(y1, y2, t);
	};
}

export const ease = cubicBezier(0.25, 0.1, 0.25, 1);

export const onArt = (pos: number) => Math.min(1, Math.max(0, (1.5 - pos) / 0.25));

export type Palette = { a: number[]; b: number[]; c: number[]; d: number[] };
export type Band = {
	draw: (pos: number, alpha: number, time: number) => void;
	clear: () => void;
	destroy: () => void;
};

export const SPECTRUM: Palette = {
	a: [0.74, 0.72, 0.76],
	b: [0.5, 0.52, 0.48],
	c: [1, 1, 1],
	d: [0.92, 0.25, 0.58]
};

const VS = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uPos, uAlpha, uTime, uTight, uRadial, uUseStops;
uniform vec3 uA, uB, uC, uD;
uniform vec3 uStops[5];
out vec4 color;
const float BAYER[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
vec3 sampleStop(int i) {
	if (i <= 0) return uStops[0];
	if (i == 1) return uStops[1];
	if (i == 2) return uStops[2];
	if (i == 3) return uStops[3];
	return uStops[4];
}
void main() {
	vec2 p = gl_FragCoord.xy;
	vec2 uv = p / uRes;
	float axis = mix(uv.x, length(p - 0.5 * uRes) / length(0.5 * uRes), uRadial);
	float d = axis - uPos;
	float band = exp(-d * d * uTight) * uAlpha;
	float threshold = (BAYER[(int(p.y) % 4) * 4 + int(p.x) % 4] + 0.5) / 16.0;
	if (band <= threshold) { color = vec4(0.0); return; }
	if (uUseStops > 0.5) {
		float pos = clamp((1.0 - uv.y - 0.08) / 0.84 + sin(uv.x * 5.0 + uTime * 1.2) * 0.018, 0.0, 0.9999) * 5.0;
		int idx = int(floor(pos));
		float f = fract(pos);
		vec3 c = sampleStop(idx);
		if (f > 0.82 && (f - 0.82) / 0.36 > threshold) c = sampleStop(min(4, idx + 1));
		else if (f < 0.18 && (0.18 - f) / 0.36 > (1.0 - threshold)) c = sampleStop(max(0, idx - 1));
		color = vec4(c, 1.0);
		return;
	}
	vec3 hue = uA + uB * cos(6.28318 * (uC * (axis * 0.9 + uv.y * 0.2 + uTime * 0.05) + uD));
	color = vec4(floor(clamp(hue, 0.0, 1.0) * 5.0 + 0.5) / 5.0, 1.0);
}`;

export function createBand(
	canvas: HTMLCanvasElement,
	options: {
		radial: boolean;
		palette: () => Palette;
		stops?: readonly [Rgb, Rgb, Rgb, Rgb, Rgb] | null;
		tight?: number;
	}
): Band | null {
	const gl = canvas.getContext('webgl2', {
		alpha: true,
		premultipliedAlpha: true,
		antialias: false
	});
	if (!gl) return null;

	const program = gl.createProgram();
	for (const [type, source] of [
		[gl.VERTEX_SHADER, VS],
		[gl.FRAGMENT_SHADER, FS]
	] as const) {
		const shader = gl.createShader(type)!;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
		gl.attachShader(program, shader);
	}
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
	gl.useProgram(program);

	const buffer = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
	const location = gl.getAttribLocation(program, 'a');
	gl.enableVertexAttribArray(location);
	gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);

	const uniform = (name: string) => gl.getUniformLocation(program, name);
	const loc = {
		res: uniform('uRes'),
		a: uniform('uA'),
		b: uniform('uB'),
		c: uniform('uC'),
		d: uniform('uD'),
		pos: uniform('uPos'),
		alpha: uniform('uAlpha'),
		time: uniform('uTime')
	};
	gl.uniform1f(uniform('uRadial'), options.radial ? 1 : 0);
	gl.uniform1f(uniform('uTight'), options.tight ?? 110);
	if (options.stops) {
		const flat = new Float32Array(15);
		for (let i = 0; i < 5; i++) {
			flat[i * 3] = options.stops[i][0] / 255;
			flat[i * 3 + 1] = options.stops[i][1] / 255;
			flat[i * 3 + 2] = options.stops[i][2] / 255;
		}
		gl.uniform3fv(uniform('uStops'), flat);
		gl.uniform1f(uniform('uUseStops'), 1);
	} else {
		gl.uniform1f(uniform('uUseStops'), 0);
	}
	gl.clearColor(0, 0, 0, 0);

	return {
		draw(pos, alpha, time) {
			gl.viewport(0, 0, canvas.width, canvas.height);
			gl.uniform2f(loc.res, canvas.width, canvas.height);
			const { a, b, c, d } = options.palette();
			gl.uniform3fv(loc.a, a);
			gl.uniform3fv(loc.b, b);
			gl.uniform3fv(loc.c, c);
			gl.uniform3fv(loc.d, d);
			gl.uniform1f(loc.pos, pos);
			gl.uniform1f(loc.alpha, alpha);
			gl.uniform1f(loc.time, time);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		},
		clear() {
			gl.clear(gl.COLOR_BUFFER_BIT);
		},
		destroy() {
			gl.getExtension('WEBGL_lose_context')?.loseContext();
		}
	};
}
