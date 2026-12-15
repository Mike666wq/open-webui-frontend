import { WEBUI_API_BASE_URL } from '$lib/constants';
import type { ProviderError } from '$lib/utils/provider-errors';

/**
 * A failed provider request.
 *
 * The backend keeps the stage, the reason and the suggested action next to the
 * message. They travel with the error so the interface can offer a recovery
 * instead of only repeating what went wrong.
 */
export class ProviderApiError extends Error {
	providerError: ProviderError | null;

	constructor(message: string, providerError: ProviderError | null = null) {
		super(message);
		this.name = 'ProviderApiError';
		this.providerError = providerError;
	}
}

/** The taxonomy of a failed request, when the backend sent one. */
const providerErrorOf = (body: any): ProviderError | null => {
	const candidate = body?.error ?? body?.detail?.error ?? null;
	if (candidate && typeof candidate === 'object' && typeof candidate.category === 'string') {
		return candidate as ProviderError;
	}
	return null;
};

const request = async (
	path: string,
	options: RequestInit = {},
	keepFailure?: (body: any) => boolean
) => {
	const token = typeof localStorage !== 'undefined' ? localStorage.token : '';
	let response: Response;
	try {
		response = await fetch(`${WEBUI_API_BASE_URL}/providers${path}`, {
			...options,
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				...(token ? { authorization: `Bearer ${token}` } : {}),
				...options.headers
			}
		});
	} catch {
		throw new Error('Cannot reach the Open WebUI server. Check your connection and try again.');
	}
	const body = await response.json().catch(() => ({}));
	if (!response.ok && !keepFailure?.(body)) {
		const detail = body?.detail;
		const message = [detail?.message, detail?.error?.message, detail, body?.message].find(
			(value) => typeof value === 'string'
		);
		throw new ProviderApiError(
			message ?? `Request failed (${response.status})`,
			providerErrorOf(body)
		);
	}
	return body;
};

export interface ProviderServiceDeclaration {
	supported?: boolean;
	unsupported_reason?: string | null;
	adapters?: string[];
	auth_types?: string[];
	discovery?: 'remote' | 'preset' | 'manual' | 'none';
	model_requirement?: 'required' | 'defaulted' | 'none';
	endpoint?: { kind?: string; url?: string };
	preset_models?: { upstream_id: string; display_name?: string; uses?: Record<string, string> }[];
	limits?: Record<string, number | string[]>;
	options?: Record<string, (string | number)[]>;
	notes?: string | null;
}

export interface ProviderTemplate {
	id: string;
	name: string;
	protocol: string;
	protocol_label?: string;
	group: string;
	group_label?: string;
	auth_types: string[];
	default_base_url: string;
	docs_url?: string;
	supported: boolean;
	unsupported_reason?: string | null;
	/** What the template serves, per purpose. The backend is the authority. */
	services?: Record<string, ProviderServiceDeclaration> | null;
}

export interface ProviderTemplateGroup {
	id: string;
	label: string;
	order: number;
}

/**
 * The catalog endpoint answers with the grouped template list. Older backends
 * answer with a bare array, so both shapes are accepted here.
 */
export const getProviderCatalog = async () => {
	const body = await request('');
	const data = Array.isArray(body) ? body : (body?.data ?? []);
	const groups = Array.isArray(body?.groups) ? body.groups : [];
	return {
		data: data as ProviderTemplate[],
		groups: groups as ProviderTemplateGroup[],
		service_contract_version:
			typeof body?.service_contract_version === 'number' ? body.service_contract_version : 0
	};
};
export const getProviderConnections = () => request('/connections');
export const createProviderConnection = (payload: Record<string, unknown>) =>
	request('/connections', { method: 'POST', body: JSON.stringify(payload) });
export const updateProviderConnection = (id: string, payload: Record<string, unknown>) =>
	request(`/connections/${encodeURIComponent(id)}`, {
		method: 'PATCH',
		body: JSON.stringify(payload)
	});
