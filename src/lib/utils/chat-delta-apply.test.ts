import { describe, expect, it } from 'vitest';

import {
	applyDeltaResponse,
	normalizeServerMessages,
	type PersistedBaseline
} from './chat-delta-apply';
import { diffMessageFields } from './chat-message-delta';

const baseline = (
	messages: Record<string, any> = {},
	currentId: string | null = null
): PersistedBaseline => ({
	messages: structuredClone(messages),
	currentId,
	epoch: 7
});

const input = (overrides: Record<string, any> = {}) => ({
	baseline: baseline(),
	localMessages: {},
	delta: { messages: {} },
	serverMessages: {},
	// undefined = the response did not report a pointer at all.
	serverCurrentId: undefined,
	epochAtSend: 7,
	chatIdAtSend: 'chat-a',
	currentChatId: 'chat-a',
	...overrides
});

describe('applyDeltaResponse scope', () => {
	it('ignores a response for a chat the user already left', () => {
		const base = baseline({ m1: { content: 'old' } }, 'm1');
		const local = { m1: { content: 'old' } };

		const applied = applyDeltaResponse(
			input({
				baseline: base,
				localMessages: local,
				delta: { messages: { m1: { content: 'new' } }, currentId: 'm1' },
				serverMessages: { m1: { content: 'new' } },
				serverCurrentId: 'm1',
				currentChatId: 'chat-b'
			})
		);

		expect(applied).toBe(false);
		expect(base.messages?.m1.content).toBe('old');
		expect(base.currentId).toBe('m1');
		expect(local.m1.content).toBe('old');
	});

	it('ignores a response once the baseline generation was reseeded (A→B→A)', () => {
		const base = baseline({ m1: { content: 'old' } });
		base.epoch = 9; // reseeded twice while the request was in flight

		const applied = applyDeltaResponse(
			input({ baseline: base, serverMessages: { m1: { content: 'stale' } } })
		);

		expect(applied).toBe(false);
		expect(base.messages?.m1.content).toBe('old');
	});

	it('ignores a response with no baseline at all', () => {
		const base = baseline();
		base.messages = null;
		expect(
			applyDeltaResponse(input({ baseline: base, serverMessages: { m1: { content: 'x' } } }))
		).toBe(false);
	});
});

describe('applyDeltaResponse fields', () => {
	it('updates the baseline only for the messages the delta named', () => {
		const base = baseline({ m1: { content: 'old', rating: null }, other: { content: 'keep' } });
		const local = { m1: { content: 'new', rating: null }, other: { content: 'keep' } };

		applyDeltaResponse(
			input({
				baseline: base,
				localMessages: local,
				delta: { messages: { m1: { content: 'new' } } },
				serverMessages: {
					m1: { content: 'new', rating: null, childrenIds: ['x'] },
					other: { content: 'server-old' }
				}
			})
		);

		expect(base.messages?.m1).toEqual({
			content: 'new',
			rating: null,
			childrenIds: ['x'],
			parentId: null
		});
		expect(base.messages?.other.content).toBe('keep');
		expect(local.other.content).toBe('keep');
	});

	it('does not overwrite an unrelated message the user edited meanwhile', () => {
		const base = baseline({ a: { content: 'a0' }, b: { content: 'b0' } });
		const local = { a: { content: 'a1' }, b: { content: 'b-local-edit' } };

		applyDeltaResponse(
			input({
				baseline: base,
				localMessages: local,
				delta: { messages: { a: { content: 'a1' } } },
				serverMessages: { a: { content: 'a1' }, b: { content: 'server-b' } }
			})
		);

		expect(local.b.content).toBe('b-local-edit');
		expect(base.messages?.b.content).toBe('b0');
	});

	it('keeps a newer local value for a field that changed after the request', () => {
		const base = baseline({ m: { content: 'a', rating: null } });
		const local = { m: { content: 'a', rating: 1 } }; // user rated while saving

		applyDeltaResponse(
			input({
				baseline: base,
				localMessages: local,
				delta: { messages: { m: { rating: 0 } } },
				serverMessages: { m: { content: 'a', rating: 0 } }
			})
		);

		expect(local.m.rating).toBe(1);
		expect(base.messages?.m.rating).toBe(0);
	});

	it('adopts an empty string the server stored for a cleared field', () => {
		const base = baseline({ m: { content: 'text' } });
		const local = { m: { content: 'text' } };

		applyDeltaResponse(
			input({
				baseline: base,
				localMessages: local,
				delta: { messages: { m: { content: 'text', originalContent: null } } },
				serverMessages: { m: { content: '', originalContent: null } }
			})
		);

		expect(local.m.content).toBe('');
		expect(base.messages?.m.content).toBe('');
	});

	it('clears the pointer only for an explicit null, not for an omitted one', () => {
		const base = baseline({ m: { content: 'x' } }, 'm');

		// Server omitted the pointer: keep what the delta asked for.
		applyDeltaResponse(
			input({ baseline: base, delta: { messages: {}, currentId: 'n' }, serverMessages: {} })
		);
		expect(base.currentId).toBe('n');

		// Server explicitly cleared it.
		applyDeltaResponse(
			input({
				baseline: base,
				delta: { messages: {}, currentId: null },
				serverMessages: {},
				serverCurrentId: null
			})
		);
		expect(base.currentId).toBeNull();

		// A response without currentId never touches the pointer.
		base.currentId = 'm';
		applyDeltaResponse(input({ baseline: base, delta: { messages: {} }, serverMessages: {} }));
		expect(base.currentId).toBe('m');
	});

	it('moves the pointer only when the delta carried one', () => {
		const base = baseline({ m: { content: 'x' } }, 'm');

		applyDeltaResponse(input({ baseline: base, delta: { messages: {} }, serverMessages: {} }));
		expect(base.currentId).toBe('m');

		applyDeltaResponse(
			input({
				baseline: base,
				delta: { messages: {}, currentId: 'n' },
				serverMessages: {},
				serverCurrentId: 'n'
			})
		);
		expect(base.currentId).toBe('n');
	});
});

describe('normalizeServerMessages', () => {
	it('fills the root parentId the rows endpoint omits', () => {
		const normalized = normalizeServerMessages({
			u1: { id: 'u1', role: 'user', content: 'x', childrenIds: ['a1'] }
		});
		expect(normalized.u1.parentId).toBeNull();
		expect(normalized.u1.childrenIds).toEqual(['a1']);
	});

	it('stops the phantom parentId diff on an unchanged root message', () => {
		const local = { id: 'u1', parentId: null, childrenIds: ['a1'], role: 'user', content: 'x' };
		const serverRaw = { id: 'u1', role: 'user', content: 'x', childrenIds: ['a1'] };
		const baseline = normalizeServerMessages({ u1: serverRaw });
		expect(diffMessageFields(baseline.u1, local)).toEqual({});
	});
});
