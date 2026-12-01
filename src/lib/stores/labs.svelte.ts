import { getContext, setContext } from 'svelte';
import { cleanLabs, type Lab } from '$lib/labs';

const LABS = Symbol('labs');
const STEP = 5000;

export function initLabs() {
	let labs = $state<Lab[]>([]);
	let visible = $state(true);

	$effect(() => {
		const update = () => (visible = !document.hidden);
		update();
		document.addEventListener('visibilitychange', update);
		return () => document.removeEventListener('visibilitychange', update);
	});

	$effect(() => {
		if (!visible) return;
		const controller = new AbortController();
		const poll = async () => {
			try {
				const response = await fetch('/api/labs', { signal: controller.signal });
				if (!response.ok) throw new Error(String(response.status));
				labs = cleanLabs(await response.json());
			} catch {
				// retry on next poll
			}
		};
		poll();
		const interval = setInterval(poll, STEP);
		return () => {
			controller.abort();
			clearInterval(interval);
		};
	});

	return setContext(LABS, {
		get labs() {
			return labs;
		},
		get ready() {
			return labs.length > 0;
		}
	});
}

export function getLabs() {
	return getContext<ReturnType<typeof initLabs>>(LABS);
}
