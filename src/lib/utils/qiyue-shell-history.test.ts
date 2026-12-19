import { afterEach, describe, expect, it, vi } from 'vitest';
import { subscribeShellHistory } from './qiyue-shell-history';

type Listener = () => void;

function createFakeWindow() {
	const calls: string[] = [];
	const originalPushState = vi.fn(function (this: History, _data: any, _unused: string, url?: any) {
		calls.push(`push:${url}`);
	});
	const originalReplaceState = vi.fn(function (this: History, _data: any, _unused: string, url?: any) {
		calls.push(`replace:${url}`);
	});
	const history = {
		pushState: originalPushState,
		replaceState: originalReplaceState
	} as unknown as History;
	return {
		history,
		originalPushState,
		originalReplaceState,
		calls,
		fakeWindow: { history } as unknown as Window
	};
}

describe('qiyue shell history bridge', () => {
	afterEach(() => {
		vi.restoreAllMocks();
		delete (globalThis as any).window;
	});

	it('wraps history once for multiple subscribers and restores on the last unsubscribe', async () => {
		const { history, originalPushState, originalReplaceState, fakeWindow } = createFakeWindow();
		(globalThis as any).window = fakeWindow;

		const first = vi.fn();
		const second = vi.fn();
		const stopFirst = subscribeShellHistory(first);
		const wrappedPush = history.pushState;
		const wrappedReplace = history.replaceState;
		const stopSecond = subscribeShellHistory(second);

		// A second subscriber reuses the single wrapper instead of stacking another.
		expect(history.pushState).toBe(wrappedPush);
		expect(history.replaceState).toBe(wrappedReplace);
		expect(wrappedPush).not.toBe(originalPushState);
		expect(wrappedReplace).not.toBe(originalReplaceState);

		history.replaceState(history.state, '', '/notes/abc');
		await Promise.resolve();
		expect(first).toHaveBeenCalledTimes(1);
		expect(second).toHaveBeenCalledTimes(1);

		// Unsubscribing one listener keeps the bridge for the other.
		stopFirst();
		history.pushState(null, '', '/workspace/knowledge');
		await Promise.resolve();
		expect(first).toHaveBeenCalledTimes(1);
		expect(second).toHaveBeenCalledTimes(2);
		expect(history.pushState).toBe(wrappedPush);

		stopSecond();
		expect(history.pushState).toBe(originalPushState);
		expect(history.replaceState).toBe(originalReplaceState);
	});

	it('forwards arguments and this to the original history methods', async () => {
		const { history, originalReplaceState, fakeWindow } = createFakeWindow();
		(globalThis as any).window = fakeWindow;
		const listener = vi.fn();
		const stop = subscribeShellHistory(listener);

		const state = { marker: 1 };
		history.replaceState(state, '', '/c/123');
		expect(originalReplaceState).toHaveBeenCalledTimes(1);
		expect(originalReplaceState.mock.calls[0][0]).toBe(state);
		expect(originalReplaceState.mock.calls[0][1]).toBe('');
		expect(originalReplaceState.mock.calls[0][2]).toBe('/c/123');
		expect(originalReplaceState.mock.instances[0]).toBe(history);

		await Promise.resolve();
		expect(listener).toHaveBeenCalledTimes(1);

		// Unsubscribing before the queued microtask must not notify the removed listener.
		const queuedListener = vi.fn();
		const stopQueued = subscribeShellHistory(queuedListener);
		history.replaceState(state, '', '/notes');
		stopQueued();
		await Promise.resolve();
		expect(queuedListener).not.toHaveBeenCalled();

		stop();
		expect(history.replaceState).not.toBe(undefined);
	});

	it('is a no-op without a browser window', () => {
		const stop = subscribeShellHistory(() => {});
		expect(typeof stop).toBe('function');
		expect(() => stop()).not.toThrow();
	});
});
