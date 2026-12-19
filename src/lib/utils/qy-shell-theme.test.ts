import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	applyQyShellTokens,
	collectQyShellTokens,
	QY_SHELL_TOKENS,
	qyShellTheme
} from './qy-shell-theme';

const styleReader = (values: Record<string, string>) => ({
	getPropertyValue: (property: string) => values[property] ?? ''
});

describe('qiyue shell token bridge', () => {
	it('collects the five shell tokens in priority order', () => {
		const shell = {} as Element;
		const root = {} as Element;
		const tokens = collectQyShellTokens([shell, root], (element) =>
			element === shell
				? styleReader({
						'--qy-shell-bg': ' #f7f1e6 ',
						'--qy-shell-accent': '#24465e'
					})
				: styleReader({
						'--qy-shell-bg': '#000000',
						'--qy-shell-ink': '#1c2a35',
						'--qy-shell-muted': '#5c5a53',
						'--qy-shell-line': 'rgba(31, 49, 66, 0.16)',
						'--qy-shell-accent': '#123456'
					})
		);
		expect(tokens).toEqual({
			'--qy-shell-bg': '#f7f1e6',
			'--qy-shell-ink': '#1c2a35',
			'--qy-shell-muted': '#5c5a53',
			'--qy-shell-line': 'rgba(31, 49, 66, 0.16)',
			'--qy-shell-accent': '#24465e'
		});
	});

	it('applies and clears shell tokens on an overlay root without duplicates', () => {
		const values = new Map<string, string>();
		const node = {
			style: {
				getPropertyValue: (property: string) => values.get(property) ?? '',
				setProperty: (property: string, value: string) => values.set(property, value),
				removeProperty: (property: string) => values.delete(property)
			}
		} as unknown as HTMLElement;

		applyQyShellTokens(node, {
			'--qy-shell-bg': '#fbfbf9',
			'--qy-shell-ink': '#17222b',
			'--qy-shell-accent': '#1f4660'
		});
		expect(values.get('--qy-shell-bg')).toBe('#fbfbf9');
		expect(values.get('--qy-shell-accent')).toBe('#1f4660');

		applyQyShellTokens(node, { '--qy-shell-bg': '#17232d' });
		expect(values.get('--qy-shell-bg')).toBe('#17232d');
		expect(values.has('--qy-shell-ink')).toBe(false);
		expect(values.has('--qy-shell-accent')).toBe(false);
	});

	it('keeps the contract tokens aligned with the shell palette names', () => {
		expect(QY_SHELL_TOKENS).toEqual([
			'--qy-shell-bg',
			'--qy-shell-ink',
			'--qy-shell-muted',
			'--qy-shell-line',
			'--qy-shell-accent'
		]);
	});
});

// ---------------------------------------------------------------------------
// Lifecycle regression tests: these execute the real `qyShellTheme` action
// against a minimal DOM double. A `const observer = new MutationObserver(...)`
// declared after the initial `apply()` call used to throw
// `ReferenceError: Cannot access 'observer' before initialization` on every
// overlay mount, which froze the search and settings panels.
// ---------------------------------------------------------------------------

type TokenStyleMap = {
	map: Map<string, string>;
	getPropertyValue(property: string): string;
	setProperty(property: string, value: string): void;
	removeProperty(property: string): void;
};

const createStyle = (initial: Record<string, string> = {}): TokenStyleMap => {
	const map = new Map(Object.entries(initial));
	return {
		map,
		getPropertyValue: (property) => map.get(property) ?? '',
		setProperty: (property, value) => {
			map.set(property, value);
		},
		removeProperty: (property) => {
			map.delete(property);
		}
	};
};

class FakeWindow {
	nextFrame = 1;
	frames = new Map<number, FrameRequestCallback>();
	cancelled: number[] = [];
	styles = new WeakMap<object, Record<string, string>>();

	setTokens(element: object, values: Record<string, string>) {
		this.styles.set(element, values);
	}

	getComputedStyle(element: object) {
		const values = this.styles.get(element) ?? {};
		return { getPropertyValue: (property: string) => values[property] ?? '' };
	}

	requestAnimationFrame(callback: FrameRequestCallback) {
		const id = this.nextFrame++;
		this.frames.set(id, callback);
		return id;
	}

