export const WORKSPACE_HOME_HREF = '/';
export const CHAT_HOME_HREF = '/?chat=1';

/**
 * Query parameters Chat reads from the root URL when a conversation is opened
 * from a link (models, temporary mode, prompt/query hand-off, media loading,
 * calls and message deep links). Keeping these on the root route preserves
 * every existing chat deep link now that `/` defaults to the workspace home.
 */
const CHAT_ROOT_QUERY_KEYS = new Set([
	'chat',
	'models',
	'model',
	'q',
	'temporary-chat',
	'youtube',
	'load-url',
	'call',
	'voice',
	'web-search',
	'image-generation',
	'video-generation',
	'code-interpreter',
	'tools',
	'tool-ids',
	'message'
]);

type UrlLike = Pick<URL, 'pathname' | 'searchParams'>;

export function isChatRootUrl(url: UrlLike): boolean {
	if (url.pathname !== '/') return false;
	if (url.searchParams.get('chat') === '1') return true;
	for (const key of CHAT_ROOT_QUERY_KEYS) {
		if (url.searchParams.has(key)) return true;
	}
	return false;
}

export function isWorkspaceHomeUrl(url: UrlLike): boolean {
	return url.pathname === '/' && !isChatRootUrl(url);
}

/**
 * True for the root main-chat URLs: legacy `/` and the canonical `/?chat=1`.
 * Other root deep links (`/?model=…`, `/?q=…`) still open their own chat tab.
 */
export function isMainChatUrl(url: UrlLike): boolean {
	if (url.pathname !== '/') return false;
	const params = [...url.searchParams.keys()];
	return params.length === 0 || url.searchParams.get('chat') === '1';
}

function toSearchParams(search: string): URLSearchParams {
	return new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
}

/** Ensure a root chat search string always carries `chat=1`, keeping other params. */
export function withChatHomeParam(search = ''): string {
	const input = toSearchParams(search);
	input.delete('chat');
	const params = new URLSearchParams();
	params.set('chat', '1');
	for (const [key, value] of input) params.append(key, value);
	return `?${params.toString()}`;
}

/** Build a canonical root chat URL (`/?chat=1&…`) from an optional search/hash. */
export function buildChatHomeHref(search = '', hash = ''): string {
	const normalizedHash = hash && !hash.startsWith('#') ? `#${hash}` : hash;
	return `/${withChatHomeParam(search)}${normalizedHash}`;
}

/**
 * Update only the temporary-chat flag for a root chat URL while preserving
 * `chat=1` and every other root query parameter. Non-root paths (for example
 * `/folders/:id`) keep their own pathname and never gain `chat=1`.
 */
export function updateTemporaryChatSearch(
	pathname: string,
	search: string,
	temporary: boolean,
	temporaryDefault: boolean
): string {
	const params = toSearchParams(search);
	if (temporary === temporaryDefault) params.delete('temporary-chat');
	else params.set('temporary-chat', String(temporary));
	if (pathname === '/') return withChatHomeParam(params.toString());
	const query = params.toString();
	return query ? `?${query}` : '';
}
