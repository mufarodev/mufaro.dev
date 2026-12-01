// Distortion profile adapted from glimm's GlimmScope (MIT, https://glimm.dev).

export type CardClip = {
	x: number;
	y: number;
	width: number;
	height: number;
	radius: number;
};

export type Warp = {
	draw: (
		pos: number,
		ring: number,
		scale: number,
		origin: [number, number],
		reach: number,
		card?: CardClip | null
	) => void;
	upload: (element: Element) => void;
	clear: () => void;
	destroy: () => void;
};

type DrawableCanvas = HTMLCanvasElement & {
	getElementImageDefaultSize?: (element: Element) => { width: number; height: number };
};
type ElementGL = WebGL2RenderingContext & {
	texElementSubImage2D: (
		target: number,
		level: number,
		x: number,
		y: number,
		element: Element
	) => void;
};

export function supportsHtmlInCanvas() {
	const canvas = document.createElement('canvas');
	canvas.setAttribute('content', 'drawable');
	return (canvas as HTMLCanvasElement & { content?: string }).content === 'drawable';
}

const VS = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uRes, uImg, uOrigin;
uniform vec4 uCard;
uniform float uDpr, uPos, uRing, uScale, uReach, uArt, uCardMode, uRadius;
out vec4 color;
const vec2 FOCUS = vec2(0.52, 0.5);
const vec3 BACKDROP = vec3(5.0, 5.0, 8.0) / 255.0;
const float PUSH = 10.0, BLUR = 6.0, SPLIT = 1.6, SKEW = 0.325;

vec2 box;
vec4 page(vec2 css, float lod) {
	if (uArt < 0.5) {
		vec2 uv = css / box;
		bool inside = uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0;
		return inside ? textureLod(uTex, vec2(uv.x, 1.0 - uv.y), lod) : vec4(0.0);
	}
	vec2 c = (css / box - 0.5) / uScale + 0.5;
	float ratio = box.x / box.y, img = uImg.x / uImg.y;
	vec2 size = ratio > img ? vec2(1.0, img / ratio) : vec2(ratio / img, 1.0);
	vec4 t = textureLod(uTex, (1.0 - size) * FOCUS + c * size, lod);
	bool covered = c.x >= 0.0 && c.x <= 1.0 && c.y >= 0.0 && c.y <= 1.0;
	return covered ? t : vec4(BACKDROP, 1.0);
}

vec4 soft(vec2 css, float r) {
	if (r < 0.4) return page(css, 0.0);
	float lod = max(0.0, log2(r * uDpr / 5.0));
	vec4 acc = page(css, lod);
	for (int i = 1; i < 16; i++) {
		float fi = float(i);
		float a = fi * 2.39996;
		acc += page(css + vec2(cos(a), sin(a)) * sqrt(fi / 16.0) * r, lod);
	}
	return acc / 16.0;
}

