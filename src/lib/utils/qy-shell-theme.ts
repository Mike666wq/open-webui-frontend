/**
 * Qiyue shell palette bridge for overlays that render outside the shell DOM
 * (modals are portalled to <body>). The shell thread owns the
 * `--qy-shell-*` contract on `[data-qy-shell]` or the document root; these
 * helpers copy those resolved values onto our own overlay root so the search
 * and settings panels stay in sync with the active Qiyue scene/paper.
 */
export const QY_SHELL_TOKENS = [
	'--qy-shell-bg',
	'--qy-shell-ink',
	'--qy-shell-muted',
	'--qy-shell-line',
	'--qy-shell-accent'
] as const;

export type QyShellToken = (typeof QY_SHELL_TOKENS)[number];
export type QyShellTokenMap = Partial<Record<QyShellToken, string>>;

export type QyStyleReader = {
	getPropertyValue(property: string): string;
};

export function collectQyShellTokens(
	elements: Array<Element | null | undefined>,
	getStyle: (element: Element) => QyStyleReader | null | undefined
): QyShellTokenMap {
	const tokens: QyShellTokenMap = {};
	for (const token of QY_SHELL_TOKENS) {
		for (const element of elements) {
			if (!element) continue;
			const value = getStyle(element)?.getPropertyValue(token)?.trim();
			if (value) {
				tokens[token] = value;
				break;
			}
		}
	}
	return tokens;
}

export function resolveQyShellTokens(doc: Document): QyShellTokenMap {
	if (typeof doc?.defaultView?.getComputedStyle !== 'function') return {};
	const getStyle = (element: Element) =>
		doc.defaultView?.getComputedStyle(element as unknown as Element) ?? null;
	const shells = Array.from(doc.querySelectorAll('[data-qy-shell]')).reverse();
	return collectQyShellTokens([...shells, doc.body, doc.documentElement], getStyle);
}

type TokenStyle = Pick<CSSStyleDeclaration, 'getPropertyValue' | 'setProperty' | 'removeProperty'>;

export function applyQyShellTokens(
	node: Pick<HTMLElement, 'style'> & { style: TokenStyle },
	tokens: QyShellTokenMap
): void {
	for (const token of QY_SHELL_TOKENS) {
		const value = tokens[token];
		if (value) {
			if (node.style.getPropertyValue(token) !== value) node.style.setProperty(token, value);
		} else if (node.style.getPropertyValue(token)) {
			node.style.removeProperty(token);
		}
	}
}

/**
 * Svelte action: keep the overlay root's `--qy-shell-*` variables aligned
 * with the Qiyue shell as the scene, paper or theme changes.
 */
export function qyShellTheme(node: HTMLElement) {
	if (typeof window === 'undefined' || typeof document === 'undefined') {
		return { update: () => {}, destroy: () => {} };
	}
	const doc = node.ownerDocument;
	const win = doc.defaultView ?? window;
	let frame = 0;
	const observedShells = new WeakSet<Element>();

	// These stay function declarations so they are hoisted: `apply()` runs
	// during setup and reaches `observer.observe`/`schedule`, so any `const`
	// binding declared further down would still be in its temporal dead zone.
	// That regression threw `Cannot access 'observer' before initialization` on
	// every overlay mount and left search/settings unresponsive.
	function watchShells() {
		for (const shell of Array.from(doc.querySelectorAll('[data-qy-shell]'))) {
			if (observedShells.has(shell)) continue;
			observedShells.add(shell);
			observer.observe(shell, {
				attributes: true,
				attributeFilter: ['class', 'style', 'data-qy-shell', 'data-qy-scene', 'data-qy-material']
			});
		}
	}

	function apply() {
		frame = 0;
		if (!node.isConnected) return;
		watchShells();
		applyQyShellTokens(node, resolveQyShellTokens(doc));
	}

	function schedule() {
		if (frame) return;
		if (typeof win.requestAnimationFrame === 'function') {
			frame = win.requestAnimationFrame(apply);
		} else {
			frame = setTimeout(apply, 16) as unknown as number;
		}
	}

	const observer = new MutationObserver(schedule);

	apply();

	const rootFilter = ['class', 'style', 'data-qy-scene', 'data-qy-material', 'data-qy-note'];
	observer.observe(doc.documentElement, { attributes: true, attributeFilter: rootFilter });
	watchShells();
	if (doc.body) {
		// Catch a shell that mounts or swaps after the overlay is already open.
		observer.observe(doc.body, { childList: true, subtree: false });
	}

	return {
		update: apply,
		destroy() {
			observer.disconnect();
			if (frame) {
				if (typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(frame);
				else clearTimeout(frame);
				frame = 0;
			}
		}
	};
}
