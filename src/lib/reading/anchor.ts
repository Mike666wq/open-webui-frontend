import type { StoredReadingAnchor } from './position';

/**
 * Visible-text reading anchors. A position is described by the text visible at
 * the top of the scrollport plus its offset from the scrollport top, so width
 * changes, fullscreen reparenting and font reflow keep the same sentence in
 * view instead of relying on a brittle scrollTop number.
 */
export type ReadingAnchor = StoredReadingAnchor & {
	/** Original DOM text node when captured in memory, used for fast restore. */
	node?: Text;
	nodeOffset?: number;
};

type AnchorLine = Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right' | 'width' | 'height'>;

type AnchorCandidate = { anchor: ReadingAnchor; box: AnchorLine };

export const READING_LAYER_EVENT = 'owui:reading-layer';

export type ReadingLayerDetail = {
	phase: 'before' | 'after';
	node?: Node | null;
	prepared?: boolean;
};

export function notifyReadingLayer(
	node: Node | null | undefined,
	phase: ReadingLayerDetail['phase'],
	prepared = false
) {
	if (typeof document === 'undefined') return;
	const target = node ?? document.documentElement;
	document.dispatchEvent(
		new CustomEvent<ReadingLayerDetail>(READING_LAYER_EVENT, {
			detail: { phase, node: target, prepared }
		})
	);
}

/** Call before fullscreen/focus-mode state changes to capture the pre-change layout. */
export function prepareReadingLayerChange() {
	notifyReadingLayer(typeof document === 'undefined' ? null : document.documentElement, 'before', true);
}

/** Call after a non-reparenting layout change (toolbar/navigation chrome) is applied. */
export function completeReadingLayerChange() {
	notifyReadingLayer(typeof document === 'undefined' ? null : document.documentElement, 'after');
}

/** First line fragment visible inside [viewTop, viewBottom], preferring a full line. */
export function pickVisibleLine<T extends AnchorLine>(
	rects: Iterable<T>,
	viewTop: number,
	viewBottom: number
): T | null {
	let first: T | null = null;
	for (const rect of rects) {
		if (!rect || rect.height <= 0 || rect.width <= 0) continue;
		if (rect.bottom <= viewTop + 0.5 || rect.top >= viewBottom - 0.5) continue;
		if (!first) first = rect;
		if (rect.top >= viewTop - 0.5) return rect;
	}
	return first;
}

/** Exact quote plus the preceding text, used to disambiguate repeated phrases. */
export function findQuoteIndex(text: string, quote: string, prefix = ''): number {
	if (!quote) return -1;
	let from = 0;
	while (from <= text.length - quote.length) {
		const index = text.indexOf(quote, from);
		if (index === -1) return -1;
		if (!prefix || index < prefix.length || text.slice(index - prefix.length, index) === prefix) {
			return index;
		}
		from = index + 1;
	}
	return -1;
}

export function anchorScrollTarget(input: {
	currentOffset: number;
	desiredOffset: number;
	currentScrollTop: number;
	maxScrollTop: number;
}): number {
	const target = input.currentScrollTop + input.currentOffset - input.desiredOffset;
	return Math.max(0, Math.min(input.maxScrollTop, target));
}

