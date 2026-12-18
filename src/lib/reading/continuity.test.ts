import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReadingProgressApiResult, ReadingProgressTarget } from '$lib/apis/reading-progress';
import type { ReadingKeeper } from './anchor';
import type { StoredReadingAnchor } from './position';
import {
	CONTINUITY_META_PREFIX,
	continuityMetaKey,
	createReadingContinuity,
	knowledgeReadingProgressTarget,
	loadContinuityMeta,
	noteReadingProgressTarget,
	progressFromScroll,
	progressPercent,
	saveContinuityMeta,
	shouldOfferRemoteResume,
	type ReadingContinuityApi,
	type ReadingResumePrompt
} from './continuity';

const memoryStorage = () => {
	const values = new Map<string, string>();
	return {
		values,
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => values.set(key, value),
		removeItem: (key: string) => values.delete(key)
	};
};

const fakeContainer = () => {
	const listeners = new Map<string, Set<() => void>>();
	const container = {
		scrollTop: 0,
		scrollHeight: 1000,
		clientHeight: 200,
		addEventListener(type: string, listener: () => void) {
			if (!listeners.has(type)) listeners.set(type, new Set());
			listeners.get(type)!.add(listener);
		},
		removeEventListener(type: string, listener: () => void) {
			listeners.get(type)?.delete(listener);
		},
		emit(type: string) {
			for (const listener of listeners.get(type) ?? []) listener();
		}
	};
	return container;
};

const fakeKeeper = (container: ReturnType<typeof fakeContainer>) => {
	let restoring = false;
	let last: StoredReadingAnchor | null = null;
	const cancel = vi.fn(() => {
		restoring = false;
	});
	const capture = vi.fn(() => {
		const progress =
			container.scrollHeight > container.clientHeight
				? container.scrollTop / (container.scrollHeight - container.clientHeight)
				: 0;
		last = {
			quote: 'visible sentence',
			prefix: '',
			offset: 24,
			progress,
			scrollTop: container.scrollTop
		};
		return last;
	});
	const restore = vi.fn((anchor?: StoredReadingAnchor | null, fallback?: number | null) => {
		restoring = true;
		if (anchor) last = anchor;
		if (typeof fallback === 'number' && !anchor) container.scrollTop = fallback;
	});
	const keeper = {
		connect() {},
		setKey() {},
		capture,
		restore,
		refresh() {},
		cancel,
		isRestoring: () => restoring,
		lastAnchor: () => last,
		destroy() {}
	} as unknown as ReadingKeeper & {
		capture: ReturnType<typeof vi.fn>;
		restore: ReturnType<typeof vi.fn>;
		cancel: ReturnType<typeof vi.fn>;
	};
	return keeper;
};

const deferred = <T>() => {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
};

const flush = async (times = 4) => {
	for (let i = 0; i < times; i++) await Promise.resolve();
};

const setup = (overrides: Partial<Parameters<typeof createReadingContinuity>[0]> = {}) => {
	const storage = memoryStorage();
	const container = fakeContainer();
	const keeper = fakeKeeper(container);
	let key = 'note:user:note-1:page-1';
	let target: ReadingProgressTarget | null = {
		kind: 'note',
		resourceId: 'note-1',
		pageId: 'page-1'
	};
	let token = 'token-1';
	let active = true;
	const prompts: Array<ReadingResumePrompt | null> = [];
	const api = {
		get: vi.fn(),
		put: vi.fn()
	};
	const continuity = createReadingContinuity({
		getContainer: () => container as unknown as HTMLElement,
		getKeeper: () => keeper,
		getKey: () => key,
		getTarget: () => target,
		getToken: () => token,
		getStorage: () => storage,
		isActive: () => active,
		api: api as unknown as ReadingContinuityApi,
		throttleMs: 1000,
		onPrompt: (prompt) => prompts.push(prompt),
		...overrides
	});
	return {
		storage,
		container,
		keeper,
		api,
		continuity,
		prompts,
		setKey: (next: string) => {
			key = next;
		},
		setTarget: (next: ReadingProgressTarget | null) => {
			target = next;
		},
		setToken: (next: string) => {
			token = next;
		},
		setActive: (next: boolean) => {
			active = next;
		}
	};
};

