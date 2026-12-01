<script lang="ts">
	import { untrack } from 'svelte';

	let { value }: { value: string } = $props();

	const uid = $props.id();
	const CELLS = Array.from({ length: 30 }, (_, n) => n % 10);
	const isDigit = (c: string) => c >= '0' && c <= '9';
	const toDigit = (c: string) => (isDigit(c) ? +c : 0);

	type BlurLevel = '' | 'low' | 'high';

	let chars = $derived([...value]);
	let lastDigit = $derived(chars.findLastIndex(isDigit));
	let pos = $state(untrack(() => [...value].map((c) => toDigit(c) + 10)));
	let snapping = $state<boolean[]>([]);
	let blur = $state<BlurLevel[]>([]);
	let intro = $state(true);
	let first = true;

	$effect(() => {
		const nextChars = chars;
		untrack(() => {
			if (first) {
				first = false;
				return;
			}
			intro = false;
			const nextSnap = nextChars.map(() => false);
			const nextBlur: BlurLevel[] = nextChars.map(() => '');
			const nextPos = nextChars.map((c, i) => {
				const target = toDigit(c);
				const cur = pos[i];
				if (cur === undefined) return target + 10;
				const from = ((cur % 10) + 10) % 10;
				let diff = target - from;
				if (diff > 5) diff -= 10;
				if (diff < -4) diff += 10;
				if (diff !== 0) {
					nextBlur[i] = Math.abs(diff) >= 3 ? 'high' : 'low';
				}
				const next = cur + diff;
				if (next < 0 || next > 29) {
					nextSnap[i] = true;
					return target + 10;
				}
				return next;
			});
			snapping = nextSnap;
			pos = nextPos;
			const needsRestart = nextBlur.some((b, i) => b !== '' && blur[i] !== '');
			if (needsRestart) {
				blur = nextChars.map(() => '');
				requestAnimationFrame(() => {
					blur = nextBlur;
				});
			} else {
				blur = nextBlur;
			}
		});
	});

	function recenter(i: number) {
		const cur = pos[i];
		if (cur === undefined || (cur >= 10 && cur <= 19)) return;
		snapping[i] = true;
		pos[i] = (((cur % 10) + 10) % 10) + 10;
	}
</script>

<span class="reel" class:is-intro={intro}>
	<span class="sr-only">{value}</span>
	<svg class="defs" aria-hidden="true">
		<filter id="{uid}-3" x="0%" width="100%" y="-20%" height="140%">
			<feGaussianBlur stdDeviation="0 3" />
		</filter>
		<filter id="{uid}-2" x="0%" width="100%" y="-20%" height="140%">
			<feGaussianBlur stdDeviation="0 1.4" />
		</filter>
		<filter id="{uid}-1" x="0%" width="100%" y="-20%" height="140%">
			<feGaussianBlur stdDeviation="0 0.55" />
		</filter>
	</svg>
	{#each chars as c, i (i)}
		{#if isDigit(c)}
			<span class="col" aria-hidden="true">
				<span
					class="strip"
					class:is-snap={snapping[i]}
					data-blur={blur[i] || undefined}
					style:translate="0 calc({pos[i] ?? toDigit(c) + 10} * -1 * var(--cell))"
					style:--i={i}
					style:--from={toDigit(c)}
					style:--b3="url(#{uid}-3)"
					style:--b2="url(#{uid}-2)"
					style:--b1="url(#{uid}-1)"
					ontransitionend={() => recenter(i)}
					onanimationend={() => {
						if (intro && i === lastDigit) intro = false;
						if (blur[i]) blur[i] = '';
					}}
				>
					{#each CELLS as digit, n (n)}<span>{digit}</span>{/each}
				</span>
			</span>
		{:else}
			<span class="sep" aria-hidden="true">{c}</span>
		{/if}
	{/each}
</span>

<style>
	.reel {
		--cell: 1.25em;
		display: inline-flex;
		align-items: center;
		height: var(--cell);
		line-height: var(--cell);
		font-variant-numeric: tabular-nums;
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.defs {
		position: absolute;
		width: 0;
		height: 0;
	}
	.col {
		height: var(--cell);
		overflow: hidden;
		mask-image: linear-gradient(transparent, #000 10%, #000 90%, transparent);
	}
	.sep {
		display: inline-flex;
		align-items: center;
		height: var(--cell);
	}
	.strip {
		display: flex;
		flex-direction: column;
		transition: translate 480ms cubic-bezier(0.22, 1, 0.36, 1) calc(var(--i) * 35ms);
	}
	.strip.is-snap {
		transition: none;
	}
	.strip > span {
		height: var(--cell);
		text-align: center;
	}
	.reel.is-intro .strip {
		transition: none;
		animation:
			spin-in 1250ms cubic-bezier(0.16, 1, 0.3, 1) calc(80ms + var(--i) * 80ms) backwards,
			blur-high 1250ms calc(80ms + var(--i) * 80ms) backwards;
	}
	@keyframes spin-in {
		from {
			translate: 0 calc(var(--from) * -1 * var(--cell));
		}
	}
	.strip[data-blur='high'] {
		animation: blur-high 480ms calc(var(--i) * 35ms) backwards;
	}
	.strip[data-blur='low'] {
		animation: blur-low 420ms calc(var(--i) * 35ms) backwards;
	}
	@keyframes blur-high {
		0% { filter: var(--b3); }
		32% { filter: var(--b2); }
		60% { filter: var(--b1); }
		82%, 100% { filter: none; }
	}
	@keyframes blur-low {
		0% { filter: var(--b2); }
		42% { filter: var(--b1); }
		75%, 100% { filter: none; }
	}

	@media (prefers-reduced-motion: reduce) {
		.strip {
			transition: none !important;
			animation: none !important;
		}
	}
</style>
