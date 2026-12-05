import { describe, expect, it, vi } from 'vitest';

import {
	createAnswerImportSession,
	sameScope,
	type AnswerImportSessionState,
	type ImportScope
} from './answer-import-session';

const scope = (overrides: Partial<ImportScope> = {}): ImportScope => ({
	epoch: 1,
	generation: 1,
	accountKey: 'user:token',
	chatKey: '/c/1|1',
	...overrides
});

function harness(
	options: {
		createImpl?: () => Promise<{ id: string; title?: string }>;
		syncImpl?: (knowledgeId: string) => Promise<unknown>;
	} = {}
) {
	let current = scope();
	let state: AnswerImportSessionState | null = null;

	const createNote = vi.fn(
		options.createImpl ?? (async () => ({ id: 'note-1', title: 'ChatGPT · 2026-12-04' }))
	);
	const syncNote = vi.fn(
		options.syncImpl
			? async ({ knowledgeId }: { knowledgeId: string }) => options.syncImpl!(knowledgeId)
			: async () => ({ ok: true })
	);

	const session = createAnswerImportSession<{ md: string }>({
		scope: () => current,
		createNote,
		syncNote,
		isSyncSuccess: (result) => !(result && (result as { ok?: boolean }).ok === false),
		describeError: (error) =>
			typeof error === 'string' ? error : ((error as Error)?.message ?? 'failed'),
		onChange: (next) => {
			state = next;
		}
	});

	return {
		session,
		createNote,
		syncNote,
		get state() {
			return state ?? session.getState();
		},
		setCurrent: (next: ImportScope) => {
			current = next;
		}
	};
}

describe('sameScope', () => {
	it('is sensitive to epoch, generation, account and chat', () => {
		const base = scope();
		expect(sameScope(base, scope())).toBe(true);
		expect(sameScope(base, scope({ epoch: 2 }))).toBe(false);
		expect(sameScope(base, scope({ generation: 2 }))).toBe(false);
		expect(sameScope(base, scope({ accountKey: 'other:token' }))).toBe(false);
		expect(sameScope(base, scope({ chatKey: '/c/2|2' }))).toBe(false);
	});

	it('never revives a retired generation, even when the chat key returns', () => {
		const before = scope({ generation: 1, chatKey: '/c/1|1' });
		const afterReturning = scope({ generation: 3, chatKey: '/c/1|1' });
		expect(sameScope(before, afterReturning)).toBe(false);
	});
});

describe('saving a note without a knowledge base', () => {
	it('creates exactly one note and makes no sync request at all', async () => {
		const h = harness();

		await h.session.saveNote({ payload: { md: 'answer' } });

		expect(h.createNote).toHaveBeenCalledTimes(1);
		expect(h.syncNote).not.toHaveBeenCalled();
		expect(h.state.noteId).toBe('note-1');
		expect(h.state.targetKnowledgeId).toBeNull();
		expect(h.state.syncedKnowledgeId).toBeNull();
		expect(h.state.syncError).toBeNull();
	});

	it('treats an empty or blank selection as "note only"', async () => {
		const h = harness();

		await h.session.saveNote({
			payload: { md: 'answer' },
			knowledgeId: '   ',
			knowledgeName: 'KB'
		});

		expect(h.syncNote).not.toHaveBeenCalled();
		expect(h.state.targetKnowledgeId).toBeNull();
		expect(h.state.targetKnowledgeName).toBeNull();
	});
});

describe('saving with an explicit knowledge base', () => {
	it('syncs to exactly the base the user picked', async () => {
		const h = harness();

		await h.session.saveNote({
			payload: { md: 'answer' },
			knowledgeId: 'kb-9',
			knowledgeName: 'Team KB'
		});

		expect(h.syncNote).toHaveBeenCalledTimes(1);
		expect(h.syncNote).toHaveBeenCalledWith(
			expect.objectContaining({ noteId: 'note-1', knowledgeId: 'kb-9' })
		);
		expect(h.state.syncedKnowledgeId).toBe('kb-9');
		expect(h.state.targetKnowledgeName).toBe('Team KB');
	});

	it('never creates a second note when save is pressed twice', async () => {
		const h = harness();

		await h.session.saveNote({ payload: { md: 'a' } });
		await h.session.saveNote({ payload: { md: 'b' }, knowledgeId: 'kb-1' });

		expect(h.createNote).toHaveBeenCalledTimes(1);
		expect(h.syncNote).not.toHaveBeenCalled();
	});
});

