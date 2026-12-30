<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { opened } from '$lib/components/hero-artwork.svelte';
	import { createFireworks, type FireworksEngine } from '$lib/fireworks';
	import { getTheme } from '$lib/theme';

	const INTERACTIVE_SELECTOR =
		'a, button, input, textarea, select, summary, [role="button"], .presence, .labs, .projects, .friends, .shelf, footer';

	let canvas: HTMLCanvasElement;
	let theme = $derived(getTheme(page.url.searchParams.get('theme')));

	onMount(() => {
		const motion = matchMedia('(prefers-reduced-motion: reduce)');
		if (motion.matches) return;

		let engine: FireworksEngine | null = createFireworks(canvas, () => untrack(() => theme));
		if (!engine) return;

		let disposed = false;
		let frame = 0;
		let last = 0;
		let started = false;
		let startTimer = 0;

		let mainEl: Element | null = document.querySelector('main');
		let mainObserver: ResizeObserver | undefined;

		function syncSafeRect() {
			if (!engine) return;
			if (!mainEl) mainEl = document.querySelector('main');
			if (!mainEl) {
				engine.setSafeRect(null);
				return;
			}
			const r = mainEl.getBoundingClientRect();
			if (r.width <= 0 || r.height <= 0) {
				engine.setSafeRect(null);
				return;
			}
			engine.setSafeRect({
				left: r.left - 18,
				top: r.top - 14,
				right: r.right + 18,
				bottom: r.bottom + 54
			});
		}

		function resize() {
			if (!engine) return;
			const rect = canvas.getBoundingClientRect();
			engine.resize(rect.width, rect.height);
			syncSafeRect();
		}

		function tick(now: number) {
			frame = 0;
			if (disposed || document.hidden || !engine) return;
			const dt = (now - last) / 1000;
			last = now;
			engine.step(dt, now);
			frame = requestAnimationFrame(tick);
		}

		function startLoop() {
			if (disposed || document.hidden || frame || !engine) return;
			last = performance.now();
			if (!started) {
				started = true;
				engine.launchSalute();
			}
			frame = requestAnimationFrame(tick);
		}

		function onVisibility() {
			if (document.hidden) {
				cancelAnimationFrame(frame);
				frame = 0;
			} else if (started && engine) {
				engine.resetSchedule(850, performance.now());
				startLoop();
			}
		}

		function onMotionChange(e: MediaQueryListEvent) {
			if (!e.matches) return;
			disposed = true;
			clearTimeout(startTimer);
			cancelAnimationFrame(frame);
			frame = 0;
			engine?.clear();
			engine?.destroy();
			engine = null;
		}

		function onContextLost(e: Event) {
			e.preventDefault();
			cancelAnimationFrame(frame);
			frame = 0;
		}

		// Click empty night sky to launch a firework right where you click
		let downX = 0;
		let downY = 0;
		let downEligible = false;

		function onPointerDown(e: PointerEvent) {
			if (e.button !== 0 || !started || disposed || document.hidden) {
				downEligible = false;
				return;
			}
			const target = e.target as Element | null;
			downEligible = Boolean(target && !target.closest(INTERACTIVE_SELECTOR));
			downX = e.clientX;
			downY = e.clientY;
		}

		function onPointerUp(e: PointerEvent) {
			if (!downEligible || !engine || disposed || document.hidden) return;
			downEligible = false;
			if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
			if (window.getSelection()?.toString()) return;
			engine.launchAt(e.clientX, e.clientY);
		}

		resize();
		if (mainEl && 'ResizeObserver' in window) {
			mainObserver = new ResizeObserver(syncSafeRect);
			mainObserver.observe(mainEl);
		}
		addEventListener('resize', resize, { passive: true });
		addEventListener('scroll', syncSafeRect, { passive: true });
		document.addEventListener('visibilitychange', onVisibility);
		motion.addEventListener('change', onMotionChange);
		canvas.addEventListener('webglcontextlost', onContextLost);
		window.addEventListener('pointerdown', onPointerDown, { passive: true });
		window.addEventListener('pointerup', onPointerUp, { passive: true });

		// Wait for the hero dithered glimm reveal before launching the NYE opening salute
		Promise.race([opened, new Promise((r) => setTimeout(r, 2200))]).then(() => {
			if (!disposed && !document.hidden) {
				startTimer = window.setTimeout(startLoop, 260);
			}
		});

		return () => {
			disposed = true;
			clearTimeout(startTimer);
			cancelAnimationFrame(frame);
			mainObserver?.disconnect();
			removeEventListener('resize', resize);
			removeEventListener('scroll', syncSafeRect);
			document.removeEventListener('visibilitychange', onVisibility);
			motion.removeEventListener('change', onMotionChange);
			canvas.removeEventListener('webglcontextlost', onContextLost);
			window.removeEventListener('pointerdown', onPointerDown);
			window.removeEventListener('pointerup', onPointerUp);
			engine?.destroy();
			engine = null;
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
		opacity: 0.82;
		image-rendering: pixelated;
		pointer-events: none;
	}
</style>