describe('reading continuity helpers', () => {
	it('builds explicit note and knowledge file targets', () => {
		expect(noteReadingProgressTarget(' note-1 ', ' page-1 ')).toEqual({
			kind: 'note',
			resourceId: 'note-1',
			pageId: 'page-1'
		});
		expect(noteReadingProgressTarget('note-1', '')).toBeNull();
		expect(knowledgeReadingProgressTarget('knowledge:user-1:file-1')).toEqual({
			kind: 'file',
			resourceId: 'file-1'
		});
		expect(knowledgeReadingProgressTarget('knowledge:user:a:b')).toEqual({
			kind: 'file',
			resourceId: 'a:b'
		});
		expect(knowledgeReadingProgressTarget('note:user:note:page')).toBeNull();
		expect(knowledgeReadingProgressTarget('')).toBeNull();
	});

	it('stores only numeric server metadata without document text', () => {
		const storage = memoryStorage();
		saveContinuityMeta(storage, 'note:user:n:p', { progress: 0.45678, updated_at: 1700000000 });
		expect(storage.getItem(continuityMetaKey('note:user:n:p'))).toBe(
			'{"progress":0.45678,"updated_at":1700000000}'
		);
		expect(continuityMetaKey('k')).toBe(`${CONTINUITY_META_PREFIX}k`);
		expect(loadContinuityMeta(storage, 'note:user:n:p')).toEqual({
			progress: 0.45678,
			updated_at: 1700000000
		});
		storage.setItem(continuityMetaKey('bad'), '{"progress":2,"updated_at":0}');
		expect(loadContinuityMeta(storage, 'bad')).toBeNull();
		expect(loadContinuityMeta(null, 'note:user:n:p')).toBeNull();
	});

	it('decides when remote progress is worth an optional resume prompt', () => {
		const base = {
			remoteProgress: 0.6,
			remoteUpdatedAt: 200,
			localProgress: 0.1,
			localMeta: null,
			userScrolled: false
		};
		expect(shouldOfferRemoteResume(base)).toBe(true);
		expect(shouldOfferRemoteResume({ ...base, remoteProgress: null })).toBe(false);
		expect(shouldOfferRemoteResume({ ...base, remoteProgress: 0 })).toBe(false);
		expect(shouldOfferRemoteResume({ ...base, remoteUpdatedAt: 0 })).toBe(false);
		expect(shouldOfferRemoteResume({ ...base, userScrolled: true })).toBe(false);
		expect(shouldOfferRemoteResume({ ...base, localProgress: 0.595 })).toBe(false);
		expect(
			shouldOfferRemoteResume({
				...base,
				localMeta: { progress: 0.1, updated_at: 200 }
			})
		).toBe(false);
		expect(
			shouldOfferRemoteResume({
				...base,
				localMeta: { progress: 0.1, updated_at: 100 }
			})
		).toBe(true);
	});

	it('computes scroll ratio safely and percent rounding', () => {
		expect(progressFromScroll(null)).toBeNull();
		expect(
			progressFromScroll({
				scrollTop: 400,
				scrollHeight: 1000,
				clientHeight: 200
			} as unknown as HTMLElement)
		).toBe(0.5);
		expect(
			progressFromScroll({
				scrollTop: 12,
				scrollHeight: 100,
				clientHeight: 100
			} as unknown as HTMLElement)
		).toBeNull();
		expect(progressPercent(0.456)).toBe(46);
	});
});