	cancelAnimationFrame(id: number) {
		this.cancelled.push(id);
		this.frames.delete(id);
	}

	flushFrames() {
		const pending = [...this.frames.entries()];
		this.frames.clear();
		for (const [, callback] of pending) callback(0);
	}
}

class FakeDocument {
	defaultView: FakeWindow;
	documentElement = { tag: 'html' };
	body = { tag: 'body' };
	shells: object[] = [];

	constructor(win: FakeWindow) {
		this.defaultView = win;
	}

	querySelectorAll(selector: string) {
		return selector === '[data-qy-shell]' ? [...this.shells] : [];
	}
}

class FakeMutationObserver {
	static instances: FakeMutationObserver[] = [];
	targets: { target: object; options: MutationObserverInit }[] = [];
	disconnected = false;

	constructor(public callback: MutationCallback) {
		FakeMutationObserver.instances.push(this);
	}

	observe(target: object, options: MutationObserverInit) {
		this.targets.push({ target, options });
	}

	disconnect() {
		this.disconnected = true;
	}

	trigger() {
		if (this.disconnected) return;
		this.callback([], this as unknown as MutationObserver);
	}
}

type FakeOverlayNode = {
	style: TokenStyleMap;
	isConnected: boolean;
	ownerDocument: FakeDocument;
};

const makeOverlayNode = (doc: FakeDocument, initial: Record<string, string> = {}): FakeOverlayNode => {
	const style = createStyle(initial);
	return { style, isConnected: true, ownerDocument: doc };
};

const mountOverlayAction = (node: FakeOverlayNode) => qyShellTheme(node as unknown as HTMLElement);

const globals = globalThis as unknown as Record<string, unknown>;
let savedGlobals: Record<string, unknown> = {};

const installDom = (win: FakeWindow, doc: FakeDocument) => {
	savedGlobals = {
		window: globals.window,
		document: globals.document,
		MutationObserver: globals.MutationObserver
	};
	globals.window = win;
	globals.document = doc;
	globals.MutationObserver = FakeMutationObserver;
};

const restoreDom = () => {
	for (const [key, value] of Object.entries(savedGlobals)) {
		if (value === undefined) delete globals[key];
		else globals[key] = value;
	}
	savedGlobals = {};
};

