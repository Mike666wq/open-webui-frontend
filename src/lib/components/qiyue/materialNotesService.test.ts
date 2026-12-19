import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	createNewNote: vi.fn(),
	getKnowledgeLinkedNotes: vi.fn(),
	getNoteKnowledgeLinks: vi.fn(),
	linkNoteKnowledge: vi.fn(),
	searchNotes: vi.fn(),
	getFileById: vi.fn()
}));

vi.mock('$lib/apis/notes', () => ({
	createNewNote: mocks.createNewNote,
	getKnowledgeLinkedNotes: mocks.getKnowledgeLinkedNotes,
	getNoteKnowledgeLinks: mocks.getNoteKnowledgeLinks,
	linkNoteKnowledge: mocks.linkNoteKnowledge,
	searchNotes: mocks.searchNotes
}));

vi.mock('$lib/apis/files', () => ({
	getFileById: mocks.getFileById
}));

import type { HomeStorage } from './homeData';
import {
	DEFAULT_SOURCE_NOTE_TITLE,
	readMaterialFileNote,
	readMaterialReturnForNote,
	rememberMaterialFileNote
} from './materialNotes';
import {
	createSourceNoteForMaterial,
	linkExistingNoteToMaterial,
	loadMaterialLinkedNotes,
	loadVerifiedFileNote,
	probeMaterialFileMeta,
	searchWritableNotes
} from './materialNotesService';

const NOW = Date.UTC(2026, 0, 2, 3, 4, 5);
const REF = { knowledgeId: 'kb1', fileId: 'file1', fileName: '机密讲义.md' };

function memoryStorage(): HomeStorage & { data: Map<string, string> } {
	const data = new Map<string, string>();
	return {
		data,
		getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
		setItem: (key: string, value: string) => {
			data.set(key, value);
		}
	};
}

beforeEach(() => {
	for (const mock of Object.values(mocks)) mock.mockReset();
});