export function fallbackScrollTarget(anchor: StoredReadingAnchor, maxScrollTop: number): number {
	const byProgress =
		maxScrollTop > 0 ? Math.max(0, Math.min(1, anchor.progress)) * maxScrollTop : 0;
	if (anchor.progress > 0) return byProgress;
	return Math.max(0, Math.min(anchor.scrollTop, maxScrollTop));
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function charRange(node: Text, index: number): Range {
	const range = document.createRange();
	const start = Math.max(0, Math.min(node.data.length - 1, index));
	const end = Math.min(node.data.length, start + 1);
	range.setStart(node, start);
	range.setEnd(node, end);
	return range;
}

function charBox(node: Text, index: number): DOMRect | null {
	if (!node.data.length) return null;
	const rect = charRange(node, index).getBoundingClientRect();
	if (rect.height <= 0 || rect.width <= 0) return null;
	return rect;
}

function nodeTextOffset(root: HTMLElement, target: Text, charIndex: number): number {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	let total = 0;
	let node = walker.nextNode() as Text | null;
	while (node) {
		if (node === target) return total + charIndex;
		total += node.data.length;
		node = walker.nextNode() as Text | null;
	}
	return -1;
}

function usableIndex(node: Text, index: number): number {
	const length = node.data.length;
	if (!length) return -1;
	const start = Math.max(0, Math.min(length - 1, Math.round(index)));
	const check = (index: number) => {
		if (index < 0 || index >= length) return false;
		if (/\s/.test(node.data[index])) return false;
		return !!charBox(node, index);
	};
	if (check(start)) return start;
	for (let distance = 1; distance < 18; distance++) {
		if (check(start + distance)) return start + distance;
		if (check(start - distance)) return start - distance;
	}
	return -1;
}

function isAnchorableText(node: Text, root: HTMLElement): boolean {
	const parent = node.parentElement;
	if (!parent || !root.contains(parent)) return false;
	if (
		parent.closest(
			'[hidden], [aria-hidden="true"], script, style, noscript, template, button, [role="button"], [role="tab"], [role="menuitem"], textarea, input, select, .katex, .katex-display, mjx-container, math, annotation, svg'
		)
	) {
		return false;
	}
	let element: HTMLElement | null = parent;
	while (element) {
		const style = getComputedStyle(element);
		if (
			style.display === 'none' ||
			style.visibility === 'hidden' ||
			style.position === 'sticky' ||
			style.position === 'fixed'
		) {
			return false;
		}
		if (element === root) break;
		element = element.parentElement;
	}
	return true;
}

type CaretDocument = Document & {
	caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
	caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

function caretAtPoint(x: number, y: number): { node: Text; offset: number } | null {
	if (typeof document === 'undefined') return null;
	const doc = document as CaretDocument;
	if (typeof doc.caretPositionFromPoint === 'function') {
		const position = doc.caretPositionFromPoint(x, y);
		if (position?.offsetNode?.nodeType === Node.TEXT_NODE) {
			return { node: position.offsetNode as Text, offset: position.offset };
		}
	}
	if (typeof doc.caretRangeFromPoint === 'function') {
		const range = doc.caretRangeFromPoint(x, y);
		if (range?.startContainer?.nodeType === Node.TEXT_NODE) {
			return { node: range.startContainer as Text, offset: range.startOffset };
		}
	}
	return null;
}

function buildCandidate(
	node: Text,
	rawIndex: number,
	container: HTMLElement,
	contentRoot: HTMLElement,
	viewTop: number,
	viewBottom: number,
	scrollTop: number,
	maxScrollTop: number
): AnchorCandidate | null {
	if (!contentRoot.contains(node) || !container.contains(node)) return null;
	if (!isAnchorableText(node, contentRoot)) return null;
	const index = usableIndex(node, rawIndex);
	if (index < 0) return null;
	const box = charBox(node, index);
	if (!box) return null;
	if (node.data.slice(index, index + 48).replace(/\s/g, '').length < 5) return null;
	if (box.bottom <= viewTop + 1 || box.top >= viewBottom - 1) return null;
	// Do not anchor a clipped sliver above the reading viewport; choose the
	// first text line that actually starts inside the visible scroll area.
	if (box.top < viewTop - 4) return null;
	if (box.right <= container.getBoundingClientRect().left + 1) return null;
	if (box.left >= container.getBoundingClientRect().right - 1) return null;
	return {
		box,
		anchor: {
			quote: node.data.slice(index, index + 48),
			prefix: node.data.slice(Math.max(0, index - 24), index),
			// Viewport-relative (window) offset: fullscreen chrome or bars moving
			// must not shift the sentence on screen, even when scroll is clamped at
			// the document bottom.
			offset: Math.round(box.top * 100) / 100,
			progress: maxScrollTop > 0 ? clamp(scrollTop / maxScrollTop, 0, 1) : 0,
			scrollTop: Math.max(0, Math.round(scrollTop)),
			node,
			nodeOffset: index
		}
	};
}

function captureFromPoints(
	container: HTMLElement,
	contentRoot: HTMLElement,
	viewTop: number,
	viewBottom: number,
	scrollTop: number,
	maxScrollTop: number
): AnchorCandidate | null {
	const contentRect = contentRoot.getBoundingClientRect();
	const containerRect = container.getBoundingClientRect();
	const left = Math.max(
		contentRect.width > 0 ? contentRect.left : containerRect.left,
		containerRect.left
	);
	const right = Math.min(
		contentRect.width > 0 ? contentRect.right : containerRect.right,
		containerRect.right
	);
	const width = right - left;
	const height = viewBottom - viewTop;
	if (width < 2 || height < 2) return null;
	const xs = [
		left + Math.min(6, width / 4),
		left + width * 0.25,
		left + width * 0.5,
		left + width * 0.75,
		right - Math.min(6, width / 4)
	];
	const offsets = Array.from(
		new Set([
			2,
			Math.min(18, height * 0.08),
			Math.min(56, height * 0.22)
		])
	).filter((offset) => offset < height - 1);
	let best: AnchorCandidate | null = null;
	for (const offset of offsets) {
		const y = viewTop + Math.max(0, offset);
		for (const x of xs) {
			if (x < containerRect.left || x > containerRect.right) continue;
			const caret = caretAtPoint(x, y);
			if (!caret) continue;
			const candidate = buildCandidate(
				caret.node,
				caret.offset,
				container,
				contentRoot,
				viewTop,
				viewBottom,
				scrollTop,
				maxScrollTop
			);
			if (!candidate) continue;
			if (
				!best ||
				candidate.box.top < best.box.top - 1 ||
				(Math.abs(candidate.box.top - best.box.top) <= 1 && candidate.box.left < best.box.left)
			) {
				best = candidate;
			}
		}
	}
	return best;
}

function indexForLine(node: Text, line: AnchorLine): number {
	let low = 0;
	let high = node.data.length - 1;
	let answer = -1;
	while (low <= high) {
		const middle = (low + high) >> 1;
		const box = charBox(node, middle);
		if (box && box.bottom > line.top + 0.5) {
			answer = middle;
			high = middle - 1;
		} else {
			low = middle + 1;
		}
	}
	if (answer < 0) return -1;
	if (usableIndex(node, answer) >= 0) return answer;
	for (let index = answer; index < Math.min(node.data.length, answer + 24); index++) {
		if (usableIndex(node, index) >= 0) return index;
	}
	return answer;
}

function captureByWalk(
	container: HTMLElement,
	contentRoot: HTMLElement,
	viewTop: number,
	viewBottom: number,
	scrollTop: number,
	maxScrollTop: number
): AnchorCandidate | null {
	const walker = document.createTreeWalker(contentRoot, NodeFilter.SHOW_TEXT);
	let node = walker.nextNode() as Text | null;
	while (node) {
		if (node.data.trim()) {
			if (isAnchorableText(node, contentRoot)) {
				const range = document.createRange();
				range.selectNodeContents(node);
				const line = pickVisibleLine(range.getClientRects(), viewTop, viewBottom);
				if (line) {
					const caret = caretAtPoint(
						line.left + Math.min(2, line.width / 2),
						line.top + line.height / 2
					);
					if (caret && contentRoot.contains(caret.node)) {
						const candidate = buildCandidate(
							caret.node,
							caret.offset,
							container,
							contentRoot,
							viewTop,
							viewBottom,
							scrollTop,
							maxScrollTop
						);
						if (candidate) return candidate;
					}
					const index = indexForLine(node, line);
					if (index >= 0) {
						const candidate = buildCandidate(
							node,
							index,
							container,
							contentRoot,
							viewTop,
							viewBottom,
							scrollTop,
							maxScrollTop
						);
						if (candidate) return candidate;
					}
				}
			}
		}
		node = walker.nextNode() as Text | null;
	}
	return null;
}

export function captureReadingAnchor(
	container: HTMLElement | null | undefined,
	contentRoot?: HTMLElement | null
): ReadingAnchor | null {
	if (!container || typeof document === 'undefined') return null;
	const root = contentRoot ?? (container.querySelector('.ProseMirror') as HTMLElement | null) ?? container;
	const containerRect = container.getBoundingClientRect();
	const containerTop = containerRect.top + container.clientTop;
	const containerBottom = containerTop + container.clientHeight;
	const windowHeight = typeof window !== 'undefined' ? window.innerHeight : containerBottom;
	let viewTop = Math.max(containerTop, 0);
	let viewBottom = Math.min(containerBottom, windowHeight);
	if (viewBottom - viewTop < 2) {
		viewTop = containerTop;
		viewBottom = containerBottom;
	}
	if (viewBottom - viewTop < 2) return null;
	const scrollTop = container.scrollTop;
	const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
	const candidate =
		captureFromPoints(container, root, viewTop, viewBottom, scrollTop, maxScrollTop) ??
		captureByWalk(container, root, viewTop, viewBottom, scrollTop, maxScrollTop);
	if (!candidate) return null;
	const anchor = candidate.anchor;
	if (anchor.node && anchor.nodeOffset !== undefined) {
		const charOffset = nodeTextOffset(root, anchor.node, anchor.nodeOffset);
		if (charOffset >= 0) anchor.charOffset = charOffset;
	}
	return anchor;
}

function resolveAnchorRange(
	container: HTMLElement,
	contentRoot: HTMLElement,
	anchor: StoredReadingAnchor
): { node: Text; index: number; range: Range; box: DOMRect } | null {
	const matchesNode = (node: Text | undefined, index: number | undefined): boolean => {
		if (!node || index === undefined || !node.isConnected) return false;
		if (!contentRoot.contains(node) || !container.contains(node)) return false;
		if (!Number.isFinite(index) || index < 0 || index >= node.data.length) return false;
		return node.data.slice(index, index + anchor.quote.length) === anchor.quote;
	};
	if (matchesNode(anchor.node, anchor.nodeOffset)) {
		const node = anchor.node as Text;
		const index = anchor.nodeOffset as number;
		const box = charBox(node, index);
		if (box) {
			return { node, index, range: charRange(node, index), box };
		}
	}
	const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
	const expectedTarget = fallbackScrollTarget(anchor, maxScrollTop);
	let best: {
		node: Text;
		index: number;
		range: Range;
		box: DOMRect;
		score: number;
		charOffset: number;
	} | null = null;
	const walker = document.createTreeWalker(contentRoot, NodeFilter.SHOW_TEXT);
	let node = walker.nextNode() as Text | null;
	let textOffset = 0;
	while (node) {
		const nodeStart = textOffset;
		textOffset += node.data.length;
		if (node.data.length >= anchor.quote.length && node.data.includes(anchor.quote)) {
			const parent = node.parentElement;
			if (
				parent &&
				!parent.closest('[hidden], [aria-hidden="true"], script, style, noscript, template') &&
				isAnchorableText(node, contentRoot)
			) {
				let from = 0;
				while (from <= node.data.length - anchor.quote.length) {
					const index = findQuoteIndex(node.data.slice(from), anchor.quote, anchor.prefix);
					if (index === -1) break;
					const absolute = from + index;
					const box = charBox(node, absolute);
					if (box) {
						const charOffset = nodeStart + absolute;
						if (
							anchor.charOffset !== undefined &&
							charOffset === anchor.charOffset
						) {
							return {
								node,
								index: absolute,
								range: charRange(node, absolute),
								box
							};
						}
						const target = anchorScrollTarget({
							currentOffset: box.top,
							desiredOffset: anchor.offset,
							currentScrollTop: container.scrollTop,
							maxScrollTop
						});
						let score = Math.abs(target - expectedTarget);
						if (anchor.charOffset !== undefined) {
							score += Math.abs(charOffset - anchor.charOffset) * 0.001;
						}
						if (!best || score < best.score) {
							best = {
								node,
								index: absolute,
								range: charRange(node, absolute),
								box,
								score,
								charOffset
							};
						}
					}
					from = absolute + 1;
				}
			}
		}
		node = walker.nextNode() as Text | null;
	}
	if (!best) return null;
	return { node: best.node, index: best.index, range: best.range, box: best.box };
}

export function restoreReadingAnchor(
	container: HTMLElement | null | undefined,
	contentRoot: HTMLElement | null | undefined,
	anchor: StoredReadingAnchor
): { ok: boolean; targetTop: number } {
	if (!container || !anchor) return { ok: false, targetTop: 0 };
	if (typeof document === 'undefined') return { ok: false, targetTop: 0 };
	const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
	const root = contentRoot ?? (container.querySelector('.ProseMirror') as HTMLElement | null) ?? container;
	const resolved = resolveAnchorRange(container, root, anchor);
	if (!resolved) {
		const targetTop = fallbackScrollTarget(anchor, maxScrollTop);
		if (Math.abs(targetTop - container.scrollTop) > 0.25) container.scrollTop = targetTop;
		return { ok: false, targetTop };
	}
	const box = resolved.box;
	const containerRect = container.getBoundingClientRect();
	const windowHeight =
		typeof window !== 'undefined' ? window.innerHeight : containerRect.bottom;
	const visibleBottom = Math.min(containerRect.bottom, windowHeight);
	// Keep the anchor at its window-relative position. If chrome shifts the
	// scrollport down, the anchored line may sit just above its clip edge, but
	// the rest of the paragraph stays at the exact same place on screen. Only
	// clamp against the bottom edge so the line never leaves the viewport.
	const desiredOffset = clamp(
		anchor.offset,
		0,
		Math.max(0, visibleBottom - box.height)
	);
	const targetTop = anchorScrollTarget({
		currentOffset: box.top,
		desiredOffset,
		currentScrollTop: container.scrollTop,
		maxScrollTop
	});
	if (Math.abs(targetTop - container.scrollTop) > 0.25) {
		container.scrollTop = targetTop;
	}
	return { ok: true, targetTop };
}

export interface ReadingKeeperOptions {
	getContainer: () => HTMLElement | null | undefined;
	getContent?: () => HTMLElement | null | undefined;
	getKey: () => string;
	onSettled?: () => void;
	settleMs?: number;
}

export interface ReadingKeeper {
	connect(): void;
	setKey(key: string): void;
	capture(): ReadingAnchor | null;
	restore(anchor?: StoredReadingAnchor | null, fallbackScrollTop?: number | null): void;
	refresh(): void;
	cancel(): void;
	isRestoring(): boolean;
	lastAnchor(): ReadingAnchor | null;
	destroy(): void;
}

type PendingRestore = {
	key: string;
	anchor: StoredReadingAnchor | null;
	fallbackScrollTop: number | null;
	deadline: number;
	raf: number;
	appliedOnce: boolean;
	lastAppliedAt: number;
	lastSetTop: number;
};

const SCROLL_KEYS = new Set([
	'PageDown',
	'PageUp',
	'ArrowDown',
	'ArrowUp',
	'Home',
	'End',
	' '
]);

export function createReadingKeeper(options: ReadingKeeperOptions): ReadingKeeper {
	if (typeof window === 'undefined' || typeof document === 'undefined') {
		return {
			connect() {},
			setKey() {},
			capture: () => null,
			restore() {},
			refresh() {},
			cancel() {},
			isRestoring: () => false,
			lastAnchor: () => null,
			destroy() {}
		};
	}
	let key = '';
	let lastAnchor: ReadingAnchor | null = null;
	let pending: PendingRestore | null = null;
	let pendingLayerAnchor: ReadingAnchor | null = null;
	let layerPreparedAt = 0;
	let destroyed = false;
	let attachedContainer: HTMLElement | null = null;
	let observedContent: HTMLElement | null = null;
	let documentLayerListening = false;
	let resizeObserver: ResizeObserver | null = null;
	let lastWidth: number | null = null;
	let lastHeight: number | null = null;
	let lastContentWidth: number | null = null;
	let lastContentHeight: number | null = null;
	let lastUserInputAt = 0;
	let lastProgrammaticAt = 0;
	let lastProgrammaticTop = 0;
	let lastLayoutAt = 0;
	let captureTimer: number | null = null;
	const settleMs = options.settleMs ?? 650;

	const container = () => options.getContainer() ?? null;
	const content = () => options.getContent?.() ?? container();

	const clearPending = () => {
		if (!pending) return;
		if (pending.raf) cancelAnimationFrame(pending.raf);
		pending = null;
	};

	const syncKey = () => {
		const next = options.getKey();
		if (next !== key) {
			clearPending();
			key = next;
			lastAnchor = null;
			pendingLayerAnchor = null;
			layerPreparedAt = 0;
		}
		return key;
	};

	const isEditableTarget = (target: EventTarget | null) => {
		const element = target as HTMLElement | null;
		if (!element) return false;
		return (
			element.isContentEditable ||
			/^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName) ||
			!!element.closest?.('[contenteditable="true"]')
		);
	};

	const applyPending = () => {
		if (!pending) return;
		const active = pending;
		if (destroyed || options.getKey() !== active.key) {
			clearPending();
			return;
		}
		const scrollEl = container();
		if (!scrollEl) return;
		const root = content() ?? scrollEl;
		active.lastAppliedAt = performance.now();
		if (active.anchor) {
			restoreReadingAnchor(scrollEl, root, active.anchor);
		} else {
			const maxScrollTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
			const target = Math.max(
				0,
				Math.min(active.fallbackScrollTop ?? 0, maxScrollTop)
			);
			if (Math.abs(target - scrollEl.scrollTop) > 0.25) scrollEl.scrollTop = target;
		}
		active.lastSetTop = scrollEl.scrollTop;
		lastProgrammaticTop = scrollEl.scrollTop;
		lastProgrammaticAt = performance.now();
		active.appliedOnce = true;
	};

	const finishPending = (notify: boolean) => {
		if (!pending) return;
		clearPending();
		if (notify && !destroyed) {
			if (!lastAnchor) capture();
			try {
				options.onSettled?.();
			} catch {
				// Keeping the restored viewport matters more than a persistence callback.
			}
		}
	};

	const cancel = () => {
		clearPending();
	};

	const capture = () => {
		syncKey();
		const scrollEl = container();
		if (!scrollEl) return null;
		const anchor = captureReadingAnchor(scrollEl, content());
		if (anchor) {
			lastAnchor = anchor;
		}
		return anchor;
	};

	const restore = (
		anchor?: StoredReadingAnchor | null,
		fallbackScrollTop?: number | null
	) => {
		syncKey();
		clearPending();
		const chosen = anchor === undefined ? lastAnchor : anchor;
		if (anchor === null) lastAnchor = null;
		else if (anchor) lastAnchor = anchor;
		if (!chosen && (fallbackScrollTop === null || fallbackScrollTop === undefined)) {
			lastAnchor = null;
			return;
		}
		const activeKey = options.getKey();
		key = activeKey;
		pending = {
			key: activeKey,
			anchor: chosen,
			fallbackScrollTop:
				fallbackScrollTop ?? (chosen ? chosen.scrollTop : null),
			deadline: performance.now() + settleMs,
			raf: 0,
			appliedOnce: false,
			lastAppliedAt: 0,
			lastSetTop: 0
		};
		const tick = () => {
			if (!pending) return;
			const current = pending;
			if (destroyed || options.getKey() !== current.key) {
				finishPending(false);
				return;
			}
			applyPending();
			if (pending !== current) return;
			if (performance.now() < current.deadline) {
				current.raf = requestAnimationFrame(tick);
			} else {
				finishPending(true);
			}
		};
		const current = pending;
		current.raf = requestAnimationFrame(tick);
		const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
		if (fonts?.ready) {
			void fonts.ready.then(() => {
				if (pending === current && !destroyed) applyPending();
			});
		}
	};

	const refresh = () => {
		if (pending) applyPending();
		else attach();
	};

	const onScroll = () => {
		const scrollEl = container();
		if (!scrollEl) return;
		// Layout changes (orientation, fullscreen, font size) can change scrollTop
		// on their own. Only explicit user intent cancels a pending restore; any
		// scroll during the restore window is part of re-aligning the anchor.
		const now = performance.now();
		if (pending) {
			const layoutEvent = now - lastLayoutAt < 260;
			if (
				!layoutEvent &&
				Math.abs(scrollEl.scrollTop - pending.lastSetTop) > 2
			) {
				// An explicit scroll (for example a script, outline jump or
				// restored scrollbar drag) must win over a pending restore.
				clearPending();
			} else {
				return;
			}
		}
		if (
			now - lastProgrammaticAt < 220 &&
			Math.abs(scrollEl.scrollTop - lastProgrammaticTop) <= 2
		) {
			return;
		}
		if (captureTimer) window.clearTimeout(captureTimer);
		captureTimer = window.setTimeout(() => {
			captureTimer = null;
			if (!pending && !destroyed && options.getKey() === key) capture();
		}, 140);
	};

	const onUserInput = () => {
		lastUserInputAt = performance.now();
		if (pending) clearPending();
	};

	const onKeyDown = (event: KeyboardEvent) => {
		if (isEditableTarget(event.target)) {
			if (pending) clearPending();
			return;
		}
		if (!SCROLL_KEYS.has(event.key)) return;
		if (pending) onUserInput();
		else lastUserInputAt = performance.now();
	};

	const onBeforeInput = (event: Event) => {
		if (pending && isEditableTarget(event.target)) clearPending();
	};

	const attach = () => {
		if (destroyed) return;
		const scrollEl = container();
		if (scrollEl !== attachedContainer) {
			if (attachedContainer) {
				attachedContainer.removeEventListener('scroll', onScroll);
				attachedContainer.removeEventListener('wheel', onUserInput);
				attachedContainer.removeEventListener('touchstart', onUserInput);
				attachedContainer.removeEventListener('touchmove', onUserInput);
				attachedContainer.removeEventListener('pointerdown', onUserInput);
				attachedContainer.removeEventListener('input', onBeforeInput);
				attachedContainer.removeEventListener('beforeinput', onBeforeInput);
				resizeObserver?.disconnect();
				observedContent = null;
				lastWidth = null;
				lastHeight = null;
				lastContentWidth = null;
				lastContentHeight = null;
			}
			attachedContainer = scrollEl;
			if (scrollEl) {
				scrollEl.addEventListener('scroll', onScroll, { passive: true });
				scrollEl.addEventListener('wheel', onUserInput, { passive: true });
				scrollEl.addEventListener('touchstart', onUserInput, { passive: true });
				scrollEl.addEventListener('touchmove', onUserInput, { passive: true });
				scrollEl.addEventListener('pointerdown', onUserInput, { passive: true });
				scrollEl.addEventListener('input', onBeforeInput);
				scrollEl.addEventListener('beforeinput', onBeforeInput);
				if (typeof ResizeObserver !== 'undefined') {
					resizeObserver = resizeObserver ?? new ResizeObserver(onResize);
					resizeObserver.observe(scrollEl);
					lastWidth = scrollEl.clientWidth;
					lastHeight = scrollEl.clientHeight;
				}
			}
		}
		const root = content();
		if (root && root !== attachedContainer && root !== observedContent) {
			if (observedContent) resizeObserver?.unobserve(observedContent);
			observedContent = root;
			if (resizeObserver) {
				resizeObserver.observe(root);
				const rect = root.getBoundingClientRect();
				lastContentWidth = rect.width;
				lastContentHeight = rect.height;
			}
		}
		if (!documentLayerListening) {
			document.addEventListener(READING_LAYER_EVENT, onLayerEvent as EventListener);
			window.addEventListener('keydown', onKeyDown);
			documentLayerListening = true;
		}
	};

	const onResize = () => {
		if (destroyed) return;
		const scrollEl = container();
		if (!scrollEl) return;
		const root = content();
		const width = scrollEl.clientWidth;
		const height = scrollEl.clientHeight;
		const rootRect = root?.getBoundingClientRect();
		const widthChanged = lastWidth !== null && Math.abs(width - lastWidth) > 0.5;
		const heightChanged = lastHeight !== null && Math.abs(height - lastHeight) > 0.5;
		const contentWidthChanged =
			lastContentWidth !== null &&
			!!rootRect &&
			Math.abs(rootRect.width - lastContentWidth) > 0.5;
		const contentHeightChanged =
			lastContentHeight !== null &&
			!!rootRect &&
			Math.abs(rootRect.height - lastContentHeight) > 2;
		lastWidth = width;
		lastHeight = height;
		const layoutChanged =
			widthChanged || heightChanged || contentWidthChanged || contentHeightChanged;
		if (rootRect) {
			lastContentWidth = rootRect.width;
			lastContentHeight = rootRect.height;
		}
		if (layoutChanged) lastLayoutAt = performance.now();
		if (pending) {
			if (layoutChanged) {
				pending.deadline = Math.max(pending.deadline, performance.now() + 300);
				applyPending();
			}
			return;
		}
		if (!layoutChanged) return;
		syncKey();
		if (!lastAnchor || options.getKey() !== key) return;
		const now = performance.now();
		if (now - lastUserInputAt < 220) return;
		const active = document.activeElement as HTMLElement | null;
		if (
			root &&
			active &&
			root.contains(active) &&
			(active.isContentEditable || /^(INPUT|TEXTAREA)$/.test(active.tagName))
		) {
			return;
		}
		restore(lastAnchor);
	};

	const onLayerEvent = (event: Event) => {
		if (destroyed) return;
		lastLayoutAt = performance.now();
		const detail = (event as CustomEvent<ReadingLayerDetail>).detail;
		if (!detail) return;
		const scrollEl = container();
		if (!scrollEl) return;
		const node = detail.node;
		if (
			node &&
			node !== document &&
			typeof (node as Element).contains === 'function' &&
			!node.contains(scrollEl)
		) {
			return;
		}
		if (detail.phase === 'before') {
			const now = performance.now();
			if (!detail.prepared && pendingLayerAnchor && now - layerPreparedAt < 400) return;
			syncKey();
			pendingLayerAnchor = capture() ?? lastAnchor;
			layerPreparedAt = detail.prepared ? now : 0;
			return;
		}
		const anchor = pendingLayerAnchor ?? lastAnchor;
		pendingLayerAnchor = null;
		layerPreparedAt = 0;
		restore(anchor);
	};

	const connect = () => {
		if (destroyed) return;
		syncKey();
		attach();
	};

	const setKey = (nextKey: string) => {
		if (nextKey === key) return;
		clearPending();
		if (captureTimer) window.clearTimeout(captureTimer);
		key = nextKey;
		lastAnchor = null;
		pendingLayerAnchor = null;
		layerPreparedAt = 0;
	};

	const lastAnchorGetter = () => {
		syncKey();
		return lastAnchor;
	};

	const destroy = () => {
		if (destroyed) return;
		destroyed = true;
		clearPending();
		if (captureTimer) window.clearTimeout(captureTimer);
		if (attachedContainer) {
			attachedContainer.removeEventListener('scroll', onScroll);
			attachedContainer.removeEventListener('wheel', onUserInput);
			attachedContainer.removeEventListener('touchstart', onUserInput);
			attachedContainer.removeEventListener('touchmove', onUserInput);
			attachedContainer.removeEventListener('pointerdown', onUserInput);
			attachedContainer.removeEventListener('input', onBeforeInput);
			attachedContainer.removeEventListener('beforeinput', onBeforeInput);
		}
		resizeObserver?.disconnect();
		resizeObserver = null;
		if (documentLayerListening) {
			document.removeEventListener(READING_LAYER_EVENT, onLayerEvent as EventListener);
			window.removeEventListener('keydown', onKeyDown);
			documentLayerListening = false;
		}
	};

	return {
		connect,
		setKey,
		capture,
		restore,
		refresh,
		cancel,
		isRestoring: () => !!pending,
		lastAnchor: lastAnchorGetter,
		destroy
	};
}
