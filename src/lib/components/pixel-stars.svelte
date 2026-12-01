<script lang="ts">
	import { onMount } from 'svelte';

	const CELL = 3;
	const TILE = 42;
	const COLORS = ['255 244 201', '246 184 214', '201 186 246', '184 226 246'];
	const TWINKLE = [0, 1, 1, 2, 2, 2, 1, 0];
	const FRAME = 200;
	const REST = [8000, 24000];

	type Star = { key: string; x: number; y: number; color: string; next: number };

	function tileHash(tx: number, ty: number) {
		let h = Math.imul(tx + 17, 374761393) ^ Math.imul(ty + 31, 668265263);
		h = Math.imul(h ^ (h >>> 13), 1274126177);
		return (h ^ (h >>> 16)) >>> 0;
	}

	let canvas: HTMLCanvasElement;

	onMount(() => {
		const context = canvas.getContext('2d')!;
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const wait = () => REST[0] + Math.random() * (REST[1] - REST[0]);
		const schedule: Record<string, number> = Object.create(null);
		let stars: Star[] = [];
		let frame = 0;
		let last = 0;

		function layout() {
			const { width, height } = canvas.getBoundingClientRect();
			const cols = Math.max(1, Math.ceil(width / CELL));
			const rows = Math.max(1, Math.ceil(height / CELL));
			if (canvas.width === cols && canvas.height === rows && stars.length > 0) return false;
			canvas.width = cols;
			canvas.height = rows;
			const now = performance.now();
			const tilesX = Math.ceil(cols / TILE);
			const tilesY = Math.ceil(rows / TILE);
			const nextStars: Star[] = [];
			for (let ty = 0; ty < tilesY; ty++) {
				for (let tx = 0; tx < tilesX; tx++) {
					const h = tileHash(tx, ty);
					const x = tx * TILE + 2 + (h % (TILE - 4));
					const y = ty * TILE + 2 + ((h >>> 8) % (TILE - 4));
					if (x >= cols - 2 || y >= rows - 2) continue;
					const key = `${tx},${ty}`;
					let next = schedule[key];
					if (next === undefined) {
						next = now + (((h >>> 16) & 0xffff) / 0xffff) * REST[1];
						schedule[key] = next;
					}
					const pick = (h >>> 24) % 20;
					const color = COLORS[pick < 11 ? 0 : 1 + (pick % 3)];
					nextStars.push({ key, x, y, color, next });
				}
			}
			stars = nextStars;
			return true;
		}

		function plot(x: number, y: number, color: string, alpha: number) {
			context.fillStyle = `rgb(${color} / ${alpha})`;
			context.fillRect(x, y, 1, 1);
		}

		function draw(now: number) {
			context.clearRect(0, 0, canvas.width, canvas.height);
			for (const star of stars) {
				const step = Math.floor((now - star.next) / FRAME);
				if (step >= TWINKLE.length) {
					star.next = now + wait();
					schedule[star.key] = star.next;
				}
				const arms = still ? (star.next % 5 < 1 ? 2 : 0) : (TWINKLE[step] ?? 0);
				plot(star.x, star.y, arms ? '255 255 255' : star.color, arms ? 0.4 : 0.14);
				for (let k = 1; k <= arms; k++) {
					const alpha = k === 1 ? 0.24 : 0.1;
					plot(star.x + k, star.y, star.color, alpha);
					plot(star.x - k, star.y, star.color, alpha);
					plot(star.x, star.y + k, star.color, alpha);
					plot(star.x, star.y - k, star.color, alpha);
				}
			}
		}

		function tick(now: number) {
			frame = requestAnimationFrame(tick);
			if (now - last < FRAME) return;
			last = now;
			draw(now);
		}

		function refresh() {
			if (layout()) draw(performance.now());
		}

		refresh();
		if (!still) frame = requestAnimationFrame(tick);
		addEventListener('resize', refresh);
		return () => {
			cancelAnimationFrame(frame);
			removeEventListener('resize', refresh);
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
		image-rendering: pixelated;
		pointer-events: none;
	}
	@media (min-width: 900px) {
		canvas {
			left: max(360px, 42vw);
			width: calc(100% - max(360px, 42vw));
		}
	}
</style>
