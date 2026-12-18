import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	inferSearchKind,
	normalizeSearchResponse,
	normalizeSearchResult,
	searchWorkspace,
	SearchRequestError
} from './index';

describe('search API normalization', () => {
	it('normalizes knowledge bases and knowledge files from the v2 search response', () => {
		const response = normalizeSearchResponse({
			items: [
				{
					id: 'knowledge_file:f1',
					kind: 'knowledge_file',
					title: 'guide.md',
					context: 'My knowledge base',
					snippet: 'matched body snippet',
					preview: 'longer body preview',
					url: '/workspace/knowledge/kb1?file=f1',
					updated_at: 1760000000,
					shared: false,
					pinned: false,
					knowledge_id: 'kb1',
					file_id: 'f1'
				},
				{
					id: 'knowledge:kb1',
					kind: 'knowledge',
					title: 'My knowledge base',
					context: 'Personal knowledge',
					snippet: 'description snippet',
					preview: 'description preview',
					url: '/workspace/knowledge/kb1',
					updated_at: 1760000001,
					shared: false,
					pinned: false,
					knowledge_id: 'kb1'
				},
				{
					id: 'note:n1',
					kind: 'note',
					title: 'Recording transcript',
					context: 'Personal note',
					snippet: 'transcript snippet',
					preview: 'transcript preview',
					url: '/notes/n1?page=main&search=term',
					updated_at: 1760000002,
					shared: false,
					pinned: true
				}
			],
			has_more: true,
			scopes: [{ id: 'folder:f1', name: 'Class', kind: 'folder' }],
			kinds: ['note', 'knowledge_file', 'message', 'knowledge', 'chat']
		});

		expect(response.has_more).toBe(true);
		expect(response.kinds).toEqual(['chat', 'message', 'note', 'knowledge', 'knowledge_file']);
		expect(response.scopes).toEqual([{ id: 'folder:f1', name: 'Class', kind: 'folder' }]);
		expect(response.items[0]).toMatchObject({
			kind: 'knowledge_file',
			knowledge_id: 'kb1',
			file_id: 'f1',
			url: '/workspace/knowledge/kb1?file=f1'
		});
		expect(response.items[1]).toMatchObject({ kind: 'knowledge', knowledge_id: 'kb1' });
		expect(response.items[2]).toMatchObject({ kind: 'note', pinned: true });
	});

	it('keeps legacy backend responses working when new fields are absent', () => {
		const response = normalizeSearchResponse({
			items: [
				{
					id: 'chat:c1',
					kind: 'chat',
					title: 'Chat',
					context: 'Personal chat',
					snippet: 'snippet',
					preview: 'preview',
					url: '/c/c1',
					updated_at: 1,
					shared: false,
					pinned: false
				},
				{
					id: 'note:n1',
					kind: 'note',
					title: 'Note',
					context: 'Personal note',
					snippet: 'note snippet',
					preview: 'note preview',
					url: '/notes/n1?page=main&search=q',
					updated_at: 2,
					shared: false,
					pinned: false
				}
			],
			has_more: false,
			scopes: [],
			kinds: ['chat', 'message', 'note']
		});
		expect(response.kinds).toEqual(['chat', 'message', 'note']);
		expect(response.items.map((item) => item.kind)).toEqual(['chat', 'note']);
	});

	it('tolerates missing optional envelopes and infers kinds from legacy ids', () => {
		expect(inferSearchKind('knowledge_file:abc')).toBe('knowledge_file');
		expect(inferSearchKind('knowledge:kb1')).toBe('knowledge');
		expect(inferSearchKind('recording:r1')).toBe('recording');
		expect(inferSearchKind('note:n1')).toBe('note');
		expect(inferSearchKind('message:m1')).toBe('message');
		expect(inferSearchKind('shared:s1')).toBe('chat');

		expect(normalizeSearchResult({ id: 'knowledge_file:f9', title: 'f9' })).toMatchObject({
			kind: 'knowledge_file',
			file_id: 'f9'
		});
		expect(normalizeSearchResponse({})).toEqual({
			items: [],
			has_more: false,
			scopes: [],
			kinds: ['chat']
		});
	});

	it('derives missing knowledge URLs from ids and fields', () => {
		expect(
			normalizeSearchResult({
				id: 'knowledge:kb9',
				kind: 'knowledge',
				title: 'KB'
			})
		).toMatchObject({
			knowledge_id: 'kb9',
			url: '/workspace/knowledge/kb9'
		});
		expect(
			normalizeSearchResult({
				id: 'knowledge_file:f9',
				kind: 'knowledge_file',
				title: 'file.md',
				knowledge_id: 'kb9'
			})
		).toMatchObject({
			knowledge_id: 'kb9',
			file_id: 'f9',
			url: '/workspace/knowledge/kb9?file=f9'
		});
	});

	it('normalizes recording results with raw transcript previews and deep links', () => {
		const response = normalizeSearchResponse({
			items: [
				{
					id: 'recording:r1',
					kind: 'recording',
					title: 'Lecture 1',
					context: 'Personal recording',
					snippet: 'raw transcript snippet',
					preview: 'raw transcript preview',
					url: '/notes/recordings?id=r1',
					updated_at: 1760000100,
					shared: false,
					pinned: false,
					recording_id: 'r1'
				}
			],
			has_more: false,
			scopes: [],
			kinds: ['knowledge_file', 'recording', 'note', 'chat', 'message', 'knowledge']
		});

		expect(response.kinds).toEqual([
			'chat',
			'message',
			'note',
			'recording',
			'knowledge',
			'knowledge_file'
		]);
		expect(response.items[0]).toMatchObject({
			kind: 'recording',
			recording_id: 'r1',
			context: 'Personal recording',
			snippet: 'raw transcript snippet',
			preview: 'raw transcript preview',
			url: '/notes/recordings?id=r1',
			shared: false
		});
	});

	it('derives recording ids and URLs when an older response omits fields', () => {
		expect(
			normalizeSearchResult({
				id: 'recording:r9',
				title: 'Task without kind'
			})
		).toMatchObject({
			kind: 'recording',
			recording_id: 'r9',
			url: '/notes/recordings?id=r9'
		});
		expect(
			normalizeSearchResult({
				id: 'recording:r10',
				kind: 'recording',
				title: 'Task with URL id',
				url: '/notes/recordings?id=r%2F10'
			})
		).toMatchObject({
			recording_id: 'r/10',
			url: '/notes/recordings?id=r%2F10'
		});
	});
});

