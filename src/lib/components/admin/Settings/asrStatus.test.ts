import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/constants', () => ({ WEBUI_API_BASE_URL: '/api/v1' }));
vi.mock('$lib/apis/asr', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/apis/asr')>()),
	getAsrStatus: vi.fn(),
	startAsr: vi.fn(),
	stopAsr: vi.fn()
}));

import { AsrRequestError, getAsrStatus, startAsr, stopAsr, type AsrStatus } from '$lib/apis/asr';
import { canControlAsr, createAsrMonitor, initialAsrView } from './asrStatus';

const stopped: AsrStatus = { configured: true, state: 'stopped', healthy: false, since: null };
const starting: AsrStatus = { ...stopped, state: 'starting' };
const stopping: AsrStatus = { ...stopped, state: 'stopping' };
const running: AsrStatus = { ...stopped, state: 'running', healthy: true };
const unknown: AsrStatus = { ...stopped, state: 'unknown' };
const unconfigured: AsrStatus = { ...unknown, configured: false };

const getStatus = vi.mocked(getAsrStatus);
const start = vi.mocked(startAsr);
const stop = vi.mocked(stopAsr);

function deferredStatus() {
	let resolve!: (status: AsrStatus) => void;
	const promise = new Promise<AsrStatus>((done) => (resolve = done));
	return { promise, resolve };
}

function watch(monitor = createAsrMonitor()) {
	let view = initialAsrView;
	const session = monitor.activate('admin', (next) => (view = next));
	return { ...session, view: () => view };
}

beforeEach(() => {
	vi.resetAllMocks();
	vi.useFakeTimers();
	getStatus.mockResolvedValue(stopped);
});

afterEach(() => {
	vi.useRealTimers();
});

describe('ASR status monitor', () => {
	it('makes no requests before activation and polls only every 10 seconds until deactivated', async () => {
		const monitor = createAsrMonitor();
		await vi.advanceTimersByTimeAsync(30_000);
		expect(getStatus).not.toHaveBeenCalled();
		const session = watch(monitor);
		expect(getStatus).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(9_999);
		expect(getStatus).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(getStatus).toHaveBeenCalledTimes(2);
		session.deactivate();
		await vi.advanceTimersByTimeAsync(30_000);
		expect(getStatus).toHaveBeenCalledTimes(2);
	});

	it('cancels an in-flight GET on hide and ignores its response after reopening', async () => {
		const stale = deferredStatus();
		getStatus.mockReturnValueOnce(stale.promise);
		const monitor = createAsrMonitor();
		const closed = watch(monitor);
		const signal = getStatus.mock.calls[0][1];
		closed.deactivate();
		expect(signal.aborted).toBe(true);
		const reopened = watch(monitor);
		stale.resolve(running);
		await vi.advanceTimersByTimeAsync(0);
		expect(closed.view().status).toBeNull();
		expect(reopened.view().status).toEqual(stopped);
	});

	it('deduplicates clicks and ignores a GET that predates an action', async () => {
		const session = watch();
		await vi.advanceTimersByTimeAsync(0);
		const stale = deferredStatus();
		getStatus.mockReturnValueOnce(stale.promise);
		await vi.advanceTimersByTimeAsync(10_000);
		const signal = getStatus.mock.calls[1][1];
		const action = deferredStatus();
		start.mockReturnValueOnce(action.promise);
		const pending = session.act('start');
		await session.act('start');
		await session.act('stop');
		expect(start).toHaveBeenCalledTimes(1);
		expect(stop).not.toHaveBeenCalled();
		expect(signal.aborted).toBe(true);
		const duringAction = deferredStatus();
		getStatus.mockReturnValueOnce(duringAction.promise);
		await vi.advanceTimersByTimeAsync(10_000);
		const duringActionSignal = getStatus.mock.calls[2][1];
		action.resolve(running);
		await pending;
		expect(duringActionSignal.aborted).toBe(true);
		stale.resolve(stopped);
		duringAction.resolve(starting);
		await vi.advanceTimersByTimeAsync(0);
		expect(session.view().status).toEqual(running);
		stop.mockResolvedValueOnce(stopped);
		await session.act('stop');
		expect(session.view().status).toEqual(stopped);
	});

	it('waits for an old action to settle after reopening and reads fresh status', async () => {
		const monitor = createAsrMonitor();
		const closed = watch(monitor);
		await vi.advanceTimersByTimeAsync(0);
		const action = deferredStatus();
		start.mockReturnValueOnce(action.promise);
		const pending = closed.act('start');
		closed.deactivate();
		const reopened = watch(monitor);
		await reopened.act('start');
		await vi.advanceTimersByTimeAsync(10_000);
		expect(start).toHaveBeenCalledTimes(1);
		expect(getStatus).toHaveBeenCalledTimes(3);
		expect(reopened.view().pending).toBe(true);
		action.resolve(running);
		await pending;
		await vi.advanceTimersByTimeAsync(0);
		expect(getStatus).toHaveBeenCalledTimes(4);
		expect(reopened.view()).toMatchObject({ status: stopped, pending: false });
		expect(closed.view().status).toEqual(stopped);
	});

	it.each(['starting', undefined])(
		'polls through a start timeout (%s) and allows recovery while starting and unhealthy',
		async (errorState) => {
			const session = watch();
			await vi.advanceTimersByTimeAsync(0);
			const timeout = new AsrRequestError(504, '服务仍在启动', errorState);
			start.mockRejectedValueOnce(timeout);
			getStatus.mockRejectedValueOnce(new AsrRequestError(502)).mockResolvedValueOnce(unknown);
			await session.act('start');
			expect(session.view()).toMatchObject({
				actionError: timeout,
				checkingAfterTimeout: true,
				status: errorState ? starting : stopped
			});
			expect(canControlAsr(session.view(), 'start')).toBe(false);
			await vi.advanceTimersByTimeAsync(10_000);
			expect(session.view().checkingAfterTimeout).toBe(true);
			expect(canControlAsr(session.view(), 'stop')).toBe(false);
			getStatus.mockResolvedValueOnce(starting);
			await vi.advanceTimersByTimeAsync(10_000);
			expect(session.view().checkingAfterTimeout).toBe(false);
			expect(canControlAsr(session.view(), 'start')).toBe(true);
			expect(canControlAsr(session.view(), 'stop')).toBe(true);
			start.mockResolvedValueOnce(running);
			await session.act('start');
			expect(session.view()).toMatchObject({ status: running, actionError: null });
		}
	);

	it.each([unconfigured, stopping])('disables both actions in $state', async (status) => {
		getStatus.mockResolvedValueOnce(status);
		const session = watch();
		await vi.advanceTimersByTimeAsync(0);
		await session.act('start');
		await session.act('stop');
		expect(start).not.toHaveBeenCalled();
		expect(stop).not.toHaveBeenCalled();
	});
});
