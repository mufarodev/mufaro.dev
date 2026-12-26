<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { opened } from '$lib/components/hero-artwork.svelte';
	import { getTheme, type Rgb } from '$lib/theme';

	const CELL = 3;
	const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
		(v) => (v + 0.5) / 16
	);
	const TWINKLE = [0, 1, 2, 2, 1, 2, 1, 0];
	const GOLD: Rgb = [255, 232, 176];
	const WHITE: Rgb = [255, 255, 255];

	type ShellKind = 'chrysanthemum' | 'willow' | 'double-ring' | 'flower-star';

	type Rocket = {
		x: number;
		y: number;
		vx: number;
		vy: number;
		targetY: number;
		color: Rgb;
		secondary: Rgb;
		kind: ShellKind;
		trail: Array<{ x: number; y: number }>;
	};

	type Spark = {
		x: number;
		y: number;
		vx: number;
		vy: number;
		drag: number;
		gravity: number;
		age: number;
		life: number;
		color: Rgb;
		depth: number;
		star: boolean;
		crackle: boolean;
		tailLen: number;
		trail: Array<{ x: number; y: number }>;
	};

	type Flash = {
		x: number;
		y: number;
		radius: number;
		age: number;
		life: number;
		color: Rgb;
	};

	let canvas: HTMLCanvasElement;
	let theme = $derived(getTheme(page.url.searchParams.get('theme')));

	onMount(() => {
		const motion = matchMedia('(prefers-reduced-motion: reduce)');
		if (motion.matches) return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		let cols = 1;
		let rows = 1;
		let image: ImageData;
		let buf: Uint8ClampedArray;
		let disposed = false;
		let frame = 0;
		let last = 0;
		let nextLaunch = 0;
		let started = false;

		const rockets: Rocket[] = [];
		const sparks: Spark[] = [];
		const flashes: Flash[] = [];

		function resize() {
			const rect = canvas.getBoundingClientRect();
			const w = Math.max(1, Math.ceil(rect.width / CELL));
			const h = Math.max(1, Math.ceil(rect.height / CELL));
			if (w === cols && h === rows && image) return;
			cols = w;
			rows = h;
			canvas.width = cols;
			canvas.height = rows;
			image = ctx!.createImageData(cols, rows);
			buf = image.data;
		}

		// Additive pixel blend so overlapping embers warm cleanly toward white-hot
		function plot(x: number, y: number, color: Rgb, alpha: number) {
			const ix = Math.round(x);
			const iy = Math.round(y);
			if (ix < 0 || iy < 0 || ix >= cols || iy >= rows || alpha <= 1) return;
			const i = (iy * cols + ix) * 4;
			const a = Math.min(255, alpha) / 255;
			const r = buf[i] + color[0] * a;
			const g = buf[i + 1] + color[1] * a;
			const b = buf[i + 2] + color[2] * a;
			const na = buf[i + 3] + alpha;
			buf[i] = r > 255 ? 255 : r;
			buf[i + 1] = g > 255 ? 255 : g;
			buf[i + 2] = b > 255 ? 255 : b;
			buf[i + 3] = na > 255 ? 255 : na;
		}

		function drawStar(x: number, y: number, color: Rgb, arms: number, alpha: number) {
			plot(x, y, arms > 0 ? WHITE : color, alpha);
			for (let k = 1; k <= arms; k++) {
				const a = k === arms && arms > 1 ? alpha * 0.52 : alpha * 0.85;
				plot(x + k, y, color, a);
				plot(x - k, y, color, a);
				plot(x, y + k, color, a);
				plot(x, y - k, color, a);
			}
			if (arms >= 2) {
				const diag = alpha * 0.32;
				plot(x + 1, y + 1, color, diag);
				plot(x + 1, y - 1, color, diag);
				plot(x - 1, y + 1, color, diag);
				plot(x - 1, y - 1, color, diag);
			}
		}

		function pickPalette(): [Rgb, Rgb] {
			const pool = untrack(() => theme.sparks);
			const a = pool[Math.floor(Math.random() * pool.length)] ?? GOLD;
			let b = pool[Math.floor(Math.random() * pool.length)] ?? GOLD;
			if (pool.length > 1 && b === a) {
				b = pool[(pool.indexOf(a) + 1) % pool.length];
			}
			return [a, b];
		}

		function pickKind(): ShellKind {
			const r = Math.random();
			if (r < 0.38) return 'chrysanthemum';
			if (r < 0.62) return 'willow';
			if (r < 0.82) return 'double-ring';
			return 'flower-star';
		}

		function launch(xFrac?: number) {
			if (rockets.length >= 4 || sparks.length > 360) return;
			const wide = cols * CELL >= 960;
			// Favor open starry sky on right & upper-center on desktop, full width on mobile
			const fx =
				xFrac ??
				(wide
					? Math.random() < 0.78
						? 0.44 + Math.random() * 0.48
						: 0.14 + Math.random() * 0.24
					: 0.14 + Math.random() * 0.72);
			const startX = cols * fx;
			const targetY = rows * (0.14 + Math.random() * 0.3);
			const [primary, secondary] = pickPalette();
			const kind = pickKind();
			const color = kind === 'willow' && Math.random() < 0.7 ? GOLD : primary;
			const riseDist = Math.max(30, rows - targetY);
			const gravity = 72;
			const vy = -Math.sqrt(2 * gravity * riseDist) * (0.98 + Math.random() * 0.05);

			rockets.push({
				x: startX + (Math.random() - 0.5) * 14,
				y: rows + 2,
				vx: (Math.random() - 0.5) * 12,
				vy,
				targetY,
				color,
				secondary,
				kind,
				trail: []
			});
		}

		function burst(rocket: Rocket) {
			const { x, y, color, secondary, kind } = rocket;
			flashes.push({
				x,
				y,
				radius: kind === 'flower-star' ? 24 : 20,
				age: 0,
				life: 0.42,
				color
			});

			if (kind === 'chrysanthemum') {
				const count = 38 + Math.floor(Math.random() * 14);
				const baseSpeed = 48 + Math.random() * 20;
				for (let i = 0; i < count; i++) {
					// Volumetric 3D sphere projection for natural depth & layering
					const u = Math.random() * 2 - 1;
					const theta = Math.random() * Math.PI * 2;
					const r2d = Math.sqrt(Math.max(0, 1 - u * u));
					const speed = baseSpeed * (0.68 + 0.38 * r2d) * (0.88 + Math.random() * 0.24);
					const depth = 0.55 + 0.45 * (u * 0.5 + 0.5);
					sparks.push({
						x,
						y,
						vx: Math.cos(theta) * speed,
						vy: Math.sin(theta) * speed,
						drag: 1.85,
						gravity: 22,
						age: 0,
						life: 1.15 + Math.random() * 0.55,
						color: Math.random() < 0.18 ? WHITE : color,
						depth,
						star: Math.random() < 0.22,
						crackle: Math.random() < 0.35,
						tailLen: 6,
						trail: []
					});
				}
			} else if (kind === 'willow') {
				const count = 34 + Math.floor(Math.random() * 12);
				const baseSpeed = 36 + Math.random() * 14;
				for (let i = 0; i < count; i++) {
					const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.18;
					const speed = baseSpeed * (0.55 + Math.random() * 0.55);
					sparks.push({
						x,
						y,
						vx: Math.cos(angle) * speed,
						vy: Math.sin(angle) * speed - 4,
						drag: 1.25,
						gravity: 34,
						age: 0,
						life: 1.65 + Math.random() * 0.75,
						color,
						depth: 0.7 + Math.random() * 0.3,
						star: Math.random() < 0.14,
						crackle: true,
						tailLen: 10,
						trail: []
					});
				}
			} else if (kind === 'double-ring') {
				const tilt = (Math.random() - 0.5) * 0.7;
				const squash = 0.52 + Math.random() * 0.38;
				const cosT = Math.cos(tilt);
				const sinT = Math.sin(tilt);
				const outer = 30;
				const outerSpeed = 54 + Math.random() * 14;
				for (let i = 0; i < outer; i++) {
					const a = (i / outer) * Math.PI * 2 + (Math.random() - 0.5) * 0.06;
					const lx = Math.cos(a) * outerSpeed;
					const ly = Math.sin(a) * outerSpeed * squash;
					sparks.push({
						x,
						y,
						vx: lx * cosT - ly * sinT,
						vy: lx * sinT + ly * cosT,
						drag: 2.0,
						gravity: 19,
						age: 0,
						life: 1.15 + Math.random() * 0.4,
						color,
						depth: 0.85,
						star: i % 5 === 0,
						crackle: false,
						tailLen: 5,
						trail: []
					});
				}
				const inner = 16;
				const innerSpeed = 24 + Math.random() * 8;
				for (let i = 0; i < inner; i++) {
					const a = (i / inner) * Math.PI * 2 + Math.random() * 0.2;
					sparks.push({
						x,
						y,
						vx: Math.cos(a) * innerSpeed,
						vy: Math.sin(a) * innerSpeed,
						drag: 2.2,
						gravity: 15,
						age: 0,
						life: 0.95 + Math.random() * 0.35,
						color: secondary,
						depth: 0.95,
						star: true,
						crackle: false,
						tailLen: 3,
						trail: []
					});
				}
			} else {
				// Signature flower-star burst
				const count = 20 + Math.floor(Math.random() * 8);
				const baseSpeed = 42 + Math.random() * 14;
				for (let i = 0; i < count; i++) {
					const a = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
					const speed = baseSpeed * (0.45 + Math.random() * 0.65);
					sparks.push({
						x,
						y,
						vx: Math.cos(a) * speed,
						vy: Math.sin(a) * speed,
						drag: 2.3,
						gravity: 14,
						age: 0,
						life: 1.25 + Math.random() * 0.55,
						color: i % 3 === 0 ? secondary : color,
						depth: 0.8 + Math.random() * 0.2,
						star: true,
						crackle: false,
						tailLen: 4,
						trail: []
					});
				}
			}
		}

		function step(now: number) {
			frame = 0;
			if (disposed || document.hidden) return;
			const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
			last = now;

			if (now >= nextLaunch) {
				launch();
				if (Math.random() < 0.24) {
					setTimeout(() => {
						if (!disposed && !document.hidden) launch();
					}, 260 + Math.random() * 340);
				}
				nextLaunch = now + 2400 + Math.random() * 2600;
			}

			buf.fill(0);

			// Bayer-dithered sky flashes at burst origins
			for (let i = flashes.length - 1; i >= 0; i--) {
				const f = flashes[i];
				f.age += dt;
				if (f.age >= f.life) {
					flashes.splice(i, 1);
					continue;
				}
				const t = f.age / f.life;
				const env = (1 - t) * (1 - t);
				const rad = f.radius * (0.55 + 0.65 * Math.sqrt(t));
				const rCeil = Math.ceil(rad);
				const cx = Math.round(f.x);
				const cy = Math.round(f.y);
				for (let dy = -rCeil; dy <= rCeil; dy++) {
					const py = cy + dy;
					if (py < 0 || py >= rows) continue;
					const rowOff = (py & 3) * 4;
					for (let dx = -rCeil; dx <= rCeil; dx++) {
						const px = cx + dx;
						if (px < 0 || px >= cols) continue;
						const dist = Math.hypot(dx, dy) / rad;
						if (dist >= 1) continue;
						const density = (1 - dist) * (1 - dist) * env * 0.72;
						if (density > BAYER[rowOff + (px & 3)]) {
							plot(px, py, f.color, 44 * env);
						}
					}
				}
			}

			// Rising rockets
			for (let i = rockets.length - 1; i >= 0; i--) {
				const r = rockets[i];
				r.trail.push({ x: r.x, y: r.y });
				if (r.trail.length > 7) r.trail.shift();
				r.vy += 72 * dt;
				r.x += r.vx * dt;
				r.y += r.vy * dt;

				for (let t = 0; t < r.trail.length; t++) {
					const frac = (t + 1) / (r.trail.length + 1);
					plot(r.trail[t].x, r.trail[t].y, r.color, frac * frac * 115);
				}
				plot(r.x, r.y, WHITE, 185);
				plot(r.x, r.y + 1, r.color, 130);

				if (r.vy >= -4 || r.y <= r.targetY) {
					rockets.splice(i, 1);
					burst(r);
				}
			}

			// Burst sparks & trailing embers
			for (let i = sparks.length - 1; i >= 0; i--) {
				const s = sparks[i];
				s.age += dt;
				if (s.age >= s.life) {
					sparks.splice(i, 1);
					continue;
				}
				s.trail.push({ x: s.x, y: s.y });
				if (s.trail.length > s.tailLen) s.trail.shift();

				const damping = Math.exp(-s.drag * dt);
				s.vx *= damping;
				s.vy = s.vy * damping + s.gravity * dt;
				s.x += s.vx * dt;
				s.y += s.vy * dt;

				const t = s.age / s.life;
				const fade = t < 0.1 ? t / 0.1 : t > 0.58 ? (1 - t) / 0.42 : 1;
				const flicker =
					s.crackle && t > 0.55 ? 0.5 + 0.5 * Math.sin(s.age * 38 + i * 2.7) : 1;
				const alpha = 195 * s.depth * fade * flicker;

				for (let j = 0; j < s.trail.length; j++) {
					const frac = (j + 1) / (s.trail.length + 1);
					plot(s.trail[j].x, s.trail[j].y, s.color, alpha * frac * frac * 0.58);
				}

				if (s.star) {
					const arms = TWINKLE[Math.floor(t * TWINKLE.length)] ?? 0;
					drawStar(s.x, s.y, s.color, arms, alpha);
				} else if (t < 0.22) {
					plot(s.x, s.y, WHITE, alpha);
				} else {
					plot(s.x, s.y, s.color, alpha);
				}
			}

			ctx!.putImageData(image, 0, 0);
			frame = requestAnimationFrame(step);
		}

		function startLoop() {
			if (disposed || document.hidden || frame) return;
			last = performance.now();
			if (!started) {
				started = true;
				launch(0.74);
				nextLaunch = last + 1350;
			}
			frame = requestAnimationFrame(step);
		}

		function onVisibility() {
			if (document.hidden) {
				cancelAnimationFrame(frame);
				frame = 0;
			} else if (started) {
				nextLaunch = performance.now() + 900;
				startLoop();
			}
		}

		function onMotionChange(e: MediaQueryListEvent) {
			if (e.matches) {
				disposed = true;
				cancelAnimationFrame(frame);
				ctx!.clearRect(0, 0, cols, rows);
			}
		}

		resize();
		addEventListener('resize', resize, { passive: true });
		document.addEventListener('visibilitychange', onVisibility);
		motion.addEventListener('change', onMotionChange);

		// Wait for the hero dithered glimm reveal before launching the first shell
		Promise.race([opened, new Promise((r) => setTimeout(r, 2200))]).then(() => {
			if (!disposed && !document.hidden) {
				setTimeout(startLoop, 350);
			}
		});

		return () => {
			disposed = true;
			cancelAnimationFrame(frame);
			removeEventListener('resize', resize);
			document.removeEventListener('visibilitychange', onVisibility);
			motion.removeEventListener('change', onMotionChange);
		};
	});
</script>

<canvas bind:this={canvas} aria-hidden="true"></canvas>

<style>
	canvas {
		position: fixed;
		inset: 0;
		width: 100%;
		height: 100%;
		opacity: 0.72;
		image-rendering: pixelated;
		pointer-events: none;
	}
</style>
