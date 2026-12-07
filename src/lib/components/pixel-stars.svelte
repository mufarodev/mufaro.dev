<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { getTheme } from '$lib/theme';

	const CELL = 3;
	const TILE = 42;
	const CORE_ACTIVE = 'rgb(255 255 255 / 0.4)';
	const TWINKLE = [0, 1, 1, 2, 2, 2, 1, 0];
	const FRAME = 200;
	const REST_MIN = 8000;
	const REST_SPAN = 16000;

	type StarPalette = { idle: string; arm1: string; arm2: string };
	type Star = {
		key: string;
		x: number;
		y: number;
		palette: StarPalette;
		next: number;
		arms: number;
	};

	function tileHash(tx: number, ty: number) {
		let h = Math.imul(tx + 17, 374761393) ^ Math.imul(ty + 31, 668265263);
		h = Math.imul(h ^ (h >>> 13), 1274126177);
		return (h ^ (h >>> 16)) >>> 0;
	}

	let canvas: HTMLCanvasElement;

	onMount(() => {
		const context = canvas.getContext('2d')!;
		const paletteEntries: StarPalette[] = untrack(() =>
			getTheme(page.url.searchParams.get('theme')).starRgb.map((rgb) => ({
				idle: `rgb(${rgb} / 0.14)`,
				arm1: `rgb(${rgb} / 0.24)`,
				arm2: `rgb(${rgb} / 0.1)`
			}))
		);
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const wait = () => REST_MIN + Math.random() * REST_SPAN;
		const schedule: Record<string, number> = Object.create(null);
		let stars: Star[] = [];
		let timer = 0;

		function drawStar(star: Star, arms: number) {
			context.clearRect(star.x - 2, star.y - 2, 5, 5);
			context.fillStyle = arms ? CORE_ACTIVE : star.palette.idle;
			context.fillRect(star.x, star.y, 1, 1);
			if (arms >= 1) {
				context.fillStyle = star.palette.arm1;
				context.fillRect(star.x + 1, star.y, 1, 1);
				context.fillRect(star.x - 1, star.y, 1, 1);
				context.fillRect(star.x, star.y + 1, 1, 1);
				context.fillRect(star.x, star.y - 1, 1, 1);
			}
			if (arms >= 2) {
				context.fillStyle = star.palette.arm2;
				context.fillRect(star.x + 2, star.y, 1, 1);
				context.fillRect(star.x - 2, star.y, 1, 1);
				context.fillRect(star.x, star.y + 2, 1, 1);
				context.fillRect(star.x, star.y - 2, 1, 1);
			}
		}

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
						next = now + (((h >>> 16) & 0xffff) / 0xffff) * (REST_MIN + REST_SPAN);
						schedule[key] = next;
					}
					const pick = (h >>> 24) % 20;
					const palette = paletteEntries[pick < 11 ? 0 : 1 + (pick % (paletteEntries.length - 1))];
					nextStars.push({ key, x, y, palette, next, arms: -1 });
				}
			}
			stars = nextStars;
			return true;
		}

		function update(force = false) {
			clearTimeout(timer);
			timer = 0;
			const now = performance.now();
			let soonest = Infinity;
			for (const star of stars) {
				let arms: number;
				if (still) {
					arms = star.next % 5 < 1 ? 2 : 0;
				} else {
					const elapsed = now - star.next;
					if (elapsed < 0) {
						arms = 0;
						if (star.next < soonest) soonest = star.next;
					} else {
						const step = Math.floor(elapsed / FRAME);
						if (step >= TWINKLE.length) {
							star.next = now + wait();
							schedule[star.key] = star.next;
							arms = 0;
							if (star.next < soonest) soonest = star.next;
						} else {
							arms = TWINKLE[step];
							const nextTick = star.next + (step + 1) * FRAME;
							if (nextTick < soonest) soonest = nextTick;
						}
					}
				}
				if (force || arms !== star.arms) {
					star.arms = arms;
					drawStar(star, arms);
				}
			}
			if (!still && !document.hidden && soonest < Infinity) {
				timer = window.setTimeout(() => update(false), Math.max(16, Math.ceil(soonest - now)));
			}
		}

		function refresh() {
			if (layout()) update(true);
		}

		function onVisibility() {
			if (document.hidden) {
				clearTimeout(timer);
				timer = 0;
			} else {
				update(false);
			}
		}

		refresh();
		addEventListener('resize', refresh);
		document.addEventListener('visibilitychange', onVisibility);
		return () => {
			clearTimeout(timer);
			removeEventListener('resize', refresh);
			document.removeEventListener('visibilitychange', onVisibility);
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
