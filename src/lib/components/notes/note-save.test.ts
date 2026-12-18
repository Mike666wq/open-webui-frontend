import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	buildNoteSaveOperation,
	classifySaveError,
	clearConfirmedNoteDraft,
	clearNoteDrafts,
	discardNoteDraft,
	draftDocumentText,
	draftNeedsRecovery,
	hasUnsavedNoteChanges,
	isRetryableSaveError,
	mergeRemotePages,
	noteDraftKey,
	noteDraftPrefixForNote,
	readNoteDraft,
	reconcileRemotePage,
	rememberPageSnapshots,
	writeNoteDraft,
	type DraftStorage,
	type NoteDraft
} from './note-save';

class MemoryStorage implements DraftStorage {
	private data = new Map<string, string>();
	get length() {
		return this.data.size;
	}
	key(index: number) {
		return [...this.data.keys()][index] ?? null;
	}
	getItem(key: string) {
		return this.data.get(key) ?? null;
	}
	setItem(key: string, value: string) {
		this.data.set(key, value);
	}
	removeItem(key: string) {
		this.data.delete(key);
	}
}

const makePage = (overrides: Record<string, any> = {}) => ({
	id: 'page-1',
	title: 'Page',
	content: { md: 'hello', html: '<p>hello</p>', json: null },
	versions: [],
	revision: 1,
	generation: 0,
	...overrides
});

const makeDraft = (overrides: Partial<NoteDraft> = {}): NoteDraft => ({
	version: 1,
	userId: 'user-a',
	noteId: 'note-1',
	pageId: 'page-1',
	title: 'Title',
	content: { md: 'draft body' },
	baseRevision: 1,
	baseGeneration: 0,
	baseSavedSnapshot: 'server body',
	updatedAt: 100,
	...overrides
});

describe('note save operation (title-only and continued input)', () => {
	it('builds a title-only payload when the page body did not change', () => {
		const page = makePage({ content: { md: 'same' }, revision: 4 });
		const operation = buildNoteSaveOperation({
			page,
			pageId: 'page-1',
			savedSnapshots: { 'page-1': 'same' },
			noteTitle: 'New title',
			savedTitle: 'Old title'
		});
		expect(operation).toMatchObject({
			title: 'New title',
			titleChanged: true,
			changed: false,
			snapshot: 'same',
			revision: 4
		});
	});

	it('canonicalizes a blank title to the literal Untitled and treats it as a change', () => {
		const page = makePage({ content: { md: 'same' } });
		const operation = buildNoteSaveOperation({
			page,
			pageId: 'page-1',
			savedSnapshots: { 'page-1': 'same' },
			noteTitle: '   ',
			savedTitle: 'Old'
		});
		expect(operation?.title).toBe('Untitled');
		expect(operation?.titleChanged).toBe(true);
		expect(operation?.changed).toBe(false);
	});

	it('keeps continued in-flight edits for the next save cycle', () => {
		const page = makePage({ content: { md: 'first edit' }, revision: 3 });
		const savedSnapshots = { 'page-1': 'base' };
		const first = buildNoteSaveOperation({
			page,
			pageId: 'page-1',
			savedSnapshots,
			noteTitle: 'Title',
			savedTitle: 'Title'
		});
		expect(first?.changed).toBe(true);
		expect(first?.snapshot).toBe('first edit');

		// User keeps typing while the first HTTP save is in flight.
		page.content.md = 'second edit during request';
		// The acknowledged save establishes only the sent snapshot as saved.
		savedSnapshots['page-1'] = first!.snapshot;
		const next = buildNoteSaveOperation({
			page,
			pageId: 'page-1',
			savedSnapshots,
			noteTitle: 'Title',
			savedTitle: 'Title'
		});
		expect(next).toMatchObject({
			changed: true,
			snapshot: 'second edit during request',
			revision: 3
		});
	});

	it('includes title-only edits in unsaved note detection', () => {
		const pages = [makePage({ content: { md: 'saved' } })];
		const snapshots = rememberPageSnapshots(pages);
		expect(
			hasUnsavedNoteChanges({
				noteTitle: 'Changed title',
				savedTitle: 'Saved title',
				pages,
				savedSnapshots: snapshots
			})
		).toBe(true);
		expect(
			hasUnsavedNoteChanges({
				noteTitle: 'Saved title',
				savedTitle: 'Saved title',
				pages,
				savedSnapshots: snapshots
			})
		).toBe(false);
	});
});

