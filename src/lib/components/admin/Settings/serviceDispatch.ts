import {
	ServicesRequestError,
	controlService,
	getServicesConfig,
	getServicesStatus,
	saveServiceConfig,
	saveServicesConfig,
	type ServiceAction,
	type ServiceConfig,
	type ServiceConfigUpdate,
	type ServiceDispatchSavePayload,
	type ServiceSaveResponse,
	type ServicesConfigResponse,
	type ServicesStatusResponse,
	type ServiceStatusEntry
} from '$lib/apis/services';

export type ServicePhase = 'online' | 'starting' | 'offline' | 'unknown';

export type ServiceDraft = {
	mcp_model: string;
	idle_seconds: string;
	auto_start: boolean;
};

export type ServiceProviderInfo = {
	mode: 'provider' | 'legacy' | 'unassigned';
	connectionName: string;
	model: string;
	url: string;
};

export type ServiceDispatchView = {
	status: ServicesStatusResponse | null;
	config: ServicesConfigResponse | null;
	statusError: ServicesRequestError | true | null;
	actionError: ServicesRequestError | true | null;
	pendingAction: string | null;
	saving: boolean;
};

export const initialServiceDispatchView: ServiceDispatchView = {
	status: null,
	config: null,
	statusError: null,
	actionError: null,
	pendingAction: null,
	saving: false
};

const STARTING_STATES = new Set(['starting', 'loading', 'warming', 'pulling']);
const OFFLINE_STATES = new Set(['offline', 'stopped', 'unloaded', 'idle', 'sleeping']);

export function servicePhase(entry: ServiceStatusEntry | null | undefined): ServicePhase {
	if (!entry?.status) return 'unknown';
	const status = entry.status;
	if (status.ready) return 'online';
	const state = (status.mcp_state || '').toLowerCase();
	if (STARTING_STATES.has(state)) return 'starting';
	if (OFFLINE_STATES.has(state)) return 'offline';
	return status.loaded ? 'online' : 'offline';
}

