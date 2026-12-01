import { getWeather } from '$lib/weather';

export const load = async ({ fetch }) => ({ weather: await getWeather(fetch) });
