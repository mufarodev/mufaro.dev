import { env } from '$env/dynamic/private';
import { json } from '@sveltejs/kit';
import { cleanLabs } from '$lib/labs';
import type { RequestHandler } from './$types';

const TTL = 5;

export const GET: RequestHandler = async ({ request }) => {
	if (!env.LABS_URL || !env.LABS_TOKEN) return json({ labs: [] }, { status: 503 });

	const edge = (globalThis as { caches?: { default?: Cache } }).caches?.default;
	const key = new Request(new URL('/api/labs', request.url).toString());
	const hit = await edge?.match(key);
	if (hit) return hit;

	let labs: ReturnType<typeof cleanLabs> = [];
	try {
		const response = await fetch(env.LABS_URL, {
			headers: { authorization: `Bearer ${env.LABS_TOKEN}` },
			signal: AbortSignal.timeout(3000),
			redirect: 'manual'
		});
		if (response.ok) labs = cleanLabs(await response.json());
		else console.error('labs origin answered', response.status);
	} catch (error) {
		console.error('labs origin unreachable', String(error));
	}

	const result = json({ labs }, { headers: { 'cache-control': `public, max-age=${TTL}` } });
	await edge?.put(key, result.clone());
	return result;
};