export function formatIdle(seconds: number | null | undefined): string | null {
	if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return null;
	const total = Math.floor(seconds);
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const rest = total % 60;
	const pad = (value: number) => String(value).padStart(2, '0');
	return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`;
}

export function toServiceDraft(service: ServiceConfig): ServiceDraft {
	return {
		mcp_model: service.mcp_model ?? '',
		idle_seconds: String(service.idle_seconds ?? 0),
		auto_start: service.auto_start !== false
	};
}

export function buildServiceUpdate(draft: ServiceDraft): ServiceConfigUpdate {
	const update: ServiceConfigUpdate = {
		mcp_model: draft.mcp_model.trim(),
		auto_start: Boolean(draft.auto_start)
	};
	const idle = Number(draft.idle_seconds);
	if (draft.idle_seconds.trim() !== '' && Number.isFinite(idle)) update.idle_seconds = Math.trunc(idle);
	return update;
}

/**
 * Resolve the read-only provider line of a service card.
 *
 * The backend contract is `provided_by: { mode, connection_name, model }`.
 * Older responses are normalised too so a stale backend still shows its
 * legacy endpoint instead of nothing.
 */
export function serviceProvider(service: ServiceConfig): ServiceProviderInfo {
	const raw = (service.provided_by ?? service.provider) as any;
	let mode = '';
	let connectionName = '';
	let model = '';
	if (typeof raw === 'string') {
		connectionName = raw;
		model = service.model ?? '';
		mode = connectionName ? 'provider' : '';
	} else if (raw && typeof raw === 'object') {
		mode = typeof raw.mode === 'string' ? raw.mode : '';
		connectionName =
			raw.connection_name ?? raw.name ?? raw.connection_label ?? raw.connection ?? raw.connection?.name ?? '';
		model = raw.upstream_model ?? raw.model ?? raw.model_id ?? raw.model_name ?? '';
		if (!mode && connectionName) mode = 'provider';
	}
	if (!mode && typeof service.mode === 'string') mode = service.mode;
	if (!mode && service.provider_connection_name) {
		mode = 'provider';
		connectionName = service.provider_connection_name;
		model = service.provider_model ?? model;
	}
	const url = service.base_url ?? '';
	if (mode === 'legacy') {
		return { mode: 'legacy', connectionName: '', model: model || service.model || '', url };
	}
	if (connectionName || mode === 'provider') {
		return {
			mode: 'provider',
			connectionName,
			model: model || service.model || '',
			url
		};
	}
	return { mode: 'unassigned', connectionName: '', model: service.model ?? '', url };
}

export function createServiceDispatchMonitor() {
	let active:
		| {
				token: string;
				publish: (view: ServiceDispatchView) => void;
		  }
		| undefined;

	function activate(token: string, publish: (view: ServiceDispatchView) => void) {
		let view = { ...initialServiceDispatchView };
		const session = { token, publish };
		active = session;
		let statusRequest: AbortController | undefined;
		let configRequest: AbortController | undefined;
		let disposed = false;

		const isCurrent = () => active === session && !disposed;

		function update(patch: Partial<ServiceDispatchView>) {
			view = { ...view, ...patch };
			if (active === session) publish(view);
		}

		async function loadConfig() {
			configRequest?.abort();
			const request = new AbortController();
			configRequest = request;
			try {
				const config = await getServicesConfig(token, request.signal);
				if (!isCurrent() || request.signal.aborted) return;
				update({ config });
			} catch {
				if (!isCurrent() || request.signal.aborted) return;
				update({ actionError: true });
			} finally {
				if (configRequest === request) configRequest = undefined;
			}
		}

		async function refreshStatus() {
			if (!isCurrent() || statusRequest) return;
			const request = new AbortController();
			statusRequest = request;
			try {
				const status = await getServicesStatus(token, request.signal);
				if (!isCurrent() || request.signal.aborted) return;
				update({ status, statusError: null });
			} catch (error) {
				if (!isCurrent() || request.signal.aborted) return;
				update({ statusError: error instanceof ServicesRequestError ? error : true });
			} finally {
				if (statusRequest === request) statusRequest = undefined;
			}
		}

		async function act(serviceId: string, action: ServiceAction) {
			if (!isCurrent() || view.pendingAction) return;
			update({ pendingAction: `${serviceId}:${action}`, actionError: null });
			try {
				await controlService(token, serviceId, action);
			} catch (error) {
				if (isCurrent()) {
					update({ actionError: error instanceof ServicesRequestError ? error : true });
				}
				throw error;
			} finally {
				if (isCurrent()) {
					update({ pendingAction: null });
					void refreshStatus();
				}
			}
		}

		async function saveService(serviceId: string, payload: ServiceConfigUpdate) {
			if (!isCurrent() || view.saving) return null;
			update({ saving: true, actionError: null });
			try {
				const result = await saveServiceConfig(token, serviceId, payload);
				if (isCurrent() && view.config && result?.service) {
					update({
						config: {
							...view.config,
							services: view.config.services.map((item) =>
								item.id === result.service.id ? result.service : item
							)
						}
					});
				}
				return result as ServiceSaveResponse;
			} catch (error) {
				if (isCurrent()) {
					update({ actionError: error instanceof ServicesRequestError ? error : true });
				}
				throw error;
			} finally {
				if (isCurrent()) {
					update({ saving: false });
					void refreshStatus();
				}
			}
		}

		async function saveMcp(payload: NonNullable<ServiceDispatchSavePayload['mcp']>) {
			if (!isCurrent() || view.saving) return null;
			update({ saving: true, actionError: null });
			try {
				const result = await saveServicesConfig(token, { mcp: payload });
				if (isCurrent()) {
					update({ config: result });
					void refreshStatus();
				}
				return result;
			} catch (error) {
				if (isCurrent()) {
					update({ actionError: error instanceof ServicesRequestError ? error : true });
				}
				throw error;
			} finally {
				if (isCurrent()) update({ saving: false });
			}
		}

		async function reload() {
			await Promise.all([loadConfig(), refreshStatus()]);
		}

		publish(view);
		void reload();
		const timer = setInterval(() => {
			if (!statusRequest) void refreshStatus();
		}, 10_000);

		return {
			act,
			saveService,
			saveMcp,
			reload,
			deactivate() {
				disposed = true;
				clearInterval(timer);
				statusRequest?.abort();
				configRequest?.abort();
				if (active === session) active = undefined;
			}
		};
	}

	return { activate };
}
