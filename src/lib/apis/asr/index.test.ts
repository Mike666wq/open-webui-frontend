import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/constants', () => ({ WEBUI_API_BASE_URL: '/api/v1' }));

import { getAsrStatus, startAsr, stopAsr } from './index';

const unconfigured = { configured: false, state: 'unknown', healthy: false, since: null };

function json(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), { status });
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('ASR API', () => {
	it('reads unconfigured status with credentials and an abort signal', async () => {
		const fetch = vi.fn().mockResolvedValue(json(unconfigured));
		vi.stubGlobal('fetch', fetch);
		const { signal } = new AbortController();

		await expect(getAsrStatus('admin-token', signal)).resolves.toEqual(unconfigured);
		expect(fetch).toHaveBeenCalledWith('/api/v1/asr/status', {
			method: 'GET',
			credentials: 'include',
			headers: { Authorization: 'Bearer admin-token' },
			signal
		});
	});

	it.each([
		['start', startAsr, 'running', true],
		['stop', stopAsr, 'stopped', false]
	] as const)('posts %s and returns the new status', async (endpoint, action, state, healthy) => {
		const status = { configured: true, state, healthy, since: '2026-11-30T00:00:00Z' };
		const fetch = vi.fn().mockResolvedValue(json(status));
		vi.stubGlobal('fetch', fetch);

		await expect(action('admin-token')).resolves.toEqual(status);
		expect(fetch).toHaveBeenCalledWith(`/api/v1/asr/${endpoint}`, {
			method: 'POST',
			credentials: 'include',
			headers: { Authorization: 'Bearer admin-token' },
			signal: undefined
		});
	});

	it.each([
		[504, { detail: '服务仍在启动', state: 'starting' }, '服务仍在启动', 'starting'],
		[504, { detail: { detail: '服务仍在启动', state: 'starting' } }, '服务仍在启动', 'starting'],
		[503, { detail: '尚未配置控制器' }, '尚未配置控制器', undefined]
	])(
		'preserves HTTP %d, readable detail, and optional state',
		async (status, body, detail, state) => {
			vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(body, status)));

			await expect(startAsr('admin-token')).rejects.toMatchObject({ status, detail, state });
		}
	);

	it('retains the numeric HTTP status if the response has no JSON', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Bad Gateway', { status: 502 })));

		await expect(stopAsr('admin-token')).rejects.toMatchObject({ status: 502 });
	});
});
