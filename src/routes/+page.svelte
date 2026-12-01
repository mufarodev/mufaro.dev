<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { Copy01Icon } from '@hugeicons/core-free-icons';
	import HeroArtwork from '$lib/components/hero-artwork.svelte';
	import PixelStars from '$lib/components/pixel-stars.svelte';
	import Reel from '$lib/components/reel.svelte';
	import WeatherIcon from '$lib/components/weather-icon.svelte';
	import { getWeather } from '$lib/weather';
	import Presence from '$lib/components/presence.svelte';
	import LabsStatus from '$lib/components/labs-status.svelte';
	import SwapText from '$lib/components/swap-text.svelte';
	import { getLanyard } from '$lib/stores/lanyard.svelte';
	import { getLabs } from '$lib/stores/labs.svelte';

	const presence = getLanyard();
	const labs = getLabs();
	const mobile = new MediaQuery('max-width: 899px', false);
	let hasWidgets = $derived(Boolean(presence.avatar || labs.ready));

	const projects = [
		{
			year: '2026',
			name: 'Discord Experiment Rollouts',
			type: 'Tool',
			blurb: 'Look up which Discord experiments and rollouts apply to your account.',
			icon: '/images/projects/rollouts.png',
			image: '/images/rollouts.webp',
			href: 'https://rollouts.wumpus.tools'
		},
		{
			year: '’24–now',
			name: 'Wumpus Central',
			type: 'Core team',
			blurb: 'Community covering Discord news, leaks and datamines. I’m on the core team.',
			icon: '/images/projects/wumpus-central.png',
			image: '/images/wumpus-central.webp',
			href: 'https://x.com/WumpusCentral'
		},
		{
			year: '’24–25',
			name: 'Project Nova',
			type: 'Game launcher',
			blurb: 'Desktop launcher and website for a Fortnite server that reached 2M+ players.',
			icon: '/images/projects/nova.svg',
			image: '/images/nova-website.png',
			href: 'https://novafn.dev'
		}
	];

	type Button = { image: string; name: string; href?: string };
	const sticker = (file: string, name: string): Button => ({
		image: `/images/88x31/${file}.gif`,
		name
	});
	const rows: Button[][] = [
		[
			{ href: 'https://melqtx.com/', image: '/images/88x31/melqtx.png', name: 'melqtx.com' },
			{ href: 'https://tiago.zip', image: '/images/88x31/tiago.gif', name: 'tiago.zip' },
			{ href: 'https://anemoia.moe', image: '/images/88x31/jesx.gif', name: 'anemoia.moe' },
			{ href: 'https://luniiya.me', image: '/images/88x31/luniiya.gif', name: 'luniiya.me' },
			{ href: 'https://azee.sh', image: '/images/88x31/azee.gif', name: 'azee.sh' },
			sticker('neovim', 'Made with Neovim'),
			sticker('best_viewed_with_eyes', 'Best viewed with eyes'),
			sticker('antinft', 'Anti-NFT site')
		],
		[
			sticker('miku', 'Hatsune Miku approved'),
			sticker('anybrowser', 'Viewable with any browser'),
			sticker('nocookie', 'Certified cookie free'),
			sticker('github', 'GitHub'),
			sticker('steam', 'Play with Steam'),
			sticker('y2k', 'Y2K')
		]
	];

	const buttonCode =
		'<a href="https://mufaro.dev"><img src="https://mufaro.dev/images/88x31.png" alt="mufaro.dev" width="88" height="31"></a>';
	let copied = $state(false);
	let tipLabel = $derived(copied ? 'Copied!' : 'Copy my button');
	let tipMeasure = $state<HTMLElement>();
	let tipWidth = $state(0);
	$effect(() => {
		void tipLabel;
		if (tipMeasure) tipWidth = tipMeasure.offsetWidth;
	});
	let checkShown = $state(false);
	let resetTimer: ReturnType<typeof setTimeout>;
	async function writeClipboard(text: string) {
		if (window.isSecureContext && navigator.clipboard) return navigator.clipboard.writeText(text);
		const area = document.createElement('textarea');
		area.value = text;
		area.setAttribute('readonly', '');
		area.style.position = 'fixed';
		area.style.opacity = '0';
		document.body.append(area);
		area.select();
		const ok = document.execCommand('copy');
		area.remove();
		if (!ok) throw new Error('Copy failed');
	}

	const TWINKLE = [0, 1, 1, 2, 2, 2, 1, 0];
	const PASTEL_STARS = [
		[255, 244, 201],
		[246, 184, 214],
		[201, 186, 246],
		[184, 226, 246]
	];
	const pack = (r: number, g: number, b: number, a: number) =>
		((Math.round(a) << 24) | (b << 16) | (g << 8) | r) >>> 0;

	let burstCanvas = $state<HTMLCanvasElement>();
	let burstFrame = 0;

	function triggerCopyBurst() {
		const canvas = burstCanvas;
		if (!canvas || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		cancelAnimationFrame(burstFrame);
		const CELL = 3;
		const size = Math.ceil(96 / CELL);
		canvas.width = size;
		canvas.height = size;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		const image = ctx.createImageData(size, size);
		const cells = new Uint32Array(image.data.buffer);
		const center = size / 2;
		const palette = [[85, 197, 138], ...PASTEL_STARS];
		const started = performance.now();
		const sparks = Array.from({ length: 10 }, (_, i) => {
			const angle = (i / 10) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
			const speed = 0.055 + Math.random() * 0.04;
			const star = i % 2 === 0;
			return {
				vx: Math.cos(angle) * speed,
				vy: Math.sin(angle) * speed,
				life: star ? 520 + Math.random() * 180 : 300 + Math.random() * 140,
				star,
				color: palette[i % palette.length]
			};
		});
		const plot = (x: number, y: number, color: number[], alpha: number) => {
			if (x < 0 || y < 0 || x >= size || y >= size || alpha <= 0) return;
			cells[y * size + x] = pack(color[0], color[1], color[2], alpha);
		};
		const step = (now: number) => {
			const age = now - started;
			cells.fill(0);
			let alive = false;
			for (const s of sparks) {
				if (age >= s.life) continue;
				alive = true;
				const t = age / s.life;
				const fade = 255 * (t > 0.72 ? (1 - t) / 0.28 : 1);
				const travel = 220 * (1 - Math.exp(-age / 220));
				const x = Math.round(center + s.vx * travel);
				const y = Math.round(center + s.vy * travel - age * 0.005);
				const arms = s.star ? (TWINKLE[Math.floor(t * TWINKLE.length)] ?? 0) : 0;
				plot(x, y, arms ? [255, 255, 255] : s.color, fade);
				for (let k = 1; k <= arms; k++) {
					const a = k === arms && arms > 1 ? fade * 0.55 : fade;
					plot(x + k, y, s.color, a);
					plot(x - k, y, s.color, a);
					plot(x, y + k, s.color, a);
					plot(x, y - k, s.color, a);
				}
			}
			ctx.putImageData(image, 0, 0);
			if (alive) burstFrame = requestAnimationFrame(step);
			else {
				canvas.width = 0;
				canvas.height = 0;
				burstFrame = 0;
			}
		};
		burstFrame = requestAnimationFrame(step);
	}

	async function copyButton() {
		try {
			await writeClipboard(buttonCode);
		} catch {
			return;
		}
		clearTimeout(resetTimer);
		copied = true;
		checkShown = true;
		triggerCopyBurst();
		resetTimer = setTimeout(() => {
			copied = false;
			resetTimer = setTimeout(() => (checkShown = false), 250);
		}, 1800);
	}

	const clock = new Intl.DateTimeFormat('en-GB', {
		hour: '2-digit',
		minute: '2-digit',
		timeZone: 'Europe/Warsaw'
	});
	let time = $state(clock.format(new Date()));
	let list: HTMLUListElement;

	let { data } = $props();
	let weather = $state(untrack(() => data.weather));

	onMount(() => {
		const tick = () => (time = clock.format(new Date()));
		tick();
		const interval = setInterval(tick, 10_000);
		const refresh = setInterval(
			async () => (weather = (await getWeather(fetch)) ?? weather),
			15 * 60_000
		);
		return () => {
			clearInterval(interval);
			clearInterval(refresh);
			cancelAnimationFrame(burstFrame);
			cancelAnimationFrame(preview.frame);
		};
	});

	const FOLLOW = 90;
	const preview = { x: 0, y: 0, tx: 0, ty: 0, tilt: 0, frame: 0, last: 0 };

	function placePreview() {
		list.style.setProperty('--px', `${preview.x}px`);
		list.style.setProperty('--py', `${preview.y}px`);
		list.style.setProperty('--tilt', `${preview.tilt}deg`);
	}

	function stepPreview(now: number) {
		const dt = Math.min(now - preview.last, 50);
		preview.last = now;
		const k = 1 - Math.exp(-dt / FOLLOW);
		const dx = (preview.tx - preview.x) * k;
		preview.x += dx;
		preview.y += (preview.ty - preview.y) * k;
		const lean = Math.max(-8, Math.min(8, (dx / Math.max(dt, 1)) * 6));
		preview.tilt += (lean - preview.tilt) * k;
		placePreview();
		const settled =
			Math.abs(preview.tx - preview.x) < 0.3 &&
			Math.abs(preview.ty - preview.y) < 0.3 &&
			Math.abs(preview.tilt) < 0.05;
		preview.frame = settled ? 0 : requestAnimationFrame(stepPreview);
	}

	function trackPreview(event: PointerEvent) {
		preview.tx = Math.min(event.clientX + 20, window.innerWidth - 344);
		preview.ty = Math.min(event.clientY + 20, window.innerHeight - 250);
		if (event.type === 'pointerenter' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
			cancelAnimationFrame(preview.frame);
			preview.frame = 0;
			preview.x = preview.tx;
			preview.y = preview.ty;
			preview.tilt = 0;
			return placePreview();
		}
		if (!preview.frame) {
			preview.last = performance.now();
			preview.frame = requestAnimationFrame(stepPreview);
		}
	}
</script>

{#snippet widgets()}
	<Presence />
	<LabsStatus />
{/snippet}

<div
	class="page"
	style:--accent-r={presence.color.r}
	style:--accent-g={presence.color.g}
	style:--accent-b={presence.color.b}
>
	<PixelStars />
	<header class="hero">
		<div class="frame">
			<HeroArtwork>
				{#if !mobile.current}
					<div class="presence-slot">
						{@render widgets()}
					</div>
				{/if}
			</HeroArtwork>
		</div>
	</header>

	<main>
		<div class="greeting">
			<h1 class="rise" style="--d: 80ms; --y: 16px; --blur: 4px">
				Hello, I'm <span>Mufaro</span><svg
					class="greet-star"
					viewBox="0 0 7 7"
					shape-rendering="crispEdges"
					aria-hidden="true"
				>
					<path d="M3 0h1v2h1v1h2v1h-2v1h-1v2h-1v-2h-1v-1h-2v-1h2v-1h1z" />
					<rect x="3" y="3" width="1" height="1" fill="#fff" />
				</svg>
			</h1>
			<div class="now fade" style="--d: 80ms">
				<p><span class="digits"><Reel value={time} /></span> in Poland</p>
				<p class="weather">
					{#if weather}
						<span class="sky">
							{#key weather.icon}<WeatherIcon icon={weather.icon} />{/key}
							{weather.sky}
						</span>
						<span class="digits"><Reel value={String(weather.temp)} />°C</span>
					{/if}
				</p>
			</div>
		</div>

		<section class="intro">
			<p class="rise" style="--d: 160ms; --y: 10px">
				I'm an 18-year-old from Poland, and I like building software that is
				<mark>clean</mark>, <mark>quick</mark>, and <mark>beautiful</mark>.
			</p>
			<p class="rise" style="--d: 230ms; --y: 10px">
				My philosophy is pretty simple: make it work, make it fast, care about the user and don't
				make it annoying.
			</p>
			<p class="rise" style="--d: 290ms; --y: 8px">
				Outside of that I reverse engineer, play games, watch anime, and explore whatever new thing
				catches my eye.
			</p>
			<p class="rise" style="--d: 340ms; --y: 8px">
				Find me on
				<a href="https://github.com/mufarodev" target="_blank" rel="noopener noreferrer">GitHub</a>,
				<a href="https://x.com/mufaro_dev" target="_blank" rel="noopener noreferrer">Twitter</a>,
				<a href="https://discord.com/users/769702535124090904" target="_blank" rel="noopener noreferrer"
					>Discord</a
				>, or at
				<a href="mailto:contact@mufaro.dev">contact@mufaro.dev</a>.
			</p>
		</section>

		{#if mobile.current && hasWidgets}
			<section class="widgets">
				<h2 class="fade" style="--d: 360ms">Right now</h2>
				<div class="widgets-stack">
					{@render widgets()}
				</div>
			</section>
		{/if}

		<section>
			<h2 class="fade" style="--d: 380ms">Projects &amp; teams</h2>
			<ul
				class="projects"
				bind:this={list}
				onpointerenter={trackPreview}
				onpointermove={trackPreview}
			>
				{#each projects as project, i (project.name)}
					<li class="rise" style:--d="{400 + i * (42 - 2 * i)}ms" style:--y="8px">
						<a href={project.href} target="_blank" rel="noopener noreferrer">
							<img class="icon" src={project.icon} alt="" width="40" height="40" />
							<span class="name">{project.name}</span>
							<span class="meta">{project.type} · {project.year}</span>
							<span class="blurb">{project.blurb}</span>
							<span class="preview" aria-hidden="true">
								<span class="card pixel-card">
									<img src={project.image} alt="" loading="lazy" />
									<span class="caption">
										<span class="host">{project.href.replace(/^https?:\/\//, '')}</span>
										<span>↗</span>
									</span>
								</span>
								<svg class="sticker" viewBox="0 0 7 7" shape-rendering="crispEdges">
									<path d="M3 0h1v2h1v1h2v1h-2v1h-1v2h-1v-2h-1v-1h-2v-1h2v-1h1z" />
									<rect x="3" y="3" width="1" height="1" fill="#fff" />
								</svg>
							</span>
						</a>
					</li>
				{/each}
			</ul>
		</section>

		<section class="rise" style="--d: 510ms; --y: 6px">
			<div class="buttons-head">
				<h2>88x31</h2>
				<div class="mine">
					<img src="/images/88x31.png" alt="mufaro.dev" width="88" height="31" />
					<span class="t-tt-wrap" class:is-copied={copied}>
						<canvas bind:this={burstCanvas} class="burst" aria-hidden="true"></canvas>
						<button
							type="button"
							class="t-tt-trigger"
							class:is-copied={copied}
							onclick={copyButton}
							aria-describedby="copy-tip"
						>
							<span class="t-icon-swap" data-state={copied ? 'b' : 'a'} aria-hidden="true">
								<span class="t-icon" data-icon="a"><HugeiconsIcon icon={Copy01Icon} size={16} /></span>
								<span class="t-icon" data-icon="b">
									<span class="t-success-check" data-state={checkShown ? 'in' : 'out'}>
										<svg viewBox="0 0 24 24" width="16" height="16" fill="none">
											<path
												d="M5 12.5 9.5 17 19 7"
												stroke="currentColor"
												stroke-width="2"
												stroke-linecap="round"
												stroke-linejoin="round"
											/>
										</svg>
									</span>
								</span>
							</span>
							<span class="sr-only">Copy the HTML for my 88x31 button</span>
						</button>
						<span
							class="t-tt"
							id="copy-tip"
							role="tooltip"
							style:width={tipWidth ? `${tipWidth}px` : undefined}
						>
							<SwapText text={tipLabel} />
						</span>
						<span class="t-tt tip-measure" bind:this={tipMeasure} aria-hidden="true">{tipLabel}</span>
					</span>
					<span class="sr-only" role="status">{copied ? 'Copied to clipboard' : ''}</span>
				</div>
			</div>
			<div class="marquee">
				{#each rows as row, r (r)}
					<div class="track" class:reverse={r === 1}>
						{#each [0, 1] as copy (copy)}
							<div class="set" aria-hidden={copy === 1}>
								{#each row as button (button.name)}
									{#if button.href}
										<a href={button.href} target="_blank" rel="noopener" tabindex={copy ? -1 : 0}>
											<img src={button.image} alt={button.name} width="88" height="31" />
										</a>
									{:else}
										<img src={button.image} alt={button.name} width="88" height="31" />
									{/if}
								{/each}
							</div>
						{/each}
					</div>
				{/each}
				<div class="edge left" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
				<div class="edge right" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
			</div>
		</section>

		<footer class="fade" style="--d: 560ms">
			( ˶ˆᗜˆ˵ ) thanks for stopping by
			<svg class="foot-star" viewBox="0 0 7 7" shape-rendering="crispEdges" aria-hidden="true">
				<path d="M3 0h1v2h1v1h2v1h-2v1h-1v2h-1v-2h-1v-1h-2v-1h2v-1h1z" />
				<rect x="3" y="3" width="1" height="1" fill="#fff" />
			</svg>
		</footer>
	</main>
</div>

<style>
	.page {
		--accent: rgb(var(--accent-r), var(--accent-g), var(--accent-b));
		--text: #f2eeea;
		--dim: rgb(242 238 234 / 0.62);
		--faint: rgb(242 238 234 / 0.4);
		--line: rgb(242 238 234 / 0.1);
		--pink: #f6b8d6;
		--bg: #050508;
		display: grid;
		grid-template-columns: minmax(360px, 42vw) minmax(0, 1fr);
		min-height: 100svh;
	}

	.hero {
		position: sticky;
		top: 0;
		height: 100svh;
		padding: 8px;
	}
	.frame {
		position: relative;
		height: 100%;
	}
	.presence-slot {
		display: flex;
		flex-direction: column;
		gap: 10px;
		position: absolute;
		left: 24px;
		right: 24px;
		bottom: 24px;
		pointer-events: auto;
	}

	main {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: clamp(36px, 5vh, 48px);
		width: 100%;
		max-width: 720px;
		margin-inline: auto;
		padding: clamp(32px, 7vh, 80px) clamp(24px, 5vw, 72px) 40px;
	}

	.greeting {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px 16px;
	}
	h1 {
		font-family: 'Doto Variable', var(--font-mono);
		font-size: 32px;
		font-weight: 900;
		letter-spacing: -0.01em;
		line-height: 1.1;
		color: var(--dim);
	}
	h1 span {
		color: var(--text);
	}
	.greet-star {
		display: inline-block;
		width: 11px;
		height: 11px;
		margin-left: 5px;
		vertical-align: super;
		fill: color-mix(in srgb, var(--accent) 72%, #fff);
		filter: drop-shadow(0 0 5px rgb(var(--accent-r) var(--accent-g) var(--accent-b) / 0.65));
		transition:
			transform 360ms cubic-bezier(0.34, 1.56, 0.64, 1),
			fill 1.5s ease,
			filter 1.5s ease;
	}
	h1:hover .greet-star {
		transform: scale(1.25) rotate(24deg);
	}
	.now {
		display: grid;
		justify-items: end;
		gap: 2px;
		font-size: 14px;
		color: var(--faint);
	}
	.now p {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 22px;
	}
	.sky {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.sky :global(svg) {
		color: var(--text);
	}
	.digits {
		font-family: 'Doto Variable', var(--font-mono);
		font-size: 18px;
		font-weight: 800;
		letter-spacing: 0.04em;
		color: var(--text);
		font-variant-numeric: tabular-nums;
	}

	.intro {
		display: flex;
		flex-direction: column;
		gap: 16px;
		font-size: 17px;
		line-height: 1.6;
		color: var(--dim);
		text-wrap: pretty;
	}
	.intro mark {
		display: inline-block;
		padding: 1px 7px;
		border-radius: 5px;
		background: rgb(var(--accent-r), var(--accent-g), var(--accent-b), 0.14);
		box-shadow: inset 0 0 0 1px rgb(var(--accent-r), var(--accent-g), var(--accent-b), 0.24);
		color: var(--accent);
		transition:
			color 1.5s ease,
			background-color 220ms ease,
			box-shadow 220ms ease,
			transform 260ms cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	.intro mark:hover {
		background: rgb(var(--accent-r), var(--accent-g), var(--accent-b), 0.22);
		box-shadow:
			inset 0 0 0 1px rgb(var(--accent-r), var(--accent-g), var(--accent-b), 0.45),
			0 0 12px rgb(var(--accent-r), var(--accent-g), var(--accent-b), 0.22);
		transform: translateY(-1px) scale(1.03);
	}
	.intro a {
		color: var(--text);
		text-decoration: underline;
		text-decoration-color: var(--faint);
		text-underline-offset: 4px;
		transition:
			text-decoration-color 150ms ease,
			text-shadow 180ms ease;
	}
	.intro a:hover {
		text-decoration-color: var(--accent);
		text-shadow: 0 0 10px rgb(var(--accent-r), var(--accent-g), var(--accent-b), 0.4);
	}

	.widgets h2 {
		margin-bottom: 16px;
	}
	.widgets-stack {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	h2 {
		font-size: 13px;
		color: var(--faint);
	}
	h2 {
		margin-bottom: 10px;
		padding-bottom: 10px;
		border-bottom: 1px solid var(--line);
		font-weight: 500;
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	.projects {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.projects a {
		display: grid;
		grid-template-columns: 40px 1fr auto;
		grid-template-areas:
			'icon name meta'
			'icon blurb blurb';
		gap: 3px 14px;
		align-items: baseline;
		margin-inline: -12px;
		padding: 10px 12px;
		border-radius: 10px;
		transition:
			background-color 180ms ease,
			box-shadow 180ms ease,
			opacity 150ms ease;
	}
	.icon {
		grid-area: icon;
		align-self: center;
		width: 40px;
		height: 40px;
		transition: transform 320ms cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	.name {
		grid-area: name;
		font-size: 16px;
		font-weight: 500;
	}
	.meta {
		grid-area: meta;
		font-size: 13px;
		color: var(--faint);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		transition: color 180ms ease;
	}
	.blurb {
		grid-area: blurb;
		font-size: 14px;
		line-height: 1.5;
		color: var(--dim);
	}
	.preview {
		position: relative;
		grid-column: 2 / -1;
		display: block;
		width: 100%;
		margin-top: 10px;
		filter: drop-shadow(0 12px 24px rgb(0 0 0 / 0.45));
	}
	.card {
		display: block;
		padding: 5px 5px 0;
	}
	.preview img {
		display: block;
		width: 100%;
		aspect-ratio: 16 / 10;
		object-fit: cover;
		object-position: top;
		background: #0d0d12;
	}
	.caption {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		padding: 5px 3px 6px;
		font-size: 12px;
		font-weight: 600;
		line-height: 1.2;
		color: #3a2238;
	}
	.host {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.sticker {
		position: absolute;
		top: -12px;
		right: -12px;
		width: 28px;
		height: 28px;
		fill: var(--pink);
		filter: drop-shadow(0 0 4px rgb(246 184 214 / 0.6));
	}

	@media (hover: hover) and (pointer: fine) {
		.projects a:hover {
			background: rgb(var(--accent-r) var(--accent-g) var(--accent-b) / 0.08);
			box-shadow: inset 0 0 0 1px rgb(var(--accent-r) var(--accent-g) var(--accent-b) / 0.16);
		}
		.projects a:hover .icon {
			transform: scale(1.09) rotate(-4deg);
		}
		.projects a:hover .meta {
			color: var(--dim);
		}
		.projects:hover a:not(:hover) {
			opacity: 0.5;
		}
		.projects {
			position: relative;
			z-index: 10;
		}
		.preview {
			position: fixed;
			top: 0;
			left: 0;
			z-index: 10;
			width: 320px;
			margin: 0;
			pointer-events: none;
			opacity: 0;
			translate: var(--px, 0) var(--py, 0);
			scale: 0.96;
			rotate: calc(-2deg + var(--tilt, 0deg));
			transform-origin: top left;
			transition:
				opacity 150ms ease,
				scale 150ms ease-out;
		}
		.projects a:hover .preview {
			opacity: 1;
			scale: 1;
		}
		.sticker {
			scale: 0.4;
			rotate: -30deg;
			transition:
				scale 150ms ease-out,
				rotate 150ms ease-out;
		}
		.projects a:hover .sticker {
			scale: 1;
			rotate: 0deg;
			transition:
				scale 320ms cubic-bezier(0.34, 1.56, 0.64, 1) 60ms,
				rotate 320ms cubic-bezier(0.34, 1.56, 0.64, 1) 60ms;
		}
	}

	.buttons-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 12px;
		padding-bottom: 8px;
		border-bottom: 1px solid var(--line);
	}
	.buttons-head h2 {
		margin: 0;
		border: 0;
	}
	.mine {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.mine img {
		display: block;
		image-rendering: pixelated;
	}
	.mine .burst {
		position: absolute;
		left: 50%;
		top: 50%;
		width: 96px;
		height: 96px;
		translate: -50% -50%;
		image-rendering: pixelated;
		pointer-events: none;
		z-index: 2;
	}
	.mine button {
		display: grid;
		place-items: center;
		width: 31px;
		height: 31px;
		border-radius: 8px;
		color: var(--dim);
		background: rgb(242 238 234 / 0.05);
		box-shadow: inset 0 0 0 1px var(--line);
		cursor: pointer;
		transition:
			color 150ms ease,
			background-color 150ms ease,
			box-shadow 150ms ease,
			transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	.mine button:hover {
		color: var(--text);
		background: rgb(242 238 234 / 0.1);
	}
	.mine button:active {
		transform: scale(0.9);
	}
	.mine button.is-copied {
		color: #55c58a;
		background: rgb(85 197 138 / 0.12);
		box-shadow: inset 0 0 0 1px rgb(85 197 138 / 0.35);
	}
	.mine .t-icon-swap {
		display: grid;
		line-height: 0;
	}
	.mine .t-icon {
		display: grid;
		place-items: center;
	}
	.mine .t-success-check {
		--check-y-amount: 6px;
		--check-blur-from: 4px;
	}
	.mine .t-success-check path {
		stroke-dasharray: 21;
		stroke-dashoffset: 21;
	}
	.mine .t-tt-wrap.is-copied .t-tt {
		opacity: 1;
		transform: translate(-50%, 0) scale(1);
		transition-duration: var(--tt-in-dur);
	}
	.mine .t-tt {
		--tt-bg: #f2eeea;
		--tt-fg: #18181b;
		padding: 6px 10px;
		font-size: 12px;
		font-weight: 500;
		text-align: center;
		box-sizing: border-box;
		overflow: hidden;
		transition:
			opacity var(--tt-out-dur) var(--tt-out-ease),
			transform var(--tt-out-dur) var(--tt-out-ease),
			width 250ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.mine .t-tt-wrap:hover .t-tt,
	.mine .t-tt-wrap.is-copied .t-tt {
		transition:
			opacity var(--tt-in-dur) var(--tt-in-ease) var(--tt-delay),
			transform var(--tt-in-dur) var(--tt-in-ease) var(--tt-delay),
			width 250ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.mine .tip-measure {
		visibility: hidden;
		width: auto;
		transition: none;
	}

	.marquee {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding-block: 4px;
		margin-block: -4px;
		overflow: hidden;
	}
	.track {
		display: flex;
		width: max-content;
		animation: marquee 40s linear infinite;
	}
	.track.reverse {
		animation-direction: reverse;
		animation-duration: 46s;
	}
	.marquee:hover .track {
		animation-play-state: paused;
	}
	.set {
		display: flex;
		gap: 8px;
		padding-right: 8px;
	}
	.set img {
		display: block;
		image-rendering: pixelated;
	}
	.set a,
	.set > img {
		transition:
			transform 240ms cubic-bezier(0.34, 1.56, 0.64, 1),
			filter 180ms ease;
	}
	.set a {
		display: block;
		border-radius: 2px;
	}
	@media (hover: hover) and (pointer: fine) {
		.set a:hover,
		.set > img:hover {
			transform: translateY(-2px) scale(1.07);
			filter: drop-shadow(0 4px 10px rgb(var(--accent-r) var(--accent-g) var(--accent-b) / 0.32));
		}
	}
	@keyframes marquee {
		to {
			transform: translateX(-50%);
		}
	}

	.edge {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 72px;
		pointer-events: none;
	}
	.edge.left {
		left: 0;
		--dir: to left;
	}
	.edge.right {
		right: 0;
		--dir: to right;
	}
	.edge i {
		position: absolute;
		inset: 0;
	}
	.edge i:nth-child(1) {
		backdrop-filter: blur(1px);
		mask-image: linear-gradient(var(--dir), transparent, #000 50%);
	}
	.edge i:nth-child(2) {
		backdrop-filter: blur(3px);
		mask-image: linear-gradient(var(--dir), transparent 30%, #000 70%);
	}
	.edge i:nth-child(3) {
		backdrop-filter: blur(6px);
		mask-image: linear-gradient(var(--dir), transparent 55%, #000 85%);
	}
	.edge i:nth-child(4) {
		background: linear-gradient(var(--dir), transparent 40%, var(--bg));
	}

	footer {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		align-self: flex-start;
		font-size: 13px;
		color: var(--faint);
	}
	.foot-star {
		width: 10px;
		height: 10px;
		fill: var(--pink);
		filter: drop-shadow(0 0 4px rgb(246 184 214 / 0.55));
		transition: transform 340ms cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	footer:hover .foot-star {
		transform: scale(1.3) rotate(24deg);
	}

	a:focus-visible,
	button:focus-visible {
		outline: 2px solid var(--text);
		outline-offset: 3px;
	}

	.rise {
		animation: rise 600ms cubic-bezier(0.23, 1, 0.32, 1) var(--d) backwards;
	}
	.fade {
		animation: fade 450ms ease-out var(--d) backwards;
	}
	@keyframes rise {
		from {
			opacity: 0;
			translate: 0 var(--y);
			filter: blur(var(--blur, 2px));
		}
	}

	@media (max-width: 899px) {
		.page {
			display: block;
		}
		.hero {
			position: relative;
			height: clamp(220px, 34svh, 360px);
			min-height: 0;
		}
		main {
			padding-top: 24px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.preview {
			transition: opacity 150ms ease;
		}
		.mine .burst {
			display: none;
		}
		.greet-star,
		.foot-star,
		.intro mark,
		.icon,
		.set a,
		.set > img {
			transition: none;
		}
		.sticker {
			scale: 1 !important;
			rotate: 0deg !important;
		}
		.marquee {
			overflow-x: auto;
		}
		.track {
			animation: none;
		}
		.rise,
		.fade {
			animation: fade 300ms ease-out backwards;
		}
	}
	@keyframes fade {
		from {
			opacity: 0;
		}
	}
</style>
