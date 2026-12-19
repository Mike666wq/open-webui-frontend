import { describe, expect, it } from 'vitest';

import type { HomeStorage } from './homeData';
import {
	DEFAULT_SOURCE_NOTE_TITLE,
	MATERIAL_FILE_NOTE_STORAGE_PREFIX,
	MATERIAL_RETURN_STORAGE_PREFIX,
	buildNewSourceNotePayload,
	isNoteLinkedToKnowledge,
	materialFileNoteStorageKey,
	materialReturnHref,
	materialReturnParams,
	materialReturnStorageKey,
	normalizeLinkedNotesPayload,
	normalizeMaterialRef,
	normalizeNotePickerPayload,
	noteHrefWithReturn,
	parseMaterialReturnParams,
	readMaterialFileNote,
	readMaterialFileNoteMap,
	readMaterialReturnForNote,
	readMaterialReturnMap,
	rememberMaterialFileNote,
	rememberMaterialReturn,
	resolveMaterialReturn,
	sourceNoteOfFile
} from './materialNotes';

const NOW = Date.UTC(2026, 0, 2, 3, 4, 5);

function memoryStorage(
	initial: Record<string, string> = {}
): HomeStorage & { data: Map<string, string> } {
	const data = new Map(Object.entries(initial));
	return {
		data,
		getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
		setItem: (key: string, value: string) => {
			data.set(key, value);
		}
	};
}

describe('material reference helpers', () => {
	it('normalises camelCase and snake_case material references', () => {
		expect(
			normalizeMaterialRef({ knowledgeId: ' kb-1 ', fileId: ' file-1 ', fileName: ' 笔记.md ' })
		).toEqual({ knowledgeId: 'kb-1', fileId: 'file-1', fileName: '笔记.md' });
		expect(
			normalizeMaterialRef({ knowledge_id: 'kb-2', file_id: 'file-2', file_name: 'Doc.pdf' })
		).toEqual({ knowledgeId: 'kb-2', fileId: 'file-2', fileName: 'Doc.pdf' });
		expect(normalizeMaterialRef({ knowledgeId: 'kb', fileId: '' })).toBeNull();
		expect(normalizeMaterialRef({ knowledgeId: '', fileId: 'file' })).toBeNull();
		expect(normalizeMaterialRef(null)).toBeNull();
		expect(normalizeMaterialRef('kb-1' as any)).toBeNull();
	});

	it('clamps long filenames to a safe length for local display', () => {
		const ref = normalizeMaterialRef({
			knowledgeId: 'kb',
			fileId: 'file',
			fileName: 'a'.repeat(400)
		});
		expect(ref?.fileName.length).toBe(240);
	});

	it('only treats real note snapshots as source notes', () => {
		expect(sourceNoteOfFile({ meta: { source: 'note_knowledge', note_id: ' n1 ' } })).toEqual({
			noteId: 'n1'
		});
		expect(sourceNoteOfFile({ meta: { source: 'note_knowledge', note_id: '' } })).toBeNull();
		expect(sourceNoteOfFile({ meta: { source: 'upload', note_id: 'n1' } })).toBeNull();
		expect(sourceNoteOfFile({ meta: { note_id: 'n1' } })).toBeNull();
		expect(sourceNoteOfFile({ meta: null })).toBeNull();
		expect(sourceNoteOfFile(null)).toBeNull();
	});
});

