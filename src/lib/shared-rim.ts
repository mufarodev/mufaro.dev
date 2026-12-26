type DrawableCanvas = HTMLCanvasElement & { requestPaint?: () => void };

type Group = {
	container: HTMLElement;
	nodes: Set<HTMLElement>;
	observer: ResizeObserver;
	raf: number;
};

const groups = new WeakMap<HTMLElement, Group>();

function syncGroup(group: Group) {
	group.raf = 0;
	const base = group.container.getBoundingClientRect();
	if (!base.width || !base.height) return;
	const w = `${base.width.toFixed(1)}px`;
	const h = `${base.height.toFixed(1)}px`;
	for (const node of group.nodes) {
		const rect = node.getBoundingClientRect();
		node.style.setProperty('--dock-w', w);
		node.style.setProperty('--dock-h', h);
		node.style.setProperty('--dock-ox', `${(base.left - rect.left).toFixed(1)}px`);
		node.style.setProperty('--dock-oy', `${(base.top - rect.top).toFixed(1)}px`);
	}
	group.container.closest<DrawableCanvas>('canvas[content="drawable"]')?.requestPaint?.();
}

function scheduleGroup(group: Group) {
	if (!group.raf) group.raf = requestAnimationFrame(() => syncGroup(group));
}

export function sharedRim(node: HTMLElement) {
	const container = node.closest<HTMLElement>('[data-rim-group]');
	if (!container) return {};

	let group = groups.get(container);
	if (!group) {
		const created: Group = {
			container,
			nodes: new Set(),
			observer: new ResizeObserver(() => scheduleGroup(created)),
			raf: 0
		};
		created.observer.observe(container);
		groups.set(container, created);
		group = created;
	}

	group.nodes.add(node);
	group.observer.observe(node);
	scheduleGroup(group);

	return {
		destroy() {
			if (!group) return;
			group.nodes.delete(node);
			group.observer.unobserve(node);
			if (group.nodes.size === 0) {
				cancelAnimationFrame(group.raf);
				group.observer.disconnect();
				groups.delete(container);
			} else {
				scheduleGroup(group);
			}
		}
	};
}
