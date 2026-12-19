import { inferSearchKind, type SearchKind, type SearchResult } from '$lib/apis/search';

export const SEARCH_KIND_LABELS: Record<SearchKind, string> = {
	chat: 'Chats',
	message: 'Messages',
	note: 'Notes',
	recording: 'Recordings',
	knowledge: 'Knowledge bases',
	knowledge_file: 'Knowledge files',
	unknown: 'Results'
};

export const SEARCH_KIND_ORDER: SearchKind[] = [
	'chat',
	'message',
	'note',
	'recording',
	'knowledge',
	'knowledge_file'
];

/**
 * Product priority for the workspace search: materials (knowledge bases and
 * their files), notes and recordings come first; chat stays available as a
 * compatible secondary source.
 */
export const SEARCH_KIND_PRIORITY: SearchKind[] = [
	'knowledge',
	'knowledge_file',
	'note',
	'recording',
	'chat',
	'message'
];

const PRIORITY_INDEX = new Map<string, number>(
	[...SEARCH_KIND_PRIORITY, 'unknown'].map((kind, index) => [kind, index])
);

const kindPriority = (kind: string): number =>
	PRIORITY_INDEX.get(kind || 'unknown') ?? SEARCH_KIND_PRIORITY.length + 1;

/** Reorder the kinds advertised by the API into the product priority order. */
export function orderedSearchKinds(kinds: readonly string[]): SearchKind[] {
	const available = new Set(
		kinds.filter((kind): kind is SearchKind => SEARCH_KIND_PRIORITY.includes(kind as SearchKind))
	);
	return SEARCH_KIND_PRIORITY.filter((kind) => available.has(kind));
}

/** Stable sort that presents knowledge, files, notes and recordings before chat. */
export function prioritizeSearchResults<T extends Pick<SearchResult, 'kind'>>(results: readonly T[]): T[] {
	return results
		.map((result, index) => ({ result, index }))
		.sort(
			(a, b) => kindPriority(a.result.kind) - kindPriority(b.result.kind) || a.index - b.index
		)
		.map(({ result }) => result);
}

export type SearchResultGroup<T extends Pick<SearchResult, 'kind'> = SearchResult> = {
	kind: SearchKind;
	items: { result: T; index: number }[];
};

/**
 * Group results into priority ordered sections. `index` is the flat position
 * after priority sorting, so keyboard selection can stay a single index.
 */
export function groupSearchResults<T extends Pick<SearchResult, 'kind'>>(
	results: readonly T[]
): SearchResultGroup<T>[] {
	const sorted = prioritizeSearchResults(results);
	const groups: SearchResultGroup<T>[] = [];
	sorted.forEach((result, index) => {
		let group = groups.find((entry) => entry.kind === result.kind);
		if (!group) {
			group = { kind: result.kind, items: [] };
			groups.push(group);
		}
		group.items.push({ result, index });
	});
	return groups.sort((a, b) => kindPriority(a.kind) - kindPriority(b.kind));
}

/**
 * Build the visible source/path trail for a search result:
 * the folder, knowledge base or channel first, then the item title.
 */
export function searchResultPath(
	result: Pick<SearchResult, 'kind' | 'context' | 'title'>,
	localize: (value: string) => string = (value) => value
): string[] {
	const context = (result.context ?? '').trim();
	const title = (result.title ?? '').trim();
	const head = context ? localize(context) : localize(searchKindLabel(result.kind));
	const segments = [head, title].map((segment) => segment.trim()).filter(Boolean);
	return segments.length > 1 && segments[0] === segments[1] ? [segments[0]] : segments;
}

export const searchKindLabel = (kind: string): string =>
	SEARCH_KIND_LABELS[kind as SearchKind] ?? SEARCH_KIND_LABELS.unknown;

export const isKnowledgeKind = (kind: string): boolean =>
	kind === 'knowledge' || kind === 'knowledge_file';

export const isExtendedSearchKind = (kind: string): boolean =>
	kind === 'recording' || isKnowledgeKind(kind);

export const isLegacySearchKind = (kind: string): boolean =>
	kind === 'all' || kind === 'chat' || kind === 'message' || kind === 'note';

export type SearchResultTarget = {
	knowledgeId: string;
	fileId: string;
	recordingId: string;
	noteId: string;
};

const safeDecode = (value: string): string => {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
};

export function resolveSearchTarget(result: SearchResult): SearchResultTarget {
	const target: SearchResultTarget = {
		knowledgeId: result.knowledge_id?.trim() ?? '',
		fileId: result.file_id?.trim() ?? '',
		recordingId: result.recording_id?.trim() ?? '',
		noteId: ''
	};
	const id = result.id ?? '';
	if (!target.knowledgeId && id.startsWith('knowledge:')) {
		target.knowledgeId = id.slice('knowledge:'.length);
	}
	if (!target.fileId && id.startsWith('knowledge_file:')) {
		target.fileId = id.slice('knowledge_file:'.length);
	}
	if (!target.recordingId && id.startsWith('recording:')) {
		target.recordingId = id.slice('recording:'.length);
	}
	if (id.startsWith('note:')) {
		target.noteId = id.slice('note:'.length);
	}

	if (result.url) {
		try {
			const parsed = new URL(result.url, 'http://localhost');
			const knowledgeMatch = parsed.pathname.match(/^\/workspace\/knowledge\/([^/]+)/);
			if (!target.knowledgeId && knowledgeMatch) {
				target.knowledgeId = safeDecode(knowledgeMatch[1]);
			}
			if (!target.fileId && parsed.searchParams.get('file')) {
				target.fileId = parsed.searchParams.get('file') ?? '';
			}
			if (!target.recordingId && /^\/notes\/recordings\/?$/.test(parsed.pathname)) {
				target.recordingId = parsed.searchParams.get('id') ?? '';
			}
			const noteMatch = parsed.pathname.match(/^\/notes\/([^/]+)/);
			if (!target.noteId && noteMatch && noteMatch[1] !== 'recordings') {
				target.noteId = safeDecode(noteMatch[1]);
			}
		} catch {
			/* Keep fields derived from the result payload. */
		}
	}
	return target;
}