describe('createSourceNoteForMaterial', () => {
	it('creates a blank note, links it through the existing link API and remembers both local mappings', async () => {
		const storage = memoryStorage();
		mocks.createNewNote.mockResolvedValue({ id: 'n1', title: '我的笔记' });
		mocks.linkNoteKnowledge.mockResolvedValue({
			ok: true,
			mode: 'linked',
			note_id: 'n1',
			knowledge_id: 'kb1',
			auto_sync: false,
			content_copied: false
		});

		const result = await createSourceNoteForMaterial({
			token: ' tok ',
			userId: 'user-1',
			ref: REF,
			title: '我的笔记',
			now: NOW,
			storage
		});

		expect(result).toEqual({ status: 'linked', noteId: 'n1', title: '我的笔记' });
		expect(mocks.createNewNote).toHaveBeenCalledTimes(1);
		expect(mocks.createNewNote).toHaveBeenCalledWith('tok', {
			title: '我的笔记',
			data: { content: { json: null, html: '', md: '' } },
			meta: null,
			folder_id: null,
			access_grants: []
		});
		const payload = mocks.createNewNote.mock.calls[0][1];
		expect(JSON.stringify(payload)).not.toContain('机密讲义.md');
		expect(payload).not.toHaveProperty('material_source');
		expect(mocks.linkNoteKnowledge).toHaveBeenCalledWith('tok', 'n1', 'kb1');
		expect(mocks.getNoteKnowledgeLinks).not.toHaveBeenCalled();
		expect(readMaterialReturnForNote(storage, 'user-1', 'n1')).toEqual({
			knowledgeId: 'kb1',
			fileId: 'file1',
			fileName: '机密讲义.md'
		});
		expect(readMaterialFileNote(storage, 'user-1', 'kb1', 'file1')).toEqual({
			knowledgeId: 'kb1',
			fileId: 'file1',
			noteId: 'n1',
			updatedAt: NOW
		});
	});

	it('never uses the filename as the default title', async () => {
		mocks.createNewNote.mockResolvedValue({ id: 'n1' });
		mocks.linkNoteKnowledge.mockResolvedValue({ ok: true, mode: 'linked' });

		const result = await createSourceNoteForMaterial({
			token: 'tok',
			userId: 'user-1',
			ref: REF,
			title: '',
			now: NOW
		});

		expect(result).toEqual({ status: 'linked', noteId: 'n1', title: DEFAULT_SOURCE_NOTE_TITLE });
		expect(mocks.createNewNote.mock.calls[0][1].title).toBe(DEFAULT_SOURCE_NOTE_TITLE);
		expect(mocks.createNewNote.mock.calls[0][1].title).not.toContain('机密讲义');
	});

	it('reports created-unlinked honestly and does not record a file association when linking fails', async () => {
		const storage = memoryStorage();
		mocks.createNewNote.mockResolvedValue({ id: 'n1', title: '新笔记' });
		mocks.linkNoteKnowledge.mockRejectedValue({ detail: '跨权限域不能直接关联' });

		const result = await createSourceNoteForMaterial({
			token: 'tok',
			userId: 'user-1',
			ref: REF,
			title: '新笔记',
			now: NOW,
			storage
		});

		expect(result).toEqual({
			status: 'created-unlinked',
			noteId: 'n1',
			title: '新笔记',
			linkError: '跨权限域不能直接关联'
		});
		// The created note can still be opened back to this exact material.
		expect(readMaterialReturnForNote(storage, 'user-1', 'n1')?.fileId).toBe('file1');
		// But it is not presented as a verified current-file association.
		expect(readMaterialFileNote(storage, 'user-1', 'kb1', 'file1')).toBeNull();
	});

	it('reports created-unlinked when the link API returns ok:false', async () => {
		mocks.createNewNote.mockResolvedValue({ id: 'n1' });
		mocks.linkNoteKnowledge.mockResolvedValue({ ok: false, message: '需要复制确认' });

		const result = await createSourceNoteForMaterial({
			token: 'tok',
			ref: REF,
			title: '',
			now: NOW
		});

		expect(result).toEqual({
			status: 'created-unlinked',
			noteId: 'n1',
			title: DEFAULT_SOURCE_NOTE_TITLE,
			linkError: '需要复制确认'
		});
	});

	it('returns a create error without attempting to link when creation fails', async () => {
		const storage = memoryStorage();
		mocks.createNewNote.mockRejectedValue({ detail: '标题重复' });

		const result = await createSourceNoteForMaterial({
			token: 'tok',
			userId: 'user-1',
			ref: REF,
			title: '新笔记',
			storage
		});

		expect(result).toEqual({ status: 'error', stage: 'create', error: '标题重复' });
		expect(mocks.linkNoteKnowledge).not.toHaveBeenCalled();
		expect(storage.data.size).toBe(0);
	});

	it('treats a response without an id as a failed creation', async () => {
		mocks.createNewNote.mockResolvedValue({ title: '没有 id' });

		const result = await createSourceNoteForMaterial({
			token: 'tok',
			ref: REF,
			title: '新笔记'
		});

		expect(result.status).toBe('error');
		if (result.status === 'error') {
			expect(result.stage).toBe('create');
			expect(result.error).toBeTruthy();
		}
		expect(mocks.linkNoteKnowledge).not.toHaveBeenCalled();
	});

	it('validates token and material reference before calling any API', async () => {
		expect(await createSourceNoteForMaterial({ token: '', ref: REF, title: 'x' })).toMatchObject({
			status: 'error',
			stage: 'validation'
		});
		expect(
			await createSourceNoteForMaterial({
				token: 'tok',
				ref: { knowledgeId: '', fileId: 'file1', fileName: '' },
				title: 'x'
			})
		).toMatchObject({ status: 'error', stage: 'validation' });
		expect(mocks.createNewNote).not.toHaveBeenCalled();
		expect(mocks.linkNoteKnowledge).not.toHaveBeenCalled();
	});

	it('keeps a single latest file→note mapping when a work retry creates another note', async () => {
		const storage = memoryStorage();
		mocks.createNewNote
			.mockResolvedValueOnce({ id: 'n1', title: 'A' })
			.mockResolvedValueOnce({ id: 'n2', title: 'B' });
		mocks.linkNoteKnowledge.mockResolvedValue({ ok: true, mode: 'linked' });

		await createSourceNoteForMaterial({
			token: 'tok',
			userId: 'user-1',
			ref: REF,
			title: 'A',
			now: NOW,
			storage
		});
		await createSourceNoteForMaterial({
			token: 'tok',
			userId: 'user-1',
			ref: REF,
			title: 'B',
			now: NOW + 2000,
			storage
		});

		expect(readMaterialFileNote(storage, 'user-1', 'kb1', 'file1')).toMatchObject({
			noteId: 'n2',
			updatedAt: NOW + 2000
		});
		// Return records for both notes remain available for this account.
		expect(readMaterialReturnForNote(storage, 'user-1', 'n1')?.fileId).toBe('file1');
		expect(readMaterialReturnForNote(storage, 'user-1', 'n2')?.fileId).toBe('file1');
	});
});