describe('material return location (ids only)', () => {
	const ref = { knowledgeId: 'kb 1', fileId: 'f/2', fileName: '私密资料.md' };

	it('encodes only ids in return params and never the filename', () => {
		const params = materialReturnParams(ref)!;
		expect(params.get('qy_from')).toBe('material');
		expect(params.get('qy_knowledge')).toBe('kb 1');
		expect(params.get('qy_file')).toBe('f/2');
		expect(params.has('qy_file_name')).toBe(false);
		expect(params.toString()).not.toContain(encodeURIComponent('私密资料'));
		expect(params.toString()).not.toContain('material_source');
		expect(parseMaterialReturnParams(params)).toEqual({
			knowledgeId: 'kb 1',
			fileId: 'f/2',
			fileName: ''
		});
		expect(parseMaterialReturnParams(`?${params.toString()}`)).toEqual({
			knowledgeId: 'kb 1',
			fileId: 'f/2',
			fileName: ''
		});
	});

	it('ignores legacy or hand-written filename params', () => {
		const parsed = parseMaterialReturnParams(
			'qy_from=material&qy_knowledge=kb&qy_file=f&qy_file_name=Secret.md'
		);
		expect(parsed).toEqual({ knowledgeId: 'kb', fileId: 'f', fileName: '' });
		expect(parseMaterialReturnParams('qy_from=material&qy_knowledge=kb&qy_file=f')).toEqual({
			knowledgeId: 'kb',
			fileId: 'f',
			fileName: ''
		});
	});

	it('ignores incomplete or foreign return params', () => {
		expect(parseMaterialReturnParams('qy_knowledge=kb&qy_file=f')).toBeNull();
		expect(parseMaterialReturnParams('qy_from=other&qy_knowledge=kb&qy_file=f')).toBeNull();
		expect(parseMaterialReturnParams('qy_from=material&qy_knowledge=kb')).toBeNull();
		expect(parseMaterialReturnParams(null)).toBeNull();
		expect(materialReturnParams({ knowledgeId: '', fileId: 'f' })).toBeNull();
	});

	it('builds the exact knowledge file deep link reused by the reader', () => {
		expect(materialReturnHref(ref)).toBe('/workspace/knowledge/kb%201?file=f%2F2');
		expect(materialReturnHref({ knowledgeId: 'kb', fileId: 'file' })).toBe(
			'/workspace/knowledge/kb?file=file'
		);
		expect(materialReturnHref({ knowledgeId: '', fileId: 'file' })).toBeNull();
	});

	it('appends only id params to note routes without breaking existing query params', () => {
		const href = noteHrefWithReturn('n 1', ref);
		expect(href.startsWith('/notes/n%201?')).toBe(true);
		expect(href).not.toContain('qy_file_name');
		expect(href).not.toContain(encodeURIComponent('私密资料'));
		expect(parseMaterialReturnParams(href.slice(href.indexOf('?')))).toEqual({
			knowledgeId: 'kb 1',
			fileId: 'f/2',
			fileName: ''
		});

		const paged = noteHrefWithReturn('n1', ref, 'p/1');
		expect(paged.startsWith('/notes/n1?page=p%2F1&qy_from=material')).toBe(true);

		expect(noteHrefWithReturn('n1', { knowledgeId: '', fileId: '' })).toBe('/notes/n1');
	});
});

describe('new source note payload', () => {
	it('creates a blank note with user title and no shared metadata', () => {
		const payload = buildNewSourceNotePayload({
			ref: { knowledgeId: 'kb', fileId: 'file', fileName: '机密讲义.pdf' },
			title: '  我的笔记  '
		});
		expect(payload).toEqual({
			title: '我的笔记',
			data: { content: { json: null, html: '', md: '' } },
			meta: null,
			folder_id: null,
			access_grants: []
		});
		expect(JSON.stringify(payload)).not.toContain('机密讲义.pdf');
		expect(JSON.stringify(payload)).not.toContain('material_source');
		expect(JSON.stringify(payload)).not.toContain('file_name');
	});

	it('uses a neutral default title and never copies the filename', () => {
		expect(
			buildNewSourceNotePayload({
				ref: { knowledgeId: 'kb', fileId: 'file', fileName: '机密讲义.pdf' }
			})?.title
		).toBe(DEFAULT_SOURCE_NOTE_TITLE);
		expect(
			buildNewSourceNotePayload({
				ref: { knowledgeId: 'kb', fileId: 'file', fileName: '机密讲义.pdf' },
				title: '   '
			})?.title
		).toBe(DEFAULT_SOURCE_NOTE_TITLE);
		expect(DEFAULT_SOURCE_NOTE_TITLE).not.toContain('机密');
		expect(buildNewSourceNotePayload({ ref: { knowledgeId: '', fileId: 'file' } })).toBeNull();
	});

	it('clamps overly long titles', () => {
		const payload = buildNewSourceNotePayload({
			ref: { knowledgeId: 'kb', fileId: 'file' },
			title: 'x'.repeat(300)
		});
		expect(payload?.title.length).toBe(240);
	});
});

