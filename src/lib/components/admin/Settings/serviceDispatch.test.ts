import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/constants', () => ({ WEBUI_API_BASE_URL: '/api/v1' }));
vi.mock('$lib/apis/services', async () => {
	const actual = await vi.importActual<typeof import('$lib/apis/services')>('$lib/apis/services');
	return {
		...actual,
		getServicesConfig: vi.fn(),
		getServicesStatus: vi.fn(),
		controlService: vi.fn(),
		saveServiceConfig: vi.fn(),
		saveServicesConfig: vi.fn()
	};
});

import * as api from '$lib/apis/services';
import {
	buildServiceUpdate,
	createServiceDispatchMonitor,
	formatIdle,
	initialServiceDispatchView,
	servicePhase,
	toServiceDraft,
	type ServiceDispatchView
} from './serviceDispatch';

const statusEntry: api.ServiceStatusEntry = {
	id: 'embedding',
	name: 'Embedding 服务',
	kind: 'embedding',
	base_url: 'http://192.168.31.200:18082/v1',
	model: '',
	mcp_model: 'embedding',
	idle_seconds: 3600,
	auto_start: true,
	status: {
		mcp_state: 'ready',
		loaded: true,
		ready: true,
		active: 0,
		pending: 0,
		pid: 10,
		ram_mib: 816.3,
		model: 'text-embedding',
		idle_seconds: 3600,
		idle_remaining_seconds: 3550
	},
	endpoint: { reachable: true, status_code: 200, error: null }
};

const configService: api.ServiceConfig = {
	id: 'embedding',
	name: 'Embedding 服务',
	kind: 'embedding',
	base_url: 'http://192.168.31.200:18082/v1',
	model: 'text-embedding',
	mcp_model: 'embedding',
	idle_seconds: 3600,
	auto_start: true,
	api_key_configured: true,
	api_key_masked: '****1234'
};

const configResponse: api.ServicesConfigResponse = {
	mcp: { url: 'http://192.168.31.60:3425/mcp/magpie/hub', token_configured: true, token_masked: '****9876' },
	services: [configService]
};

afterEach(() => {
	vi.clearAllMocks();
	vi.useRealTimers();
});

describe('service dispatch helpers', () => {
	it('derives phases from MCP model status', () => {
		expect(servicePhase(null)).toBe('unknown');
		expect(servicePhase(statusEntry)).toBe('online');
		expect(
			servicePhase({
				...statusEntry,
				status: { ...statusEntry.status!, ready: false, loaded: false, mcp_state: 'offline' }
			})
		).toBe('offline');
		expect(
			servicePhase({
				...statusEntry,
				status: { ...statusEntry.status!, ready: false, loaded: false, mcp_state: 'starting' }
			})
		).toBe('starting');
	});

	it('formats idle countdowns', () => {
		expect(formatIdle(null)).toBeNull();
		expect(formatIdle(-1)).toBeNull();
		expect(formatIdle(59)).toBe('0:59');
		expect(formatIdle(3599)).toBe('59:59');
		expect(formatIdle(3661)).toBe('1:01:01');
	});

	it('builds draft updates without overwriting a blank api key', () => {
		const draft = toServiceDraft(configService);
		expect(draft.api_key).toBe('');
		expect(buildServiceUpdate(draft)).toEqual({
			base_url: 'http://192.168.31.200:18082/v1',
			model: 'text-embedding',
			idle_seconds: 3600
		});
		expect(buildServiceUpdate({ ...draft, api_key: ' sk-new ', idle_seconds: '180' })).toEqual({
			base_url: 'http://192.168.31.200:18082/v1',
			model: 'text-embedding',
			idle_seconds: 180,
			api_key: 'sk-new'
		});
	});
});

describe('service dispatch monitor', () => {
	it('loads config and status, then runs actions and saves', async () => {
		vi.mocked(api.getServicesConfig).mockResolvedValue(configResponse);
		vi.mocked(api.getServicesStatus).mockResolvedValue({
			mcp: { configured: true, reachable: true, error: null },
			services: [statusEntry]
		});
		vi.mocked(api.controlService).mockResolvedValue({
			service_id: 'embedding',
			action: 'restart',
			status: statusEntry.status
		});
		vi.mocked(api.saveServiceConfig).mockResolvedValue({
			service: { ...configService, model: 'text-embedding-2' },
			applied: ['rag.embedding_model'],
			mcp_sync: null
		});

		let latest: ServiceDispatchView = initialServiceDispatchView;
		const monitor = createServiceDispatchMonitor();
		const session = monitor.activate('admin-token', (next) => {
			latest = next;
		});

		await vi.waitFor(() => expect(latest.config).not.toBeNull());
		await vi.waitFor(() => expect(latest.status?.services).toHaveLength(1));
		expect(latest.statusError).toBeNull();
		expect(api.getServicesConfig).toHaveBeenCalledWith('admin-token', expect.any(AbortSignal));
		expect(api.getServicesStatus).toHaveBeenCalledWith('admin-token', expect.any(AbortSignal));

		await session.act('embedding', 'restart');
		expect(api.controlService).toHaveBeenCalledWith('admin-token', 'embedding', 'restart');
		expect(latest.pendingAction).toBeNull();

		await session.saveService('embedding', { model: 'text-embedding-2' });
		expect(api.saveServiceConfig).toHaveBeenCalledWith('admin-token', 'embedding', {
			model: 'text-embedding-2'
		});
		expect(latest.config?.services[0].model).toBe('text-embedding-2');

		await session.saveMcp({ url: 'http://hub/mcp', token: 'new' });
		expect(api.saveServicesConfig).toHaveBeenCalledWith('admin-token', {
			mcp: { url: 'http://hub/mcp', token: 'new' }
		});

		session.deactivate();
	});

	it('exposes errors from actions on the view', async () => {
		vi.mocked(api.getServicesConfig).mockResolvedValue(configResponse);
		vi.mocked(api.getServicesStatus).mockResolvedValue({
			mcp: { configured: true, reachable: true, error: null },
			services: [statusEntry]
		});
		vi.mocked(api.controlService).mockRejectedValue(new api.ServicesRequestError(504, '启动超时'));

		let latest: ServiceDispatchView = initialServiceDispatchView;
		const session = createServiceDispatchMonitor().activate('admin-token', (next) => {
			latest = next;
		});
		await vi.waitFor(() => expect(latest.status).not.toBeNull());

		await expect(session.act('asr', 'start')).rejects.toMatchObject({ status: 504, detail: '启动超时' });
		expect(latest.actionError).toMatchObject({ status: 504, detail: '启动超时' });
		session.deactivate();
	});
});