describe('note draft isolation and confirmed clearing', () => {
	it('isolates drafts by user, note and page', () => {
		const storage = new MemoryStorage();
		const draft = makeDraft();
		expect(writeNoteDraft(storage, draft)).toBe(true);
		expect(noteDraftKey('user-a', 'note-1', 'page-1')).toContain(
			'owui:note-draft:v1:user-a:note-1:page-1'
		);
		expect(readNoteDraft(storage, 'user-a', 'note-1', 'page-1')).toEqual(draft);
		expect(readNoteDraft(storage, 'user-b', 'note-1', 'page-1')).toBeNull();
		expect(readNoteDraft(storage, 'user-a', 'note-2', 'page-1')).toBeNull();
		expect(readNoteDraft(storage, 'user-a', 'note-1', 'page-2')).toBeNull();
	});

	it('clears only the confirmed draft and keeps newer in-flight edits', () => {
		const storage = new MemoryStorage();
		writeNoteDraft(storage, makeDraft({ content: { md: 'first edit' }, title: 'T1' }));
		// Save confirmed the older snapshot while the user typed a newer draft.
		expect(
			clearConfirmedNoteDraft(storage, 'user-a', 'note-1', 'page-1', {
				title: 'T1',
				contentMd: 'base'
			})
		).toBe(false);
		expect(readNoteDraft(storage, 'user-a', 'note-1', 'page-1')?.content.md).toBe('first edit');

		// The next save confirms exactly the newer draft.
		expect(
			clearConfirmedNoteDraft(storage, 'user-a', 'note-1', 'page-1', {
				title: 'T1',
				contentMd: 'first edit'
			})
		).toBe(true);
		expect(readNoteDraft(storage, 'user-a', 'note-1', 'page-1')).toBeNull();
	});

	it('does not clear a newer title draft when an older title-only save confirms', () => {
		const storage = new MemoryStorage();
		writeNoteDraft(storage, makeDraft({ title: 'T2', content: { md: 'body' } }));
		expect(
			clearConfirmedNoteDraft(storage, 'user-a', 'note-1', 'page-1', {
				title: 'T1',
				contentMd: 'body'
			})
		).toBe(false);
		expect(readNoteDraft(storage, 'user-a', 'note-1', 'page-1')?.title).toBe('T2');
	});

	it('clears all drafts only for the matching user and note', () => {
		const storage = new MemoryStorage();
		writeNoteDraft(storage, makeDraft({ pageId: 'page-1' }));
		writeNoteDraft(storage, makeDraft({ pageId: 'page-2' }));
		writeNoteDraft(storage, makeDraft({ noteId: 'note-2' }));
		writeNoteDraft(storage, makeDraft({ userId: 'user-b' }));
		expect(clearNoteDrafts(storage, 'user-a', 'note-1')).toBe(2);
		expect(readNoteDraft(storage, 'user-a', 'note-1', 'page-1')).toBeNull();
		expect(readNoteDraft(storage, 'user-a', 'note-1', 'page-2')).toBeNull();
		expect(readNoteDraft(storage, 'user-a', 'note-2', 'page-1')).not.toBeNull();
		expect(readNoteDraft(storage, 'user-b', 'note-1', 'page-1')).not.toBeNull();
		expect(noteDraftPrefixForNote('user-a', 'note-1')).toBe(
			'owui:note-draft:v1:user-a:note-1:'
		);
		expect(discardNoteDraft(storage, 'user-b', 'note-1', 'page-1')).toBe(true);
	});

	it('prompts recovery only when the draft differs from server content or title', () => {
		const draft = makeDraft({ title: 'Draft title', content: { md: 'draft body' } });
		expect(draftNeedsRecovery(draft, { title: 'Draft title', contentMd: 'server body' })).toBe(
			true
		);
		expect(draftNeedsRecovery(draft, { title: 'Server title', contentMd: 'draft body' })).toBe(
			true
		);
		expect(draftNeedsRecovery(draft, { title: 'Draft title', contentMd: 'draft body' })).toBe(
			false
		);
		expect(draftNeedsRecovery(null, { title: 'x', contentMd: 'y' })).toBe(false);
		expect(draftDocumentText('Title', 'Body')).toBe('Title\n\nBody');
	});
});

