<script lang="ts">
	import { getContext, untrack } from 'svelte';
	import { page } from '$app/state';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { ArrowUpRight01Icon } from '@hugeicons/core-free-icons';
	import { cubicBezier, ease } from '$lib/band';
	import { getTheme, type Rgb } from '$lib/theme';
	import { HERO_OVERLAY, type HeroOverlay } from '$lib/warp';
	import { getLanyard } from '$lib/stores/lanyard.svelte';
	import { formatDuration, getPlayback, statusLabels } from '$lib/presence';
	import { sharedRim } from '$lib/shared-rim';
	import ActivityArtwork from './activity-artwork.svelte';
	import SwapText from './swap-text.svelte';

	type RGB = { r: number; g: number; b: number };
	type Star = { x: number; y: number; born: number; life: number; color: Rgb };

	const presence = getLanyard();
	let theme = $derived(getTheme(page.url.searchParams.get('theme')));
	const moods = {
		online: '(˶ᵔ ᵕ ᵔ˶)',
		idle: '( ˘ω˘ ) zZ',
		dnd: '(ง •̀_•́)ง',
		offline: '( -_-) zzZ'
	};
	const TICKS = 48;
	const BAYER_THRESH = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
		(v) => (v + 0.5) / 16
	);
	const PIXEL = 2;
	const GLIMM_CELL = 3;
	const GLIMM_DURATION = 1150;
	const GLIMM_SKEW = 0.325;
	const TWINKLE = [0, 1, 1, 2, 2, 2, 1, 0];
	const SMOOTH = 150;
	const PAD_X = 6;
	const PAD_Y = 5;
	const barSpring = cubicBezier(0.34, 1.56, 0.64, 1);
	const overlay = getContext<HeroOverlay | undefined>(HERO_OVERLAY);

	let activity = $derived(presence.activity);
	let playback = $derived(activity?.music ? getPlayback(activity.timestamps, presence.now) : null);
	let title = $derived(activity?.title ?? presence.label);
	let subtitle = $derived(activity ? activity.subtitle : moods[presence.status]);
	let statusLabel = $derived(statusLabels[presence.status].toLowerCase());
	let showStatus = $derived(
		Boolean(activity) && !playback && statusLabel !== title.trim().toLowerCase()
	);
	let song = $derived(activity ? (activity.href ?? `${activity.title}:${activity.subtitle}`) : '');
	let track = $derived(
		activity?.music ? (activity.href ?? `${activity.title}:${activity.subtitle}`) : ''
	);
	let previousTrack = '';
	let bars = $derived(waveform(song));
	let start = $derived(activity?.timestamps?.start);
	let end = $derived(activity?.timestamps?.end);
	let cardEl = $state<HTMLElement>();
	let artworkEl = $state<HTMLElement>();
	let entered = $state(false);
	let ditherCanvas = $state<HTMLCanvasElement>();
	let ditherCtx: CanvasRenderingContext2D | null = null;
	let ditherImage: ImageData | null = null;
	let ditherCells: Uint32Array | null = null;
	let ditherGlow: Float32Array | null = null;
	let ditherBase: Float32Array | null = null;
	let glimmCanvas = $state<HTMLCanvasElement>();
	let ticks = $state<HTMLElement>();
	let ticksCanvas = $state<HTMLCanvasElement>();
	let shown: number | undefined;
	let wiping = false;

	function pack(r: number, g: number, b: number, a: number) {
		return ((Math.round(a) << 24) | (b << 16) | (g << 8) | r) >>> 0;
	}

	function sizeDither() {
		const canvas = ditherCanvas;
		if (!canvas) return 'empty' as const;
		const width = Math.ceil(canvas.clientWidth / PIXEL);
		const height = Math.ceil(canvas.clientHeight / PIXEL);
		if (!width || !height) return 'empty' as const;
		if (!ditherImage || canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
			ditherCtx = canvas.getContext('2d');
			if (!ditherCtx) return 'empty' as const;
			ditherImage = ditherCtx.createImageData(width, height);
			ditherCells = new Uint32Array(ditherImage.data.buffer);
			const total = width * height;
			const glowArr = new Float32Array(total);
			const baseArr = new Float32Array(total);
			for (let y = 0; y < height; y++) {
				const ny = y / height;
				const row = y * width;
				for (let x = 0; x < width; x++) {
					const g = Math.max(0, 1 - Math.hypot((x / width) * 1.15, ny));
					glowArr[row + x] = g;
					baseArr[row + x] = g * g * 0.72;
				}
			}
			ditherGlow = glowArr;
			ditherBase = baseArr;
			return 'resized' as const;
		}
		return 'same' as const;
	}

	function paintDither(wipe?: { pos: number; from: RGB; to: RGB }) {
		if (!ditherCtx || !ditherImage || !ditherCells || !ditherGlow || !ditherBase) return;
		const { width, height } = ditherImage;
		const cells = ditherCells;
		const glowArr = ditherGlow;
		const baseArr = ditherBase;
		cells.fill(0);
		const target = wipe?.to ?? presence.color;
		const from = wipe?.from ?? target;
		const skew = GLIMM_SKEW * (height / width);
		const oldWord = pack(from.r, from.g, from.b, 255);
		const newWord = pack(target.r, target.g, target.b, 255);
		for (let y = 0; y < height; y++) {
			const rowOffset = (y & 3) * 4;
			const row = y * width;
			const skewShift = (y / height - 0.5) * skew;
			for (let x = 0; x < width; x++) {
				const idx = row + x;
				let density = baseArr[idx];
				let word = newWord;
				if (wipe) {
					const axis = x / width + skewShift;
					const d = axis - wipe.pos;
					if (d > -0.35 && d < 0.35) {
						const glow = glowArr[idx];
						density += Math.exp(-d * d * 48) * 0.24 * (glow > 0.25 ? glow : 0.25);
					}
					word = axis <= wipe.pos ? newWord : oldWord;
				}
				if (density <= BAYER_THRESH[rowOffset + (x & 3)]) continue;
				cells[idx] = word;
			}
		}
		ditherCtx.putImageData(ditherImage, 0, 0);
	}

	$effect(() => {
		const canvas = ditherCanvas;
		void presence.color;
		if (!canvas) return;
		if (!wiping && sizeDither() !== 'empty') paintDither();
		const observer = new ResizeObserver(() => {
			if (!wiping && sizeDither() === 'resized') paintDither();
		});
		observer.observe(canvas);
		return () => observer.disconnect();
	});

	$effect(() => {
		const next = track;
		const from = untrack(() => previousTrack);
		previousTrack = next;
		if (
			!glimmCanvas ||
			!from ||
			!next ||
			from === next ||
			document.hidden ||
			matchMedia('(prefers-reduced-motion: reduce)').matches
		)
			return;

		const canvas = glimmCanvas;
		const width = Math.max(1, Math.ceil(canvas.clientWidth / GLIMM_CELL));
		const height = Math.max(1, Math.ceil(canvas.clientHeight / GLIMM_CELL));
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		const image = ctx.createImageData(width, height);
		const cells = new Uint32Array(image.data.buffer);
		const skew = GLIMM_SKEW * (height / width);

		const startColor = untrack(() => ({ ...presence.color }));
		const chaseColor: RGB = { ...startColor };

		const coverAnim = artworkEl?.animate(
			[
				{ transform: 'scale(1) rotate(0deg)' },
				{ transform: 'scale(0.9) rotate(-2.5deg)', offset: 0.3 },
				{ transform: 'scale(1.05) rotate(1.2deg)', offset: 0.68 },
				{ transform: 'scale(1) rotate(0deg)' }
			],
			{ duration: 420, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' }
		);
		const stickerAnim = cardEl?.querySelector('.sticker')?.animate(
			[
				{ transform: 'scale(1) rotate(0deg)' },
				{ transform: 'scale(1.36) rotate(24deg)', offset: 0.36 },
				{ transform: 'scale(0.92) rotate(-6deg)', offset: 0.72 },
				{ transform: 'scale(1) rotate(0deg)' }
			],
			{ delay: 520, duration: 560, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' }
		);

		const activeTheme = untrack(() => theme);
		const flagStops = activeTheme.stops;
		const sparkColors = activeTheme.sparks;
		const stars: Star[] = [];
		const started = performance.now();
		let last = started;
		let budget = 0;
		let frame = 0;
		wiping = true;

		function plot(x: number, y: number, color: Rgb, alpha: number) {
			if (x < 0 || y < 0 || x >= width || y >= height || alpha <= 0) return;
			cells[y * width + x] = pack(color[0], color[1], color[2], alpha);
		}

		function albumRgb(color: RGB) {
			const cr = color.r / 255;
			const cg = color.g / 255;
			const cb = color.b / 255;
			const avg = (cr + cg + cb) / 3;
			return [
				Math.max(0, Math.min(1, avg + (cr - avg) * 1.85 + 0.16)),
				Math.max(0, Math.min(1, avg + (cg - avg) * 1.85 + 0.16)),
				Math.max(0, Math.min(1, avg + (cb - avg) * 1.85 + 0.16))
			] as const;
		}

		function spawnStar(pos: number, now: number, influence: number) {
			const ny = 0.12 + Math.random() * 0.76;
			const axis = pos - 0.04 - Math.random() * 0.12;
			const nx = axis - (ny - 0.5) * skew;
			const x = Math.round(nx * width);
			const y = Math.round(ny * height);
			if (x < 2 || y < 2 || x >= width - 2 || y >= height - 2) return;
			const [ar, ag, ab] = albumRgb(chaseColor);
			const vivid: Rgb = [Math.round(ar * 255), Math.round(ag * 255), Math.round(ab * 255)];
			const soft: Rgb = [
				Math.round((ar * 0.65 + 0.35) * 255),
				Math.round((ag * 0.65 + 0.35) * 255),
				Math.round((ab * 0.65 + 0.35) * 255)
			];
			const useAlbum = Math.random() < influence * 0.88;
			const color = useAlbum
				? Math.random() < 0.6
					? vivid
					: soft
				: sparkColors[Math.floor(Math.random() * sparkColors.length)];
			stars.push({
				x,
				y,
				born: now,
				life: 460 + Math.random() * 240,
				color
			});
		}

		function finish() {
			wiping = false;
			canvas.width = 0;
			canvas.height = 0;
			paintDither();
		}

		const step = (now: number) => {
			const elapsed = now - started;
			const dt = Math.min(now - last, 64);
			last = now;

			const target = presence.color;
			const k = 1 - Math.exp(-dt / 50);
			chaseColor.r += (target.r - chaseColor.r) * k;
			chaseColor.g += (target.g - chaseColor.g) * k;
			chaseColor.b += (target.b - chaseColor.b) * k;

			const t = Math.min(1, elapsed / GLIMM_DURATION);
			const travel = ease(t) * 0.55 + t * 0.45;
			const pos = -0.16 + travel * 1.32;
			const time = now / 1000;

			cells.fill(0);
			if (t < 1) {
				paintDither({ pos, from: startColor, to: chaseColor });
				const env = Math.min(1, t / 0.08) * Math.min(1, (1 - t) / 0.18);
				const u = Math.max(0, Math.min(1, (pos - 0.32) / 0.4));
				const influence = u * u * (3 - 2 * u);
				const mix = influence * 0.9;
				const [ar, ag, ab] = albumRgb(chaseColor);
				const quant = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 5) * 51;

				for (let y = 0; y < height; y++) {
					const ny = y / height;
					const rowOffset = (y & 3) * 4;
					const skewShift = (ny - 0.5) * skew;
					const onYEdge = y === 0 || y === height - 1;
					for (let x = 0; x < width; x++) {
						const nx = x / width;
						const axis = nx + skewShift;
						const d = axis - pos;
						if (d > 0.35 || d < -0.5) continue;
						const crest = Math.exp(-d * d * 75);
						const echo = 0.38 * Math.exp(-((d + 0.16) ** 2) * 100);
						const edge = onYEdge || x === 0 || x === width - 1 ? 0.65 * Math.exp(-d * d * 60) : 0;
						const band = (crest + echo + edge) * env * 0.95;
						const thresh = BAYER_THRESH[rowOffset + (x & 3)];
						if (band <= thresh) continue;

						let r: number;
						let g: number;
						let b: number;
						if (flagStops) {
							const stopPos =
								Math.max(0, Math.min(0.9999, ny + Math.sin(nx * 6 + time * 1.6) * 0.025)) * 5;
							const idx = Math.floor(stopPos);
							const f = stopPos - idx;
							let pick = idx;
							if (f > 0.82 && (f - 0.82) / 0.36 > thresh) pick = Math.min(4, idx + 1);
							else if (f < 0.18 && (0.18 - f) / 0.36 > 1 - thresh) pick = Math.max(0, idx - 1);
							const [sr, sg, sb] = flagStops[pick];
							const albumMix = mix * 0.55;
							r = Math.round(sr * (1 - albumMix) + ar * 255 * albumMix);
							g = Math.round(sg * (1 - albumMix) + ag * 255 * albumMix);
							b = Math.round(sb * (1 - albumMix) + ab * 255 * albumMix);
						} else {
							const phase = axis * 1.35 + ny * 0.45 + time * 0.25;
							const rr = 0.74 + 0.5 * Math.cos(6.28318 * (phase + 0.92));
							const rg = 0.72 + 0.52 * Math.cos(6.28318 * (phase + 0.25));
							const rb = 0.76 + 0.48 * Math.cos(6.28318 * (phase + 0.58));
							const shimmer = 0.18 * Math.cos(6.28318 * (phase * 0.9));
							r = quant(rr * (1 - mix) + (ar + shimmer) * mix);
							g = quant(rg * (1 - mix) + (ag + shimmer) * mix);
							b = quant(rb * (1 - mix) + (ab + shimmer) * mix);
						}
						cells[y * width + x] = pack(r, g, b, edge > 0.15 ? 255 : 230);
					}
				}
				if (pos > 0.05 && pos < 0.96) {
					budget += dt * 0.026;
					for (; budget >= 1; budget--) {
						if (stars.length < 16) spawnStar(pos, now, influence);
					}
				}
			} else if (wiping) {
				wiping = false;
				paintDither();
			}

			for (let i = stars.length - 1; i >= 0; i--) {
				const star = stars[i];
				const age = now - star.born;
				if (age >= star.life) {
					stars.splice(i, 1);
					continue;
				}
				const st = age / star.life;
				const fade = 255 * (st > 0.75 ? (1 - st) / 0.25 : 1);
				const arms = TWINKLE[Math.floor(st * TWINKLE.length)] ?? 0;
				const sx = star.x;
				const sy = Math.round(star.y - age * 0.004);
				plot(sx, sy, arms ? [255, 255, 255] : star.color, fade);
				for (let arm = 1; arm <= arms; arm++) {
					const a = arm === arms && arms > 1 ? fade * 0.55 : fade * 0.9;
					plot(sx + arm, sy, star.color, a);
					plot(sx - arm, sy, star.color, a);
					plot(sx, sy + arm, star.color, a);
					plot(sx, sy - arm, star.color, a);
				}
			}

			ctx.putImageData(image, 0, 0);
			if ((t >= 1 && stars.length === 0) || elapsed > GLIMM_DURATION * 1.65) return finish();
			frame = requestAnimationFrame(step);
		};

		frame = requestAnimationFrame(step);
		return () => {
			cancelAnimationFrame(frame);
			coverAnim?.cancel();
			stickerAnim?.cancel();
			finish();
		};
	});

	let fromBars = new Float32Array(TICKS).fill(0.5);
	let toBars = new Float32Array(TICKS).fill(0.5);
	let curBars = new Float32Array(TICKS).fill(0.5);
	let barsChangedAt = 0;
	let barsInit = false;

	$effect(() => {
		const next = bars;
		const now = performance.now();
		if (!barsInit) {
			barsInit = true;
			for (let i = 0; i < TICKS; i++) {
				fromBars[i] = toBars[i] = curBars[i] = next[i];
			}
			barsChangedAt = 0;
		} else {
			for (let i = 0; i < TICKS; i++) {
				fromBars[i] = curBars[i];
				toBars[i] = next[i];
			}
			barsChangedAt = now;
		}
	});

	$effect(() => {
		if (!presence.avatar || entered) return;
		const id = window.setTimeout(() => (entered = true), 700);
		return () => clearTimeout(id);
	});

	function drawPlayheadStar(
		ctx: CanvasRenderingContext2D,
		cx: number,
		cy: number,
		starFill: string,
		ar: number,
		ag: number,
		ab: number
	) {
		const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, 7.5);
		grad.addColorStop(0, `rgb(${ar} ${ag} ${ab} / 0.55)`);
		grad.addColorStop(1, `rgb(${ar} ${ag} ${ab} / 0)`);
		ctx.fillStyle = grad;
		ctx.fillRect(cx - 7.5, cy - 7.5, 15, 15);

		const size = 9;
		const u = size / 7;
		const x0 = cx - size * 0.5;
		const y0 = cy - size * 0.5;
		ctx.fillStyle = starFill;
		ctx.fillRect(x0 + 3 * u, y0, u, size);
		ctx.fillRect(x0, y0 + 3 * u, size, u);
		ctx.fillRect(x0 + 2 * u, y0 + 2 * u, 3 * u, 3 * u);
		ctx.fillStyle = '#fff';
		ctx.fillRect(x0 + 3 * u, y0 + 3 * u, u, u);
	}

	$effect(() => {
		const el = ticks;
		const inlineCanvas = ticksCanvas;
		if (!el || !inlineCanvas || start === undefined || end === undefined || end <= start) return;
		const [from, to] = [start, end];
		const inlineCtx = inlineCanvas.getContext('2d');
		if (!inlineCtx) return;
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const goal = () => Math.min(1, Math.max(0, (Date.now() - from) / (to - from))) * TICKS;
		let cssW = 0;
		let cssH = 30;
		let dpr = 1;
		let frame = 0;
		let timer = 0;
		let last = performance.now();
		let activeTarget: HTMLCanvasElement | null = null;
		let overlayCtx: CanvasRenderingContext2D | null = null;
		shown = untrack(() => shown) ?? (still ? goal() : 0);

		function ensureSize(targetCanvas: HTMLCanvasElement, w: number, h: number, nextDpr: number) {
			const bw = Math.max(1, Math.round((w + PAD_X * 2) * nextDpr));
			const bh = Math.max(1, Math.round((h + PAD_Y * 2) * nextDpr));
			if (targetCanvas.width !== bw || targetCanvas.height !== bh) {
				targetCanvas.width = bw;
				targetCanvas.height = bh;
			}
		}

		function syncLayout() {
			const w = el!.clientWidth;
			const h = el!.clientHeight || 30;
			const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
			cssW = w;
			cssH = h;
			dpr = nextDpr;
			ensureSize(inlineCanvas!, w, h, nextDpr);
			if (overlay?.active && overlay.canvas) {
				overlay.position(el!, PAD_X, PAD_Y);
				ensureSize(overlay.canvas, w, h, nextDpr);
			}
		}

		function paint(time: number) {
			const dt = Math.min(time - last, 64);
			last = time;
			const target = goal();
			const springing = !still && barsChangedAt > 0 && time - barsChangedAt < 600 + TICKS * 12;

			shown = still ? target : shown! + (target - shown!) * (1 - Math.exp(-dt / SMOOTH));
			const p = shown;
			if (!cssW) return;

			const useOverlay = Boolean(overlay?.active && !overlay.warping && overlay.canvas);
			const targetCanvas = useOverlay ? overlay!.canvas! : inlineCanvas!;

			if (targetCanvas !== activeTarget) {
				if (useOverlay) {
					overlay!.position(el!, PAD_X, PAD_Y);
					ensureSize(targetCanvas, cssW, cssH, dpr);
					overlayCtx ??= targetCanvas.getContext('2d');
				}
				if (activeTarget) {
					const prevCtx = activeTarget === inlineCanvas ? inlineCtx : overlayCtx;
					prevCtx?.setTransform(1, 0, 0, 1, 0, 0);
					prevCtx?.clearRect(0, 0, activeTarget.width, activeTarget.height);
				}
				activeTarget = targetCanvas;
			}

			const ctx = useOverlay ? (overlayCtx ??= targetCanvas.getContext('2d')) : inlineCtx;
			if (!ctx) return;

			const { r: ar, g: ag, b: ab } = untrack(() => presence.color);
			const gr = Math.round(ar * 0.55 + 255 * 0.45);
			const gg = Math.round(ag * 0.55 + 255 * 0.45);
			const gb = Math.round(ab * 0.55 + 255 * 0.45);
			const sr = Math.round(ar * 0.88 + 255 * 0.12);
			const sg = Math.round(ag * 0.88 + 255 * 0.12);
			const sb = Math.round(ab * 0.88 + 255 * 0.12);
			const litStyle = `rgb(${gr} ${gg} ${gb})`;
			const starStyle = `rgb(${sr} ${sg} ${sb})`;
			const dimStyle = 'rgb(245 245 247 / 0.3)';
			const haloOuter = `rgb(${ar} ${ag} ${ab} / 0.14)`;
			const haloInner = `rgb(${ar} ${ag} ${ab} / 0.24)`;
			const tSec = still ? 0 : time / 1000;
			const span = Math.max(1, cssW - 2);
			const midY = PAD_Y + cssH * 0.5;

			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			ctx.clearRect(0, 0, cssW + PAD_X * 2, cssH + PAD_Y * 2);

			for (let i = 0; i < TICKS; i++) {
				let bh = toBars[i];
				if (springing) {
					const u = (time - barsChangedAt - i * 12) / 600;
					if (u <= 0) bh = fromBars[i];
					else if (u < 1) bh = fromBars[i] + (toBars[i] - fromBars[i]) * barSpring(u);
				}
				curBars[i] = bh;

				const on = p <= i ? 0 : p >= i + 1 ? 1 : p - i;
				const dist = Math.abs(i - p + 0.5);
				const near = dist < 5.5 ? 1 - dist / 5.5 : 0;
				const wave = still || near === 0 ? 0 : (0.5 + 0.5 * Math.sin(tSec * 3.4 + i * 0.9)) * 7;
				const h = 2 + on * bh * 16 + near * wave;
				const x = PAD_X + (i / (TICKS - 1)) * span;
				const y = midY - h * 0.5;

				if (on >= 1) {
					ctx.fillStyle = haloOuter;
					ctx.fillRect(x - 2, y - 3, 6, h + 6);
					ctx.fillStyle = haloInner;
					ctx.fillRect(x - 1, y - 1, 4, h + 2);
					ctx.fillStyle = litStyle;
				} else if (on > 0.05) {
					ctx.fillStyle = `rgb(${ar} ${ag} ${ab} / ${(on * 0.14).toFixed(3)})`;
					ctx.fillRect(x - 2, y - 3, 6, h + 6);
					ctx.fillStyle = `rgb(${ar} ${ag} ${ab} / ${(on * 0.24).toFixed(3)})`;
					ctx.fillRect(x - 1, y - 1, 4, h + 2);
					const cr = Math.round(245 + (gr - 245) * on);
					const cg = Math.round(245 + (gg - 245) * on);
					const cb = Math.round(247 + (gb - 247) * on);
					ctx.fillStyle = `rgb(${cr} ${cg} ${cb} / ${(0.3 + 0.7 * on).toFixed(3)})`;
				} else {
					ctx.fillStyle = dimStyle;
				}
				ctx.fillRect(x, y, 2, h);
			}

			const lead = Math.min(TICKS - 1, Math.max(0, p - 0.5));
			const leadX = PAD_X + (lead / (TICKS - 1)) * span + 1;
			drawPlayheadStar(ctx, leadX, PAD_Y + 2.5, starStyle, ar, ag, ab);
			drawPlayheadStar(ctx, leadX, PAD_Y + cssH - 2.5, starStyle, ar, ag, ab);
		}

		function stop() {
			cancelAnimationFrame(frame);
			clearInterval(timer);
			frame = 0;
			timer = 0;
		}

		function tick(time: number) {
			frame = 0;
			if (document.hidden) return;
			paint(time);
			frame = requestAnimationFrame(tick);
		}

		function startLoop() {
			if (document.hidden) return;
			if (still) {
				paint(performance.now());
				if (!timer) timer = window.setInterval(() => !document.hidden && paint(performance.now()), 1000);
			} else if (!frame) {
				last = performance.now();
				frame = requestAnimationFrame(tick);
			}
		}

		const onVisibility = () => {
			stop();
			if (!document.hidden) {
				last = performance.now();
				syncLayout();
				paint(last);
				startLoop();
			}
		};

		const onLayout = () => {
			syncLayout();
			paint(performance.now());
		};

		const observer = new ResizeObserver(onLayout);
		observer.observe(el);
		const slot = el.closest('.presence-slot');
		if (slot) observer.observe(slot);
		window.addEventListener('resize', onLayout, { passive: true });
		untrack(() => {
			syncLayout();
			paint(performance.now());
			startLoop();
		});
		document.addEventListener('visibilitychange', onVisibility);

		return () => {
			observer.disconnect();
			window.removeEventListener('resize', onLayout);
			document.removeEventListener('visibilitychange', onVisibility);
			stop();
			if (overlay?.canvas) {
				const octx = overlayCtx ?? overlay.canvas.getContext('2d');
				octx?.setTransform(1, 0, 0, 1, 0, 0);
				octx?.clearRect(0, 0, overlay.canvas.width, overlay.canvas.height);
			}
		};
	});

	function waveform(seed: string) {
		let hash = 2166136261;
		for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
		const noise = Array.from({ length: TICKS }, () => {
			hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
			hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
			return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
		});
		return noise.map((value, i) => 0.3 + 0.7 * (value + (noise[i - 1] ?? value)) * 0.5);
	}
