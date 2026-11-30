import { WEBUI_API_BASE_URL } from '$lib/constants';

export type AsrStatus = {
	configured: boolean;
	state: 'unknown' | 'starting' | 'running' | 'stopping' | 'stopped';
	healthy: boolean;
	since: string | number | null;
};

export class AsrRequestError extends Error {
	constructor(
		readonly status: number,
		readonly detail?: string,
		readonly state?: string
	) {
		super(detail ?? `ASR request failed (${status})`);
	}
}

async function request(token: string, endpoint: 'status' | 'start' | 'stop', signal?: AbortSignal) {
	const response = await fetch(`${WEBUI_API_BASE_URL}/asr/${endpoint}`, {
		method: endpoint === 'status' ? 'GET' : 'POST',
		credentials: 'include',
		headers: { Authorization: `Bearer ${token}` },
		signal
	});
	if (!response.ok) {
		const body = await response.json().catch(() => null);
		const detail = body?.detail;
		const message = [detail, detail?.detail, detail?.message].find(
			(value): value is string => typeof value === 'string'
		);
		const state = [body?.state, detail?.state].find(
			(value): value is string => typeof value === 'string'
		);
		throw new AsrRequestError(response.status, message, state);
	}
	return (await response.json()) as AsrStatus;
}

export const getAsrStatus = (token: string, signal: AbortSignal) =>
	request(token, 'status', signal);
export const startAsr = (token: string) => request(token, 'start');
export const stopAsr = (token: string) => request(token, 'stop');
