/**
 * I1 — save/sync orchestration for the answer import dialog.
 *
 * Two rules are easy to get wrong in a Svelte component and expensive when they
 * go wrong, so they live here instead:
 *
 * 1. Saving a note is **note-only by default**. A sync happens only when the
 *    user picked a knowledge base at the moment they pressed save; an empty
 *    selection never produces a sync request.
 * 2. Every asynchronous result is bound to the *scope* it started in
 *    (dialog epoch + account + chat). If the dialog was reopened, the account
 *    changed, or the user moved to another chat while a request was in flight,
 *    the result is dropped instead of being applied to a different import.
 *
 * The retry path only ever touches the note and target captured at save time,
 * so a failed sync can be retried without creating a second note or drifting to
 * another knowledge base.
 */

export interface ImportScope {
	/** Bumped whenever the dialog is opened/reset. */
	epoch: number;
	/**
	 * Monotonic generation, never reused. Leaving a chat and coming back (or
	 * remounting the dialog) produces a *new* generation, so an in-flight
	 * request from the previous visit can never match the current scope again —
	 * comparing the chat key alone would make "away and back" look identical.
	 */
	generation: number;
	/** `user id:token` of the account that owns the dialog. */
	accountKey: string;
	/** Path + chat id the dialog was opened for. */
	chatKey: string;
}

export const sameScope = (a: ImportScope, b: ImportScope): boolean =>
	a.epoch === b.epoch &&
	a.generation === b.generation &&
	a.accountKey === b.accountKey &&
	a.chatKey === b.chatKey;

export interface AnswerImportSessionState {
	creating: boolean;
	syncing: boolean;
	noteId: string | null;
	noteTitle: string | null;
	noteError: string | null;
	syncError: string | null;
	/** Knowledge base chosen when the note was saved; `null` means note-only. */
	targetKnowledgeId: string | null;
	targetKnowledgeName: string | null;
	syncedKnowledgeId: string | null;
}

export interface CreatedNote {
	id: string;
	title?: string | null;
}

export interface SyncInput {
	noteId: string;
	knowledgeId: string;
	scope: ImportScope;
}

export interface AnswerImportSessionDeps<Payload> {
	/** Current scope, read fresh at every step. */
	scope: () => ImportScope;
	createNote: (payload: Payload, scope: ImportScope) => Promise<CreatedNote>;
	syncNote: (input: SyncInput) => Promise<unknown>;
	/** A sync response may report failure without throwing. */
	isSyncSuccess: (result: unknown) => boolean;
	describeError: (error: unknown) => string;
	onChange?: (state: AnswerImportSessionState) => void;
}

export interface SaveAnswerNoteInput<Payload> {
	payload: Payload;
	/** Explicit user choice; empty means "save the note only". */
	knowledgeId?: string | null;
	knowledgeName?: string | null;
}

const EMPTY_STATE: AnswerImportSessionState = {
	creating: false,
	syncing: false,
	noteId: null,
	noteTitle: null,
	noteError: null,
	syncError: null,
	targetKnowledgeId: null,
	targetKnowledgeName: null,
	syncedKnowledgeId: null
};

export const emptyAnswerImportState = (): AnswerImportSessionState => ({ ...EMPTY_STATE });

export interface AnswerImportSession<Payload> {
	getState: () => AnswerImportSessionState;
	saveNote: (input: SaveAnswerNoteInput<Payload>) => Promise<AnswerImportSessionState>;
	retrySync: () => Promise<AnswerImportSessionState>;
}

export function createAnswerImportSession<Payload>(
	deps: AnswerImportSessionDeps<Payload>
): AnswerImportSession<Payload> {
	let state: AnswerImportSessionState = { ...EMPTY_STATE };

	const emit = (next: AnswerImportSessionState) => {
		state = next;
		deps.onChange?.({ ...state });
	};

	const isCurrent = (scope: ImportScope) => sameScope(scope, deps.scope());

	async function sync(scope: ImportScope) {
		const noteId = state.noteId;
		const knowledgeId = state.targetKnowledgeId;

		if (!noteId || !knowledgeId || state.syncing) return state;

		emit({ ...state, syncing: true, syncError: null });

		try {
			const result = await deps.syncNote({ noteId, knowledgeId, scope });

			// The dialog moved on (reopen / account / chat). The request was
			// already sent and is not cancelled, but its result cannot be applied
			// to the import now on screen — stop showing progress for it.
			if (!isCurrent(scope)) {
				emit({ ...state, syncing: false });
				return state;
			}

			if (!deps.isSyncSuccess(result)) {
				throw result;
			}

			emit({ ...state, syncing: false, syncError: null, syncedKnowledgeId: knowledgeId });
		} catch (error) {
			if (!isCurrent(scope)) {
				emit({ ...state, syncing: false });
				return state;
			}
			emit({ ...state, syncing: false, syncError: deps.describeError(error) });
		}

		return state;
	}

	async function saveNote(input: SaveAnswerNoteInput<Payload>) {
		// One note per dialog scope: a double click must not create two notes.
		if (state.creating || state.noteId) return state;

		const scope = deps.scope();
		const knowledgeId = (input.knowledgeId ?? '').trim() || null;
		const knowledgeName = knowledgeId ? (input.knowledgeName ?? null) : null;

		emit({
			...state,
			creating: true,
			noteError: null,
			syncError: null,
			syncedKnowledgeId: null,
			targetKnowledgeId: knowledgeId,
			targetKnowledgeName: knowledgeName
		});

		try {
			const note = await deps.createNote(input.payload, scope);

			// Same rule as sync: a note created for a retired scope is not shown
			// here, and no automatic sync starts off the back of it.
			if (!isCurrent(scope)) {
				emit({ ...state, creating: false });
				return state;
			}

			emit({
				...state,
				creating: false,
				noteId: note.id,
				noteTitle: note.title ?? null
			});
		} catch (error) {
			if (!isCurrent(scope)) {
				emit({ ...state, creating: false });
				return state;
			}
			emit({ ...state, creating: false, noteError: deps.describeError(error) });
			return state;
		}

		// Note-only imports stop here: no knowledge base was chosen, so no sync
		// request is made at all.
		if (state.targetKnowledgeId) {
			await sync(scope);
		}

		return state;
	}

	async function retrySync() {
		// Retry is pinned to the note and target captured when the note was saved.
		if (!state.noteId || !state.targetKnowledgeId || state.syncing) return state;
		return sync(deps.scope());
	}

	return { getState: () => state, saveNote, retrySync };
}