describe('linked notes and writable note picker normalisation', () => {
	it('sanitises linked note routes and dedupes items', () => {
		const page = normalizeLinkedNotesPayload({
			items: [
				{
					note_id: 'n1',
					title: ' 笔记一 ',
					href: '/notes/n1?page=p1',
					can_open: true,
					updated_at: NOW,
					linked_at: NOW - 1000
				},
				{
					id: 'n2',
					title: '外链',
					href: 'https://evil.example/notes/n2',
					can_open: false
				},
				{ note_id: 'n2', title: '重复' },
				{ note_id: 'n3', title: '双斜线', href: '//evil.example' },
				{ note_id: 'n4', href: '/notes\\n4' },
				null
			],
			total: 6,
			has_more: true
		});
		expect(page.notes.map((note) => note.noteId)).toEqual(['n1', 'n2', 'n3', 'n4']);
		expect(page.notes[0]).toMatchObject({
			noteId: 'n1',
			title: '笔记一',
			href: '/notes/n1?page=p1',
			canOpen: true,
			updatedAt: NOW,
			linkedAt: NOW - 1000
		});
		expect(page.notes[1]).toMatchObject({
			canOpen: false,
			href: '/notes/n2',
			title: '外链'
		});
		expect(page.notes[2].href).toBe('/notes/n3');
		expect(page.notes[3].href).toBe('/notes/n4');
		expect(page.total).toBe(6);
		expect(page.hasMore).toBe(true);
	});

	it('derives has_more and total when the server omits them', () => {
		const page = normalizeLinkedNotesPayload({
			items: [{ note_id: 'n1' }, { note_id: 'n2' }]
		});
		expect(page.total).toBe(2);
		expect(page.hasMore).toBe(false);

		const bad = normalizeLinkedNotesPayload(null);
		expect(bad).toEqual({ notes: [], total: 0, hasMore: false });
	});

	it('offers only explicitly writable notes in the picker', () => {
		const notes = normalizeNotePickerPayload({
			items: [
				{ id: 'n1', title: ' 可写 ', write_access: true, updated_at: NOW },
				{ id: 'n2', title: '只读', write_access: false, updated_at: NOW },
				{ id: 'n3', title: '未知权限', updated_at: NOW },
				{ id: 'n1', title: '重复', write_access: true },
				{ note_id: 'n4', title: '备用 id', write_access: true }
			]
		});
		expect(notes).toEqual([
			{ noteId: 'n1', title: '可写', updatedAt: NOW },
			{ noteId: 'n4', title: '备用 id', updatedAt: 0 }
		]);
		expect(
			normalizeNotePickerPayload([
				{ id: 'only-array', write_access: true },
				{ id: 'readonly', write_access: 'true' }
			])
		).toEqual([{ noteId: 'only-array', title: '', updatedAt: 0 }]);
	});
});

describe('server link verification helper', () => {
	it('accepts an openable linked entry for the same knowledge base', () => {
		expect(
			isNoteLinkedToKnowledge(
				{
					links: [
						{ knowledge_id: 'other', state: 'linked', can_open: true },
						{ knowledge_id: 'kb', state: 'linked', can_open: true, exists: true }
					]
				},
				'kb'
			)
		).toBe(true);
		expect(
			isNoteLinkedToKnowledge(
				{
					links: [{ knowledge_id: 'kb', state: 'linked' }]
				},
				' kb '
			)
		).toBe(true);
	});

	it('rejects missing, unavailable or permission-mismatched links', () => {
		const cases: any[] = [
			null,
			{},
			{ links: [] },
			{ links: [{ knowledge_id: 'kb', state: 'permission-mismatch', can_open: true }] },
			{ links: [{ knowledge_id: 'kb', state: 'unavailable', can_open: true }] },
			{ links: [{ knowledge_id: 'kb', state: 'linked', can_open: false }] },
			{ links: [{ knowledge_id: 'kb', state: 'linked', exists: false, can_open: true }] },
			{ links: [{ knowledge_id: 'other', state: 'linked', can_open: true }] },
			{ links: [{ knowledge_id: 'kb' }] }
		];
		for (const response of cases) {
			expect(isNoteLinkedToKnowledge(response, 'kb')).toBe(false);
		}
		expect(isNoteLinkedToKnowledge({ links: [{ knowledge_id: 'kb', state: 'linked' }] }, '')).toBe(
			false
		);
	});
});

