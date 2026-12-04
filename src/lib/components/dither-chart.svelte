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
	const BAYER_THRESH = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
		(v) => (v + 0.5) / 16
	);
	const GRID_WORD = ((24 << 24) | (234 << 16) | (238 << 8) | 242) >>> 0;
	const BASE_WORD = ((34 << 24) | (234 << 16) | (238 << 8) | 242) >>> 0;
	const WHITE_WORD = 0xffffffff >>> 0;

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
	let lastTime = 0;
	let reduced = false;

	const pack = (r: number, g: number, b: number, a: number) =>
		((Math.round(a) << 24) | (b << 16) | (g << 8) | r) >>> 0;

	function sample(data: number[], t: number) {
		const len = data.length;
		if (len < 2) return data[0] ?? 0;
		const at = t * (len - 1);
		const i = Math.min(len - 2, at | 0);
		return data[i] + (data[i + 1] - data[i]) * (at - i);
	}

	function draw(now = 0) {
		if (!ctx || !image || !cells || !cols) return;
		const buffer = cells;
		buffer.fill(0);

		const midRow = (rows >> 1) * cols;
		const baseRow = (rows - 1) * cols;
		for (let x = 0; x < cols; x++) {
			if (x % 3 === 0) buffer[midRow + x] = GRID_WORD;
			buffer[baseRow + x] = BASE_WORD;
		}

		const leadX = sweep * cols;
		const time = now / 1000;
		const ceiling = Math.max(10, shownMax);
		const invCols = cols > 1 ? 1 / (cols - 1) : 0;
		const invColsScale = 1 / Math.max(1, cols);
		const invRowsScale = 1 / Math.max(1, rows);
		const maxX = Math.min(cols, Math.floor(sweep * cols) + 1);
		const quant = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 5) * 51;

		for (let s = 0; s < series.length; s++) {
			const { density, alpha = 225 } = series[s];
			const isTop = s === series.length - 1;
			const sc = shownColors[s] ?? color;
			const r = Math.round(sc.r);
			const g = Math.round(sc.g);
			const b = Math.round(sc.b);
			const topWord = pack(r, g, b, Math.min(255, alpha + 30));
			const bodyWord = pack(r, g, b, Math.round(alpha * 0.82));
			const bodyAlpha = Math.round(alpha * 0.88);
			const data = shown[s] ?? [];

			for (let x = 0; x < maxX; x++) {
				const value = sample(data, x * invCols);
				const norm = Math.min(1, Math.max(0, value / ceiling));
				const top = Math.max(1, Math.round((1 - norm) * (rows - 2)));
				const edgeDist = leadX - x;
				const glint = !reduced && sweep < 1 && edgeDist >= 0 && edgeDist < 12 ? 1 - edgeDist / 12 : 0;
				const spanInv = 1 / Math.max(1, rows - top);
				const xMod = x & 3;

				for (let y = top; y < rows; y++) {
					const level = y === top ? 1 : (1 - 0.88 * ((y - top) * spanInv)) * density;
					if (level <= BAYER_THRESH[((y & 3) << 2) + xMod]) {
						if (isTop && y === top + 1) buffer[y * cols + x] = 0;
						continue;
					}
					if (glint > 0.08) {
						const phase = x * invColsScale * 1.4 + y * invRowsScale * 0.4 + time * 0.3;
						const sr = quant(0.74 + 0.5 * Math.cos(6.28318 * (phase + 0.92)));
						const sg = quant(0.72 + 0.52 * Math.cos(6.28318 * (phase + 0.25)));
						const sb = quant(0.76 + 0.48 * Math.cos(6.28318 * (phase + 0.58)));
						buffer[y * cols + x] = pack(
							Math.round(r + (sr - r) * glint),
							Math.round(g + (sg - g) * glint),
							Math.round(b + (sb - b) * glint),
							y === top ? 255 : bodyAlpha
						);
					} else {
						buffer[y * cols + x] = y === top ? topWord : bodyWord;
					}
				}
				if (isTop && sweep >= 1 && x === cols - 1) {
					buffer[top * cols + x] = WHITE_WORD;
				}
			}
		}
		ctx.putImageData(image, 0, 0);
	}

	function tick(now: number) {
		frame = 0;
		const dt = lastTime ? Math.min(now - lastTime, 64) : 16;
		lastTime = now;
		started ||= now;
		sweep = reduced ? 1 : Math.min(1, 1 - (1 - Math.min(1, (now - started) / 900)) ** 3);
		let moving = sweep < 1;

		const kMax = 1 - Math.exp(-dt / 95);
		const kCol = 1 - Math.exp(-dt / 110);
		const kVal = 1 - Math.exp(-dt / 75);

		if (reduced || !maxInit) {
			shownMax = max;
			maxInit = true;
		} else {
			const gap = max - shownMax;
			if (Math.abs(gap) > 0.2) {
				shownMax += gap * kMax;
				moving = true;
			} else {
				shownMax = max;
			}
		}

		shownColors.length = series.length;
		for (let s = 0; s < series.length; s++) {
			const target = series[s].color ?? color;
			const current = shownColors[s];
			if (reduced || !current) {
				shownColors[s] = { r: target.r, g: target.g, b: target.b };
			} else {
				const gr = target.r - current.r;
				const gg = target.g - current.g;
				const gb = target.b - current.b;
				if (Math.abs(gr) > 0.4) {
					current.r += gr * kCol;
					moving = true;
				} else current.r = target.r;
				if (Math.abs(gg) > 0.4) {
					current.g += gg * kCol;
					moving = true;
				} else current.g = target.g;
				if (Math.abs(gb) > 0.4) {
					current.b += gb * kCol;
					moving = true;
				} else current.b = target.b;
			}
		}

		shown.length = targets.length;
		for (let s = 0; s < targets.length; s++) {
			const target = targets[s];
			let current = shown[s];
			if (reduced || !current || current.length !== target.length) {
				shown[s] = target.slice();
			} else {
				for (let i = 0; i < target.length; i++) {
					const gap = target[i] - current[i];
					if (Math.abs(gap) > 0.05) {
						current[i] += gap * kVal;
						moving = true;
					} else {
						current[i] = target[i];
					}
				}
			}
		}

		draw(now);
		if (moving && !document.hidden) {
			frame = requestAnimationFrame(tick);
		} else {
			lastTime = 0;
		}
	}

	function run() {
		if (!frame && !document.hidden) frame = requestAnimationFrame(tick);
	}

	$effect(() => {
		targets = series.map((item) => item.data.slice());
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