</script>

{#snippet star(className: string)}
	<svg class={className} viewBox="0 0 7 7" shape-rendering="crispEdges" aria-hidden="true">
		<path d="M3 0h1v2h1v1h2v1h-2v1h-1v2h-1v-2h-1v-1h-2v-1h2v-1h1z" />
		<rect x="3" y="3" width="1" height="1" fill="#fff" />
	</svg>
{/snippet}

{#if presence.avatar}
	<svelte:element
		this={activity?.href ? 'a' : 'div'}
		bind:this={cardEl}
		class="presence"
		class:entered
		class:is-avatar={!activity}
		class:has-playback={Boolean(playback)}
		href={activity?.href ?? undefined}
		target={activity?.href ? '_blank' : undefined}
		rel={activity?.href ? 'noopener noreferrer' : undefined}
		aria-label={activity?.href
			? `Listen to ${activity.title} by ${activity.subtitle} on Spotify (opens in a new tab)`
			: undefined}
		role={activity?.href ? undefined : 'status'}
		style:--presence-accent={`rgb(${presence.color.r} ${presence.color.g} ${presence.color.b})`}
	>
		<span class="card-rim" use:sharedRim>
			<span class="card">
				<canvas bind:this={ditherCanvas} class="dither" aria-hidden="true"></canvas>
				<span class="screen">
					<span class="cover">
						<span class="cover-rim" use:sharedRim>
							<span bind:this={artworkEl} class="artwork">
								<ActivityArtwork
									image={activity ? activity.image : presence.avatar}
									music={activity?.music ?? false}
								/>
							</span>
						</span>
						<span class="status-dot" data-status={presence.status}></span>
					</span>

					<span class="copy">
						<span class="title" title={title}><SwapText class="clip" text={title} /></span>
						{#if subtitle}
							<span class="subtitle" title={subtitle}><SwapText class="clip" text={subtitle} /></span>
						{/if}
					</span>

					{#if playback && activity}
						<span
							class="meter"
							role="progressbar"
							aria-label="Track progress"
							aria-valuemin={0}
							aria-valuemax={Math.floor(playback.duration / 1000)}
							aria-valuenow={Math.floor(playback.elapsed / 1000)}
							aria-valuetext={`${formatDuration(playback.elapsed)} of ${formatDuration(playback.duration)}`}
						>
							<span class="cap"></span>
							<span class="ticks" bind:this={ticks}>
								<canvas bind:this={ticksCanvas} class="ticks-canvas" aria-hidden="true"></canvas>
							</span>
							<span class="cap"></span>
						</span>
					{/if}
				</span>

				<span class="caption" aria-hidden="true">
					<span class="service">{activity?.service ?? 'discord'}</span>
					{#if playback || showStatus || activity?.href}
						<span class="caption-meta">
							{#if playback}
								<span class="time"
									>{formatDuration(playback.elapsed)}<i>/</i>{formatDuration(playback.duration)}</span
								>
							{:else if showStatus}
								{statusLabel}
							{/if}
							{#if activity?.href}<HugeiconsIcon icon={ArrowUpRight01Icon} size={13} strokeWidth={2.2} />{/if}
						</span>
					{:else}
						<span class="caption-dot" data-status={presence.status}></span>
					{/if}
				</span>
				<canvas bind:this={glimmCanvas} class="glimm-canvas" aria-hidden="true"></canvas>
			</span>
		</span>
		{@render star('sticker')}
	</svelte:element>
{/if}

<style>
	.presence {
		position: relative;
		display: block;
		color: #f5f5f7;
		text-decoration: none;
		isolation: isolate;
	}
	.presence::before {
		content: '';
		position: absolute;
		inset: 6px 4px 4px;
		z-index: -1;
		border-radius: 6px;
		box-shadow: 0 14px 28px rgb(0 0 0 / 0.55);
	}
	.card-rim {
		display: block;
		padding: 2px;
		clip-path: var(--pixel-dock-top);
		background-image: var(--dock-rim-light);
		background-size: var(--dock-w, 100%) var(--dock-h, 100%);
		background-position: var(--dock-ox, 0px) var(--dock-oy, 0px);
		background-repeat: no-repeat;
	}
	.card {
		position: relative;
		isolation: isolate;
		overflow: hidden;
		display: block;
		clip-path: var(--pixel-dock-top);
		background: #09090e;
	}
	.dither {
		position: absolute;
		inset: 0;
		z-index: -1;
		width: 100%;
		height: 100%;
		opacity: 0.36;
		image-rendering: pixelated;
		pointer-events: none;
	}
	.glimm-canvas {
		position: absolute;
		inset: 0;
		z-index: 2;
		width: 100%;
		height: 100%;
		image-rendering: pixelated;
		pointer-events: none;
	}
	.screen {
		position: relative;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: 10px 12px;
		padding: 12px 14px 6px;
	}
	.has-playback .screen {
		padding: 12px 14px 4px;
	}

	.presence:not(.entered) .cover,
	.presence:not(.entered) .copy > :global(*) {
		animation: presence-in 450ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
	}
	.presence:not(.entered) .cover {
		animation-name: presence-pop;
		animation-delay: 60ms;
	}
	.presence:not(.entered) .copy > :global(:nth-child(1)) {
		animation-delay: 110ms;
	}
	.presence:not(.entered) .copy > :global(:nth-child(2)) {
		animation-delay: 160ms;
	}
	@keyframes presence-in {
		from {
			opacity: 0;
			filter: blur(4px);
			transform: translateY(6px);
		}
	}
	@keyframes presence-pop {
		from {
			opacity: 0;
			transform: scale(0.85);
		}
	}

	.cover {
		position: relative;
		flex: none;
	}
	.cover-rim {
		position: relative;
		isolation: isolate;
		display: block;
		padding: 2px;
		clip-path: var(--pixel-4);
		background-image: var(--dock-rim-light);
		background-size: var(--dock-w, 100%) var(--dock-h, 100%);
		background-position: var(--dock-ox, 0px) var(--dock-oy, 0px);
		background-repeat: no-repeat;
	}
	.cover-rim::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: 0;
		pointer-events: none;
		background: linear-gradient(rgb(8 8 14 / 0.14), rgb(8 8 14 / 0.28));
	}
	.is-avatar .cover-rim {
		padding: 0;
		clip-path: none;
		background: transparent;
	}
	.is-avatar .cover-rim::before {
		display: none;
	}
	.artwork {
		position: relative;
		z-index: 1;
		display: grid;
		width: 48px;
		height: 48px;
		overflow: hidden;
		clip-path: var(--pixel-2);
		background: #0d0d14;
		color: rgb(245 245 247 / 0.6);
	}
	.is-avatar .artwork {
		width: 44px;
		height: 44px;
		clip-path: none;
		border-radius: 50%;
	}
	.status-dot {
		position: absolute;
		right: -2px;
		bottom: -2px;
		width: 12px;
		height: 12px;
		border: 2px solid #09090e;
		background: #92949b;
		transition: background-color 250ms ease;
	}
	.is-avatar .status-dot {
		right: -1px;
		bottom: -1px;
		width: 14px;
		height: 14px;
		border: 3px solid #09090e;
		border-radius: 50%;
	}
	.status-dot[data-status='online'],
	.caption-dot[data-status='online'] {
		background: #55c58a;
	}
	.status-dot[data-status='idle'],
	.caption-dot[data-status='idle'] {
		background: #e9b85c;
	}
	.status-dot[data-status='dnd'],
	.caption-dot[data-status='dnd'] {
		background: #f07178;
	}

	.copy {
		display: flex;
		flex-direction: column;
		min-width: 0;
		gap: 2px;
	}
	.title {
		display: flex;
		min-width: 0;
		font-size: 15.5px;
		font-weight: 600;
		letter-spacing: -0.015em;
		line-height: 1.25;
	}
	.subtitle {
		display: flex;
		min-width: 0;
		font-size: 12.5px;
		color: rgb(245 245 247 / 0.62);
	}
	.copy :global(.clip) {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.meter {
		grid-column: 1 / -1;
		display: flex;
		align-items: center;
		gap: 8px;
		height: 30px;
	}
	.cap {
		flex: none;
		width: 9px;
		height: 9px;
		border: 1px solid rgb(245 245 247 / 0.45);
		border-radius: 50%;
		background: radial-gradient(circle, rgb(245 245 247 / 0.7) 1.5px, transparent 2px);
	}
	.ticks {
		position: relative;
		flex: 1;
		height: 100%;
	}
	.ticks-canvas {
		position: absolute;
		inset: -5px -6px;
		display: block;
		width: calc(100% + 12px);
		height: calc(100% + 10px);
		pointer-events: none;
	}

	.caption {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		align-items: center;
		padding: 6px 14px 9px;
		font-size: 12px;
		font-weight: 600;
		line-height: 1.2;
		color: rgb(242 238 234 / 0.64);
	}
	.caption-meta {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		color: rgb(242 238 234 / 0.72);
	}
	.caption-dot {
		width: 6px;
		height: 6px;
		background: #92949b;
	}
	.service {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		text-transform: lowercase;
	}
	.time {
		font-family: 'Doto Variable', monospace;
		font-size: 13.5px;
		font-weight: 800;
		letter-spacing: 0.04em;
		color: #f2eeea;
		font-variant-numeric: tabular-nums;
	}
	.time i {
		margin-inline: 3px;
		font-style: normal;
		opacity: 0.45;
	}

	.presence :global(.sticker) {
		position: absolute;
		top: -12px;
		right: -12px;
		z-index: 3;
		width: 28px;
		height: 28px;
		fill: color-mix(in srgb, var(--presence-accent) 70%, #fff);
		background: radial-gradient(
			circle,
			color-mix(in srgb, var(--presence-accent) 36%, transparent),
			transparent 68%
		);
		border-radius: 50%;
		transition:
			fill 400ms ease,
			transform 320ms cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	@media (hover: hover) and (pointer: fine) {
		a.presence:hover :global(.sticker) {
			transform: scale(1.16) rotate(14deg);
		}
	}

	a.presence:focus-visible {
		outline: 2px solid #f5f5f7;
		outline-offset: 6px;
	}
	@media (prefers-reduced-motion: reduce) {
		.glimm-canvas {
			display: none;
		}
		.cover,
		.copy > :global(*),
		.status-dot::after {
			animation: none;
		}
		.card-rim,
		.cover-rim,
		.status-dot,
		.presence :global(.sticker) {
			transition: none;
		}
	}
</style>
