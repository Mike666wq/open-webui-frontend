import { extractSearchTerms } from './search-utils';

export const WORKSPACE_SEARCH_HIGHLIGHT = 'workspace-search-match';

const MAX_RANGES = 400;

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function clearSearchHighlight(name = WORKSPACE_SEARCH_HIGHLIGHT): void {
	if (typeof CSS === 'undefined' || !('highlights' in CSS)) return;
	try {
		CSS.highlights.delete(name);
	} catch {
		/* Older browsers may expose a partial Highlights registry. */
	}
}

const scrollableAncestor = (element: HTMLElement | null): HTMLElement | null => {
	if (!element || typeof window === 'undefined') return null;
	let node: HTMLElement | null = element;
	while (node) {
		const style = window.getComputedStyle(node);
		if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) {
			return node;
		}
		node = node.parentElement;
	}
	return null;
};

/**
 * Highlight query terms in rendered content without mutating component-owned
 * DOM nodes, then bring the first match into view. Uses the CSS Custom
 * Highlight API and falls back to scrolling to the matching text range.
 */
export function highlightSearchInContainer(
	container: HTMLElement | null,
	query: string,
	name = WORKSPACE_SEARCH_HIGHLIGHT
): number {
	clearSearchHighlight(name);
	if (!container || typeof document === 'undefined' || typeof NodeFilter === 'undefined') return 0;
	const terms = extractSearchTerms(query);
	if (!terms.length) return 0;

	const expression = new RegExp(
		terms
			.slice()
			.sort((a, b) => b.length - a.length)
			.map(escapeRegExp)
			.join('|'),
		'gi'
	);
	const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
	const ranges: Range[] = [];
	let firstElement: HTMLElement | null = null;
	let node: Node | null;

	while ((node = walker.nextNode())) {
		const parent = node.parentElement;
		if (!parent) continue;
		if (parent.closest('script, style, .katex-mathml')) continue;
		const text = node.textContent ?? '';
		if (!text) continue;
		expression.lastIndex = 0;
		let match: RegExpExecArray | null;
		while ((match = expression.exec(text))) {
			if (!match[0]) {
				expression.lastIndex += 1;
				continue;
			}
			const range = document.createRange();
			range.setStart(node, match.index);
			range.setEnd(node, match.index + match[0].length);
			ranges.push(range);
			if (!firstElement) firstElement = parent;
			if (ranges.length >= MAX_RANGES) break;
		}
		if (ranges.length >= MAX_RANGES) break;
	}

	if (!ranges.length) return 0;

	if (typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight === 'function') {
		try {
			CSS.highlights.set(name, new Highlight(...ranges));
		} catch {
			/* Highlighting is progressive; scrolling still works below. */
		}
	}

	const firstRange = ranges[0];
	try {
		const rangeRect = firstRange.getBoundingClientRect();
		const root = scrollableAncestor(firstElement);
		if (root && (rangeRect.top || rangeRect.bottom || rangeRect.height)) {
			const rootRect = root.getBoundingClientRect();
			const targetTop =
				rangeRect.top - rootRect.top + root.scrollTop - Math.max(0, rootRect.height / 3);
			root.scrollTop = Math.max(0, targetTop);
			return ranges.length;
		}
	} catch {
		/* Fall back to scrollIntoView below. */
	}
	firstElement?.scrollIntoView({ block: 'center', inline: 'nearest' });
	return ranges.length;
}