describe('linkExistingNoteToMaterial', () => {
	it('links through the existing API and remembers both local mappings', async () => {
		const storage = memoryStorage();
		mocks.linkNoteKnowledge.mockResolvedValue({ ok: true, mode: 'linked' });

		const result = await linkExistingNoteToMaterial({
			token: ' tok ',
			userId: 'user-1',
			noteId: ' n2 ',
			ref: REF,
			noteTitle: '已有笔记',
			now: NOW,
			storage
		});

		expect(result).toEqual({ ok: true, noteId: 'n2', title: '已有笔记' });
		expect(mocks.linkNoteKnowledge).toHaveBeenCalledWith('tok', 'n2', 'kb1');
		expect(mocks.createNewNote).not.toHaveBeenCalled();
		expect(mocks.getNoteKnowledgeLinks).not.toHaveBeenCalled();
		expect(readMaterialReturnForNote(storage, 'user-1', 'n2')).toEqual({
			knowledgeId: 'kb1',
			fileId: 'file1',
			fileName: '机密讲义.md'
		});
		expect(readMaterialFileNote(storage, 'user-1', 'kb1', 'file1')).toMatchObject({
			noteId: 'n2',
			updatedAt: NOW
		});
	});

	it('does not store local mappings when linking fails', async () => {
		const storage = memoryStorage();
		mocks.linkNoteKnowledge.mockRejectedValue({ detail: '没有此笔记的写权限' });

		const result = await linkExistingNoteToMaterial({
			token: 'tok',
			userId: 'user-1',
			noteId: 'n2',
			ref: REF,
			noteTitle: '已有笔记',
			storage
		});

		expect(result).toEqual({
			ok: false,
			stage: 'link',
			error: '没有此笔记的写权限'
		});
		expect(storage.data.size).toBe(0);
	});

	it('handles ok:false responses and missing inputs', async () => {
		mocks.linkNoteKnowledge.mockResolvedValue({ ok: false, message: '权限不足' });
		expect(await linkExistingNoteToMaterial({ token: 'tok', noteId: 'n2', ref: REF })).toEqual({
			ok: false,
			stage: 'link',
			error: '权限不足'
		});

		expect(await linkExistingNoteToMaterial({ token: 'tok', noteId: '', ref: REF })).toMatchObject({
			ok: false,
			stage: 'validation'
		});
		expect(
			await linkExistingNoteToMaterial({
				token: '',
				noteId: 'n2',
				ref: REF
			})
		).toMatchObject({ ok: false, stage: 'validation' });
	});
});