describe('per-account local return and file association storage', () => {
	it('isolates return locations by account id', () => {
		expect(materialReturnStorageKey('alice')).toBe(`${MATERIAL_RETURN_STORAGE_PREFIX}alice`);
		expect(materialReturnStorageKey(' a b ')).toBe(`${MATERIAL_RETURN_STORAGE_PREFIX}a%20b`);
		expect(materialReturnStorageKey('')).toBe('');
		expect(materialReturnStorageKey(null)).toBe('');

		const storage = memoryStorage();
		rememberMaterialReturn(
			storage,
			'user-a',
			'n1',
			{ knowledgeId: 'kb-a', fileId: 'file-a', fileName: 'A.md' },
			NOW
		);
		expect(readMaterialReturnForNote(storage, 'user-a', 'n1')).toEqual({
			knowledgeId: 'kb-a',
			fileId: 'file-a',
			fileName: 'A.md'
		});
		expect(readMaterialReturnForNote(storage, 'user-b', 'n1')).toBeNull();
		expect(readMaterialReturnForNote(storage, '', 'n1')).toBeNull();

		rememberMaterialReturn(
			storage,
			'user-b',
			'n1',
			{ knowledgeId: 'kb-b', fileId: 'file-b', fileName: 'B.md' },
			NOW + 1000
		);
		expect(readMaterialReturnForNote(storage, 'user-a', 'n1')?.knowledgeId).toBe('kb-a');
		expect(readMaterialReturnForNote(storage, 'user-b', 'n1')?.knowledgeId).toBe('kb-b');
	});

	it('never writes return info without an account, note id or valid reference', () => {
		const storage = memoryStorage();
		rememberMaterialReturn(storage, '', 'n1', { knowledgeId: 'kb', fileId: 'file' }, NOW);
		rememberMaterialReturn(storage, 'user-a', '', { knowledgeId: 'kb', fileId: 'file' }, NOW);
		rememberMaterialReturn(storage, 'user-a', 'n1', { knowledgeId: '', fileId: 'file' }, NOW);
		expect(storage.data.size).toBe(0);
	});

	it('degrades quietly on malformed storage or storage errors', () => {
		const storage = memoryStorage({
			[`${MATERIAL_RETURN_STORAGE_PREFIX}user-a`]: '{not json'
		});
		expect(readMaterialReturnMap(storage, 'user-a')).toEqual({});

		const invalid = memoryStorage({
			[`${MATERIAL_RETURN_STORAGE_PREFIX}user-a`]: JSON.stringify({
				bad: { knowledgeId: '', fileId: 'x' },
				ok: { knowledge_id: 'kb', file_id: 'file', filename: 'A.md', updated_at: NOW }
			})
		});
		expect(readMaterialReturnMap(invalid, 'user-a')).toEqual({
			ok: { knowledgeId: 'kb', fileId: 'file', fileName: 'A.md', updatedAt: NOW }
		});

		const throwing: HomeStorage = {
			getItem: () => {
				throw new Error('blocked');
			},
			setItem: () => {
				throw new Error('quota');
			}
		};
		expect(readMaterialReturnMap(throwing, 'user-a')).toEqual({});
		expect(() =>
			rememberMaterialReturn(throwing, 'user-a', 'n1', { knowledgeId: 'kb', fileId: 'file' }, NOW)
		).not.toThrow();
	});

	it('keeps only the most recent returns up to the cap', () => {
		const storage = memoryStorage();
		for (let i = 0; i < 65; i += 1) {
			rememberMaterialReturn(
				storage,
				'user-a',
				`n${i}`,
				{ knowledgeId: 'kb', fileId: `file-${i}`, fileName: `F${i}.md` },
				NOW + i * 1000
			);
		}
		const map = readMaterialReturnMap(storage, 'user-a');
		expect(Object.keys(map).length).toBe(60);
		expect(map.n64).toBeDefined();
		expect(map.n4).toBeUndefined();
	});

	it('stores file→note candidates per account without crossing accounts', () => {
		expect(materialFileNoteStorageKey('alice')).toBe(`${MATERIAL_FILE_NOTE_STORAGE_PREFIX}alice`);
		expect(materialFileNoteStorageKey(' a b ')).toBe(`${MATERIAL_FILE_NOTE_STORAGE_PREFIX}a%20b`);
		expect(materialFileNoteStorageKey('')).toBe('');
		expect(materialFileNoteStorageKey(null)).toBe('');

		const storage = memoryStorage();
		rememberMaterialFileNote(
			storage,
			'user-a',
			'n1',
			{ knowledgeId: 'kb-a', fileId: 'file-a', fileName: 'A.md' },
			NOW
		);
		expect(readMaterialFileNote(storage, 'user-a', 'kb-a', 'file-a')).toEqual({
			knowledgeId: 'kb-a',
			fileId: 'file-a',
			noteId: 'n1',
			updatedAt: NOW
		});
		expect(readMaterialFileNote(storage, 'user-b', 'kb-a', 'file-a')).toBeNull();
		expect(readMaterialFileNote(storage, 'user-a', 'kb-a', 'other-file')).toBeNull();
		expect(readMaterialFileNote(storage, 'user-a', 'kb-a', '')).toBeNull();

		// Re-linking the same file updates the single entry instead of duplicating.
		rememberMaterialFileNote(
			storage,
			'user-a',
			'n2',
			{ knowledgeId: 'kb-a', fileId: 'file-a', fileName: 'A.md' },
			NOW + 5000
		);
		expect(readMaterialFileNote(storage, 'user-a', 'kb-a', 'file-a')).toMatchObject({
			noteId: 'n2',
			updatedAt: NOW + 5000
		});
		expect(Object.keys(readMaterialFileNoteMap(storage, 'user-a')).length).toBe(1);

		// Another account's record for the same file does not leak.
		rememberMaterialFileNote(
			storage,
			'user-b',
			'n9',
			{ knowledgeId: 'kb-a', fileId: 'file-a', fileName: 'A.md' },
			NOW + 6000
		);
		expect(readMaterialFileNote(storage, 'user-a', 'kb-a', 'file-a')?.noteId).toBe('n2');
		expect(readMaterialFileNote(storage, 'user-b', 'kb-a', 'file-a')?.noteId).toBe('n9');
	});

	it('never writes file→note candidates without full ids and degrades safely', () => {
		const storage = memoryStorage();
		rememberMaterialFileNote(storage, '', 'n1', { knowledgeId: 'kb', fileId: 'file' }, NOW);
		rememberMaterialFileNote(storage, 'user-a', '', { knowledgeId: 'kb', fileId: 'file' }, NOW);
		rememberMaterialFileNote(storage, 'user-a', 'n1', { knowledgeId: '', fileId: 'file' }, NOW);
		expect(storage.data.size).toBe(0);

		const malformed = memoryStorage({
			[`${MATERIAL_FILE_NOTE_STORAGE_PREFIX}user-a`]: JSON.stringify({
				bad: { knowledgeId: 'kb', fileId: 'file', noteId: '' },
				ok: { knowledge_id: 'kb', file_id: 'file', note_id: 'n1', updated_at: NOW }
			})
		});
		expect(readMaterialFileNoteMap(malformed, 'user-a')).toEqual({
			'kb:file': { knowledgeId: 'kb', fileId: 'file', noteId: 'n1', updatedAt: NOW }
		});

		const throwing: HomeStorage = {
			getItem: () => {
				throw new Error('blocked');
			},
			setItem: () => {
				throw new Error('quota');
			}
		};
		expect(readMaterialFileNoteMap(throwing, 'user-a')).toEqual({});
		expect(() =>
			rememberMaterialFileNote(throwing, 'user-a', 'n1', { knowledgeId: 'kb', fileId: 'file' }, NOW)
		).not.toThrow();
	});

	it('caps file→note entries to the most recent 80', () => {
		const storage = memoryStorage();
		for (let i = 0; i < 85; i += 1) {
			rememberMaterialFileNote(
				storage,
				'user-a',
				`n${i}`,
				{ knowledgeId: 'kb', fileId: `file-${i}`, fileName: `F${i}.md` },
				NOW + i * 1000
			);
		}
		const map = readMaterialFileNoteMap(storage, 'user-a');
		expect(Object.keys(map).length).toBe(80);
		expect(readMaterialFileNote(storage, 'user-a', 'kb', 'file-84')?.noteId).toBe('n84');
		expect(readMaterialFileNote(storage, 'user-a', 'kb', 'file-4')).toBeNull();
	});
});

