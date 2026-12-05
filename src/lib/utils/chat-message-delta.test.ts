import { describe, expect, it } from 'vitest';
import {
	buildDelta,
	deltaForChangedMessages,
	deltaForUpdatedMessage,
	diffMessageFields,
	explicitMessagePatch,
	insertMessagePayload,
	supportsChatMessageDelta,
	isGeneratingPlaceholder,
	planHistoryWrite
} from './chat-message-delta';

describe('supportsChatMessageDelta', () => {
	it('opts in only when the existing config store explicitly says true', () => {
		expect(supportsChatMessageDelta({ features: { chat_message_delta: true } })).toBe(true);
		expect(supportsChatMessageDelta({ features: { chat_message_delta: false } })).toBe(false);
		expect(supportsChatMessageDelta({ features: {} })).toBe(false);
		expect(supportsChatMessageDelta({})).toBe(false);
		expect(supportsChatMessageDelta(undefined)).toBe(false);
	});
});

const message = (
	id: string,
	parentId: string | null,
	role: string,
	content: string,
	extra = {}
) => ({
	id,
	parentId,
	childrenIds: [],
	role,
	content,
	timestamp: 1700000000,
	...extra
});

describe('diffMessageFields', () => {
	it('sends only the changed fields and never the server-owned ones', () => {
		const previous = message('m-a1', 'm-u1', 'assistant', 'old', { done: true });
		const next = {
			...previous,
			content: 'edited',
			childrenIds: ['m-x'],
			user_id: 'someone-else',
			role: 'user',
			timestamp: 1
		};

		expect(diffMessageFields(previous, next)).toEqual({ content: 'edited' });
	});

	it('turns a cleared field into null so JSON does not drop the key', () => {
		const previous = message('m-a1', 'm-u1', 'assistant', 'answer', { files: [{ id: 'f1' }] });
		const next = { ...previous, files: undefined };

		const patch = diffMessageFields(previous, next);
		expect(patch).toEqual({ files: null });
		expect(JSON.parse(JSON.stringify(patch))).toEqual({ files: null });
	});

	it('falls back to an insert payload when there is no stored copy', () => {
		const next = message('m-new', 'm-u1', 'assistant', 'copied', {
			childrenIds: ['x'],
			user_id: 'u-1'
		});

		expect(diffMessageFields(undefined, next)).toEqual({
			parentId: 'm-u1',
			role: 'assistant',
			content: 'copied',
			timestamp: 1700000000
		});
	});
});

describe('insertMessagePayload', () => {
	it('keeps the tree edge but drops the derived child list and owner', () => {
		const payload = insertMessagePayload(
			message('m-new', 'm-a1', 'assistant', 'spoken', {
				childrenIds: ['m-u2'],
				user_id: 'u-1',
				chat_id: 'c1',
				meta: { voice: { model: 'x' } }
			})
		);

		expect(payload.parentId).toBe('m-a1');
		expect(payload).not.toHaveProperty('childrenIds');
		expect(payload).not.toHaveProperty('user_id');
		expect(payload).not.toHaveProperty('chat_id');
		expect(payload.meta).toEqual({ voice: { model: 'x' } });
	});
});

describe('delta builders', () => {
	it('returns null when nothing changed and no pointer was given', () => {
		expect(buildDelta({ m1: {} })).toBeNull();
	});

	it('moves the pointer without any message payload', () => {
		expect(buildDelta({}, 'm-a2')).toEqual({ messages: {}, currentId: 'm-a2' });
	});

	it('diffs one message against the persisted copy', () => {
		const previous = message('m-a1', 'm-u1', 'assistant', 'answer');
		const next = { ...previous, annotation: { rating: 1 } };

		expect(deltaForUpdatedMessage('m-a1', previous, next)).toEqual({
			messages: { 'm-a1': { annotation: { rating: 1 } } }
		});
	});

	it('inserts messages the baseline does not have and diffs the rest', () => {
		const previous = message('m-u2', 'm-a1', 'user', 'next question');
		const inserted = message('m-voice', 'm-a1', 'assistant', 'spoken reply');
		const reparented = { ...previous, parentId: 'm-voice' };

		const delta = deltaForChangedMessages(
			{ 'm-voice': inserted, 'm-u2': reparented },
			{ 'm-u2': previous },
			'm-voice'
		);

		expect(delta).toEqual({
			messages: {
				'm-voice': {
					parentId: 'm-a1',
					role: 'assistant',
					content: 'spoken reply',
					timestamp: 1700000000
				},
				'm-u2': { parentId: 'm-voice' }
			},
			currentId: 'm-voice'
		});
	});
});

describe('isGeneratingPlaceholder', () => {
	it('recognises an assistant row the server has started but not filled', () => {
		expect(isGeneratingPlaceholder(message('m-a1', 'm-u1', 'assistant', '', { done: false }))).toBe(
			true
		);
		expect(
			isGeneratingPlaceholder(message('m-a1', 'm-u1', 'assistant', 'text', { done: false }))
		).toBe(false);
		expect(isGeneratingPlaceholder(message('m-u1', null, 'user', ''))).toBe(false);
	});
});

