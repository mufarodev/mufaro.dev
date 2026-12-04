import { getContext, setContext } from 'svelte';
import { useLanyard } from 'sveltekit-lanyard';
import { avatarUrl, getActivity, getPlayback, statusLabels } from '$lib/presence';
import { extractDominantColor } from '$lib/utils';

const PRESENCE = Symbol('discord-presence');
const DEFAULT_COLOR = { r: 136, g: 153, b: 170 };
const colorCache: Record<string, { r: number; g: number; b: number }> = Object.create(null);
const colorCacheKeys: string[] = [];

export function initLanyard() {
	const lanyard = useLanyard({
		connectionType: 'ws',
		subscriptionScope: { subscribe_to_id: '769702535124090904' }
	});
	const activity = $derived(getActivity(lanyard.data));
	const status = $derived(lanyard.data?.discord_status ?? 'offline');
	const avatar = $derived(avatarUrl(lanyard.data?.discord_user));
	let now = $state(Date.now());
	let waiting = $state(true);
	let visible = $state(true);
	let color = $state(DEFAULT_COLOR);
	const artwork = $derived(activity?.music ? activity.image : null);

	$effect(() => {
		const update = () => (visible = !document.hidden);
		update();
		document.addEventListener('visibilitychange', update);
		return () => document.removeEventListener('visibilitychange', update);
	});

	$effect(() => {
		if (lanyard.connected) {
			waiting = false;
			return;
		}
		const timeout = setTimeout(() => (waiting = false), 10000);
		return () => clearTimeout(timeout);
	});

	$effect(() => {
		if (!visible || !activity?.music || !getPlayback(activity.timestamps, Date.now())) return;
		const update = () => {
			now = Date.now();
		};
		update();
		const interval = setInterval(update, 1000);
		return () => clearInterval(interval);
	});

	$effect(() => {
		if (!artwork) {
			color = DEFAULT_COLOR;
			return;
		}
		const cached = colorCache[artwork];
		if (cached) {
			color = cached;
			return;
		}
		const controller = new AbortController();
		fetch(artwork, { signal: controller.signal })
			.then((response) => {
				if (!response.ok) throw new Error('Artwork unavailable');
				return response.arrayBuffer();
			})
			.then(extractDominantColor)
			.then((extracted) => {
				const rgb = { r: extracted.r, g: extracted.g, b: extracted.b };
				colorCache[artwork] = rgb;
				colorCacheKeys.push(artwork);
				if (colorCacheKeys.length > 32) {
					const oldest = colorCacheKeys.shift();
					if (oldest) delete colorCache[oldest];
				}
				if (!controller.signal.aborted) color = rgb;
			})
			.catch(() => {
				if (!controller.signal.aborted) color = DEFAULT_COLOR;
			});
		return () => controller.abort();
	});

	const presence = {
		get activity() {
			return activity;
		},
		get status() {
			return status;
		},
		get avatar() {
			return avatar;
		},
		get label() {
			return lanyard.connected
				? statusLabels[status]
				: waiting && !lanyard.error
					? 'Connecting to Discord'
					: 'Discord unavailable';
		},
		get connected() {
			return lanyard.connected;
		},
		get now() {
			return now;
		},
		get color() {
			return color;
		}
	};
	return setContext(PRESENCE, presence);
}

export function getLanyard() {
	return getContext<ReturnType<typeof initLanyard>>(PRESENCE);
}
