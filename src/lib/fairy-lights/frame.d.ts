import { type FairyLightsOptions } from './layout.js';
export type Frame = {
	width: number;
	dpr: number;
	reduced: boolean;
};
export declare function observeFrame(
	host: HTMLElement,
	publish: (frame: Frame) => void
): () => void;
export declare function frameStyles(
	frame: Frame | undefined,
	options: FairyLightsOptions
): {
	outer: {
		readonly height: string;
		readonly overflow: 'clip';
		readonly position: 'fixed' | 'absolute' | 'relative';
		readonly top: '0px';
		readonly left: '0px';
		readonly width: '100%';
		readonly display: 'block';
		readonly pointerEvents: 'none';
		readonly zIndex: string;
	};
	inner: {
		readonly width: `${number}%`;
		readonly height: `${number}%`;
		readonly transformOrigin: 'top left';
		readonly transform: string;
	};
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
