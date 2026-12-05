import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

import { supportsChatMessageDelta } from './chat-message-delta';
import { decideLegacySave, readChatNormalized } from './chat-save-policy';

const here = dirname(fileURLToPath(import.meta.url));
const chat = readFileSync(join(here, '../components/chat/Chat.svelte'), 'utf8');
const messages = readFileSync(join(here, '../components/chat/Messages.svelte'), 'utf8');

describe('mixed-version chat message writes', () => {
	it('opts in only when GET /api/config explicitly advertises the capability', () => {
		expect(supportsChatMessageDelta({ features: { chat_message_delta: true } })).toBe(true);
		// Old backend omits the field; false and malformed config also stay legacy.
		expect(supportsChatMessageDelta({ features: {} })).toBe(false);
		expect(supportsChatMessageDelta({ features: { chat_message_delta: false } })).toBe(false);
		expect(supportsChatMessageDelta(null)).toBe(false);
	});

	it('retains the prior snapshot write on the old-backend branch', () => {
		expect(chat).toContain('if (supportsChatMessageDelta($config))');
		expect(chat).toContain('history: { currentId: history.currentId, messages: changedMessages }');
		expect(chat).toContain('messages: messages,');
		expect(messages).toContain('if (!supportsChatMessageDelta($config))');
		expect(messages).toContain('history: history,');
	});

	it('decides a legacy snapshot by row authority, not by server capability', () => {
		// Behaviour lives in the policy module and is unit-tested there; the
		// components must consult it instead of inferring "marked" from the
		// global capability flag.
		expect(decideLegacySave(true)).toBe('skip');
		expect(decideLegacySave(false)).toBe('write');
		expect(readChatNormalized({ chat: { messages_normalized_at: 42 } })).toBe(true);
		expect(chat).toContain('decideLegacySave(readChatNormalized(');
		expect(messages).toContain('decideLegacySave(readChatNormalized(');
		expect(chat).toContain('refreshPersistedBaseline(');
		expect(messages).toContain('refreshBaseline(');
	});

	it('applies a delta response only through the scoped helper', () => {
		// A stale response (other chat / older baseline) must not rewrite state;
		// that guarantee is unit-tested in chat-delta-apply.test.ts.
		expect(chat).toContain('applyDeltaResponse({');
		expect(messages).toContain('applyDeltaResponse({');
		expect(chat).toContain('epochAtSend');
		expect(messages).toContain('epochAtSend');
	});

	it('sends an explicit delta before ever considering the snapshot fallback', () => {
		const chatDeltaBranch = chat.slice(
			chat.indexOf('const deltaSupported = supportsChatMessageDelta($config)')
		);
		const deltaBranch = chatDeltaBranch.indexOf("if (plan.mode === 'delta')");
		const detailedCall = chatDeltaBranch.indexOf('updateChatByIdDetailed(');
		expect(deltaBranch).toBeGreaterThanOrEqual(0);
		expect(detailedCall).toBeGreaterThan(deltaBranch);
		expect(chatDeltaBranch).toContain('isMarkedChatConflict(result)');

		const messagesDelta = messages.slice(messages.indexOf('const updateChatNow = async () => {'));
		expect(messagesDelta.indexOf("if (plan.mode === 'delta')")).toBeLessThan(
			messagesDelta.indexOf('updateChatByIdDetailed(')
		);
		expect(messagesDelta).toContain('isMarkedChatConflict(result)');
	});

	it('never serializes a history/messages snapshot into a delta request', () => {
		const api = readFileSync(join(here, '../apis/chats/index.ts'), 'utf8');
		const helper = api.slice(api.indexOf('export const updateChatMessageDelta'));
		const body = helper.slice(0, helper.indexOf('export const compactChatById'));
		expect(body).toContain('chat: chatPatch ?? {}');
		expect(body).toContain('message_delta: messageDelta');
		expect(body).not.toContain('history: history');
		expect(body).not.toContain('messages: messages');
	});
});
