export type ThemeId = 'rainbow' | 't' | 'l';

export type Rgb = readonly [number, number, number];

export type ThemeConfig = {
	id: ThemeId;
	/** 5 top-to-bottom RGB flag stops (0..255), or null for the default cosine rainbow. */
	stops: readonly [Rgb, Rgb, Rgb, Rgb, Rgb] | null;
	sparks: readonly Rgb[];
	starRgb: readonly string[];
	twinkles: readonly string[];
	sticker: string;
};

const THEMES: Record<ThemeId, ThemeConfig> = {
	rainbow: {
		id: 'rainbow',
		stops: null,
		sparks: [
			[246, 184, 214],
			[255, 244, 201],
			[201, 186, 246],
			[184, 226, 246]
		],
		starRgb: ['255 244 201', '246 184 214', '201 186 246', '184 226 246'],
		twinkles: ['#f6b8d6', '#fff4c9', '#c9baf6', '#b8e2f6', '#f6b8d6', '#fff4c9'],
		sticker: '#f6b8d6'
	},
	t: {
		id: 't',
		stops: [
			[91, 206, 250],
			[245, 169, 184],
			[255, 255, 255],
			[245, 169, 184],
			[91, 206, 250]
		],
		sparks: [
			[91, 206, 250],
			[245, 169, 184],
			[255, 255, 255]
		],
		starRgb: ['255 255 255', '91 206 250', '245 169 184', '91 206 250'],
		twinkles: ['#5bcefa', '#f5a9b8', '#ffffff', '#5bcefa', '#f5a9b8', '#ffffff'],
		sticker: '#5bcefa'
	},
	l: {
		id: 'l',
		stops: [
			[213, 45, 0],
			[255, 154, 86],
			[255, 255, 255],
			[209, 98, 164],
			[163, 2, 98]
		],
		sparks: [
			[213, 45, 0],
			[255, 154, 86],
			[255, 255, 255],
			[209, 98, 164],
			[163, 2, 98]
		],
		starRgb: ['255 255 255', '255 154 86', '209 98 164', '213 45 0'],
		twinkles: ['#ff9a56', '#d162a4', '#ffffff', '#ef7627', '#b55690', '#ff9a56'],
		sticker: '#ff9a56'
	}
};

export function parseTheme(value: string | null | undefined): ThemeId {
	const v = value?.trim().toLowerCase();
	if (v === 't' || v === 'trans') return 't';
	if (v === 'l' || v === 'lesbian') return 'l';
	return 'rainbow';
}

export function getTheme(value: string | null | undefined): ThemeConfig {
	return THEMES[parseTheme(value)];
}
