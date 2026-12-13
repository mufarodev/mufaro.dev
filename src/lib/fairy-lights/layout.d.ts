import { type Preset } from './presets.js';
export interface FairyLightsOptions {
	preset?: Preset;
	/** CSS pixels to the lowest resting wire, before pendants. */
	drop?: number;
	strands?: number;
	variation?: number;
	/** One to four hex colors. Short palettes repeat. */
	colors?: readonly string[];
	bulbSize?: number;
	spacing?: number;
	wireColor?: string;
	glow?: number;
	wallLight?: number;
	icicles?: boolean;
	animation?: 'twinkle' | 'chase' | 'steady';
	speed?: number;
	interactive?: boolean;
	entrance?: boolean;
	powered?: boolean;
	position?: 'fixed' | 'absolute' | 'relative';
	zIndex?: number;
	onUnavailable?: (reason: string) => void;
}
/** A pure layout function, usable without a DOM (including by the demo's dial). */
export declare function measureLights(
	width: number,
	options?: FairyLightsOptions,
	reducedMotion?: boolean
): {
	width: number;
	height: number;
	drop: number;
	props: {
		presetKey: number;
		strands: number;
		drop: number;
		variation: number;
		icicles: boolean;
		bulbA: string;
		bulbB: string;
		bulbC: string;
		bulbD: string;
		bulbSize: number;
		bulbSpacing: number;
		pitchRatio: number;
		glow: number;
		spill: number;
		spread: number;
		wireColor: string;
		twinkleMode: 'twinkle' | 'chase' | 'steady';
		speed: number;
		power: number;
		entrance: boolean;
		interactive: boolean;
	};
};
export declare function overlayStyle({ position, zIndex }: FairyLightsOptions): {
	readonly position: 'fixed' | 'absolute' | 'relative';
	readonly top: '0px';
	readonly left: '0px';
	readonly width: '100%';
	readonly height: '0px';
	readonly display: 'block';
	readonly pointerEvents: 'none';
	readonly zIndex: string;
};
