import { WEBUI_API_BASE_URL } from '$lib/constants';

export type ReadingProgressKind = 'note' | 'file';

export type ReadingProgressTarget = {
	kind: ReadingProgressKind;
	resourceId: string;
	/** Required for notes; omitted for knowledge/file documents. */
	pageId?: string;
};

export type ReadingProgressResponse = {
	progress: number | null;
	updated_at: number;
};

export type ReadingProgressApiResult =
	| ({ status: 'ok' } & ReadingProgressResponse)
	| { status: 'conflict' }
	| { status: 'unavailable' };

export const normalizeReadingProgress = (value: unknown): number | null => {
	if (value === null || value === undefined) return null;
	const number = Number(value);
	if (!Number.isFinite(number)) return null;
	return Math.max(0, Math.min(1, number));
};

export const normalizeReadingUpdatedAt = (value: unknown): number => {
	const number = Number(value);
	return Number.isFinite(number) && number > 0 ? number : 0;
};

export const isValidReadingProgressTarget = (
	target: ReadingProgressTarget | null | undefined
): target is ReadingProgressTarget => {
	if (!target || (target.kind !== 'note' && target.kind !== 'file')) return false;
	if (!String(target.resourceId ?? '').trim()) return false;
	if (target.kind === 'note' && !String(target.pageId ?? '').trim()) return false;
	return true;
};

export const readingProgressUrl = (target: ReadingProgressTarget): string => {
	const base = `${WEBUI_API_BASE_URL}/reading-progress/${target.kind}/${encodeURIComponent(target.resourceId)}`;
	if (target.kind !== 'note') return base;
	const pageId = String(target.pageId ?? '').trim();
	if (!pageId) throw new Error('page_id is required for note reading progress');
	return `${base}?page_id=${encodeURIComponent(pageId)}`;
};

type RequestOptions = { signal?: AbortSignal };

const parseProgressResponse = async (response: Response): Promise<ReadingProgressApiResult> => {
	if (response.status === 409) return { status: 'conflict' };
	if (!response.ok) return { status: 'unavailable' };
	try {
		const body = (await response.json()) as Record<string, unknown> | null;
		return {
			status: 'ok',
			progress: normalizeReadingProgress(body?.progress),
			updated_at: normalizeReadingUpdatedAt(body?.updated_at)
		};
	} catch {
		return { status: 'unavailable' };
	}
};

/** Quietly degrades to unavailable on 401/403/404/405/501/503/network errors. */
export const getReadingProgress = async (
	token: string,
	target: ReadingProgressTarget,
	{ signal }: RequestOptions = {}
): Promise<ReadingProgressApiResult> => {
	if (!token || !isValidReadingProgressTarget(target)) return { status: 'unavailable' };
	let url: string;
	try {
		url = readingProgressUrl(target);
	} catch {
		return { status: 'unavailable' };
	}
	try {
		const response = await fetch(url, {
			method: 'GET',
			headers: {
				Accept: 'application/json',
				authorization: `Bearer ${token}`
			},
			signal
		});
		return await parseProgressResponse(response);
	} catch {
		return { status: 'unavailable' };
	}
};

export const putReadingProgress = async (
	token: string,
	target: ReadingProgressTarget,
	payload: { progress: number; expected_updated_at: number },
	{ signal }: RequestOptions = {}
): Promise<ReadingProgressApiResult> => {
	if (!token || !isValidReadingProgressTarget(target)) return { status: 'unavailable' };
	const progress = normalizeReadingProgress(payload?.progress);
	if (progress === null) return { status: 'unavailable' };
	const expectedUpdatedAt = Number(payload?.expected_updated_at);
	if (!Number.isFinite(expectedUpdatedAt) || expectedUpdatedAt < 0) {
		return { status: 'unavailable' };
	}
	let url: string;
	try {
		url = readingProgressUrl(target);
	} catch {
		return { status: 'unavailable' };
	}
	try {
		const response = await fetch(url, {
			method: 'PUT',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				authorization: `Bearer ${token}`
			},
			// Only numeric progress metadata is sent; document text never leaves the client.
			body: JSON.stringify({
				progress,
				expected_updated_at: normalizeReadingUpdatedAt(expectedUpdatedAt)
			}),
			signal
		});
		return await parseProgressResponse(response);
	} catch {
		return { status: 'unavailable' };
	}
};

export const readingProgressApi = {
	get: getReadingProgress,
	put: putReadingProgress
};
