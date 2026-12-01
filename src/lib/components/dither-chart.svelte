<script lang="ts">
	type RGB = { r: number; g: number; b: number };
	type Series = { data: number[]; density: number; color?: RGB; alpha?: number };
	let {
		series,
		color,
		max = 100,
		height = 36
	}: { series: Series[]; color: RGB; max?: number; height?: number } = $props();

	const CELL = 2;
	const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

	let canvas: HTMLCanvasElement;
	let ctx: CanvasRenderingContext2D | null = null;
	let image: ImageData | null = null;
	let cells: Uint32Array | null = null;
	let cols = 0;
	let rows = 0;
	let shown: number[][] = [];
	let targets: number[][] = [];
	let shownColors: RGB[] = [];
	let shownMax = 100;
	let maxInit = false;
	let sweep = 0;
	let frame = 0;
	let started = 0;
	let reduced = false;

	const pack = (r: number, g: number, b: number, a: number) =>
		((Math.round(a) << 24) | (b << 16) | (g << 8) | r) >>> 0;

	function sample(data: number[], t: number) {
		if (data.length < 2) return data[0] ?? 0;
		const at = t * (data.length - 1);
		const i = Math.min(data.length - 2, Math.floor(at));
		return data[i] + (data[i + 1] - data[i]) * (at - i);
	}

	function draw(now = 0) {
		if (!ctx || !image || !cells || !cols) return;
		const buffer = cells;
		buffer.fill(0);

		const midY = Math.floor(rows / 2);
		const gridWord = pack(242, 238, 234, 24);
		const baseWord = pack(242, 238, 234, 34);
		for (let x = 0; x < cols; x++) {
			if (x % 3 === 0) buffer[midY * cols + x] = gridWord;
			buffer[(rows - 1) * cols + x] = baseWord;
		}

		const whiteWord = pack(255, 255, 255, 255);
		const leadX = sweep * cols;
		const time = now / 1000;
		const ceiling = Math.max(10, shownMax);
		const quant = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 5) * 51;

		series.forEach(({ density, alpha = 225 }, s) => {
			const isTop = s === series.length - 1;
			const sc = shownColors[s] ?? color;
			const r = Math.round(sc.r);
			const g = Math.round(sc.g);
			const b = Math.round(sc.b);
			const topWord = pack(r, g, b, Math.min(255, alpha + 30));
			const bodyWord = pack(r, g, b, Math.round(alpha * 0.82));

			for (let x = 0; x < cols; x++) {
				if (x / cols > sweep) break;
				const value = sample(shown[s] ?? [], cols > 1 ? x / (cols - 1) : 0);
				const norm = Math.min(1, Math.max(0, value / ceiling));
				const top = Math.max(1, Math.round((1 - norm) * (rows - 2)));
				const edgeDist = leadX - x;
				const glint = !reduced && sweep < 1 && edgeDist >= 0 && edgeDist < 12 ? 1 - edgeDist / 12 : 0;
				for (let y = top; y < rows; y++) {
					const level = y === top ? 1 : (1 - 0.88 * ((y - top) / Math.max(1, rows - top))) * density;
					const threshold = (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16;
					if (level <= threshold) {
						if (isTop && y === top + 1) buffer[y * cols + x] = 0;
						continue;
					}
					if (glint > 0.08) {
						const phase = (x / Math.max(1, cols)) * 1.4 + (y / Math.max(1, rows)) * 0.4 + time * 0.3;
						const sr = quant(0.74 + 0.5 * Math.cos(6.28318 * (phase + 0.92)));
						const sg = quant(0.72 + 0.52 * Math.cos(6.28318 * (phase + 0.25)));
						const sb = quant(0.76 + 0.48 * Math.cos(6.28318 * (phase + 0.58)));
						buffer[y * cols + x] = pack(
							Math.round(r + (sr - r) * glint),
							Math.round(g + (sg - g) * glint),
							Math.round(b + (sb - b) * glint),
							y === top ? 255 : Math.round(alpha * 0.88)
						);
					} else {
						buffer[y * cols + x] = y === top ? topWord : bodyWord;
					}
				}
				if (isTop && sweep >= 1 && x === cols - 1) {
					buffer[top * cols + x] = whiteWord;
				}
			}
		});
		ctx.putImageData(image, 0, 0);
	}

	function tick(now: number) {
		frame = 0;
		started ||= now;
		sweep = reduced ? 1 : Math.min(1, 1 - (1 - (now - started) / 900) ** 3);
		let moving = sweep < 1;

		if (reduced || !maxInit) {
			shownMax = max;
			maxInit = true;
		} else {
			const gap = max - shownMax;
			if (Math.abs(gap) > 0.2) {
				shownMax += gap * 0.16;
				moving = true;
			} else {
				shownMax = max;
			}
		}

		shownColors = series.map((item, s) => {
			const target = item.color ?? color;
			const current = shownColors[s];
			if (reduced || !current) return { ...target };
			const next = { ...current };
			for (const ch of ['r', 'g', 'b'] as const) {
				const gap = target[ch] - current[ch];
				if (Math.abs(gap) > 0.4) {
					next[ch] = current[ch] + gap * 0.14;
					moving = true;
				} else {
					next[ch] = target[ch];
				}
			}
			return next;
		});

		shown = targets.map((target, s) => {
			const current = shown[s];
			if (reduced || current?.length !== target.length) return target;
			return target.map((value, i) => {
				const gap = value - current[i];
				if (Math.abs(gap) > 0.05) moving = true;
				return Math.abs(gap) > 0.05 ? current[i] + gap * 0.2 : value;
			});
		});
		draw(now);
		if (moving) frame = requestAnimationFrame(tick);
	}

	function run() {
		if (!frame) frame = requestAnimationFrame(tick);
	}

	$effect(() => {
		targets = series.map((item) => [...item.data]);
		void color;
		void max;
		for (const item of series) void item.color;
		run();
	});

	$effect(() => {
		reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const observer = new ResizeObserver(([entry]) => {
			const nextCols = Math.max(1, Math.round(entry.contentRect.width / CELL));
			const nextRows = Math.max(1, Math.round(height / CELL));
			if (nextCols === cols && nextRows === rows && image) return;
			cols = nextCols;
			rows = nextRows;
			canvas.width = cols;
			canvas.height = rows;
			ctx = canvas.getContext('2d');
			image = ctx ? ctx.createImageData(cols, rows) : null;
			cells = image ? new Uint32Array(image.data.buffer) : null;
			draw();
		});
		observer.observe(canvas);
		return () => {
			observer.disconnect();
			cancelAnimationFrame(frame);
			frame = 0;
		};
	});
</script>

<canvas bind:this={canvas} style:height="{height}px" aria-hidden="true"></canvas>

<style>
	canvas {
		display: block;
		width: 100%;
		image-rendering: pixelated;
	}
</style>
