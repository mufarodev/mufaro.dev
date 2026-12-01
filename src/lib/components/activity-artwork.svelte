<script lang="ts">
	import { untrack } from 'svelte';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { GameController03Icon, MusicNote01Icon } from '@hugeicons/core-free-icons';

	let { image, music }: { image: string | null; music: boolean } = $props();
	type Cover = { image: string | null; music: boolean; cors: boolean };
	let covers = $state<[Cover, Cover]>([
		untrack(() => ({ image, music, cors: true })),
		{ image: null, music: untrack(() => music), cors: true }
	]);
	let current = $state(0);

	$effect(() => {
		const next = { image, music };
		const shown = untrack(() => covers[current]);
		if (shown.image === next.image && shown.music === next.music) return;
		let cancelled = false;
		function reveal(image: string | null, cors = true) {
			if (cancelled) return;
			const target = 1 - current;
			covers[target] = { ...next, image, cors };
			current = target;
		}
		function load(src: string, cors: boolean) {
			const preload = new Image();
			if (cors) preload.crossOrigin = 'anonymous';
			preload.src = src;
			return preload.decode().then(() => cors);
		}
		if (image) {
			load(image, true)
				.catch(() => load(image, false))
				.then(
					(cors) => reveal(next.image, cors),
					() => reveal(null)
				);
		} else {
			untrack(() => reveal(null));
		}
		return () => {
			cancelled = true;
		};
	});
</script>

<div class="cover-swap t-icon-swap" data-state={current === 0 ? 'a' : 'b'} aria-hidden="true">
	{#each covers as cover, index (index)}
		<div class="cover t-icon" data-icon={index === 0 ? 'a' : 'b'}>
			{#if cover.image}
				<img
					src={cover.image}
					alt=""
					width="80"
					height="80"
					crossorigin={cover.cors ? 'anonymous' : undefined}
					onerror={() => (cover.cors = false)}
				/>
			{:else}
				<HugeiconsIcon icon={cover.music ? MusicNote01Icon : GameController03Icon} size={28} />
			{/if}
		</div>
	{/each}
</div>

<style>
	.cover-swap {
		--icon-swap-start-scale: 0.96;
		width: 100%;
		height: 100%;
	}
	.cover {
		display: grid;
		place-items: center;
		min-width: 0;
		min-height: 0;
	}
	.cover img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
</style>