describe('loadVerifiedFileNote', () => {
	it('does not call the API when this account has no local file→note candidate', async () => {
		const storage = memoryStorage();
		await expect(
			loadVerifiedFileNote({
				token: 'tok',
				userId: 'user-1',
				ref: REF,
				storage
			})
		).resolves.toBeNull();
		expect(mocks.getNoteKnowledgeLinks).not.toHaveBeenCalled();
	});

	it('confirms the candidate with the server link API and rejects stale/unavailable links', async () => {
		const storage = memoryStorage();
		rememberMaterialFileNote(storage, 'user-1', 'n1', REF, NOW);

		mocks.getNoteKnowledgeLinks.mockResolvedValue({
			note_id: 'n1',
			links: [
				{
					knowledge_id: 'kb1',
					state: 'linked',
					can_open: true,
					exists: true
				}
			]
		});
		await expect(
			loadVerifiedFileNote({
				token: 'tok',
				userId: 'user-1',
				ref: REF,
				storage
			})
		).resolves.toEqual({ noteId: 'n1' });
		expect(mocks.getNoteKnowledgeLinks).toHaveBeenCalledWith('tok', 'n1');

		for (const links of [
			[],
			[{ knowledge_id: 'kb1', state: 'permission-mismatch', can_open: true }],
			[{ knowledge_id: 'kb1', state: 'unavailable', can_open: true }],
			[{ knowledge_id: 'kb1', state: 'linked', can_open: false }],
			[{ knowledge_id: 'kb-other', state: 'linked', can_open: true }]
		]) {
			mocks.getNoteKnowledgeLinks.mockResolvedValue({ note_id: 'n1', links });
			await expect(
				loadVerifiedFileNote({
					token: 'tok',
					userId: 'user-1',
					ref: REF,
					storage
				})
			).resolves.toBeNull();
		}

		mocks.getNoteKnowledgeLinks.mockRejectedValue({ detail: 'not readable' });
		await expect(
			loadVerifiedFileNote({
				token: 'tok',
				userId: 'user-1',
				ref: REF,
				storage
			})
		).resolves.toBeNull();

		// Missing token / ref never calls the API.
		mocks.getNoteKnowledgeLinks.mockClear();
		await expect(
			loadVerifiedFileNote({ token: '', userId: 'user-1', ref: REF, storage })
		).resolves.toBeNull();
		await expect(
			loadVerifiedFileNote({
				token: 'tok',
				userId: 'user-1',
				ref: { knowledgeId: '', fileId: '', fileName: '' },
				storage
			})
		).resolves.toBeNull();
		expect(mocks.getNoteKnowledgeLinks).not.toHaveBeenCalled();
	});

	it('isolates candidates by account', async () => {
		const storage = memoryStorage();
		mocks.createNewNote.mockResolvedValue({ id: 'n1' });
		mocks.linkNoteKnowledge.mockResolvedValue({ ok: true });
		await createSourceNoteForMaterial({
			token: 'tok',
			userId: 'user-a',
			ref: REF,
			title: '新笔记',
			now: NOW,
			storage
		});
		mocks.getNoteKnowledgeLinks.mockClear();

		await expect(
			loadVerifiedFileNote({ token: 'tok', userId: 'user-b', ref: REF, storage })
		).resolves.toBeNull();
		expect(mocks.getNoteKnowledgeLinks).not.toHaveBeenCalled();

		mocks.getNoteKnowledgeLinks.mockResolvedValue({
			note_id: 'n1',
			links: [{ knowledge_id: 'kb1', state: 'linked', can_open: true }]
		});
		await expect(
			loadVerifiedFileNote({ token: 'tok', userId: 'user-a', ref: REF, storage })
		).resolves.toEqual({ noteId: 'n1' });
	});

	it('yields no candidate after a partial create failure', async () => {
		const storage = memoryStorage();
		mocks.createNewNote.mockResolvedValue({ id: 'n1' });
		mocks.linkNoteKnowledge.mockRejectedValue({ detail: 'link denied' });
		const result = await createSourceNoteForMaterial({
			token: 'tok',
			userId: 'user-1',
			ref: REF,
			title: '新笔记',
			now: NOW,
			storage
		});
		expect(result.status).toBe('created-unlinked');
		mocks.getNoteKnowledgeLinks.mockClear();
		await expect(
			loadVerifiedFileNote({ token: 'tok', userId: 'user-1', ref: REF, storage })
		).resolves.toBeNull();
		expect(mocks.getNoteKnowledgeLinks).not.toHaveBeenCalled();
	});
});

