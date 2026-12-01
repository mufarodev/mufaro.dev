<script lang="ts">
	import { untrack } from 'svelte';
	import { ease } from '$lib/band';
	import { getLanyard } from '$lib/stores/lanyard.svelte';
	import { formatDuration, getPlayback, statusLabels } from '$lib/presence';
	import ActivityArtwork from './activity-artwork.svelte';
	import SwapText from './swap-text.svelte';

	type RGB = { r: number; g: number; b: number };
	type Star = { x: number; y: number; born: number; life: number; color: number[] };

	const presence = getLanyard();
	const moods = {
		online: '(˶ᵔ ᵕ ᵔ˶)',
		idle: '( ˘ω˘ ) zZ',
		dnd: '(ง •̀_•́)ง',
		offline: '( -_-) zzZ'
	};
	const TICKS = 48;
	const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
	const PIXEL = 2;
	const GLIMM_CELL = 3;
	const GLIMM_DURATION = 1150;
	const GLIMM_SKEW = 0.325;
	const STAR_COLORS = [
		[255, 244, 201],
		[246, 184, 214],
		[201, 186, 246],
		[184, 226, 246]
	];
	const TWINKLE = [0, 1, 1, 2, 2, 2, 1, 0];
	const SMOOTH = 150;

	let activity = $derived(presence.activity);
	let playback = $derived(activity?.music ? getPlayback(activity.timestamps, presence.now) : null);
	let title = $derived(activity?.title ?? presence.label);
	let subtitle = $derived(activity ? activity.subtitle : moods[presence.status]);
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
	let ditherCanvas = $state<HTMLCanvasElement>();
	let ditherCtx: CanvasRenderingContext2D | null = null;
	let ditherImage: ImageData | null = null;
	let ditherCells: Uint32Array | null = null;
	let glimmCanvas = $state<HTMLCanvasElement>();
	let ticks = $state<HTMLElement>();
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
			return 'resized' as const;
		}
		return 'same' as const;
	}

	function paintDither(wipe?: { pos: number; from: RGB; to: RGB }) {
		if (!ditherCtx || !ditherImage || !ditherCells) return;
		const { width, height } = ditherImage;
		const cells = ditherCells;
		cells.fill(0);
		const target = wipe?.to ?? presence.color;
		const from = wipe?.from ?? target;
		const skew = GLIMM_SKEW * (height / width);
		const oldWord = pack(from.r, from.g, from.b, 255);
		const newWord = pack(target.r, target.g, target.b, 255);
		for (let y = 0; y < height; y++) {
			const ny = y / height;
			const rowOffset = (y % 4) * 4;
			const skewShift = (ny - 0.5) * skew;
			for (let x = 0; x < width; x++) {
				const nx = x / width;
				const glow = Math.max(0, 1 - Math.hypot(nx * 1.15, ny));
				let density = glow * glow * 0.75;
				let word = newWord;
				if (wipe) {
					const axis = nx + skewShift;
					const d = axis - wipe.pos;
					if (d > -0.35 && d < 0.35) {
						density += Math.exp(-d * d * 48) * 0.24 * Math.max(0.25, glow);
					}
					word = axis <= wipe.pos ? newWord : oldWord;
				}
				if (density <= (BAYER[rowOffset + (x % 4)] + 0.5) / 16) continue;
				cells[y * width + x] = word;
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

		const stars: Star[] = [];
		const started = performance.now();
		let last = started;
		let budget = 0;
		let frame = 0;
		wiping = true;

		function plot(x: number, y: number, color: number[], alpha: number) {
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
			const vivid = [Math.round(ar * 255), Math.round(ag * 255), Math.round(ab * 255)];
			const soft = [
				Math.round((ar * 0.65 + 0.35) * 255),
				Math.round((ag * 0.65 + 0.35) * 255),
				Math.round((ab * 0.65 + 0.35) * 255)
			];
			const useAlbum = Math.random() < influence * 0.88;
			const color = useAlbum
				? Math.random() < 0.6
					? vivid
					: soft
				: STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)];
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
					const rowOffset = (y % 4) * 4;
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
						if (band <= (BAYER[rowOffset + (x % 4)] + 0.5) / 16) continue;

						const phase = axis * 1.35 + ny * 0.45 + time * 0.25;
						const rr = 0.74 + 0.5 * Math.cos(6.28318 * (phase + 0.92));
						const rg = 0.72 + 0.52 * Math.cos(6.28318 * (phase + 0.25));
						const rb = 0.76 + 0.48 * Math.cos(6.28318 * (phase + 0.58));
						const shimmer = 0.18 * Math.cos(6.28318 * (phase * 0.9));
						const r = quant(rr * (1 - mix) + (ar + shimmer) * mix);
						const g = quant(rg * (1 - mix) + (ag + shimmer) * mix);
						const b = quant(rb * (1 - mix) + (ab + shimmer) * mix);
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

	$effect(() => {
		const el = ticks;
		if (!el || start === undefined || end === undefined || end <= start) return;
		const [from, to, bar] = [start, end, el];
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const goal = () => Math.min(1, Math.max(0, (Date.now() - from) / (to - from))) * TICKS;
		let frame = 0;
		let timer = 0;
		let last = performance.now();
		shown = untrack(() => shown) ?? (still ? goal() : 0);

		function paint(time: number) {
			const dt = Math.min(time - last, 64);
			last = time;
			shown = still ? goal() : shown! + (goal() - shown!) * (1 - Math.exp(-dt / SMOOTH));
			const lead = Math.min(TICKS - 1, Math.max(0, shown - 0.5));
			bar.style.setProperty('--p', shown.toFixed(3));
			bar.style.setProperty('--x', `${(lead / (TICKS - 1)) * 100}%`);
			bar.style.setProperty('--t', still ? '0' : (time / 1000).toFixed(2));
		}
		const tick = (time: number) => {
			paint(time);
			frame = requestAnimationFrame(tick);
		};
		if (still) {
			paint(performance.now());
			timer = window.setInterval(() => paint(performance.now()), 1000);
		} else {
			frame = requestAnimationFrame(tick);
		}
		return () => {
			cancelAnimationFrame(frame);
			clearInterval(timer);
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
		class:is-avatar={!activity}
		href={activity?.href ?? undefined}
		target={activity?.href ? '_blank' : undefined}
		rel={activity?.href ? 'noopener noreferrer' : undefined}
		aria-label={activity?.href
			? `Listen to ${activity.title} by ${activity.subtitle} on Spotify (opens in a new tab)`
			: undefined}
		role={activity?.href ? undefined : 'status'}
		style:--presence-accent={`rgb(${presence.color.r} ${presence.color.g} ${presence.color.b})`}
	>
		<canvas bind:this={ditherCanvas} class="dither" aria-hidden="true"></canvas>
		<span class="screen">
			<span class="cover">
				<span bind:this={artworkEl} class="artwork">
					<ActivityArtwork
						image={activity ? activity.image : presence.avatar}
						music={activity?.music ?? false}
					/>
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
						{#each bars as height, i (i)}
							<span class="tick" style:--h={height} style:--i={i}></span>
						{/each}
						<span class="playhead">
							{@render star('mark')}
							{@render star('mark')}
						</span>
					</span>
					<span class="cap"></span>
				</span>
			{/if}
		</span>

		<span class="caption" aria-hidden="true">
			<span class="service">{activity?.service ?? 'discord'}</span>
			<span>
				{#if playback}
					<span class="time"
						>{formatDuration(playback.elapsed)}<i>/</i>{formatDuration(playback.duration)}</span
					>
				{:else}
					{statusLabels[presence.status].toLowerCase()}
				{/if}
				{#if activity?.href}↗{/if}
			</span>
		</span>
		<canvas bind:this={glimmCanvas} class="glimm-canvas" aria-hidden="true"></canvas>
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
		border-radius: 12px;
		background: #0b0b10;
		box-shadow:
			inset 0 0 0 1px rgb(242 238 234 / 0.08),
			0 12px 32px rgb(0 0 0 / 0.45);
	}
	.dither {
		position: absolute;
		inset: 0;
		z-index: -1;
		width: 100%;
		height: 100%;
		border-radius: inherit;
		opacity: 0.34;
		image-rendering: pixelated;
		pointer-events: none;
	}
	.glimm-canvas {
		position: absolute;
		inset: 0;
		z-index: 2;
		width: 100%;
		height: 100%;
		border-radius: inherit;
		image-rendering: pixelated;
		pointer-events: none;
	}
	.screen {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: 10px 14px;
		padding: 14px 14px 4px;
	}

	.cover,
	.copy > :global(*) {
		animation: presence-in 450ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
	}
	.cover {
		animation-name: presence-pop;
		animation-delay: 60ms;
	}
	.copy > :global(:nth-child(1)) {
		animation-delay: 110ms;
	}
	.copy > :global(:nth-child(2)) {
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
	.artwork {
		display: grid;
		width: 56px;
		height: 56px;
		overflow: hidden;
		border-radius: 4px;
		background: rgb(255 255 255 / 0.06);
		color: rgb(245 245 247 / 0.6);
		transition: border-radius 300ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.is-avatar .artwork {
		border-radius: 50%;
	}
	.status-dot {
		position: absolute;
		right: -4px;
		bottom: -4px;
		width: 18px;
		height: 18px;
		border: 4px solid #0d0d12;
		border-radius: 50%;
		background: #92949b;
		transition: background-color 250ms ease;
	}
	.is-avatar .status-dot {
		right: -1px;
		bottom: -1px;
	}
	.status-dot[data-status='online'] {
		background: #55c58a;
	}
	.status-dot[data-status='idle'] {
		background: #e9b85c;
	}
	.status-dot[data-status='dnd'] {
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
		font-size: 18px;
		font-weight: 600;
		letter-spacing: -0.02em;
		line-height: 1.25;
	}
	.subtitle {
		display: flex;
		min-width: 0;
		font-size: 13px;
		color: rgb(245 245 247 / 0.62);
	}
	.copy :global(.clip) {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.meter {
		--glow: color-mix(in srgb, var(--presence-accent) 55%, #fff);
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
		--p: 0;
		--x: 0%;
		--t: 0;
		position: relative;
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 100%;
	}
	@property --h {
		syntax: '<number>';
		inherits: false;
		initial-value: 0.5;
	}
	.tick {
		--on: clamp(0, var(--p) - var(--i), 1);
		--near: max(0, 1 - abs(var(--i) - var(--p) + 0.5) / 5);
		width: 2px;
		height: calc(
			2px + var(--on) * var(--h) * 16px + var(--near) * (0.5 + 0.5 * sin(var(--t) * 3 + var(--i) * 0.9)) *
				6px
		);
		background: color-mix(in srgb, var(--glow) calc(var(--on) * 100%), rgb(245 245 247 / 0.3));
		box-shadow: 0 0 calc(var(--on) * 6px)
			color-mix(in srgb, var(--presence-accent) calc(var(--on) * 100%), transparent);
		transition: --h 600ms cubic-bezier(0.34, 1.56, 0.64, 1) calc(var(--i) * 12ms);
	}
	.playhead {
		position: absolute;
		top: 0;
		bottom: 0;
		left: var(--x);
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		translate: -50% 0;
	}
	.playhead :global(.mark) {
		width: 9px;
		height: 9px;
		margin-block: -2px;
		fill: color-mix(in srgb, var(--presence-accent) 88%, #fff);
		filter: drop-shadow(0 0 4px var(--presence-accent));
	}

	.caption {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		align-items: baseline;
		padding: 4px 14px 12px;
		font-size: 12px;
		font-weight: 600;
		line-height: 1.2;
		color: rgb(245 245 247 / 0.5);
	}
	.service {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		text-transform: lowercase;
	}
	.time {
		font-family: 'Doto Variable', monospace;
		font-size: 14px;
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
		filter: drop-shadow(0 0 4px var(--presence-accent));
		transition:
			fill 400ms ease,
			filter 400ms ease;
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
		.tick,
		.status-dot,
		.artwork {
			transition: none;
		}
	}
</style>
