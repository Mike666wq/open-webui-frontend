/**
 * Whether a chat is row-authoritative ("marked"), and what to do when a save
 * cannot be expressed as a delta.
 *
 * Server capability (`features.chat_message_delta`) is global; row authority is
 * per chat (`messages_normalized_at`). A capable server can still serve
 * ordinary, snapshot-based chats, so the two must not be conflated: a capable
 * backend must not make the client refuse to save an ordinary chat.
 */

/** Reads the per-chat flag from any of the shapes the API may return. */
export const readChatNormalized = (payload: unknown): boolean | null => {
	if (!payload || typeof payload !== 'object') return null;
	const candidates = [
		(payload as any).messages_normalized_at,
		(payload as any).chat?.messages_normalized_at,
		(payload as any).chat?.chat?.messages_normalized_at
	];
	for (const value of candidates) {
		if (typeof value === 'number') return value > 0;
		if (value === null) return false;
	}
	return null;
};

/**
 * The server refuses a whole-history write on a marked chat (instead of
 * silently ignoring it): 409 with `detail.code = 'chat_history_not_writable'`
 * (`MARKED_CHAT_HISTORY_ERROR` in backend/open_webui/models/chats.py).
 * Status is checked as well, so a proxy/version that drops the body still
 * reaches the same decision.
 */
export const isMarkedChatConflict = (result: { status?: number; body?: any } | null): boolean => {
	if (!result) return false;
	if (result.status === 409) return true;
	const detail = result.body?.detail ?? result.body;
	const code = typeof detail === 'object' && detail ? detail.code : undefined;
	return code === 'chat_history_not_writable';
};

/**
 * After re-fetching the baseline, a save that still cannot become a delta:
 * - a marked chat must not receive a snapshot (it would be ignored);
 * - an ordinary chat keeps the previous whole-history write.
 */
export const decideLegacySave = (normalized: boolean | null): 'skip' | 'write' =>
	normalized === true ? 'skip' : 'write';
