<script lang="ts">
	import '../app.css';
	import '$lib/styles/transitions.css';
	import '@fontsource-variable/ibm-plex-sans';
	import '@fontsource-variable/doto';
	import { page } from '$app/state';
	import sansFont from '@fontsource-variable/ibm-plex-sans/files/ibm-plex-sans-latin-wght-normal.woff2?url';
	import dotoFont from '@fontsource-variable/doto/files/doto-latin-wght-normal.woff2?url';
	import FairyLights from '$lib/components/fairy-lights.svelte';
	import { getTheme } from '$lib/theme';
	import { initLanyard } from '$lib/stores/lanyard.svelte';
	import { initLabs } from '$lib/stores/labs.svelte';

	initLanyard();
	initLabs();

	let { children } = $props();

	let lightColors = $derived([...getTheme(page.url.searchParams.get('theme')).twinkles.slice(0, 4)]);

	const site = 'https://mufaro.dev';
	const description = '18 year old software & reverse engineer from Poland';
	const avatar = `${site}/images/discord-avatar.webp`;
	const link = (label: string, url: string) => ({ type: 2, style: 5, label, url });

	const embed = {
		component: {
			type: 17,
			accent_color: 0x363434,
			components: [
				{
					type: 9,
					components: [{ type: 10, content: `## **[Mufaro](${site})**\n${description}` }],
					accessory: { type: 11, media: { url: avatar } }
				},
				{ type: 14, spacing: 1 },
				{
					type: 1,
					components: [
						link('GitHub', 'https://github.com/mufarodev'),
						link('Twitter', 'https://x.com/mufaro_dev'),
						link('Discord', 'https://discord.com/users/769702535124090904')
					]
				}
			]
		}
	};
</script>

<svelte:head>
	<title>Mufaro</title>
	<link rel="icon" type="image/x-icon" href="/images/embed.webp" />
	<link rel="preload" as="font" type="font/woff2" href={sansFont} crossorigin="anonymous" />
	<link rel="preload" as="font" type="font/woff2" href={dotoFont} crossorigin="anonymous" />
	<link rel="preload" as="image" href="/images/hero-artwork-dithered.webp" fetchpriority="high" />
	<meta name="description" content="18 year old software & reverse engineer from Poland" />
	<meta property="og:type" content="website" />
	<meta property="og:title" content="Mufaro" />
	<meta property="og:description" content="18 year old software & reverse engineer from Poland" />
	<meta property="og:image" content={avatar} />
	<meta property="og:image:type" content="image/webp" />
	<meta name="theme-color" content="#363434" />
	{@html `<script id="discord:component-embed" type="application/json">${JSON.stringify(embed)}<\/script>`}
	<meta property="og:image:alt" content="Preview image for Mufaro's website" />
	<meta name="twitter:card" content="summary" />
	<meta name="twitter:title" content="Mufaro" />
	<meta name="twitter:description" content="18 year old software & reverse engineer from Poland" />
	<meta name="twitter:image" content={avatar} />
</svelte:head>

<svg
	width="0"
	height="0"
	style="position:absolute;width:0;height:0;pointer-events:none"
	aria-hidden="true"
>
	<filter id="reel-b3" x="0%" width="100%" y="-20%" height="140%">
		<feGaussianBlur stdDeviation="0 3" />
	</filter>
	<filter id="reel-b2" x="0%" width="100%" y="-20%" height="140%">
		<feGaussianBlur stdDeviation="0 1.4" />
	</filter>
	<filter id="reel-b1" x="0%" width="100%" y="-20%" height="140%">
		<feGaussianBlur stdDeviation="0 0.55" />
	</filter>
</svg>

{@render children?.()}

<FairyLights
	preset="champagne"
	colors={lightColors}
	anchor="main h1"
	strands={5}
	drop={38}
	variation={0.28}
	bulbSize={2.6}
	spacing={26}
	glow={0.44}
	wallLight={0.42}
	wireColor="#2a2633"
	animation="twinkle"
	speed={0.55}
/>
