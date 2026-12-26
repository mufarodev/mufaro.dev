<script lang="ts">
	import { untrack } from 'svelte';
	import { LAB_IDS, LAB_LABELS, type Lab } from '$lib/labs';
	import { getLabs } from '$lib/stores/labs.svelte';
	import { getLanyard } from '$lib/stores/lanyard.svelte';
	import { sharedRim } from '$lib/shared-rim';
	import DitherChart from './dither-chart.svelte';
	import Reel from './reel.svelte';

	const BAYER_THRESH = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
		(v) => (v + 0.5) / 16
	);
	const PIXEL = 2;
	const GPU_COLOR = { r: 246, g: 184, b: 214 };

	const labs = getLabs();
	const presence = getLanyard();
	const cpuColor = $derived({
		r: Math.round(presence.color.r * 0.22 + 245 * 0.78),
		g: Math.round(presence.color.g * 0.22 + 245 * 0.78),
		b: Math.round(presence.color.b * 0.22 + 247 * 0.78)
	});
	const ramColor = $derived({
		r: Math.min(255, Math.round(presence.color.r * 1.05 + 18)),
		g: Math.min(255, Math.round(presence.color.g * 1.05 + 18)),
		b: Math.min(255, Math.round(presence.color.b * 1.05 + 18))
	});
	const digits = (value: number) => String(Math.round(value)).padStart(2, '0');

	function scopeCeiling(lab: Lab | undefined, online: boolean) {
		if (!online || !lab) return 100;
		const peak = Math.max(0, ...lab.hist.cpu, ...lab.hist.mem, ...lab.hist.gpu);
		if (peak <= 45) return 50;
		if (peak <= 70) return 75;
		return 100;
	}

	let ditherCanvas = $state<HTMLCanvasElement>();
	let ditherCtx: CanvasRenderingContext2D | null = null;
	let ditherImage: ImageData | null = null;
	let ditherCells: Uint32Array | null = null;
	let ditherLit: Uint32Array | null = null;
	let shownColor = { r: 136, g: 153, b: 170 };
	let colorInit = false;
	let entered = $state(false);

	$effect(() => {
		if (!labs.ready || entered) return;
		const id = window.setTimeout(() => (entered = true), 750);
		return () => clearTimeout(id);
	});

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
			const indices: number[] = [];
			for (let y = 0; y < height; y++) {
				const dy = 1 - y / height;
				const rowOffset = (y & 3) * 4;
				const row = y * width;
				for (let x = 0; x < width; x++) {
					const dx = (1 - x / width) * 1.25;
					const glow = Math.max(0, 1 - Math.hypot(dx, dy));
					if (glow * glow * 0.68 > BAYER_THRESH[rowOffset + (x & 3)]) {
						indices.push(row + x);
					}
				}
			}
			ditherLit = new Uint32Array(indices);
			return 'resized' as const;
		}
		return 'same' as const;
	}

	function paintDither(r: number, g: number, b: number) {
		if (!ditherCtx || !ditherImage || !ditherCells || !ditherLit) return;
		const cells = ditherCells;
		const lit = ditherLit;
		const word = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
		for (let i = 0; i < lit.length; i++) {
			cells[lit[i]] = word;
		}
		ditherCtx.putImageData(ditherImage, 0, 0);
	}

	$effect(() => {
		const canvas = ditherCanvas;
		const target = presence.color;
		if (!canvas) return;
		const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
		let frame = 0;
		let last = performance.now();

		const drawCurrent = () =>
			paintDither(Math.round(shownColor.r), Math.round(shownColor.g), Math.round(shownColor.b));

		sizeDither();
		if (reduced || !untrack(() => colorInit)) {
			shownColor = { ...target };
			colorInit = true;
			drawCurrent();
		} else {
			const step = (now: number) => {
				const dt = Math.min(now - last, 64);
				last = now;
				const k = 1 - Math.exp(-dt / 140);
				let moving = false;
				for (const ch of ['r', 'g', 'b'] as const) {
					const gap = target[ch] - shownColor[ch];
					if (Math.abs(gap) > 0.4) {
						shownColor[ch] += gap * k;
						moving = true;
					} else {
						shownColor[ch] = target[ch];
					}
				}
				drawCurrent();
				if (moving) frame = requestAnimationFrame(step);
			};
			frame = requestAnimationFrame(step);
		}

		const observer = new ResizeObserver(() => {
			if (sizeDither() === 'resized') drawCurrent();
		});
		observer.observe(canvas);
		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
		};
	});
