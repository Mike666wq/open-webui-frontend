import { notifyReadingLayer } from '$lib/reading/anchor';

/** Move an expanded reader outside clipped panes without remounting its editor. */
export function focusLayer(node: HTMLElement, expanded: boolean) {
	let marker: Comment | null = null;
	let active: HTMLElement | null = null;
	let inerted = new Map<HTMLElement, boolean>();
	let overflow = '';
	const restoreInert = () => {
		for (const [element, previous] of inerted) {
			if (element.isConnected) element.inert = previous;
		}
		inerted.clear();
	};
	function update(value: boolean) {
		if (value && !marker) {
			notifyReadingLayer(node, 'before');
			active = document.activeElement as HTMLElement;
			marker = document.createComment('reader-position');
			node.before(marker);
			document.body.append(node);
			for (const child of Array.from(document.body.children)) {
				if (!(child instanceof HTMLElement) || child === node) continue;
				if (['STYLE', 'SCRIPT', 'LINK', 'TEMPLATE'].includes(child.tagName)) continue;
				inerted.set(child, child.inert);
				child.inert = true;
			}
			const app = document.querySelector<HTMLElement>('.owui-mist-app');
			if (app && app !== node && !node.contains(app) && !inerted.has(app)) {
				inerted.set(app, app.inert);
				app.inert = true;
			}
			overflow = document.body.style.overflow;
			document.body.style.overflow = 'hidden';
			node.tabIndex = -1;
			node.focus({ preventScroll: true });
			notifyReadingLayer(node, 'after');
		} else if (!value && marker) {
			notifyReadingLayer(node, 'before');
			restoreInert();
			document.body.style.overflow = overflow;
			marker.replaceWith(node);
			marker = null;
			if (active?.isConnected) active.focus({ preventScroll: true });
			notifyReadingLayer(node, 'after');
		}
	}
	update(expanded);
	return {
		update,
		destroy() {
			update(false);
		}
	};
}