describe('loadMaterialLinkedNotes and searchWritableNotes', () => {
	it('loads and normalises permission-filtered linked notes with pagination', async () => {
		mocks.getKnowledgeLinkedNotes.mockResolvedValue({
			knowledge_id: 'kb1',
			items: [
				{
					note_id: 'n1',
					title: '笔记一',
					href: '/notes/n1',
					can_open: true,
					linked_at: NOW,
					updated_at: NOW - 500
				}
			],
			total: 10,
			has_more: true
		});

		const page = await loadMaterialLinkedNotes('tok', 'kb1');
		expect(mocks.getKnowledgeLinkedNotes).toHaveBeenCalledWith('tok', 'kb1', {
			limit: 20,
			offset: 0
		});
		expect(page).toMatchObject({
			total: 10,
			hasMore: true,
			notes: [{ noteId: 'n1', title: '笔记一', href: '/notes/n1', canOpen: true }]
		});

		mocks.getKnowledgeLinkedNotes.mockResolvedValue({ items: [] });
		await loadMaterialLinkedNotes('tok', 'kb1', { limit: 5, offset: 10 });
		expect(mocks.getKnowledgeLinkedNotes).toHaveBeenLastCalledWith('tok', 'kb1', {
			limit: 5,
			offset: 10
		});

		expect(await loadMaterialLinkedNotes('', 'kb1')).toEqual({
			notes: [],
			total: 0,
			hasMore: false
		});
		expect(mocks.getKnowledgeLinkedNotes).toHaveBeenCalledTimes(2);
	});

	it('searches readable notes and keeps only writable results', async () => {
		const controller = new AbortController();
		mocks.searchNotes.mockResolvedValue({
			items: [
				{ id: 'n1', title: '可写笔记', write_access: true, updated_at: NOW },
				{ id: 'n2', title: '只读笔记', write_access: false, updated_at: NOW }
			]
		});

		const items = await searchWritableNotes('tok', ' 标题 ', controller.signal);
		expect(items).toEqual([{ noteId: 'n1', title: '可写笔记', updatedAt: NOW }]);
		expect(mocks.searchNotes).toHaveBeenCalledWith(
			'tok',
			'标题',
			null,
			'read',
			'updated_at',
			1,
			'desc',
			[],
			controller.signal
		);

		await searchWritableNotes('tok', '   ');
		expect(mocks.searchNotes).toHaveBeenLastCalledWith(
			'tok',
			null,
			null,
			'read',
			'updated_at',
			1,
			'desc',
			[],
			undefined
		);

		expect(await searchWritableNotes('', 'x')).toEqual([]);
		expect(mocks.searchNotes).toHaveBeenCalledTimes(2);
	});
});

describe('probeMaterialFileMeta', () => {
	it('reads server meta for a deep-linked file', async () => {
		mocks.getFileById.mockResolvedValue({
			id: 'file1',
			meta: { source: 'note_knowledge', note_id: 'n1' }
		});
		await expect(probeMaterialFileMeta('tok', 'file1')).resolves.toEqual({
			source: 'note_knowledge',
			note_id: 'n1'
		});
		expect(mocks.getFileById).toHaveBeenCalledWith('tok', 'file1');
	});

	it('degrades quietly on errors or missing input', async () => {
		mocks.getFileById.mockRejectedValue(new Error('forbidden'));
		await expect(probeMaterialFileMeta('tok', 'file1')).resolves.toBeNull();

		mocks.getFileById.mockResolvedValue({ meta: ['not-object'] });
		await expect(probeMaterialFileMeta('tok', 'file1')).resolves.toBeNull();

		await expect(probeMaterialFileMeta('', 'file1')).resolves.toBeNull();
		await expect(probeMaterialFileMeta('tok', '')).resolves.toBeNull();
		expect(mocks.getFileById).toHaveBeenCalledTimes(2);
	});
});