</script>

{#if labs.ready}
	<div
		class="labs"
		class:entered
		role="group"
		aria-label="Server resource usage"
		style:--cpu-swatch={`rgb(${cpuColor.r} ${cpuColor.g} ${cpuColor.b})`}
		style:--ram-swatch={`rgb(${ramColor.r} ${ramColor.g} ${ramColor.b})`}
	>
		<div class="labs-frame pixel-dock-bottom" use:sharedRim>
			<div class="labs-inner pixel-dock-bottom">
				<canvas bind:this={ditherCanvas} class="dither" aria-hidden="true"></canvas>
				<div class="grid">
					{#each LAB_IDS as id, i (id)}
						{@const lab = labs.labs.find((item) => item.id === id)}
						{@const online = lab?.online ?? false}
						{@const ceiling = scopeCeiling(lab, online)}
						<div class="lab" class:offline={!online} style:--i={i}>
							<div class="head">
								<span class="dot" data-online={online}></span>
								<span class="name">{LAB_LABELS[id]}</span>
								{#if !online}
									<span class="state">offline</span>
								{:else if lab}
									<span class="disk" class:warn={lab.disk >= 85} title="Disk usage">
										<span class="disk-bar" aria-hidden="true">
											<span style:width="{lab.disk}%"></span>
										</span>
										<span class="disk-text">disk <b class="digits"><Reel value={digits(lab.disk)} />%</b></span>
									</span>
								{/if}
							</div>

							<div class="scope-frame pixel-outer-4" use:sharedRim>
								<div class="scope pixel-inner-2">
									<span class="scale" aria-hidden="true">{ceiling}%</span>
									<DitherChart
										color={cpuColor}
										max={ceiling}
										height={30}
										series={[
											{
												data: online ? (lab?.hist.mem ?? []) : [],
												density: 0.5,
												color: ramColor,
												alpha: 175
											},
											...(lab?.gpu && lab.hist.gpu.length
												? [{ data: online ? lab.hist.gpu : [], density: 0.65, color: GPU_COLOR, alpha: 215 }]
												: []),
											{
												data: online ? (lab?.hist.cpu ?? []) : [],
												density: 0.88,
												color: cpuColor,
												alpha: 245
											}
										]}
									/>
								</div>
							</div>

							<div class="readout">
								<span class="metric">
									<i class="swatch cpu" aria-hidden="true"></i>
									cpu <b class="digits"><Reel value={online && lab ? digits(lab.cpu) : '--'} />%</b>
								</span>
								<span class="metric">
									<i class="swatch ram" aria-hidden="true"></i>
									ram <b class="digits"><Reel value={online && lab ? digits(lab.mem) : '--'} />%</b>
								</span>
								{#if lab?.gpu}
									<span class="metric">
										<i class="swatch gpu" aria-hidden="true"></i>
										gpu <b class="digits"><Reel value={online ? digits(lab.gpu.util) : '--'} />%</b>
									</span>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			</div>
		</div>
	</div>
{/if}

<style>
	.labs {
		position: relative;
		isolation: isolate;
		color: #f5f5f7;
	}
	.labs::before {
		content: '';
		position: absolute;
		inset: 6px 4px 4px;
		z-index: -1;
		border-radius: 6px;
		box-shadow: 0 14px 28px rgb(0 0 0 / 0.5);
	}
	.labs-frame {
		padding: 2px;
		background-image: var(--dock-rim-light);
		background-size: var(--dock-w, 100%) var(--dock-h, 100%);
		background-position: var(--dock-ox, 0px) var(--dock-oy, 0px);
		background-repeat: no-repeat;
	}
	.labs-inner {
		position: relative;
		isolation: isolate;
		overflow: hidden;
		container-type: inline-size;
		padding: 10px 11px;
		background: #09090e;
	}
	.labs:not(.entered) {
		animation: lab-in 450ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
	}
	.dither {
		position: absolute;
		inset: 0;
		z-index: -1;
		width: 100%;
		height: 100%;
		opacity: 0.28;
		image-rendering: pixelated;
		pointer-events: none;
	}
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 12px;
	}
	.lab + .lab {
		position: relative;
		padding-top: 12px;
	}
	.lab + .lab::before {
		content: '';
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		height: 1px;
		background: repeating-linear-gradient(
			to right,
			rgb(242 238 234 / 0.14) 0 2px,
			transparent 2px 5px
		);
	}
	@container (min-width: 340px) {
		.grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 0;
		}
		.lab:first-child {
			padding-right: 11px;
		}
		.lab + .lab {
			padding-top: 0;
			padding-left: 11px;
		}
		.lab + .lab::before {
			top: 0;
			bottom: 0;
			left: 0;
			right: auto;
			width: 1px;
			height: auto;
			background: repeating-linear-gradient(
				to bottom,
				rgb(242 238 234 / 0.14) 0 2px,
				transparent 2px 5px
			);
		}
	}
	.lab {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 7px;
	}
	.labs:not(.entered) .lab {
		animation: lab-in 450ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
		animation-delay: calc(80ms + var(--i) * 70ms);
	}
	@keyframes lab-in {
		from {
			opacity: 0;
			filter: blur(4px);
			transform: translateY(6px);
		}
	}
	.head {
		display: flex;
		align-items: center;
		gap: 7px;
		font-size: 13px;
		font-weight: 600;
		letter-spacing: -0.01em;
		line-height: 1.2;
	}
	.state,
	.disk {
		margin-left: auto;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 11px;
		font-weight: 600;
		color: rgb(245 245 247 / 0.45);
	}
	.disk-text {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.disk .digits {
		font-size: 12px;
		color: rgb(242 238 234 / 0.78);
	}
	.disk-bar {
		display: block;
		width: 24px;
		height: 4px;
		background: rgb(242 238 234 / 0.12);
		overflow: hidden;
	}
	.disk-bar span {
		display: block;
		height: 100%;
		background: repeating-linear-gradient(
			to right,
			rgb(242 238 234 / 0.65) 0 3px,
			transparent 3px 4px
		);
		transition: width 350ms ease;
	}
	.disk.warn .digits {
		color: #dfb062;
	}
	.disk.warn .disk-bar span {
		background: repeating-linear-gradient(
			to right,
			rgb(223 176 98 / 0.9) 0 3px,
			transparent 3px 4px
		);
	}
	.dot {
		flex: none;
		width: 6px;
		height: 6px;
		background: #92949b;
		transition: background-color 250ms ease;
	}
	.dot[data-online='true'] {
		background: #55c58a;
		box-shadow: 0 0 6px rgb(85 197 138 / 0.65);
	}
	.scope-frame {
		position: relative;
		isolation: isolate;
		padding: 2px;
		background-image: var(--dock-rim-light);
		background-size: var(--dock-w, 100%) var(--dock-h, 100%);
		background-position: var(--dock-ox, 0px) var(--dock-oy, 0px);
		background-repeat: no-repeat;
		transition: opacity 250ms ease;
	}
	.scope-frame::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: 0;
		pointer-events: none;
		background: linear-gradient(rgb(6 6 11 / 0.54), rgb(6 6 11 / 0.22));
	}
	.scope {
		position: relative;
		z-index: 1;
		padding: 4px 5px 3px;
		background: #06060a;
	}
	.scale {
		position: absolute;
		top: 3px;
		right: 5px;
		font-family: var(--font-mono);
		font-size: 9px;
		line-height: 1;
		color: rgb(245 245 247 / 0.28);
		pointer-events: none;
	}
	.offline .scope-frame {
		opacity: 0.28;
	}
	.readout {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 12px;
		font-size: 11px;
		font-weight: 600;
		line-height: 1.2;
		color: rgb(245 245 247 / 0.5);
	}
	.metric {
		display: inline-flex;
		align-items: center;
		gap: 5px;
	}
	.swatch {
		width: 5px;
		height: 5px;
		flex: none;
	}
	.swatch.cpu {
		background: var(--cpu-swatch);
	}
	.swatch.ram {
		background: var(--ram-swatch);
		opacity: 0.75;
	}
	.swatch.gpu {
		background: #f6b8d6;
	}
	.digits {
		display: inline-flex;
		align-items: center;
		line-height: 1.25;
		font-family: 'Doto Variable', var(--font-mono);
		font-size: 13px;
		font-weight: 800;
		letter-spacing: 0.04em;
		color: #f2eeea;
		font-variant-numeric: tabular-nums;
	}
	@media (prefers-reduced-motion: reduce) {
		.labs,
		.lab {
			animation: none;
		}
		.labs-frame,
		.dot,
		.scope-frame,
		.disk-bar span {
			transition: none;
		}
	}
</style>
