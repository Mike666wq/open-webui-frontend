import { WEBUI_API_BASE_URL } from '$lib/constants';

export type SearchKind =
	| 'chat'
	| 'message'
	| 'note'
	| 'recording'
	| 'knowledge'
	| 'knowledge_file'
	| 'unknown';

export const SEARCH_KINDS: readonly SearchKind[] = [
	'chat',
	'knowledge',
	'knowledge_file',
	'message',
	'note',
	'recording'
];

export const SEARCH_KINDS_ORDERED: readonly SearchKind[] = [
	'chat',
	'message',
	'note',
	'recording',
	'knowledge',
	'knowledge_file'
];

export const LEGACY_SEARCH_KINDS: readonly SearchKind[] = ['chat', 'message', 'note'];

export type SearchResult = {
	id: string;
	kind: SearchKind;
	title: string;
	context: string;
	snippet: string;
	preview: string;
	url: string;
	updated_at: number;
	shared: boolean;
	pinned: boolean;
	knowledge_id?: string;
	file_id?: string;
	recording_id?: string;
};

export type SearchScope = { id: string; name: string; kind: 'folder' | 'channel' | string };

export type SearchResponse = {
	items: SearchResult[];
	has_more: boolean;
	scopes: SearchScope[];
	kinds: SearchKind[];
};

export type SearchQuery = {
	q: string;
	kind: string;
	sharing: string;
	scope: string;
	page: number;
};

export class SearchRequestError extends Error {
	constructor(
		public status: number,
		message: string,
		public detail: unknown = null
	) {
		super(message);
		this.name = 'SearchRequestError';
	}
}

const KNOWN_KINDS = new Set<SearchKind>(SEARCH_KINDS);

const asString = (value: unknown): string => (typeof value === 'string' ? value : '');

export const isSearchKind = (value: unknown): value is Exclude<SearchKind, 'unknown'> =>
	typeof value === 'string' && KNOWN_KINDS.has(value as SearchKind);

export const inferSearchKind = (id: string): SearchKind => {
	if (id.startsWith('knowledge_file:')) return 'knowledge_file';
	if (id.startsWith('knowledge:')) return 'knowledge';
	if (id.startsWith('recording:')) return 'recording';
	if (id.startsWith('note:')) return 'note';
	if (id.startsWith('message:')) return 'message';
	if (id.startsWith('chat:') || id.startsWith('shared:')) return 'chat';
	return 'unknown';
};

const parseKnowledgeTarget = (url: string) => {
	if (!url) return {} as { knowledge_id?: string; file_id?: string };
	try {
		const parsed = new URL(url, 'http://localhost');
		const match = parsed.pathname.match(/^\/workspace\/knowledge\/([^/]+)/);
		return {
			knowledge_id: match ? decodeURIComponent(match[1]) : undefined,
			file_id: parsed.searchParams.get('file') || undefined
		};
	} catch {
		return {};
	}
};

const parseRecordingTarget = (url: string): string => {
	if (!url) return '';
	try {
		const parsed = new URL(url, 'http://localhost');
		if (/^\/notes\/recordings\/?$/.test(parsed.pathname)) {
			return parsed.searchParams.get('id') || '';
		}
	} catch {
		/* Keep fields derived from the payload. */
	}
	return '';
};