describe('save error classification', () => {
	it('recognizes revision conflicts from backend details', () => {
		expect(classifySaveError('Note changed while saving. Please try again')).toBe('conflict');
		expect(classifySaveError({ detail: 'Page content changed. Read it again before editing' })).toBe(
			'conflict'
		);
		expect(classifySaveError({ status: 409, message: 'conflict' })).toBe('conflict');
		expect(classifySaveError({ detail: 'Page changed; reload before editing' })).toBe('conflict');
	});

	it('distinguishes network failures from auth/validation errors', () => {
		expect(classifySaveError(new TypeError('Failed to fetch'))).toBe('network');
		expect(classifySaveError('Load failed')).toBe('network');
		expect(classifySaveError(new Error('request timeout'))).toBe('network');
		expect(classifySaveError({ status: 401, detail: 'Unauthorized' })).toBe('auth');
		expect(classifySaveError({ status: 400, detail: 'Page title is required' })).toBe('validation');
		expect(classifySaveError('something odd')).toBe('unknown');
		expect(isRetryableSaveError('network')).toBe(true);
		expect(isRetryableSaveError('unknown')).toBe(true);
		expect(isRetryableSaveError('auth')).toBe(false);
		expect(isRetryableSaveError('conflict')).toBe(false);
	});
});

describe('remote page merge (socket echo and conflicts)', () => {
	const baseContext = {
		activePageId: 'page-1',
		editMode: true,
		writeAccess: true,
		saving: false,
		pageBusy: false,
		savedSnapshots: { 'page-1': 'base' }
	};

	it('preserves in-flight continued input when own save echo arrives first', () => {
		const local = makePage({
			content: { md: 'typed during save' },
			revision: 1,
			generation: 0
		});
		const echo = makePage({
			content: { md: 'sent snapshot' },
			revision: 2,
			generation: 1
		});
		const result = mergeRemotePages([local], [echo], {
			...baseContext,
			saving: true,
			savedSnapshots: { 'page-1': 'base' }
		});
		expect(result.pages[0].content.md).toBe('typed during save');
		expect(result.preservedActive).toBe(true);
		expect(result.acceptedRemoteIds).toEqual([]);
		expect(result.conflict).toBeNull();
		expect(result.backupPage).toBeNull();
	});

	it('ignores a stale own-save echo after ack while newer edits are unsaved', () => {
		const savedSnapshot = 'saved snapshot';
		const local = makePage({
			content: { md: 'newer local edit' },
			revision: 2,
			generation: 1
		});
		const echo = makePage({
			content: { md: savedSnapshot },
			revision: 2,
			generation: 1
		});
		const result = reconcileRemotePage(local, echo, {
			...baseContext,
			saving: false,
			savedSnapshots: { 'page-1': savedSnapshot }
		});
		expect(result.page.content.md).toBe('newer local edit');
		expect(result.preservedLocal).toBe(true);
		expect(result.conflict).toBeNull();
	});

	it('accepts a newer remote page when local active page is clean', () => {
		const local = makePage({
			content: { md: 'base' },
			revision: 1,
			generation: 0
		});
		const remote = makePage({
			content: { md: 'server new' },
			revision: 2,
			generation: 1
		});
		const result = mergeRemotePages([local], [remote], {
			...baseContext,
			editMode: false
		});
		expect(result.pages[0].content.md).toBe('server new');
		expect(result.acceptedRemoteIds).toEqual(['page-1']);
		expect(result.backupPage.content.md).toBe('base');
		expect(result.conflict).toBeNull();
	});

	it('never overwrites a dirty active page with a remote update and reports a conflict', () => {
		const local = makePage({
			content: { md: 'my dirty draft' },
			revision: 1,
			generation: 0
		});
		const remote = makePage({
			content: { md: 'server new' },
			revision: 2,
			generation: 1
		});
		const result = mergeRemotePages([local], [remote], {
			...baseContext,
			savedSnapshots: { 'page-1': 'base' }
		});
		expect(result.pages[0].content.md).toBe('my dirty draft');
		expect(result.preservedActive).toBe(true);
		expect(result.acceptedRemoteIds).toEqual([]);
		expect(result.conflict).toMatchObject({ reason: 'dirty' });
		expect(result.conflict?.remote.content.md).toBe('server new');
	});

	it('keeps a dirty active page while merging other pages from the socket event', () => {
		const active = makePage({
			id: 'page-1',
			content: { md: 'dirty local' },
			revision: 1,
			generation: 0
		});
		const other = makePage({
			id: 'page-2',
			content: { md: 'other old' },
			revision: 1,
			generation: 0
		});
		const remoteActive = makePage({
			id: 'page-1',
			content: { md: 'remote active' },
			revision: 2,
			generation: 1
		});
		const remoteOther = makePage({
			id: 'page-2',
			content: { md: 'other new' },
			revision: 2,
			generation: 1
		});
		const result = mergeRemotePages([active, other], [remoteActive, remoteOther], {
			...baseContext,
			saving: true,
			savedSnapshots: { 'page-1': 'base', 'page-2': 'other old' }
		});
		expect(result.pages.find((page) => page.id === 'page-1').content.md).toBe('dirty local');
		expect(result.pages.find((page) => page.id === 'page-2').content.md).toBe('other new');
		expect(result.acceptedRemoteIds).toEqual(['page-2']);
	});

	it('ignores stale remote revisions and preserves local newer content', () => {
		const local = makePage({ content: { md: 'newer local' }, revision: 5, generation: 1 });
		const remote = makePage({ content: { md: 'older remote' }, revision: 4, generation: 1 });
		const result = reconcileRemotePage(local, remote, {
			...baseContext,
			savedSnapshots: { 'page-1': 'newer local' }
		});
		expect(result.page.content.md).toBe('newer local');
		expect(result.acceptedRemote).toBe(false);
		expect(result.preservedLocal).toBe(true);
		expect(result.conflict).toBeNull();
	});

	it('reports a same-generation content mismatch without auto-overwrite', () => {
		const local = makePage({ content: { md: 'local same-rev' }, revision: 2, generation: 1 });
		const remote = makePage({ content: { md: 'remote same-rev' }, revision: 2, generation: 1 });
		const result = reconcileRemotePage(local, remote, {
			...baseContext,
			savedSnapshots: { 'page-1': 'local same-rev' }
		});
		expect(result.preservedLocal).toBe(true);
		expect(result.acceptedRemote).toBe(false);
		expect(result.conflict).toMatchObject({ reason: 'same-generation' });
		expect(result.page.content.md).toBe('local same-rev');
	});
});

