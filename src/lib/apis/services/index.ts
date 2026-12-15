import { WEBUI_API_BASE_URL } from '$lib/constants';

export type ServiceKind = 'embedding' | 'asr';

export type ServiceStatus = {
	mcp_state: string;
	loaded: boolean;
	ready: boolean;
	active: number;
	pending: number;
	pid: number | null;
	ram_mib: number | null;
	model: string | null;
	idle_seconds: number | null;
	idle_remaining_seconds: number | null;
};

export type EndpointProbe = {
	reachable: boolean;
	status_code: number | null;
	error: string | null;
};

export type ServiceStatusEntry = {
	id: string;
	name: string;
	kind: ServiceKind;
	base_url: string;
	model: string;
	mcp_model: string;
	idle_seconds: number;
	auto_start: boolean;
	status: ServiceStatus | null;
	endpoint: EndpointProbe;
};

export type ServicesStatusResponse = {
	mcp: { configured: boolean; reachable: boolean; error: string | null };
	services: ServiceStatusEntry[];
};

/**
 * Where a managed service gets its endpoint and model from.
 *
 * The backend resolves the model assignment and exposes it read-only. The
 * registry no longer stores URL/key/model, so the card only renders this.
 */
export type ServiceProvidedBy = {
	mode?: 'provider' | 'legacy' | 'unassigned' | string;
	purpose?: string;
	connection_id?: string;
	connection_name?: string;
	model?: string;
	upstream_model?: string;
};

export type ServiceConfig = {
	id: string;
	name: string;
	kind: ServiceKind;
	base_url?: string;
	model?: string;
	mcp_model: string;
	idle_seconds: number;
	auto_start: boolean;
	api_key_configured?: boolean;
	api_key_masked?: string;
	provided_by?: ServiceProvidedBy | string | null;
	provider?: ServiceProvidedBy | string | null;
	mode?: string;
	provider_connection_name?: string;
	provider_model?: string;
};

export type ServicesConfigResponse = {
	mcp: { url: string; token_configured: boolean; token_masked: string };
	services: ServiceConfig[];
	applied?: Record<string, string[]>;
	mcp_sync?: Array<{
		service_id: string;
		idle_seconds: number;
		applied: boolean;
		error: string | null;
	}>;
};

export type ServiceConfigUpdate = {
	name?: string;
	mcp_model?: string;
	idle_seconds?: number;
	auto_start?: boolean;
};

export type ServiceDispatchSavePayload = {
	mcp?: { url?: string; token?: string };
	services?: Array<ServiceConfigUpdate & { id: string }>;
};

export type ServiceSaveResponse = {
	service: ServiceConfig;
	applied: string[];
	mcp_sync: { service_id: string; idle_seconds: number; applied: boolean; error: string | null } | null;
};

export type ServiceAction = 'start' | 'stop' | 'restart';

export type ServiceControlResponse = {
	service_id: string;
	action: ServiceAction;
	status: ServiceStatus | null;
};

export class ServicesRequestError extends Error {
	constructor(
		readonly status: number,
		readonly detail?: string
	) {
		super(detail ?? `Service request failed (${status})`);
	}
}

async function request<T>(
	token: string,
	path: string,
	options: { method?: string; body?: unknown; signal?: AbortSignal } = {}
): Promise<T> {
	const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
	const init: RequestInit = {
		method: options.method ?? 'GET',
		credentials: 'include',
		headers,
		signal: options.signal
	};
	if (options.body !== undefined) {
		headers['Content-Type'] = 'application/json';
		init.body = JSON.stringify(options.body);
	}
	const response = await fetch(`${WEBUI_API_BASE_URL}/services/${path}`, init);
	if (!response.ok) {
		const body = await response.json().catch(() => null);
		const detail = body?.detail;
		const message = [detail, detail?.detail, detail?.message].find(
			(value): value is string => typeof value === 'string'
		);
		throw new ServicesRequestError(response.status, message);
	}
	return (await response.json()) as T;
}

export const getServicesStatus = (token: string, signal?: AbortSignal) =>
	request<ServicesStatusResponse>(token, 'status', { signal });

export const getServicesConfig = (token: string, signal?: AbortSignal) =>
	request<ServicesConfigResponse>(token, 'config', { signal });

export const saveServicesConfig = (token: string, payload: ServiceDispatchSavePayload) =>
	request<ServicesConfigResponse>(token, 'config', { method: 'PUT', body: payload });

export const saveServiceConfig = (token: string, serviceId: string, payload: ServiceConfigUpdate) =>
	request<ServiceSaveResponse>(token, `${serviceId}/config`, { method: 'PUT', body: payload });

export const controlService = (token: string, serviceId: string, action: ServiceAction) =>
	request<ServiceControlResponse>(token, `${serviceId}/${action}`, { method: 'POST' });
