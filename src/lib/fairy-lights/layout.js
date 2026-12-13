import { presets } from './presets.js';
function limit(input, fallback, low, high) {
	const value = input !== undefined && Number.isFinite(input) ? input : fallback;
	return Math.max(low, Math.min(value, high));
}
function hex(value, fallback) {
	if (!value || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) return fallback;
	return value.length === 4
		? '#' +
				value
					.slice(1)
					.split('')
					.map((x) => x + x)
					.join('')
		: value;
}
/** A pure layout function, usable without a DOM (including by the demo's dial). */
export function measureLights(width, options = {}, reducedMotion = false) {
	const name =
		options.preset && Object.hasOwn(presets, options.preset) ? options.preset : 'rainbow';
	const p = presets[name];
	const w = Math.max(1, Math.round(width));
	const scale = limit(w / 1500, 1, 0.62, 1);
	const strands = Math.round(
		limit(options.strands, Math.max(w < 300 ? 1 : 2, Math.ceil((p.strands * w) / 1920)), 1, 8)
	);
	const drop = Math.round(limit(options.drop, Math.round(p.drop * scale), 24, 300));
	const icicles = options.icicles ?? p.icicles;
	const size = limit(options.bulbSize, p.bulbSize * (0.75 + 0.25 * scale), 1, 10);
	const spacing = limit(options.spacing, p.spacing * (0.75 + 0.25 * scale), 8, 100);
	const pitch = 16.066 * (0.65 + 0.35 * scale);
	// Reserve space for a sagging, constrained cord plus six icicle intervals,
	// sockets and the bloom. Quantize the envelope to avoid reallocating the
	// canvas at every tiny adjustment. Never measure the rope per frame.
	const clearance = 1.16 * drop + (icicles ? 6 * pitch : 0) + 10 * size + 4;
	const base = (name === 'rainbow' ? 320 : 277) * scale;
	const height = Math.max(Math.round(base), Math.ceil(clearance / 32) * 32);
	const colors = options.colors?.length ? options.colors.slice(0, 4) : p.colors;
	const palette = p.colors.map((fallback, i) => hex(colors[i % colors.length], fallback));
	const speed = reducedMotion ? 0 : limit(options.speed, p.speed, 0, 2);
	const powered = options.powered ?? true;
	return {
		width: w,
		height,
		drop,
		props: {
			presetKey: Object.keys(presets).indexOf(name) + 1,
			strands,
			drop: (drop / height) * 100,
			variation: limit(options.variation, p.variation, 0, 1),
			icicles,
			bulbA: palette[0],
			bulbB: palette[1],
			bulbC: palette[2],
			bulbD: palette[3],
			bulbSize: size / height,
			bulbSpacing: spacing / height,
			pitchRatio: pitch / height,
			glow: limit(options.glow, p.glow, 0, 1.6),
			spill: limit(options.wallLight, p.wallLight, 0, 2),
			spread: Math.min(0.21, ((name === 'rainbow' ? 51.2 : 44.32) * (0.6 + 0.4 * scale)) / height),
			wireColor: hex(options.wireColor, powered ? p.wireColor : '#575757'),
			twinkleMode: speed === 0 ? 'steady' : (options.animation ?? p.animation),
			speed,
			power: powered ? 1 : 0,
			entrance: speed > 0 && (options.entrance ?? true),
			interactive: speed > 0 && (options.interactive ?? true)
		}
	};
}
export function overlayStyle({ position = 'absolute', zIndex = 10 }) {
	return {
		position,
		top: '0px',
		left: '0px',
		width: '100%',
		height: '0px',
		display: 'block',
		pointerEvents: 'none',
		zIndex: String(zIndex)
	};
}