describe('NoteEditor save wiring', () => {
	const here = dirname(fileURLToPath(import.meta.url));
	const editor = readFileSync(join(here, 'NoteEditor.svelte'), 'utf8');

	it('uses the pure save-operation, merge and draft helpers', () => {
		for (const needle of [
			'buildNoteSaveOperation',
			'mergeRemotePages',
			'reconcileRemotePage',
			'classifySaveError',
			'writeNoteDraft',
			'readNoteDraft',
			'clearConfirmedNoteDraft',
			'snapshotDraftForActivePage',
			'refreshRecoverableDraft',
			'clearConfirmedDraftForPage'
		]) {
			expect(editor, `missing ${needle}`).toContain(needle);
		}
	});

	it('persists canonical title-only edits and protects drafts on failure', () => {
		expect(editor).toContain('noteTitle: note.title');
		expect(editor).not.toContain("canonicalNoteTitle(note.title || $i18n.t('Untitled'))");
		expect(editor).toContain('titleChanged ? { title }');
		expect(editor).toContain('savedTitle = title');
		expect(editor).toContain('saveState = \'conflict\'');
		expect(editor).toContain('saveConflict = true');
		expect(editor).toContain('snapshotDraftForActivePage();');
		expect(editor).toContain('hasUnsavedChanges()');
		expect(editor).toContain('savedPageSnapshots[page.id] !== pageContentSnapshot(page)');
	});

	it('shows mobile-friendly recovery, retry and copy actions', () => {
		for (const needle of [
			'data-testid="note-draft-recovery"',
			'data-testid="restore-note-draft"',
			'data-testid="copy-note-draft"',
			'data-testid="discard-note-draft"',
			'data-testid="note-save-conflict"',
			'data-testid="copy-conflict-draft"',
			'data-testid="reload-server-note"',
			'data-testid="overwrite-with-draft"',
			'data-testid="note-save-error"',
			'data-testid="retry-note-save"',
			'data-testid="copy-save-error-draft"',
			'restoreRecoverableDraft',
			'discardRecoverableDraft',
			'copyActiveDraft',
			'overwriteServerWithDraft',
			'reloadLatestAfterConflict',
			'.note-save-banner',
			'min-height: 2.75rem'
		]) {
			expect(editor, `missing ${needle}`).toContain(needle);
		}
	});
});