void main() {
	box = uRes / uDpr;
	vec2 css = gl_FragCoord.xy / uDpr;
	vec2 topLeft = vec2(css.x, box.y - css.y);

	float u;
	vec2 dir;
	float strength = uRing;

	if (uCardMode > 0.5) {
		vec2 halfSize = uCard.zw * 0.5;
		vec2 pCard = topLeft - (uCard.xy + halfSize);
		vec2 q = abs(pCard) - (halfSize - uRadius);
		float sdf = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
		strength *= smoothstep(-0.5, -10.0, sdf);
		float cardT = (pCard.x + pCard.y * SKEW) / max(uCard.z, 1.0) + 0.5;
		u = (cardT - uPos) / 0.13;
		dir = normalize(vec2(1.0, -SKEW));
	} else {
		vec2 away = topLeft - uOrigin;
		float axis = length(away);
		dir = away / max(axis, 1.0) * vec2(1.0, -1.0);
		u = (axis - uPos * uReach) / (0.14 * uReach);
	}

	float crest = exp(-u * u);
	float trough = exp(-pow((u + 2.6) / 1.4, 2.0));
	float rebound = exp(-pow((u + 5.4) / 1.5, 2.0));
	vec2 at = css - dir * (crest - trough * 0.36 + rebound * 0.14) * PUSH * strength;
	float blur = BLUR * strength * exp(-pow((u * 0.5 + 0.2) / 0.9, 2.0));
	vec4 col = soft(at, blur);

	float split = crest * strength * SPLIT;
	if (split > 0.3) {
		float lod = max(0.0, log2(blur * uDpr / 5.0));
		col.r = page(at + dir * split, lod).r;
		col.b = page(at - dir * split, lod).b;
	}
	color = uArt > 0.5 ? vec4(col.rgb, 1.0) : vec4(min(col.rgb, vec3(col.a)), col.a);
}`;

export function createWarp(canvas: HTMLCanvasElement, image?: HTMLImageElement): Warp | null {
	if (image && (!image.complete || !image.naturalWidth)) return null;
	const gl = canvas.getContext('webgl2', {
		alpha: true,
		premultipliedAlpha: true,
		antialias: false
	}) as ElementGL | null;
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
		dpr: uniform('uDpr'),
		origin: uniform('uOrigin'),
		reach: uniform('uReach'),
		pos: uniform('uPos'),
		ring: uniform('uRing'),
		scale: uniform('uScale'),
		cardMode: uniform('uCardMode'),
		card: uniform('uCard'),
		radius: uniform('uRadius'),
		art: uniform('uArt'),
		img: uniform('uImg')
	};
	const texture = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	gl.uniform1f(loc.art, image ? 1 : 0);
	if (image) {
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
		gl.generateMipmap(gl.TEXTURE_2D);
		gl.uniform2f(loc.img, image.naturalWidth, image.naturalHeight);
	}

	let width = 0;
	let height = 0;
	let pad = 0;
	let mipsStale = true;
	const allocate = (w: number, h: number) => {
		if (w === width && h === height) return false;
		width = w;
		height = h;
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
		return true;
	};

	return {
		draw(pos, ring, scale, origin, reach, card) {
			gl.viewport(0, 0, canvas.width, canvas.height);
			gl.uniform2f(loc.res, canvas.width, canvas.height);
			gl.uniform1f(loc.dpr, canvas.width / Math.max(1, canvas.clientWidth));
			gl.uniform2f(loc.origin, origin[0], origin[1]);
			gl.uniform1f(loc.reach, Math.max(1, reach));
			gl.uniform1f(loc.pos, pos);
			gl.uniform1f(loc.ring, ring);
			gl.uniform1f(loc.scale, scale);
			if (card) {
				gl.uniform1f(loc.cardMode, 1);
				gl.uniform4f(loc.card, card.x, card.y, card.width, card.height);
				gl.uniform1f(loc.radius, card.radius);
			} else {
				gl.uniform1f(loc.cardMode, 0);
			}
			if (!image && ring > 0 && mipsStale) {
				gl.generateMipmap(gl.TEXTURE_2D);
				mipsStale = false;
			}
			gl.clearColor(0, 0, 0, 0);
			gl.clear(gl.COLOR_BUFFER_BIT);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		},
		upload(element) {
			const size = (canvas as DrawableCanvas).getElementImageDefaultSize?.(element) ?? {
				width: canvas.width,
				height: canvas.height
			};
			const w = Math.ceil(size.width) + pad;
			const h = Math.ceil(size.height) + pad;
			if (!w || !h) return;
			let resized = allocate(w, h);
			while (gl.getError());
			gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, element);
			if (gl.getError() === gl.INVALID_VALUE && pad < 2) {
				pad++;
				resized = allocate(width + 1, height + 1);
				gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, element);
			}
			mipsStale = !resized;
			if (resized) gl.generateMipmap(gl.TEXTURE_2D);
		},
		clear() {
			gl.clearColor(0, 0, 0, 0);
			gl.clear(gl.COLOR_BUFFER_BIT);
		},
		destroy() {
			gl.getExtension('WEBGL_lose_context')?.loseContext();
		}
	};
}
