import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	KnowledgeDocumentConflictError,
	KnowledgeDocumentError,
	KnowledgeDocumentUnavailableError,
	getKnowledgeDocument,
	getKnowledgeDocumentVersion,
	isFallbackDocumentError,
	isKnowledgeDocumentConflictError,
	listKnowledgeDocumentVersions,
	normalizeKnowledgeDocument,
	saveKnowledgeDocument,
	uploadKnowledgeDocumentImage
} from './documents';

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});

const docBody = (overrides: Record<string, unknown> = {}) => ({
	file_id: 'f1',
	filename: 'guide.md',
	content: '# Guide\n![](./a.png)',
	version: 'opaque/v+1',
	attachments: [
		{ ref: './a.png', file_id: 'img-1', alt: 'a', status: 'ready' },
		{ ref: 'https://example.com/x.png', file_id: null, alt: 'x', status: 'external' }
	],
	index_state: 'completed',
	...overrides
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('knowledge document detail API', () => {
	it('reads with bearer auth, encoded ids and normalizes the contract payload', async () => {
		const fetchMock = vi.fn().mockResolvedValue(json(docBody()));
		vi.stubGlobal('fetch', fetchMock);

		const doc = await getKnowledgeDocument('tok', 'kb/one', 'file 1');
		expect(doc).toEqual({
			file_id: 'f1',
			filename: 'guide.md',
			content: '# Guide\n![](./a.png)',
			version: 'opaque/v+1',
			attachments: [
				{ ref: './a.png', file_id: 'img-1', alt: 'a', status: 'ready' },
				{ ref: 'https://example.com/x.png', file_id: null, alt: 'x', status: 'external' }
			],
			index_state: 'completed'
		});
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/v1/knowledge/kb%2Fone/documents/file%201');
		expect(init.method).toBe('GET');
		expect(init.headers.authorization).toBe('Bearer tok');
		expect(init.headers.Accept).toBe('application/json');
	});

	it('keeps opaque version strings and stringifies numeric versions only', () => {
		expect(normalizeKnowledgeDocument({ ...docBody(), version: 42 }).version).toBe('42');
		expect(normalizeKnowledgeDocument({ ...docBody(), version: null }).version).toBe('');
		expect(normalizeKnowledgeDocument({ ...docBody(), version: 'v/with?chars' }).version).toBe(
			'v/with?chars'
		);
	});

	it('treats 405/501 as unavailable fallback errors', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ detail: 'no route' }, 405)));
		await expect(getKnowledgeDocument('tok', 'kb', 'f1')).rejects.toBeInstanceOf(
			KnowledgeDocumentUnavailableError
		);
		try {
			await getKnowledgeDocument('tok', 'kb', 'f1');
		} catch (error) {
			expect(isFallbackDocumentError(error)).toBe(true);
			expect((error as KnowledgeDocumentError).status).toBe(405);
		}
	});
});

describe('knowledge document save API', () => {
	it('PUTs content, expected_version and request_id and returns the saved document', async () => {
		const fetchMock = vi.fn().mockResolvedValue(json(docBody({ version: 'v2', content: 'new' })));
		vi.stubGlobal('fetch', fetchMock);

		const saved = await saveKnowledgeDocument('tok', 'kb', 'f1', {
			content: 'new',
			expectedVersion: 'opaque/v+1',
			requestId: 'req-1'
		});
		expect(saved.version).toBe('v2');
		expect(saved.content).toBe('new');
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/v1/knowledge/kb/documents/f1');
		expect(init.method).toBe('PUT');
		expect(init.headers.authorization).toBe('Bearer tok');
		expect(init.headers['Content-Type']).toBe('application/json');
		expect(JSON.parse(init.body)).toEqual({
			content: 'new',
			expected_version: 'opaque/v+1',
			request_id: 'req-1'
		});
	});

	it('throws a typed conflict on 409 and never swallows the detail', async () => {
		const payload = {
			detail: {
				message: 'Version conflict',
				code: 'document_version_conflict',
				current_document: docBody({ version: 'server-v2', content: 'server' })
			}
		};
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(payload, 409)));
		try {
			await saveKnowledgeDocument('tok', 'kb', 'f1', {
				content: 'draft',
				expectedVersion: 'v1',
				requestId: 'req-2'
			});
			expect.unreachable();
		} catch (error) {
			expect(error).toBeInstanceOf(KnowledgeDocumentConflictError);
			expect(isKnowledgeDocumentConflictError(error)).toBe(true);
			expect((error as KnowledgeDocumentConflictError).status).toBe(409);
			expect((error as KnowledgeDocumentConflictError).message).toBe('Version conflict');
			expect((error as KnowledgeDocumentConflictError).current?.version).toBe('server-v2');
			expect((error as KnowledgeDocumentConflictError).detail).toEqual(payload.detail);
		}
	});

	it('wraps network failures as unavailable without losing the cause message', async () => {
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
		await expect(
			saveKnowledgeDocument('tok', 'kb', 'f1', {
				content: 'draft',
				expectedVersion: 'v1',
				requestId: 'req-3'
			})
		).rejects.toMatchObject({
			name: 'KnowledgeDocumentUnavailableError',
			message: 'Failed to fetch'
		});
	});
});