describe('qyShellTheme lifecycle', () => {
	beforeEach(() => {
		FakeMutationObserver.instances = [];
	});

	afterEach(() => {
		restoreDom();
	});

	it('mounts without throwing and applies the shell tokens on the first pass', () => {
		const win = new FakeWindow();
		const doc = new FakeDocument(win);
		const shell = { tag: 'shell' };
		win.setTokens(shell, {
			'--qy-shell-bg': '#fbfbf9',
			'--qy-shell-ink': '#17222b',
			'--qy-shell-accent': '#1f4660'
		});
		doc.shells.push(shell);
		installDom(win, doc);

		const node = makeOverlayNode(doc);
		let action: ReturnType<typeof qyShellTheme> | undefined;
		expect(() => {
			action = mountOverlayAction(node);
		}).not.toThrow();

		expect(node.style.getPropertyValue('--qy-shell-bg')).toBe('#fbfbf9');
		expect(node.style.getPropertyValue('--qy-shell-ink')).toBe('#17222b');
		expect(node.style.getPropertyValue('--qy-shell-accent')).toBe('#1f4660');

		const observer = FakeMutationObserver.instances.at(-1)!;
		expect(observer).toBeDefined();
		expect(observer.targets.some((entry) => entry.target === doc.documentElement)).toBe(true);
		expect(observer.targets.some((entry) => entry.target === doc.body)).toBe(true);
		expect(observer.targets.some((entry) => entry.target === shell)).toBe(true);

		action!.destroy();
		expect(observer.disconnected).toBe(true);
	});

	it('re-applies tokens after shell, paper and scene mutations', () => {
		const win = new FakeWindow();
		const doc = new FakeDocument(win);
		const shell = { tag: 'shell' };
		win.setTokens(shell, { '--qy-shell-bg': '#fbfbf9', '--qy-shell-ink': '#17222b' });
		win.setTokens(doc.body, { '--qy-shell-bg': '#fbfbf9', '--qy-shell-ink': '#17222b' });
		doc.shells.push(shell);
		installDom(win, doc);

		const node = makeOverlayNode(doc);
		const action = mountOverlayAction(node);
		const observer = FakeMutationObserver.instances.at(-1)!;
		expect(node.style.getPropertyValue('--qy-shell-bg')).toBe('#fbfbf9');

		// Switching paper (white -> green) mutates the shell element.
		win.setTokens(shell, { '--qy-shell-bg': '#eef4ec', '--qy-shell-ink': '#17222b' });
		observer.trigger();
		observer.trigger(); // coalesced into one frame
		expect(win.frames.size).toBe(1);
		win.flushFrames();
		expect(node.style.getPropertyValue('--qy-shell-bg')).toBe('#eef4ec');

		// Switching to the night paper updates the root tokens and clears stale ones.
		win.setTokens(shell, { '--qy-shell-bg': '#17232d', '--qy-shell-ink': '#e8e4da' });
		observer.trigger();
		win.flushFrames();
		expect(node.style.getPropertyValue('--qy-shell-bg')).toBe('#17232d');
		expect(node.style.getPropertyValue('--qy-shell-ink')).toBe('#e8e4da');

		// A shell mounted after the overlay opened is observed and used.
		const lateShell = { tag: 'late-shell' };
		win.setTokens(lateShell, { '--qy-shell-bg': '#f6efe3' });
		doc.shells = [shell, lateShell];
		observer.trigger();
		win.flushFrames();
		expect(observer.targets.some((entry) => entry.target === lateShell)).toBe(true);
		// The most recent shell (last in DOM order) wins.
		expect(node.style.getPropertyValue('--qy-shell-bg')).toBe('#f6efe3');

		action.destroy();
	});

	it('does not write tokens before the overlay is connected, then catches up', () => {
		const win = new FakeWindow();
		const doc = new FakeDocument(win);
		const shell = { tag: 'shell' };
		win.setTokens(shell, { '--qy-shell-bg': '#fbfbf9' });
		doc.shells.push(shell);
		installDom(win, doc);

		const node = makeOverlayNode(doc);
		node.isConnected = false;
		const action = mountOverlayAction(node);
		expect(node.style.getPropertyValue('--qy-shell-bg')).toBe('');

		const observer = FakeMutationObserver.instances.at(-1)!;
		node.isConnected = true;
		observer.trigger();
		win.flushFrames();
		expect(node.style.getPropertyValue('--qy-shell-bg')).toBe('#fbfbf9');
		action.destroy();
	});

	it('cancels a pending frame and ignores later mutations after destroy', () => {
		const win = new FakeWindow();
		const doc = new FakeDocument(win);
		const shell = { tag: 'shell' };
		win.setTokens(shell, { '--qy-shell-bg': '#fbfbf9' });
		doc.shells.push(shell);
		installDom(win, doc);

		const node = makeOverlayNode(doc);
		const action = mountOverlayAction(node);
		const observer = FakeMutationObserver.instances.at(-1)!;

		win.setTokens(shell, { '--qy-shell-bg': '#17232d' });
		observer.trigger();
		expect(win.frames.size).toBe(1);
		const [pendingId] = [...win.frames.keys()];

		action.destroy();
		expect(win.cancelled).toContain(pendingId);
		expect(win.frames.size).toBe(0);
		observer.trigger();
		win.flushFrames();
		expect(node.style.getPropertyValue('--qy-shell-bg')).toBe('#fbfbf9');
	});

	it('re-applies on action.update', () => {
		const win = new FakeWindow();
		const doc = new FakeDocument(win);
		const shell = { tag: 'shell' };
		win.setTokens(shell, { '--qy-shell-bg': '#fbfbf9' });
		doc.shells.push(shell);
		installDom(win, doc);

		const node = makeOverlayNode(doc);
		const action = mountOverlayAction(node);
		win.setTokens(shell, { '--qy-shell-bg': '#17232d' });
		action.update?.();
		expect(node.style.getPropertyValue('--qy-shell-bg')).toBe('#17232d');
		action.destroy();
	});
});
