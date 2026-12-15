import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/constants', () => ({ WEBUI_API_BASE_URL: '/api/v1' }));

import {
	controlService,
	getServicesConfig,
	getServicesStatus,
	saveServiceConfig,
	saveServicesConfig
} from './index';

function json(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), { status });
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('services API', () => {
	it('reads status with credentials and an abort signal', async () => {
		const fetch = vi.fn().mockResolvedValue(json({ mcp: {}, services: [] }));
		vi.stubGlobal('fetch', fetch);
		const { signal } = new AbortController();

		await expect(getServicesStatus('admin-token', signal)).resolves.toEqual({ mcp: {}, services: [] });
		expect(fetch).toHaveBeenCalledWith('/api/v1/services/status', {
			method: 'GET',
			credentials: 'include',
			headers: { Authorization: 'Bearer admin-token' },
			signal
		});
	});

	it('reads and updates config with JSON bodies', async () => {
		const fetch = vi.fn().mockImplementation(async () => json({ mcp: {}, services: [] }));
		vi.stubGlobal('fetch', fetch);

		await getServicesConfig('admin-token');
		expect(fetch).toHaveBeenLastCalledWith('/api/v1/services/config', {
			method: 'GET',
			credentials: 'include',
			headers: { Authorization: 'Bearer admin-token' },
			signal: undefined
		});

		await saveServicesConfig('admin-token', { mcp: { url: 'http://hub/mcp' }, services: [] });
		expect(fetch).toHaveBeenLastCalledWith('/api/v1/services/config', {
			method: 'PUT',
			credentials: 'include',
			headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
			signal: undefined,
			body: JSON.stringify({ mcp: { url: 'http://hub/mcp' }, services: [] })
		});
	});

	it('posts service actions and updates single-service config', async () => {
		const fetch = vi
			.fn()
			.mockImplementation(async () => json({ service: {}, applied: [], mcp_sync: null }));
		vi.stubGlobal('fetch', fetch);

		await saveServiceConfig('admin-token', 'embedding', { base_url: 'http://host/v1' });
		expect(fetch).toHaveBeenLastCalledWith('/api/v1/services/embedding/config', {
			method: 'PUT',
			credentials: 'include',
			headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
			signal: undefined,
			body: JSON.stringify({ base_url: 'http://host/v1' })
		});

		await controlService('admin-token', 'asr', 'restart');
		expect(fetch).toHaveBeenLastCalledWith('/api/v1/services/asr/restart', {
			method: 'POST',
			credentials: 'include',
			headers: { Authorization: 'Bearer admin-token' },
			signal: undefined
		});
	});

	it('preserves HTTP status and readable detail on errors', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ detail: 'MCP 请求超时' }, 504)));
		await expect(controlService('admin-token', 'asr', 'start')).rejects.toMatchObject({
			status: 504,
			detail: 'MCP 请求超时'
		});
	});

	it('retains the numeric HTTP status if the response has no JSON', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Bad Gateway', { status: 502 })));
		await expect(saveServiceConfig('admin-token', 'asr', { model: 'x' })).rejects.toMatchObject({
			status: 502
		});
	});
});