/**
 * Return the workspace route to open for a result, adding the active query
 * when the destination can highlight a match in the document body.
 */
export function searchResultTarget(result: SearchResult, query = ''): string {
	const target = resolveSearchTarget(result);
	const trimmedQuery = query.trim();
	const kind = result.kind || inferSearchKind(result.id ?? '');
	const rawUrl = (result.url ?? '').trim();

	let parsed: URL | null = null;
	if (rawUrl) {
		try {
			const candidate = new URL(rawUrl, 'http://localhost');
			if (candidate.origin === 'http://localhost') parsed = candidate;
			else return rawUrl;
		} catch {
			parsed = null;
		}
	}
	if (!parsed) parsed = new URL('/', 'http://localhost');

	if (kind === 'knowledge' && target.knowledgeId) {
		if (!parsed.pathname.startsWith('/workspace/knowledge/')) {
			parsed.pathname = `/workspace/knowledge/${encodeURIComponent(target.knowledgeId)}`;
		}
	} else if (kind === 'knowledge_file') {
		if (target.knowledgeId && !parsed.pathname.startsWith('/workspace/knowledge/')) {
			parsed.pathname = `/workspace/knowledge/${encodeURIComponent(target.knowledgeId)}`;
		}
		if (target.fileId) parsed.searchParams.set('file', target.fileId);
		if (trimmedQuery) parsed.searchParams.set('search', trimmedQuery);
	} else if (kind === 'recording') {
		if (!parsed.pathname.startsWith('/notes/recordings')) {
			parsed.pathname = '/notes/recordings';
			parsed.search = '';
		}
		if (target.recordingId) parsed.searchParams.set('id', target.recordingId);
	} else if (kind === 'note') {
		if (target.noteId && !parsed.pathname.startsWith('/notes/')) {
			parsed.pathname = `/notes/${encodeURIComponent(target.noteId)}`;
		}
		if (trimmedQuery && !parsed.searchParams.get('search')) {
			parsed.searchParams.set('search', trimmedQuery);
		}
	}

	return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

const statusOf = (error: unknown): number | null => {
	if (!error || typeof error !== 'object') return null;
	const record = error as Record<string, unknown>;
	for (const key of ['status', 'statusCode']) {
		if (typeof record[key] === 'number' && Number.isFinite(record[key]))
			return record[key] as number;
	}
	const response = record.response;
	if (response && typeof response === 'object') {
		const status = (response as Record<string, unknown>).status;
		if (typeof status === 'number') return status;
	}
	return null;
};

const textOf = (error: unknown): string => {
	if (!error) return '';
	if (typeof error === 'string') return error;
	if (error instanceof Error) return error.message;
	if (typeof error === 'object') {
		const record = error as Record<string, unknown>;
		for (const key of ['message', 'detail', 'error', 'reason']) {
			if (typeof record[key] === 'string' && record[key].trim()) return record[key] as string;
		}
		try {
			return JSON.stringify(record);
		} catch {
			return '';
		}
	}
	return String(error);
};

export type PreviewErrorKind = 'revoked' | 'unavailable';

export function previewErrorKind(error: unknown): PreviewErrorKind {
	const status = statusOf(error);
	if (status !== null && [401, 403, 404, 410].includes(status)) return 'revoked';
	const text = textOf(error);
	if (
		/\b(401|403|404|410)\b|not found|forbidden|unauthori[sz]ed|permission|access denied|revoked|no longer (?:available|have access)|deleted|removed/i.test(
			text
		)
	) {
		return 'revoked';
	}
	return 'unavailable';
}

export function previewErrorMessage(
	error: unknown,
	subject: 'note' | 'knowledge' | 'document',
	translate: (key: string) => string
): string {
	if (previewErrorKind(error) === 'revoked') {
		if (subject === 'knowledge') {
			return translate(
				'This knowledge base is no longer available or you no longer have access to it.'
			);
		}
		if (subject === 'document') {
			return translate('This document is no longer available or you no longer have access to it.');
		}
		return translate('This note is no longer available or you no longer have access to it.');
	}
	if (subject === 'knowledge') return translate('Failed to load knowledge base preview');
	if (subject === 'document') return translate('Failed to load document preview');
	return translate('Failed to load note preview');
}

export function searchErrorKey(error: unknown): string {
	const status = statusOf(error);
	if (status === 401) return 'Your session expired. Sign in again to search.';
	if (status === 403)
		return 'Search access was revoked or is not permitted. Check your permissions and try again.';
	if (status === 429) return 'Too many searches. Wait a moment and try again.';
	if (status === 422)
		return 'This search request was not accepted by the server. Clear filters and try again.';
	if (status !== null && status >= 500)
		return 'The search service is temporarily unavailable. Try again later.';
	if (error instanceof TypeError)
		return 'Could not reach the search service. Check your connection and try again.';
	return 'Search is unavailable. Please try again.';
}

export function extractSearchTerms(query: string, limit = 12): string[] {
	const seen = new Set<string>();
	const terms: string[] = [];
	for (const raw of (query ?? '').toLowerCase().split(/\s+/)) {
		const term = raw.trim();
		if (!term || seen.has(term)) continue;
		seen.add(term);
		terms.push(term);
		if (terms.length >= limit) break;
	}
	return terms;
}