export const deleteProviderConnection = (id: string) =>
	request(`/connections/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const verifyProviderConnection = (id: string) =>
	request(`/connections/${encodeURIComponent(id)}/verify`, { method: 'POST', body: '{}' });
export const verifyProviderDraft = (payload: Record<string, unknown>) =>
	request(
		'/connections/verify',
		{ method: 'POST', body: JSON.stringify(payload) },
		// A classified draft failure can carry a result for each service on a non-2xx response.
		(body) => body?.ok === false && body?.status === 'failed' && body.services &&
			typeof body.services === 'object'
	);
export const getProviderModels = (purpose = 'chat') =>
	request(`/models?purpose=${encodeURIComponent(purpose)}`);
export const testProviderModel = (id: string, payload: Record<string, unknown>, signal?: AbortSignal) =>
	request(`/connections/${encodeURIComponent(id)}/model-test`, {
		method: 'POST',
		body: JSON.stringify(payload),
		signal
	});
export const getMediaMigration = () => request('/media-migration');
export const migrateMediaSetting = (purpose: string, fingerprint: string) =>
	request('/media-migration', {
		method: 'POST',
		body: JSON.stringify({ purpose, fingerprint })
	});

export const startChatGPTLogin = (connectionId?: string) =>
	request('/auth/chatgpt/start', {
		method: 'POST',
		body: JSON.stringify({
			mode: 'browser',
			...(connectionId ? { connection_id: connectionId } : {})
		})
	});
export const completeChatGPTLogin = (attemptId: string, callbackUrl: string) =>
	request(`/auth/chatgpt/${encodeURIComponent(attemptId)}/callback`, {
		method: 'POST',
		body: JSON.stringify({ callback_url: callbackUrl })
	});
export const getChatGPTLoginStatus = (attemptId: string) =>
	request(`/auth/chatgpt/${encodeURIComponent(attemptId)}`);
export const cancelChatGPTLogin = (attemptId: string) =>
	request(`/auth/chatgpt/${encodeURIComponent(attemptId)}`, { method: 'DELETE' });
export const disconnectChatGPTConnection = (connectionId: string) =>
	request(`/auth/chatgpt/connection/${encodeURIComponent(connectionId)}`, { method: 'DELETE' });

export const startKimiLogin = (connectionId?: string) =>
	request('/auth/kimi/start', {
		method: 'POST',
		body: JSON.stringify(connectionId ? { connection_id: connectionId } : {})
	});
export const getKimiLoginStatus = (attemptId: string) =>
	request(`/auth/kimi/${encodeURIComponent(attemptId)}`);
export const cancelKimiLogin = (attemptId: string) =>
	request(`/auth/kimi/${encodeURIComponent(attemptId)}`, { method: 'DELETE' });
export const disconnectKimiConnection = (connectionId: string) =>
	request(`/auth/kimi/connection/${encodeURIComponent(connectionId)}`, { method: 'DELETE' });

export const setProviderConnectionEnabled = (id: string, enabled: boolean) =>
	request(`/connections/${encodeURIComponent(id)}/enabled`, {
		method: 'PUT',
		body: JSON.stringify({ enabled })
	});
export const fetchProviderModels = (id: string, purpose?: string) =>
	request(
		`/connections/${encodeURIComponent(id)}/models/fetch${
			purpose ? `?purpose=${encodeURIComponent(purpose)}` : ''
		}`,
		{
			method: 'POST',
			body: '{}'
		}
	);
/**
 * List the voices of a speech service.
 *
 * The call is a read-only metadata request: it never activates a voice and
 * never runs an inference. An adapter that cannot answer it says so locally.
 */
export const fetchProviderVoices = (id: string, purpose = 'speech', voiceType = 'system') =>
	request(`/connections/${encodeURIComponent(id)}/voices/fetch`, {
		method: 'POST',
		body: JSON.stringify({ purpose, voice_type: voiceType })
	});
export const addProviderModels = (
	id: string,
	payload: {
		upstream_ids: string[];
		display_names?: Record<string, string>;
		uses?: Record<string, string>;
		source?: 'provider' | 'preset' | 'manual';
	}
) =>
	request(`/connections/${encodeURIComponent(id)}/models`, {
		method: 'POST',
		body: JSON.stringify(payload)
	});
export const updateProviderModel = (
	id: string,
	upstream_id: string,
	payload: {
		display_name?: string;
		uses?: Record<string, string>;
		enabled?: boolean;
		capabilities?: Partial<Record<'vision' | 'file_upload' | 'file_context' | 'web_search', boolean | null>>;
	}
) =>
	request(`/connections/${encodeURIComponent(id)}/models/${encodeURIComponent(upstream_id)}`, {
		method: 'PUT',
		body: JSON.stringify(payload)
	});
export const removeProviderModel = (id: string, upstream_id: string) =>
	request(`/connections/${encodeURIComponent(id)}/models/${encodeURIComponent(upstream_id)}`, {
		method: 'DELETE'
	});
export const getProviderCalls = (filters: Record<string, string> = {}) =>
	request(`/calls/history?${new URLSearchParams(filters)}`);
export const previewLegacyMigration = () => request('/legacy-migration/preview');
export const applyLegacyMigration = (payload: Record<string, unknown>) =>
	request('/legacy-migration/apply', { method: 'POST', body: JSON.stringify(payload) });

/**
 * Media purposes are assigned explicitly, never inferred.
 *
 * Each of transcript / speech / image / realtime voice has exactly one exit:
 * a provider connection plus one of its whitelisted models. The view reports
 * the legacy block alongside it so an administrator can see what was
 * configured before and revert, without the legacy values being authoritative.
 */
export interface MediaAssignmentLegacy {
	engine: string;
	base_url: string;
	normalized_base_url: string;
	model: string;
	has_api_key: boolean;
	configured: boolean;
}

export interface MediaAssignmentReason {
	code: string;
	message: string;
}

export interface MediaAssignmentPurpose {
	purpose: 'chat' | 'embedding' | 'transcription' | 'speech' | 'image' | 'realtime';
	label: string;
	mode: 'provider' | 'legacy' | 'unconfigured';
	connection_id: string;
	connection_name: string;
	model: string;
	upstream_model: string;
	adapter: string;
	legacy: MediaAssignmentLegacy;
	ready: boolean;
	reasons: MediaAssignmentReason[];
}

export interface MediaAssignmentCandidateModel {
	id: string;
	upstream_id: string;
	display_name: string;
	enabled: boolean;
	verification: string;
}

export interface MediaAssignmentCandidate {
	connection_id: string;
	name: string;
	provider_id: string;
	visibility: string;
	adapter: string;
	supported: boolean;
	models: MediaAssignmentCandidateModel[];
}

export interface MediaAssignmentView {
	object: string;
	purposes: MediaAssignmentPurpose[];
	candidates: Record<string, MediaAssignmentCandidate[]>;
}

export const getMediaAssignment = (): Promise<MediaAssignmentView> => request('/media-assignment');

export const assignMediaPurpose = (purpose: string, connectionId: string, modelId: string) =>
	request(`/media-assignment/${encodeURIComponent(purpose)}`, {
		method: 'PUT',
		body: JSON.stringify({ connection_id: connectionId, model_id: modelId })
	});

export const revertMediaPurpose = (purpose: string) =>
	request(`/media-assignment/${encodeURIComponent(purpose)}`, { method: 'DELETE' });
