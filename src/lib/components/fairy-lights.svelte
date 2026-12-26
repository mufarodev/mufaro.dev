<script lang="ts">
	import { onMount } from 'svelte';
	import { opened } from '$lib/components/hero-artwork.svelte';
	import { observeFrame, frameStyles, type Frame } from '$lib/fairy-lights/frame.js';
	import { measureLights, type FairyLightsOptions } from '$lib/fairy-lights/layout.js';

	let { anchor, ...options }: FairyLightsOptions & { anchor?: string } = $props();

	let host: HTMLDivElement;
	let frame = $state<Frame>();
	let anchorTop = $state<number>();
	let gpu = $state.raw<typeof import('$lib/fairy-lights/gpu')>();

	onMount(() => {
		if (!('gpu' in navigator)) return;
		let disposed = false;
		Promise.race([opened, new Promise((r) => setTimeout(r, 2200))])
			.then(() => import('$lib/fairy-lights/gpu'))
			.then((m) => {
				if (!disposed) gpu = m;
			});

		const wide = matchMedia('(min-width: 900px)');
		const measureAnchor = () => {
			const target = anchor && wide.matches ? document.querySelector(anchor) : null;
			anchorTop = target
				? Math.round((target.getBoundingClientRect().top - host.getBoundingClientRect().top) / 8) * 8
				: undefined;
		};
		measureAnchor();
		document.fonts?.ready.then(measureAnchor);
		window.addEventListener('resize', measureAnchor);
		const stopFrame = observeFrame(host, (f) => (frame = f));
		return () => {
			disposed = true;
			window.removeEventListener('resize', measureAnchor);
			stopFrame();
		};
	});

	const view = $derived.by(() => {
		if (!frame) return frameStyles(frame, options);
		const targetDrop = options.drop ?? measureLights(frame.width, options).drop;
		const drop =
			anchorTop !== undefined
				? Math.max(24, Math.min(targetDrop, anchorTop - 32))
				: targetDrop;
		return frameStyles(frame, { ...options, drop });
	});
	const css = (o: object) =>
		Object.entries(o)
			.map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}:${v}`)
			.join(';');
</script>

<div bind:this={host} aria-hidden="true" style={css(view.outer)}>
	{#if frame && gpu}
		<gpu.Shader
			style={css(view.inner)}
			toneMapping="neutral"
			disableTelemetry
			onunavailable={options.onUnavailable}
		>
			<gpu.CustomShader src={gpu.FairyLightStrands} {...view.props} />
		</gpu.Shader>
	{/if}
</div>
