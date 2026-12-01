<script module lang="ts">
	let hasOpened = false;
</script>

<script lang="ts">
	import { onMount, untrack, type Snippet } from 'svelte';
	import { createBand, ease, onArt, SPECTRUM, type Band } from '$lib/band';
	import { createWarp, supportsHtmlInCanvas, type CardClip, type Warp } from '$lib/warp';
	import { getLanyard } from '$lib/stores/lanyard.svelte';

	const CELL = 6;
	const DURATION = 1800;
	const EDGE_END = 1.5;
	const PAGE = [5, 5, 8];
	const SWEEP = 0.62;
	const DITHER = 0.38;
	const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

	const SPARK_COLORS = [
		[246, 184, 214],
		[255, 244, 201],
		[201, 186, 246],
		[184, 226, 246]
	];
	const SPAWN_RATE = 0.14;
	const MAX_SPARKS = 90;
	const DRAG = 380;
	const TWINKLE = [0, 1, 1, 2, 2, 2, 1, 0];

	type Spark = {
		x: number;
		y: number;
		vx: number;
		vy: number;
		born: number;
		life: number;
		star: boolean;
		color: number[];
	};

	const CARD_GLIMM = 1150;
	const CARD_GLIMM_TAIL = 1750;
	const CARD_REFRACT = 0.55;
	const ART_IN = 1300;

	function pack(r: number, g: number, b: number, a: number) {
		return ((Math.round(a) << 24) | (b << 16) | (g << 8) | r) >>> 0;
	}

	function drawSparkOn(
		cells: Uint32Array,
		columns: number,
		rows: number,
		spark: Spark,
		age: number,
		drag: number
	) {
		const plot = (x: number, y: number, color: number[], alpha: number) => {
			if (x < 0 || y < 0 || x >= columns || y >= rows || alpha <= 0) return;
			cells[y * columns + x] = pack(color[0], color[1], color[2], alpha);
		};
		const t = age / spark.life;
		const fade = 255 * (t > 0.8 ? (1 - t) / 0.2 : 1);
		const travel = drag * (1 - Math.exp(-age / drag));
		const x = Math.round(spark.x + spark.vx * travel);
		const y = Math.round(spark.y + spark.vy * travel - age * 0.004);
		const arms = spark.star ? TWINKLE[Math.floor(t * TWINKLE.length)] : 0;
		plot(x, y, arms ? [255, 255, 255] : spark.color, fade);
		for (let k = 1; k <= arms; k++) {
			const alpha = k === arms && arms > 1 ? fade * 0.6 : fade;
			plot(x + k, y, spark.color, alpha);
			plot(x - k, y, spark.color, alpha);
			plot(x, y + k, spark.color, alpha);
			plot(x, y - k, spark.color, alpha);
		}
		if (arms === 2) {
			for (const [ox, oy] of [
				[1, 1],
				[1, -1],
				[-1, 1],
				[-1, -1]
			]) {
				plot(x + ox, y + oy, spark.color, fade * 0.4);
			}
		}
	}

	let { children }: { children?: Snippet } = $props();

	const presence = getLanyard();
	let cover = $state<HTMLCanvasElement>();
	let introBand = $state<HTMLCanvasElement>();
	let warpCanvas = $state<HTMLCanvasElement>();
	let opening = $state(!hasOpened);
	let art = $state<HTMLImageElement>();
	let widgets = $state<HTMLDivElement>();

	let warp: Warp | null = null;
	let widgetWarp: Warp | null = null;
	let repaintWidgets: (() => void) | null = null;
	let current: {
		pos: number;
		ring: number;
		origin: [number, number];
		reach: number;
		card: CardClip | null;
	} = { pos: 0, ring: 0, origin: [0, 0], reach: 1, card: null };
	function drawWidgets() {
		widgetWarp?.draw(current.pos, current.ring, 1, current.origin, current.reach, current.card);
	}

	function bend(pos: number, ring: number, origin: [number, number], reach: number) {
		if (!warpCanvas || !art) return;
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		const width = Math.round(warpCanvas.clientWidth * dpr);
		const height = Math.round(warpCanvas.clientHeight * dpr);
		if (warpCanvas.width !== width || warpCanvas.height !== height) {
			warpCanvas.width = width;
			warpCanvas.height = height;
		}
		warp ??= createWarp(warpCanvas, art);
		warp?.draw(pos, ring, parseFloat(getComputedStyle(art).scale) || 1, origin, reach);
		current = { pos, ring, origin, reach, card: null };
		drawWidgets();
	}

	function settle() {
		warp?.clear();
		current = { ...current, ring: 0, card: null };
		drawWidgets();
	}

	onMount(() => {
		const element = widgets;
		if (
			!element ||
			!supportsHtmlInCanvas() ||
			matchMedia('(prefers-reduced-motion: reduce)').matches ||
			!matchMedia('(min-width: 900px)').matches
		)
			return;
		const canvas = document.createElement('canvas') as HTMLCanvasElement & {
			requestPaint?: () => void;
			updateElementGeometry?: (element: Element, options: { canvasTransform: DOMMatrix }) => void;
		};
		canvas.setAttribute('content', 'drawable');
		canvas.style.cssText =
			'position:absolute;inset:0;width:100%;height:100%;display:block;z-index:1;pointer-events:none';
		const layer = createWarp(canvas);
		if (!layer) return;
		element.replaceWith(canvas);
		element.setAttribute('drawable', '');
		element.style.width = '100%';
		element.style.height = '100%';
		canvas.append(element);
		widgetWarp = layer;
		repaintWidgets = () => canvas.requestPaint?.();

		let painted = false;
		const syncSize = () => {
			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			const w = Math.round(canvas.clientWidth * dpr);
			const h = Math.round(canvas.clientHeight * dpr);
			if (!w || !h) return false;
			if (canvas.width !== w || canvas.height !== h) {
				canvas.width = w;
				canvas.height = h;
			}
			return true;
		};
		const onPaint = () => {
			painted = true;
			if (!syncSize()) return;
			layer.upload(element);
			canvas.updateElementGeometry?.(element, { canvasTransform: new DOMMatrix() });
			drawWidgets();
		};
		const observer = new ResizeObserver(() => {
			canvas.requestPaint?.();
		});
		let ticking = 0;
		const running = () =>
			element.getAnimations({ subtree: true }).some((animation) => animation.playState === 'running');
		const tick = () => {
			canvas.requestPaint?.();
			ticking = running() ? requestAnimationFrame(tick) : 0;
		};
		const kick = () => {
			if (!ticking) ticking = requestAnimationFrame(tick);
		};
		let reverted = false;
		const revert = () => {
			if (reverted) return;
			reverted = true;
			clearTimeout(noPaint);
			cancelAnimationFrame(ticking);
			element.removeEventListener('animationstart', kick);
			element.removeEventListener('transitionrun', kick);
			observer.disconnect();
			canvas.removeEventListener('paint', onPaint);
			canvas.removeEventListener('webglcontextlost', revert);
			widgetWarp = null;
			repaintWidgets = null;
			element.removeAttribute('drawable');
			element.style.width = element.style.height = '';
			canvas.replaceWith(element);
			layer.destroy();
		};
		const noPaint = window.setTimeout(() => {
			if (!painted && !document.hidden) revert();
		}, 1000);
		canvas.addEventListener('paint', onPaint);
		canvas.addEventListener('webglcontextlost', revert);
		element.addEventListener('animationstart', kick);
		element.addEventListener('transitionrun', kick);
		observer.observe(canvas);
		syncSize();
		canvas.requestPaint?.();
		kick();
		return revert;
	});

	onMount(() => {
		const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
		let frame = 0;
		let band: Band | null = null;

		function finish() {
			hasOpened = true;
			cancelAnimationFrame(frame);
			band?.destroy();
			band = null;
			opening = false;
		}

		function start() {
			const context = cover?.getContext('2d');
			if (hasOpened || motion.matches || document.hidden || !cover || !context) return finish();

			const columns = Math.max(1, Math.ceil(cover.clientWidth / CELL));
			const rows = Math.max(1, Math.ceil(cover.clientHeight / CELL));
			cover.width = columns;
			cover.height = rows;
			const pixels = context.createImageData(columns, rows);
			const cells = new Uint32Array(pixels.data.buffer);
			const COVER = pack(PAGE[0], PAGE[1], PAGE[2], 255);

			const thresholds = new Float32Array(columns * rows);
			const centerX = (columns - 1) / 2;
			const centerY = (rows - 1) / 2;
			const radius = Math.max(1, Math.hypot(centerX, centerY));
			let lastCell = 0;
			for (let i = 0; i < thresholds.length; i++) {
				const x = i % columns;
				const y = Math.floor(i / columns);
				const distance = Math.hypot(x - centerX, y - centerY) / radius;
				thresholds[i] = SWEEP * distance + DITHER * ((BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16);
				lastCell = Math.max(lastCell, thresholds[i]);
			}
			cells.fill(COVER);
			context.putImageData(pixels, 0, 0);
			cover.style.background = 'transparent';
			if (introBand) {
				introBand.width = columns;
				introBand.height = rows;
				band = createBand(introBand, { radial: true, palette: () => SPECTRUM });
			}
			hasOpened = true;
			art?.animate([{ scale: 0.88 }, { scale: 1 }], {
				duration: ART_IN,
				easing: 'cubic-bezier(0.23, 1, 0.32, 1)'
			});

			const sparks: Spark[] = [];
			const started = performance.now();
			const edgeSpeed = (1.4 * radius * EDGE_END) / DURATION;
			let budget = 0;
			let last = started;

			function spawn(progress: number, now: number) {
				const distance = Math.max(0, (progress - DITHER * 0.25 * Math.random()) / SWEEP) * radius;
				const angle = Math.random() * Math.PI * 2;
				const x = Math.round(centerX + Math.cos(angle) * distance);
				const y = Math.round(centerY + Math.sin(angle) * distance);
				if (x < 0 || y < 0 || x >= columns || y >= rows) return;
				const star = Math.random() < 0.35;
				const speed = edgeSpeed * (0.85 + Math.random() * 0.4);
				sparks.push({
					x,
					y,
					vx: Math.cos(angle) * speed,
					vy: Math.sin(angle) * speed,
					born: now,
					life: star ? 600 + Math.random() * 250 : 260 + Math.random() * 160,
					star,
					color: SPARK_COLORS[Math.floor(Math.random() * SPARK_COLORS.length)]
				});
			}

			function draw(now: number) {
				const elapsed = now - started;
				const edge = ease(Math.min(1, elapsed / DURATION)) * EDGE_END;
				const progress = (edge / EDGE_END) * lastCell;
				for (let i = 0; i < thresholds.length; i++) {
					cells[i] = thresholds[i] <= progress ? 0 : COVER;
				}

				budget += (now - last) * SPAWN_RATE;
				last = now;
				for (; budget >= 1; budget--) {
					if (edge < 1.05 && sparks.length < MAX_SPARKS) spawn(progress, now);
				}

				for (let k = sparks.length - 1; k >= 0; k--) {
					const age = now - sparks[k].born;
					if (age >= sparks[k].life) sparks.splice(k, 1);
					else drawSparkOn(cells, columns, rows, sparks[k], age, DRAG);
				}
				context!.putImageData(pixels, 0, 0);
				const rise = Math.min(1, edge / 0.12);
				band?.draw(edge - 0.05, rise * Math.min(1, (EDGE_END - edge) / 0.4), now / 1000);
				const ring = onArt(edge) * rise;
				if ((elapsed < ART_IN || ring > 0) && warpCanvas) {
					const half: [number, number] = [warpCanvas.clientWidth / 2, warpCanvas.clientHeight / 2];
					bend(edge - 0.05, ring, half, Math.hypot(...half));
				}
				else settle();

				if ((elapsed >= DURATION && sparks.length === 0) || elapsed > 2.5 * DURATION) return finish();
				frame = requestAnimationFrame(draw);
			}
			frame = requestAnimationFrame(draw);
		}

		frame = requestAnimationFrame(start);
		motion.addEventListener('change', finish);
		window.addEventListener('resize', finish);
		document.addEventListener('visibilitychange', finish);

		return () => {
			cancelAnimationFrame(frame);
			motion.removeEventListener('change', finish);
			window.removeEventListener('resize', finish);
			document.removeEventListener('visibilitychange', finish);
		};
	});

	let song = $derived(
		presence.activity?.music
			? (presence.activity.href ?? `${presence.activity.title}:${presence.activity.subtitle}`)
			: ''
	);
	let previousSong = '';

	$effect(() => {
		const next = song;
		const from = untrack(() => previousSong);
		previousSong = next;
		if (
			!widgetWarp ||
			!widgets ||
			!from ||
			!next ||
			from === next ||
			opening ||
			document.hidden ||
			matchMedia('(prefers-reduced-motion: reduce)').matches
		)
			return;

		const card = widgets.querySelector('.presence');
		if (!card) return;
		const hostBox = widgets.getBoundingClientRect();
		const cardBox = card.getBoundingClientRect();
		const clip: CardClip = {
			x: cardBox.x - hostBox.x,
			y: cardBox.y - hostBox.y,
			width: cardBox.width,
			height: cardBox.height,
			radius: parseFloat(getComputedStyle(card).borderTopLeftRadius) || 12
		};

		const started = performance.now();
		let frame = 0;
		const reset = () => {
			current = { ...current, ring: 0, card: null };
			drawWidgets();
			repaintWidgets?.();
		};
		const step = (now: number) => {
			const elapsed = now - started;
			repaintWidgets?.();
			if (elapsed < CARD_GLIMM) {
				const t = elapsed / CARD_GLIMM;
				const travel = ease(t) * 0.55 + t * 0.45;
				const pos = -0.16 + travel * 1.32;
				current = {
					pos,
					ring: CARD_REFRACT * Math.sin(Math.PI * t),
					origin: [0, 0],
					reach: 1,
					card: clip
				};
				drawWidgets();
			} else if (current.ring !== 0 || current.card !== null) {
				current = { ...current, ring: 0, card: null };
				drawWidgets();
			}
			if (elapsed >= CARD_GLIMM_TAIL) return reset();
			frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);
		return () => {
			cancelAnimationFrame(frame);
			reset();
		};
	});

	const TWINKLES = [
		{ left: '14%', top: '22%', size: 14, color: '#f6b8d6', delay: '0s', dur: '3.6s' },
		{ left: '78%', top: '12%', size: 11, color: '#fff4c9', delay: '-1.2s', dur: '4.1s' },
		{ left: '62%', top: '38%', size: 9, color: '#c9baf6', delay: '-2.1s', dur: '3.4s' },
		{ left: '24%', top: '56%', size: 11, color: '#b8e2f6', delay: '-0.6s', dur: '4.4s' },
		{ left: '84%', top: '60%', size: 14, color: '#f6b8d6', delay: '-2.8s', dur: '3.8s' },
		{ left: '46%', top: '8%', size: 9, color: '#fff4c9', delay: '-1.7s', dur: '3.2s' }
	];

	onMount(() => () => {
		warp?.destroy();
	});
</script>

<div class="hero-artwork" aria-hidden="true">
	<img
		bind:this={art}
		src="/images/hero-artwork-dithered.webp"
		alt=""
		width="1200"
		height="821"
		fetchpriority="high"
	/>
	<canvas bind:this={warpCanvas} class="warp" aria-hidden="true"></canvas>
	<div class="music-tint"></div>
	<div class="shade"></div>
	<div class="twinkles">
		{#each TWINKLES as star, i (i)}
			<svg
				viewBox="0 0 7 7"
				shape-rendering="crispEdges"
				style:left={star.left}
				style:top={star.top}
				style:width="{star.size}px"
				style:height="{star.size}px"
				style:--star={star.color}
				style:animation-delay={star.delay}
				style:animation-duration={star.dur}
			>
				<path d="M3 0h1v2h1v1h2v1h-2v1h-1v2h-1v-2h-1v-1h-2v-1h2v-1h1z" />
				<rect x="3" y="3" width="1" height="1" fill="#fff" />
			</svg>
		{/each}
	</div>
</div>

<div bind:this={widgets} class="widgets">
	{@render children?.()}
</div>

{#if opening}
	<canvas bind:this={cover} class="opening-cover" aria-hidden="true"></canvas>
	<canvas bind:this={introBand} class="opening-cover opening-band" aria-hidden="true"></canvas>
{/if}

<style>
	.hero-artwork,
	.opening-cover,
	.warp,
	.music-tint,
	.shade,
	.twinkles {
		position: absolute;
		inset: 0;
	}

	.hero-artwork,
	.opening-cover {
		--spill: clamp(48px, 8vw, 120px);
		right: calc(-1 * var(--spill));
	}
	.hero-artwork,
	.opening-band {
		mask-image:
			linear-gradient(to right, #000 60%, transparent),
			linear-gradient(to bottom, transparent, #000 7%, #000 93%, transparent);
		mask-composite: intersect;
	}

	@media (max-width: 899px) {
		.hero-artwork,
		.opening-cover {
			--spill: 0px;
		}
		.hero-artwork,
		.opening-band {
			mask-image: linear-gradient(to bottom, #000 70%, transparent);
		}
	}

	.widgets {
		position: absolute;
		inset: 0;
		z-index: 1;
		pointer-events: none;
		contain: layout;
	}
	/* Chromium skips nested canvases inside drawable elements unless transformed. */
	.widgets :global(canvas) {
		transform: translate(0);
	}

	.hero-artwork {
		overflow: hidden;
		isolation: isolate;
		pointer-events: none;
		background: #050508;
	}

	img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: 52% 50%;
	}

	.opening-cover {
		z-index: 40;
		width: calc(100% + var(--spill));
		height: 100%;
		background: #050508;
		image-rendering: pixelated;
		pointer-events: none;
	}

	.opening-band {
		z-index: 41;
		background: transparent;
	}

	.warp {
		width: 100%;
		height: 100%;
		pointer-events: none;
	}

	@media (scripting: none), (prefers-reduced-motion: reduce) {
		.opening-cover,
		.warp {
			display: none;
		}
	}

	.music-tint {
		background-color: rgb(var(--accent-r), var(--accent-g), var(--accent-b));
		mix-blend-mode: color;
		opacity: 0.4;
		transition: background-color 1.5s ease;
	}

	.shade {
		background: linear-gradient(
			180deg,
			rgb(5 5 7 / 0.35),
			rgb(5 5 7 / 0.05) 30%,
			rgb(5 5 7 / 0.2) 60%,
			rgb(5 5 7 / 0.85) 100%
		);
	}

	@media (max-width: 899px) {
		.shade {
			background: linear-gradient(
				180deg,
				rgb(5 5 7 / 0.22),
				rgb(5 5 7 / 0.04) 35%,
				rgb(5 5 7 / 0.12) 70%,
				rgb(5 5 7 / 0.48) 100%
			);
		}
	}

	.twinkles svg {
		position: absolute;
		fill: var(--star);
		filter: drop-shadow(0 0 6px var(--star));
		animation: twinkle 3.6s ease-in-out infinite;
	}
	@keyframes twinkle {
		0%,
		100% {
			opacity: 0;
			transform: scale(0.45);
		}
		50% {
			opacity: 0.92;
			transform: scale(1);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.music-tint {
			transition: none;
		}
		.twinkles svg {
			animation: none;
			opacity: 0.6;
		}
	}
</style>
