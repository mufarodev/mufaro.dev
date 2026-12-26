import type { LanyardPresenceData } from 'sveltekit-lanyard';

export const statusLabels = {
	online: 'Online',
	idle: 'Away',
	dnd: 'Do not disturb',
	offline: 'Offline'
};

const activityLabels: Record<number, string> = {
	0: 'Playing',
	1: 'Streaming',
	2: 'Listening',
	3: 'Watching',
	5: 'Competing'
};

export function activityImage(image?: string, applicationId?: string): string | null {
	if (!image) return null;
	if (image.startsWith('https://')) return image;
	if (image.startsWith('mp:external/')) {
		return image.replace('mp:external/', 'https://media.discordapp.net/external/');
	}
	if (image.startsWith('spotify:')) return `https://i.scdn.co/image/${image.slice(8)}`;
	return applicationId
		? `https://cdn.discordapp.com/app-assets/${applicationId}/${image}.png`
		: null;
}

export function applicationIconUrl(
	applicationId?: string | null,
	icon?: string | null
): string | null {
	if (!applicationId || !icon) return null;
	return `https://cdn.discordapp.com/app-icons/${encodeURIComponent(applicationId)}/${encodeURIComponent(icon)}.png?size=160`;
}

export function avatarUrl(user?: { id: string; avatar?: string | null } | null) {
	if (!user) return null;
	if (!user.avatar) return 'https://cdn.discordapp.com/embed/avatars/0.png';
	const extension = user.avatar.startsWith('a_') ? 'gif' : 'webp';
	return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${extension}?size=160`;
}

export function getActivity(data: LanyardPresenceData | null) {
	if (!data || data.discord_status === 'offline') return null;
	if (data.listening_to_spotify && data.spotify) {
		return {
			music: true,
			service: 'Spotify',
			title: data.spotify.song,
			subtitle: data.spotify.artist,
			image: activityImage(data.spotify.album_art_url),
			timestamps: data.spotify.timestamps,
			applicationId: null,
			href: `https://open.spotify.com/track/${encodeURIComponent(data.spotify.track_id)}`
		};
	}
	const activity =
		data.activities.find((activity) => activity.type === 2) ??
		data.activities.find((activity) => activity.type !== 4);
	if (!activity) return null;
	const isMusic = activity.type === 2;
	const title = isMusic ? activity.details || activity.name : activity.name;
	const sameAsTitle = activity.name.trim().toLowerCase() === title.trim().toLowerCase();
	return {
		music: isMusic,
		service: sameAsTitle ? (activityLabels[activity.type] ?? 'Discord') : activity.name,
		title,
		subtitle: isMusic
			? activity.state || ''
			: [activity.details, activity.state].filter(Boolean).join(' · '),
		image: activityImage(activity.assets?.large_image, activity.application_id),
		timestamps: activity.timestamps,
		applicationId: activity.application_id ?? null,
		href: null
	};
}

export function getPlayback(timestamps: { start?: number; end?: number } | undefined, now: number) {
	const { start, end } = timestamps ?? {};
	if (
		start === undefined ||
		end === undefined ||
		!Number.isFinite(start) ||
		!Number.isFinite(end) ||
		end <= start
	) {
		return null;
	}
	const duration = end - start;
	const elapsed = Math.min(duration, Math.max(0, now - start));
	return { elapsed, duration, progress: elapsed / duration };
}

export function formatDuration(milliseconds: number) {
	const seconds = Math.floor(Math.max(0, milliseconds) / 1000);
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