describe('resolveMaterialReturn', () => {
	const localRef = { knowledgeId: 'kb', fileId: 'file', fileName: 'Local.md' };

	it('trusts URL ids and borrows a filename only from this account local record', () => {
		const storage = memoryStorage();
		rememberMaterialReturn(storage, 'user-a', 'n1', localRef, NOW);

		expect(
			resolveMaterialReturn({
				searchParams: materialReturnParams({ knowledgeId: 'kb', fileId: 'file' })?.toString(),
				storage,
				userId: 'user-a',
				noteId: 'n1'
			})
		).toEqual(localRef);

		// A different id pair does not borrow the local filename.
		expect(
			resolveMaterialReturn({
				searchParams: 'qy_from=material&qy_knowledge=kb&qy_file=other',
				storage,
				userId: 'user-a',
				noteId: 'n1'
			})
		).toEqual({ knowledgeId: 'kb', fileId: 'other', fileName: '' });

		// A hand-written filename is ignored even when the ids are valid.
		const withLegacyName = 'qy_from=material&qy_knowledge=kb&qy_file=other&qy_file_name=Leaked.md';
		expect(
			resolveMaterialReturn({
				searchParams: withLegacyName,
				storage,
				userId: 'user-a',
				noteId: 'n1'
			})
		).toEqual({ knowledgeId: 'kb', fileId: 'other', fileName: '' });

		// Another account cannot get the first account's filename via query or note id.
		expect(
			resolveMaterialReturn({
				searchParams: withLegacyName,
				storage,
				userId: 'user-b',
				noteId: 'n1'
			})
		).toEqual({ knowledgeId: 'kb', fileId: 'other', fileName: '' });
		expect(
			resolveMaterialReturn({
				searchParams: materialReturnParams({ knowledgeId: 'kb', fileId: 'file' })?.toString(),
				storage,
				userId: 'user-b',
				noteId: 'n1'
			})
		).toEqual({ knowledgeId: 'kb', fileId: 'file', fileName: '' });
	});

	it('falls back to the current account local record when there is no query', () => {
		const storage = memoryStorage();
		rememberMaterialReturn(storage, 'user-a', 'n1', localRef, NOW);
		expect(resolveMaterialReturn({ storage, userId: 'user-a', noteId: 'n1' })).toEqual(localRef);
		expect(resolveMaterialReturn({ storage, userId: 'user-b', noteId: 'n1' })).toBeNull();
		expect(resolveMaterialReturn({})).toBeNull();
	});

	it('ignores shared note metadata even if it carries a legacy material_source', () => {
		const storage = memoryStorage();
		const legacyMeta = {
			material_source: {
				knowledge_id: 'kb',
				file_id: 'file',
				filename: 'SharedLeak.md'
			}
		};
		expect(
			resolveMaterialReturn({
				noteMeta: legacyMeta,
				storage,
				userId: 'user-b',
				noteId: 'n2'
			} as any)
		).toBeNull();
	});
});