describe('sync failures and retry', () => {
	it('keeps the note, reports the error, and retries the same note and target', async () => {
		let attempt = 0;
		const h = harness({
			syncImpl: async () => {
				attempt += 1;
				if (attempt === 1) return { ok: false, message: 'index offline' };
				return { ok: true };
			}
		});

		await h.session.saveNote({
			payload: { md: 'answer' },
			knowledgeId: 'kb-1',
			knowledgeName: 'KB One'
		});

		expect(h.state.noteId).toBe('note-1');
		expect(h.state.syncedKnowledgeId).toBeNull();
		expect(h.state.syncError).toBeTruthy();

		await h.session.retrySync();

		expect(h.createNote).toHaveBeenCalledTimes(1);
		expect(h.syncNote).toHaveBeenCalledTimes(2);
		for (const call of h.syncNote.mock.calls) {
			expect(call[0]).toEqual(expect.objectContaining({ noteId: 'note-1', knowledgeId: 'kb-1' }));
		}
		expect(h.state.syncedKnowledgeId).toBe('kb-1');
		expect(h.state.syncError).toBeNull();
	});

	it('does not retry when no knowledge base was ever chosen', async () => {
		const h = harness();

		await h.session.saveNote({ payload: { md: 'answer' } });
		await h.session.retrySync();

		expect(h.syncNote).not.toHaveBeenCalled();
	});
});

describe('stale results are dropped', () => {
	it('ignores a create that resolves after the dialog moved to another import', async () => {
		let resolveCreate: (value: { id: string; title?: string }) => void = () => {};
		const h = harness({
			createImpl: () =>
				new Promise((resolve) => {
					resolveCreate = resolve;
				})
		});

		const pending = h.session.saveNote({
			payload: { md: 'answer' },
			knowledgeId: 'kb-1'
		});

		// Reopened dialog / switched account or chat.
		h.setCurrent(scope({ epoch: 2 }));

		resolveCreate({ id: 'stale-note', title: 'stale' });
		await pending;

		expect(h.state.noteId).toBeNull();
		expect(h.syncNote).not.toHaveBeenCalled();
	});

	it('does not apply a sync result to a newer import', async () => {
		let resolveSync: (value: unknown) => void = () => {};
		const h = harness({
			syncImpl: () =>
				new Promise((resolve) => {
					resolveSync = resolve;
				})
		});

		const pending = h.session.saveNote({
			payload: { md: 'answer' },
			knowledgeId: 'kb-1'
		});

		// Let create resolve and the sync start.
		await Promise.resolve();
		await Promise.resolve();

		h.setCurrent(scope({ chatKey: '/c/2|2' }));
		resolveSync({ ok: true });
		await pending;

		expect(h.state.syncedKnowledgeId).toBeNull();
		// The request is not cancelled, but it must stop showing progress.
		expect(h.state.syncing).toBe(false);
	});

	it('never starts a sync for a create that lands after the dialog was closed', async () => {
		let resolveCreate: (value: { id: string }) => void = () => {};
		const h = harness({
			createImpl: () =>
				new Promise((resolve) => {
					resolveCreate = resolve;
				})
		});

		const pending = h.session.saveNote({
			payload: { md: 'answer' },
			knowledgeId: 'kb-1'
		});

		// Closing the dialog retires the scope immediately (new generation, same chat).
		h.setCurrent(scope({ generation: 2 }));

		resolveCreate({ id: 'late-note' });
		await pending;

		expect(h.state.noteId).toBeNull();
		expect(h.syncNote).not.toHaveBeenCalled();
		expect(h.state.syncing).toBe(false);
	});

	it('does not revive an old create after leaving and returning to the same chat', async () => {
		let resolveCreate: (value: { id: string }) => void = () => {};
		const h = harness({
			createImpl: () =>
				new Promise((resolve) => {
					resolveCreate = resolve;
				})
		});

		const pending = h.session.saveNote({
			payload: { md: 'answer' },
			knowledgeId: 'kb-1'
		});

		// Leave the chat, then come back: same path and chat id, new generation.
		h.setCurrent(scope({ generation: 2, chatKey: '/c/2|2' }));
		h.setCurrent(scope({ generation: 3, chatKey: '/c/1|1' }));

		resolveCreate({ id: 'stale-note' });
		await pending;

		expect(h.state.noteId).toBeNull();
		expect(h.state.creating).toBe(false);
		// No automatic sync for an import the user already navigated away from.
		expect(h.syncNote).not.toHaveBeenCalled();
	});

	it('drops an account change mid-create as well', async () => {
		let resolveCreate: (value: { id: string }) => void = () => {};
		const h = harness({
			createImpl: () =>
				new Promise((resolve) => {
					resolveCreate = resolve;
				})
		});

		const pending = h.session.saveNote({ payload: { md: 'answer' } });
		h.setCurrent(scope({ accountKey: 'someone-else:token' }));
		resolveCreate({ id: 'other-account-note' });
		await pending;

		expect(h.state.noteId).toBeNull();
	});
});