describe('reading continuity controller', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('shows a dismissible prompt for newer remote progress without forcing a jump, then restores an anchor on accept', async () => {
		const ctx = setup();
		const getDeferred = deferred<ReadingProgressApiResult>();
		ctx.api.get.mockReturnValue(getDeferred.promise);

		ctx.continuity.connect();
		expect(ctx.api.get).toHaveBeenCalledWith(
			'token-1',
			{ kind: 'note', resourceId: 'note-1', pageId: 'page-1' },
			expect.objectContaining({ signal: expect.any(AbortSignal) })
		);
		getDeferred.resolve({ status: 'ok', progress: 0.6, updated_at: 500 });
		await flush();

		expect(ctx.continuity.getPrompt()).toMatchObject({
			progress: 0.6,
			updated_at: 500,
			percent: 60,
			conflict: false
		});
		expect(ctx.container.scrollTop).toBe(0);
		expect(ctx.keeper.restore).not.toHaveBeenCalled();
		expect(ctx.api.put).not.toHaveBeenCalled();

		ctx.continuity.acceptPrompt();
		expect(ctx.container.scrollTop).toBe(480);
		expect(ctx.keeper.cancel).toHaveBeenCalled();
		expect(ctx.keeper.capture).toHaveBeenCalled();
		expect(ctx.keeper.restore).toHaveBeenCalledWith(
			expect.objectContaining({ quote: 'visible sentence', progress: 0.6 }),
			480
		);
		expect(ctx.continuity.getPrompt()).toBeNull();
		expect(loadContinuityMeta(ctx.storage, 'note:user:note-1:page-1')).toEqual({
			progress: 0.6,
			updated_at: 500
		});
		expect(ctx.api.put).not.toHaveBeenCalled();
	});

	it('dismisses the prompt and keeps the local position', async () => {
		const ctx = setup();
		ctx.container.scrollTop = 80;
		ctx.api.get.mockResolvedValue({ status: 'ok', progress: 0.7, updated_at: 900 });
		ctx.continuity.connect();
		await flush();
		expect(ctx.continuity.getPrompt()?.percent).toBe(70);
		ctx.continuity.dismissPrompt();
		expect(ctx.continuity.getPrompt()).toBeNull();
		expect(ctx.container.scrollTop).toBe(80);
		expect(loadContinuityMeta(ctx.storage, 'note:user:note-1:page-1')).toEqual({
			progress: 0.1,
			updated_at: 900
		});
	});

	it('suppresses a late prompt after the user already scrolled and uploads their local progress', async () => {
		const ctx = setup();
		const getDeferred = deferred<ReadingProgressApiResult>();
		ctx.api.get.mockReturnValue(getDeferred.promise);
		ctx.api.put.mockResolvedValue({ status: 'ok', progress: 0.3, updated_at: 1001 });

		ctx.continuity.connect();
		ctx.container.emit('wheel');
		ctx.container.scrollTop = 240;
		ctx.container.emit('scroll');
		getDeferred.resolve({ status: 'ok', progress: 0.8, updated_at: 1000 });
		await flush();
		expect(ctx.continuity.getPrompt()).toBeNull();
		await vi.advanceTimersByTimeAsync(0);
		await flush();
		expect(ctx.api.put).toHaveBeenCalledTimes(1);
		expect(ctx.api.put).toHaveBeenCalledWith(
			'token-1',
			{ kind: 'note', resourceId: 'note-1', pageId: 'page-1' },
			{ progress: 0.3, expected_updated_at: 1000 },
			expect.objectContaining({ signal: expect.any(AbortSignal) })
		);
	});

	it('ignores programmatic scrolls and throttles only actual user scrolls', async () => {
		const ctx = setup();
		ctx.api.get.mockResolvedValue({ status: 'ok', progress: null, updated_at: 0 });
		ctx.api.put.mockResolvedValue({ status: 'ok', progress: 0.25, updated_at: 2000 });
		ctx.continuity.connect();
		await flush();

		// Initial/local restore scroll without user intent must not upload.
		ctx.container.scrollTop = 200;
		ctx.container.emit('scroll');
		await vi.advanceTimersByTimeAsync(2000);
		expect(ctx.api.put).not.toHaveBeenCalled();

		ctx.container.emit('wheel');
		ctx.container.scrollTop = 280; // 0.35
		ctx.container.emit('scroll');
		await vi.advanceTimersByTimeAsync(0);
		await flush();
		expect(ctx.api.put).toHaveBeenCalledTimes(1);
		expect(ctx.api.put.mock.calls[0][2]).toEqual({
			progress: 0.35,
			expected_updated_at: 0
		});
		expect(Object.keys(ctx.api.put.mock.calls[0][2]).sort()).toEqual([
			'expected_updated_at',
			'progress'
		]);

		// Continuous scrolling within the throttle window coalesces into one trailing upload.
		ctx.container.scrollTop = 400; // 0.5
		ctx.container.emit('scroll');
		ctx.container.scrollTop = 560; // 0.7
		ctx.container.emit('scroll');
		await vi.advanceTimersByTimeAsync(999);
		expect(ctx.api.put).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		await flush();
		expect(ctx.api.put).toHaveBeenCalledTimes(2);
		expect(ctx.api.put.mock.calls[1][2]).toMatchObject({ progress: 0.7 });
	});

	it('aborts and ignores late responses after switching files or pages', async () => {
		const ctx = setup();
		const oldGet = deferred<ReadingProgressApiResult>();
		const newGet = deferred<ReadingProgressApiResult>();
		ctx.api.get.mockReturnValueOnce(oldGet.promise).mockReturnValueOnce(newGet.promise);
		ctx.continuity.connect();
		const oldSignal = ctx.api.get.mock.calls[0][2]?.signal;
		expect(oldSignal?.aborted).toBe(false);

		ctx.setKey('knowledge:user-1:file-2');
		ctx.setTarget({ kind: 'file', resourceId: 'file-2' });
		ctx.continuity.connect();
		expect(oldSignal?.aborted).toBe(true);
		expect(ctx.api.get).toHaveBeenCalledTimes(2);
		expect(ctx.api.get.mock.calls[1][1]).toEqual({ kind: 'file', resourceId: 'file-2' });

		oldGet.resolve({ status: 'ok', progress: 0.9, updated_at: 50 });
		await flush();
		expect(ctx.continuity.getPrompt()).toBeNull();

		newGet.resolve({ status: 'ok', progress: 0.4, updated_at: 60 });
		await flush();
		expect(ctx.continuity.getPrompt()).toMatchObject({ progress: 0.4, percent: 40 });
	});

	it('clears prompts and ignores late uploads on logout or token change', async () => {
		const ctx = setup();
		ctx.api.get.mockResolvedValue({ status: 'ok', progress: 0.5, updated_at: 100 });
		ctx.continuity.connect();
		await flush();
		expect(ctx.continuity.getPrompt()).not.toBeNull();

		ctx.setToken('');
		ctx.continuity.sync();
		expect(ctx.continuity.getPrompt()).toBeNull();

		ctx.setToken('token-2');
		const putDeferred = deferred<ReadingProgressApiResult>();
		ctx.api.get.mockResolvedValue({ status: 'ok', progress: null, updated_at: 200 });
		ctx.api.put.mockReturnValue(putDeferred.promise);
		ctx.continuity.sync();
		await flush();
		ctx.container.emit('touchstart');
		ctx.container.scrollTop = 320;
		ctx.container.emit('scroll');
		await vi.advanceTimersByTimeAsync(0);
		await flush();
		expect(ctx.api.put).toHaveBeenCalledTimes(1);
		const signal = ctx.api.put.mock.calls[0][3]?.signal;
		ctx.setToken('');
		ctx.continuity.sync();
		expect(signal?.aborted).toBe(true);
		putDeferred.resolve({ status: 'ok', progress: 0.4, updated_at: 300 });
		await flush();
		expect(loadContinuityMeta(ctx.storage, 'note:user:note-1:page-1')).toBeNull();
	});

	it('re-reads on 409 and asks the user without automatically retrying PUT', async () => {
		const ctx = setup();
		let getCall = 0;
		ctx.api.get.mockImplementation(async () => {
			getCall++;
			return getCall === 1
				? { status: 'ok', progress: null, updated_at: 100 }
				: { status: 'ok', progress: 0.9, updated_at: 200 };
		});
		ctx.api.put.mockResolvedValue({ status: 'conflict' });
		ctx.continuity.connect();
		await flush();

		ctx.container.emit('wheel');
		ctx.container.scrollTop = 240; // 0.3
		ctx.container.emit('scroll');
		await vi.advanceTimersByTimeAsync(0);
		await flush();
		expect(ctx.api.put).toHaveBeenCalledTimes(1);
		expect(ctx.api.get).toHaveBeenCalledTimes(2);
		expect(ctx.continuity.getPrompt()).toMatchObject({
			progress: 0.9,
			percent: 90,
			conflict: true,
			updated_at: 200
		});
		expect(ctx.container.scrollTop).toBe(240);

		// Continuing momentum scroll must not silently overwrite the remote state.
		ctx.container.scrollTop = 320;
		ctx.container.emit('scroll');
		await vi.advanceTimersByTimeAsync(1500);
		expect(ctx.api.put).toHaveBeenCalledTimes(1);
		expect(ctx.continuity.getPrompt()?.conflict).toBe(true);

		ctx.continuity.dismissPrompt();
		expect(ctx.continuity.getPrompt()).toBeNull();
		ctx.container.emit('wheel');
		ctx.container.scrollTop = 400; // 0.5
		ctx.container.emit('scroll');
		await vi.advanceTimersByTimeAsync(0);
		await flush();
		expect(ctx.api.put).toHaveBeenCalledTimes(2);
		expect(ctx.api.put.mock.calls[1][2]).toEqual({
			progress: 0.5,
			expected_updated_at: 200
		});
	});

	it('quietly disables sync when the server is unavailable and skips inactive tabs', async () => {
		const ctx = setup();
		ctx.api.get.mockResolvedValue({ status: 'unavailable' });
		ctx.continuity.connect();
		await flush();
		ctx.container.emit('touchmove');
		ctx.container.scrollTop = 400;
		ctx.container.emit('scroll');
		await vi.advanceTimersByTimeAsync(2000);
		expect(ctx.api.put).not.toHaveBeenCalled();

		const inactive = setup();
		inactive.setActive(false);
		inactive.continuity.connect();
		await flush();
		expect(inactive.api.get).not.toHaveBeenCalled();
		inactive.setActive(true);
		inactive.api.get.mockResolvedValue({ status: 'ok', progress: 0.2, updated_at: 10 });
		inactive.continuity.sync();
		await flush();
		expect(inactive.api.get).toHaveBeenCalledTimes(1);
		expect(inactive.continuity.getPrompt()).not.toBeNull();
	});
});