describe('planHistoryWrite', () => {
	const prompt = message('m-u1', null, 'user', 'q');
	const reply = message('m-a1', 'm-u1', 'assistant', 'answer');

	it('skips a snapshot that matches the server state', () => {
		const plan = planHistoryWrite(
			{ 'm-u1': prompt, 'm-a1': reply },
			{ messages: { 'm-u1': prompt, 'm-a1': reply }, currentId: 'm-a1' },
			{ persistedCurrentId: 'm-a1' }
		);

		expect(plan.mode).toBe('skip');
	});

	it('turns a field edit and a new branch into a delta', () => {
		const edited = { ...reply, content: 'edited' };
		const copy = message('m-copy', 'm-u1', 'assistant', 'copied');

		const plan = planHistoryWrite(
			{ 'm-u1': prompt, 'm-a1': reply },
			{ messages: { 'm-u1': prompt, 'm-a1': edited, 'm-copy': copy }, currentId: 'm-copy' },
			{ persistedCurrentId: 'm-a1' }
		);

		expect(plan.mode).toBe('delta');
		if (plan.mode !== 'delta') return;
		expect(plan.delta.messages['m-a1']).toEqual({ content: 'edited' });
		expect(plan.delta.messages['m-copy'].parentId).toBe('m-u1');
		expect(plan.delta.messages['m-copy']).not.toHaveProperty('childrenIds');
		expect(plan.delta.currentId).toBe('m-copy');
	});

	it('never touches a message the server is still generating', () => {
		const streaming = message('m-a1', 'm-u1', 'assistant', 'partial', { done: false });
		const localStreaming = { ...streaming, content: 'partial + more' };

		const plan = planHistoryWrite(
			{ 'm-u1': prompt, 'm-a1': streaming },
			{ messages: { 'm-u1': prompt, 'm-a1': localStreaming }, currentId: 'm-a1' },
			{ persistedCurrentId: 'm-a1' }
		);

		expect(plan.mode).toBe('skip');
	});

	it('never inserts an assistant message the server is still generating', () => {
		// A turn the server created but has not finished: not in the baseline,
		// and it already has text from the stream.
		const streaming = message('m-a2', 'm-u2', 'assistant', 'partial text', { done: false });
		const nextPrompt = message('m-u2', 'm-a1', 'user', 'next question');

		const plan = planHistoryWrite(
			{ 'm-u1': prompt, 'm-a1': reply },
			{
				messages: { 'm-u1': prompt, 'm-a1': reply, 'm-u2': nextPrompt, 'm-a2': streaming },
				currentId: 'm-a2'
			},
			{ persistedCurrentId: 'm-a1' }
		);

		expect(plan.mode).toBe('delta');
		if (plan.mode !== 'delta') return;
		expect(plan.delta.messages).not.toHaveProperty('m-a2');
		expect(plan.delta.messages).toHaveProperty('m-u2');
	});

	it('falls back to the legacy write when the snapshot removes a message', () => {
		const plan = planHistoryWrite(
			{ 'm-u1': prompt, 'm-a1': reply },
			{ messages: { 'm-u1': prompt }, currentId: 'm-u1' },
			{ persistedCurrentId: 'm-a1' }
		);

		expect(plan.mode).toBe('legacy');
		if (plan.mode !== 'legacy') return;
		expect(plan.removed).toEqual(['m-a1']);
	});

	it('keeps going when the removal was already applied by its own DELETE', () => {
		const plan = planHistoryWrite(
			{ 'm-u1': prompt, 'm-a1': reply },
			{ messages: { 'm-u1': prompt }, currentId: 'm-u1' },
			{ persistedCurrentId: 'm-a1', removalsAppliedExternally: true }
		);

		expect(plan.mode).toBe('delta');
		if (plan.mode !== 'delta') return;
		expect(plan.delta.messages).toEqual({});
		expect(plan.delta.currentId).toBe('m-u1');
	});

	it('falls back to the legacy write without a baseline', () => {
		expect(planHistoryWrite(null, { messages: { 'm-u1': prompt } }).mode).toBe('legacy');
	});

	it('does not insert new messages when inserts are disabled', () => {
		const copy = message('m-copy', 'm-u1', 'assistant', 'copied');
		const plan = planHistoryWrite(
			{ 'm-u1': prompt, 'm-a1': reply },
			{ messages: { 'm-u1': prompt, 'm-a1': reply, 'm-copy': copy }, currentId: 'm-copy' },
			{ persistedCurrentId: 'm-a1', allowInserts: false }
		);

		expect(plan.mode).toBe('delta');
		if (plan.mode !== 'delta') return;
		expect(plan.delta.messages).toEqual({});
	});

	it('carries the read version when one is supplied', () => {
		const edited = { ...reply, content: 'edited' };
		const plan = planHistoryWrite(
			{ 'm-u1': prompt, 'm-a1': reply },
			{ messages: { 'm-u1': prompt, 'm-a1': edited }, currentId: 'm-a1' },
			{ persistedCurrentId: 'm-a1', baseUpdatedAt: 1700000123 }
		);

		expect(plan.mode).toBe('delta');
		if (plan.mode !== 'delta') return;
		expect(plan.delta.base_updated_at).toBe(1700000123);
	});
});

describe('explicitMessagePatch', () => {
	it('sends the edited fields even when they look unchanged', () => {
		expect(explicitMessagePatch('m1', { content: 'same' })).toEqual({
			messages: { m1: { content: 'same' } }
		});
	});

	it('keeps an empty string and turns a cleared files field into null', () => {
		expect(explicitMessagePatch('m1', { content: '', files: undefined })).toEqual({
			messages: { m1: { content: '', files: null } }
		});
	});
});
