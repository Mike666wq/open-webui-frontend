import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	getKnowledgeDocument,
	getKnowledgeDocumentsHealth,
	KnowledgeDocumentUnavailableError
} from './documents';

describe('knowledge document APIs', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('requests paginated health with auth and encoded knowledge id', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(JSON.stringify({ items: [], total: 0 }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			})
		);
		vi.stubGlobal('fetch', fetchMock);

		const result = await getKnowledgeDocumentsHealth('tok', 'kb/one', { limit: 25, offset: 50 });
		expect(result).toEqual({ items: [], total: 0 });
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/v1/knowledge/kb%2Fone/documents/health?limit=25&offset=50');
		expect(init.method).toBe('GET');
		expect(init.headers.authorization).toBe('Bearer tok');
	});

	it('clamps health pagination bounds', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(JSON.stringify({ items: [], total: 0 }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			})
		);
		vi.stubGlobal('fetch', fetchMock);

		await getKnowledgeDocumentsHealth('tok', 'kb', { limit: 999, offset: -10 });
		expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/knowledge/kb/documents/health?limit=200&offset=0');
	});

	it('reads and normalizes one document detail', async () => {
		const fetchMock = vi.fn().mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					file_id: 'f1',
					filename: 'guide.md',
					content: '# Guide\n![](./a.png)',
					version: 1,
					attachments: [{ ref: './a.png', file_id: 'img1', alt: 'a', status: 'ready' }],
					index_state: 'completed'
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			)
		);
		vi.stubGlobal('fetch', fetchMock);

		const result = await getKnowledgeDocument('tok', 'kb', 'f/1');
		expect(result.file_id).toBe('f1');
		expect(result.version).toBe('1');
		expect(result.attachments).toEqual([
			{ ref: './a.png', file_id: 'img1', alt: 'a', status: 'ready' }
		]);
		expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/knowledge/kb/documents/f%2F1');
	});

	it('maps unavailable document errors', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(JSON.stringify({ detail: { code: 'not_found', message: 'missing doc' } }), {
				status: 404,
				headers: { 'content-type': 'application/json' }
			})
		);
		vi.stubGlobal('fetch', fetchMock);

		const error = await getKnowledgeDocument('tok', 'kb', 'gone').catch((err) => err);
		expect(error).toBeInstanceOf(KnowledgeDocumentUnavailableError);
		expect(error.message).toBe('missing doc');
		expect(error.status).toBe(404);
	});
});
