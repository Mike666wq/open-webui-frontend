import { describe, expect, it } from 'vitest';

import { decideLegacySave, isMarkedChatConflict, readChatNormalized } from './chat-save-policy';

describe('readChatNormalized', () => {
	it('reads the flat and nested shapes the chat API may use', () => {
		expect(readChatNormalized({ messages_normalized_at: 1796450000 })).toBe(true);
		expect(readChatNormalized({ chat: { messages_normalized_at: 1796450000 } })).toBe(true);
		expect(readChatNormalized({ chat: { chat: { messages_normalized_at: 1 } } })).toBe(true);
	});

	it('distinguishes "explicitly not marked" from "unknown"', () => {
		expect(readChatNormalized({ messages_normalized_at: null })).toBe(false);
		expect(readChatNormalized({ chat: { messages_normalized_at: null } })).toBe(false);
		expect(readChatNormalized({ chat: { history: {} } })).toBeNull();
		expect(readChatNormalized({})).toBeNull();
		expect(readChatNormalized(null)).toBeNull();
		expect(readChatNormalized('chat')).toBeNull();
	});

	it('treats a zero timestamp as not marked', () => {
		expect(readChatNormalized({ messages_normalized_at: 0 })).toBe(false);
	});
});

describe('decideLegacySave', () => {
	it('refuses a snapshot only for a chat known to be marked', () => {
		expect(decideLegacySave(true)).toBe('skip');
	});

	it('keeps the safe whole-history write for ordinary or unknown chats', () => {
		expect(decideLegacySave(false)).toBe('write');
		expect(decideLegacySave(null)).toBe('write');
	});
});

describe('isMarkedChatConflict', () => {
	it('recognises the status or the structured code', () => {
		// Real contract: 409 + detail.code = chat_history_not_writable.
		expect(isMarkedChatConflict({ status: 409, body: {} })).toBe(true);
		expect(
			isMarkedChatConflict({
				status: 409,
				body: { detail: { code: 'chat_history_not_writable', message: 'rows win' } }
			})
		).toBe(true);
		// Body-only spelling still recognised when a proxy rewrites the status.
		expect(
			isMarkedChatConflict({ status: 200, body: { detail: { code: 'chat_history_not_writable' } } })
		).toBe(true);
		// The invented codes must not count as the real contract.
		expect(
			isMarkedChatConflict({ status: 200, body: { detail: { code: 'chat_messages_normalized' } } })
		).toBe(false);
	});

	it('does not treat a transient failure as a marked-chat conflict', () => {
		expect(isMarkedChatConflict({ status: 500, body: { detail: 'boom' } })).toBe(false);
		expect(isMarkedChatConflict({ status: 0, body: null })).toBe(false);
		expect(isMarkedChatConflict(null)).toBe(false);
	});
});
