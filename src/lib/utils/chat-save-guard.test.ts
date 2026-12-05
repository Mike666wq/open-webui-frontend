import { describe, expect, it } from 'vitest';

import { ChatSaveGuard, chatSaveGuard } from './chat-save-guard';

describe('ChatSaveGuard', () => {
	it('discards a response from an older generation after a refresh', () => {
		const guard = new ChatSaveGuard();
		const ticket = guard.begin('chat-a');

		guard.bumpEpoch('chat-a');

		expect(guard.canApply(ticket, 'chat-a')).toBe(false);
	});

	it('applies a response from the current generation', () => {
		const guard = new ChatSaveGuard();

		guard.bumpEpoch('chat-a');
		const ticket = guard.begin('chat-a');

		expect(guard.canApply(ticket, 'chat-a')).toBe(true);
	});

	it('does not let an older response overwrite a newer save', () => {
		const guard = new ChatSaveGuard();
		const first = guard.begin('chat-a');
		const second = guard.begin('chat-a');

		// The second request finished first; the first response arrives last.
		expect(guard.canApply(second, 'chat-a')).toBe(true);
		expect(guard.canApply(first, 'chat-a')).toBe(false);
	});

	it('drops a response for a chat that is no longer displayed', () => {
		const guard = new ChatSaveGuard();
		const ticket = guard.begin('chat-a');

		expect(guard.canApply(ticket, 'chat-b')).toBe(false);
	});
});

describe('shared chatSaveGuard', () => {
	it('is one instance, so an epoch bump in Chat invalidates a Messages ticket', () => {
		expect(chatSaveGuard).toBeInstanceOf(ChatSaveGuard);

		const ticket = chatSaveGuard.begin('chat-shared');
		chatSaveGuard.bumpEpoch('chat-shared');

		expect(chatSaveGuard.canApply(ticket, 'chat-shared')).toBe(false);
	});
});