describe('searchWorkspace request handling', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('sends the search filters and returns a normalized response', async () => {
		const fetchMock = vi.fn(async () => ({
			ok: true,
			status: 200,
			json: async () => ({
				items: [
					{ id: 'knowledge:kb1', kind: 'knowledge', title: 'KB', context: 'Personal knowledge' }
				],
				has_more: false,
				scopes: [],
				kinds: ['chat', 'knowledge']
			})
		}));
		vi.stubGlobal('fetch', fetchMock);
		const controller = new AbortController();
		const response = await searchWorkspace(
			'token',
			{ q: 'hello', kind: 'knowledge', sharing: 'all', scope: '', page: 2 },
			controller.signal
		);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toContain('/search?');
		expect(url).toContain('q=hello');
		expect(url).toContain('kind=knowledge');
		expect(url).toContain('page=2');
		expect(options.signal).toBe(controller.signal);
		expect(response.items[0]).toMatchObject({ kind: 'knowledge', knowledge_id: 'kb1' });
	});

	it('exposes status and detail for localized error handling', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({
				ok: false,
				status: 403,
				text: async () => JSON.stringify({ detail: 'Forbidden' })
			}))
		);
		const error = await searchWorkspace(
			'token',
			{ q: 'hello', kind: 'all', sharing: 'all', scope: '', page: 1 },
			new AbortController().signal
		).catch((cause) => cause);
		expect(error).toBeInstanceOf(SearchRequestError);
		expect(error).toMatchObject({ status: 403, message: 'Forbidden' });
	});
});