export const normalizeSearchResult = (value: unknown): SearchResult | null => {
	if (!value || typeof value !== 'object') return null;
	const raw = value as Record<string, unknown>;
	const id = asString(raw.id);
	const kind = isSearchKind(raw.kind) ? raw.kind : id ? inferSearchKind(id) : 'unknown';
	if (!id && !asString(raw.title)) return null;

	const embedded = parseKnowledgeTarget(asString(raw.url));
	const embeddedRecording = parseRecordingTarget(asString(raw.url));
	const idBody = id.includes(':') ? id.slice(id.indexOf(':') + 1) : '';
	let knowledge_id = asString(raw.knowledge_id).trim() || embedded.knowledge_id;
	let file_id = asString(raw.file_id).trim() || embedded.file_id;
	let recording_id = asString(raw.recording_id).trim() || embeddedRecording;
	if (kind === 'knowledge' && !knowledge_id && idBody) knowledge_id = idBody;
	if (kind === 'knowledge_file' && !file_id && idBody) file_id = idBody;
	if (kind === 'recording' && !recording_id && idBody) recording_id = idBody;

	let url = asString(raw.url).trim();
	if (!url) {
		if (kind === 'knowledge' && knowledge_id) {
			url = `/workspace/knowledge/${encodeURIComponent(knowledge_id)}`;
		} else if (kind === 'knowledge_file' && knowledge_id && file_id) {
			url = `/workspace/knowledge/${encodeURIComponent(knowledge_id)}?file=${encodeURIComponent(file_id)}`;
		} else if (kind === 'recording' && recording_id) {
			url = `/notes/recordings?id=${encodeURIComponent(recording_id)}`;
		} else if (kind === 'note' && idBody) {
			url = `/notes/${encodeURIComponent(idBody)}`;
		}
	}

	const snippet = asString(raw.snippet);
	const preview = asString(raw.preview) || snippet;
	const updated_at =
		typeof raw.updated_at === 'number' && Number.isFinite(raw.updated_at) ? raw.updated_at : 0;

	return {
		id,
		kind,
		title: asString(raw.title),
		context: asString(raw.context),
		snippet,
		preview,
		url,
		updated_at,
		shared: Boolean(raw.shared),
		pinned: Boolean(raw.pinned),
		...(knowledge_id ? { knowledge_id } : {}),
		...(file_id ? { file_id } : {}),
		...(recording_id ? { recording_id } : {})
	};
};

const normalizeScope = (value: unknown): SearchScope | null => {
	if (!value || typeof value !== 'object') return null;
	const raw = value as Record<string, unknown>;
	const id = asString(raw.id);
	const name = asString(raw.name);
	if (!id || !name) return null;
	return { id, name, kind: asString(raw.kind) || 'folder' };
};

export const normalizeSearchResponse = (value: unknown): SearchResponse => {
	const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
	const items = Array.isArray(raw.items)
		? raw.items.map(normalizeSearchResult).filter((item): item is SearchResult => item !== null)
		: [];
	const canonicalOrder = new Map(SEARCH_KINDS_ORDERED.map((kind, index) => [kind, index]));
	const available = new Set<SearchKind>(
		Array.isArray(raw.kinds)
			? raw.kinds.filter((kind): kind is SearchKind => isSearchKind(kind))
			: items.map((item) => item.kind).filter((kind): kind is SearchKind => isSearchKind(kind))
	);
	if (!available.size) available.add('chat');
	const kinds = [...available].sort(
		(a, b) => (canonicalOrder.get(a) ?? 99) - (canonicalOrder.get(b) ?? 99)
	);
	const scopes = Array.isArray(raw.scopes)
		? raw.scopes.map(normalizeScope).filter((scope): scope is SearchScope => scope !== null)
		: [];

	return {
		items,
		has_more: Boolean(raw.has_more),
		scopes,
		kinds
	};
};

const errorDetail = (body: unknown, status: number): string => {
	if (typeof body === 'string' && body.trim()) return body.trim();
	if (body && typeof body === 'object') {
		const record = body as Record<string, unknown>;
		for (const key of ['detail', 'message', 'error']) {
			const value = record[key];
			if (typeof value === 'string' && value.trim()) return value.trim();
			if (value && typeof value === 'object') {
				const nested = value as Record<string, unknown>;
				for (const nestedKey of ['message', 'msg', 'error', 'detail']) {
					if (typeof nested[nestedKey] === 'string' && nested[nestedKey].trim()) {
						return nested[nestedKey].trim();
					}
				}
			}
		}
	}
	return `Request failed (${status})`;
};

export const searchWorkspace = async (
	token: string,
	filters: SearchQuery,
	signal: AbortSignal
): Promise<SearchResponse> => {
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(filters)) {
		params.set(key, String(value ?? ''));
	}
	const response = await fetch(`${WEBUI_API_BASE_URL}/search?${params.toString()}`, {
		headers: { Authorization: `Bearer ${token}` },
		signal
	});
	if (!response.ok) {
		const text = await response.text().catch(() => '');
		let body: unknown = text;
		try {
			body = text ? JSON.parse(text) : '';
		} catch {
			/* Keep the raw response text for diagnostics. */
		}
		throw new SearchRequestError(response.status, errorDetail(body, response.status), body);
	}
	let data: unknown;
	try {
		data = await response.json();
	} catch {
		throw new SearchRequestError(response.status, 'Invalid response from search.', null);
	}
	return normalizeSearchResponse(data);
};