describe('knowledge document versions API', () => {
	it('lists versions and normalizes only valid items', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			json({
				items: [
					{ version: 'v1', created_at: '2026-01-01T00:00:00Z' },
					{ version: 'v2', created_at: 123 },
					{ created_at: 'missing version' }
				]
			})
		);
		vi.stubGlobal('fetch', fetchMock);

		await expect(listKnowledgeDocumentVersions('tok', 'kb', 'f1')).resolves.toEqual({
			items: [
				{ version: 'v1', created_at: '2026-01-01T00:00:00Z' },
				{ version: 'v2', created_at: 123 }
			]
		});
		expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/knowledge/kb/documents/f1/versions');
	});

	it('encodes opaque versions when fetching a version body', async () => {
		const fetchMock = vi.fn().mockResolvedValue(json(docBody({ version: 'v/1+2' })));
		vi.stubGlobal('fetch', fetchMock);
		const doc = await getKnowledgeDocumentVersion('tok', 'kb', 'f1', 'v/1+2');
		expect(doc.version).toBe('v/1+2');
		expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/knowledge/kb/documents/f1/versions/v%2F1%2B2');
	});
});

describe('knowledge document image upload', () => {
	it('uses the v2 image import contract and returns the authenticated file content URL', async () => {
		let form: FormData | null = null;
		const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
			expect(url).toBe('/api/v1/knowledge/kb/import/file');
			expect(init?.method).toBe('POST');
			expect((init?.headers as Record<string, string>).authorization).toBe('Bearer tok');
			form = init?.body as FormData;
			return json({
				file_id: 'img-1',
				directory_id: null,
				source_path: form.get('source_path'),
				operation_id: form.get('operation_id'),
				status: 'completed',
				indexed: false
			});
		});
		vi.stubGlobal('fetch', fetchMock);

		const file = new File([new Uint8Array([1, 2, 3])], 'photo.png', { type: 'image/png' });
		const result = await uploadKnowledgeDocumentImage({
			token: 'tok',
			knowledgeId: 'kb',
			file,
			documentFilename: 'Folder/guide.md'
		});
		expect(result).toMatchObject({
			fileId: 'img-1',
			file_id: 'img-1',
			url: '/api/v1/files/img-1/content',
			ref: '/api/v1/files/img-1/content',
			filename: 'photo.png'
		});
		expect(form).not.toBeNull();
		expect(form!.get('kind')).toBe('image');
		expect(form!.get('file')).toBe(file);
		expect(String(form!.get('source_path'))).toMatch(/^__document_images__\/guide\/.+photo\.png$/);
		expect(String(form!.get('operation_id'))).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
		);
		expect(String(form!.get('source_hash'))).toMatch(/^[0-9a-f]{64}$/);
	});

	it('confirms an unconfirmed import operation exactly once', async () => {
		let operationId = '';
		const fetchMock = vi
			.fn()
			.mockImplementationOnce(async (_url: string, init?: RequestInit) => {
				const form = init?.body as FormData;
				operationId = String(form.get('operation_id'));
				return json(
					{
						detail: {
							message: 'lost response',
							code: 'operation_unconfirmed',
							stage: 'confirmation'
						}
					},
					409
				);
			})
			.mockImplementationOnce(async (url: string) => {
				expect(url).toBe(`/api/v1/knowledge/kb/import/operations/${operationId}`);
				return json({
					file_id: 'img-2',
					directory_id: null,
					source_path: '__document_images__/guide/x.png',
					operation_id: operationId,
					status: 'completed',
					indexed: false
				});
			});
		vi.stubGlobal('fetch', fetchMock);
		const file = new File(['x'], 'x.png', { type: 'image/png' });
		await expect(
			uploadKnowledgeDocumentImage({
				token: 'tok',
				knowledgeId: 'kb',
				file,
				documentFilename: 'guide.md'
			})
		).resolves.toMatchObject({ fileId: 'img-2', url: '/api/v1/files/img-2/content' });
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('rejects non-image files before hitting the network', async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
		await expect(
			uploadKnowledgeDocumentImage({
				token: 'tok',
				knowledgeId: 'kb',
				file: new File(['hello'], 'notes.txt', { type: 'text/plain' })
			})
		).rejects.toThrow('Only image files');
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
