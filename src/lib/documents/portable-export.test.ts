import { describe, expect, it, vi } from 'vitest';
import {
	allocateUniqueZipPath,
	buildPortableKnowledgeZip,
	collectKnowledgeTree,
	relativeMarkdownPath,
	sanitizePathSegment,
	type PortableZipWriter
} from './portable-export';

const blobOf = (text: string, type = 'text/plain'): Blob => new Blob([text], { type });

const fakeZip = () => {
	const entries = new Map<string, Blob | string>();
	const writer: PortableZipWriter = {
		addBlob(path, blob) {
			entries.set(path, blob);
		},
		addText(path, text) {
			entries.set(path, text);
		},
		async generate() {
			return blobOf('zip-bytes', 'application/zip');
		}
	};
	return { writer, entries };
};

describe('portable export path handling', () => {
	it('sanitizes unsafe segments and strips traversal', () => {
		expect(sanitizePathSegment('../a:b?.md')).toBe('.._a_b_.md');
		expect(sanitizePathSegment('...')).toBe('untitled');
		expect(sanitizePathSegment('报告.md')).toBe('报告.md');
	});

	it('allocates unique paths case-insensitively without overwriting', () => {
		const used = new Set<string>();
		expect(allocateUniqueZipPath('documents/Readme.md', used)).toBe('documents/Readme.md');
		expect(allocateUniqueZipPath('documents/readme.md', used)).toBe('documents/readme-2.md');
		expect(allocateUniqueZipPath('documents/readme.md', used)).toBe('documents/readme-3.md');
	});

	it('builds encoded relative markdown paths', () => {
		expect(relativeMarkdownPath('documents/guide/readme.md', 'attachments/img.png')).toBe(
			'../../attachments/img.png'
		);
		expect(relativeMarkdownPath('documents/a.md', 'attachments/my pic (1).png')).toBe(
			'../attachments/my%20pic%20%281%29.png'
		);
	});
});

describe('knowledge tree traversal', () => {
	it('paginates directories and resolves nested paths without duplicates', async () => {
		const listDirectory = vi.fn(async (dirId: string | null, page: number) => {
			if (dirId === null && page === 1) {
				return {
					items: [
						{ id: 'f1', filename: 'root.md', directory_id: null },
						{ id: 'f1', filename: 'root.md', directory_id: null }
					],
					directories: [{ id: 'd1', name: 'Guide', parent_id: null }],
					total: 2
				};
			}
			if (dirId === null) {
				return { items: [{ id: 'f2', filename: 'second.md' }], directories: [], total: 2 };
			}
			if (dirId === 'd1') {
				return {
					items: [{ id: 'f3', filename: 'nested.md', directory_id: 'd1' }],
					directories: [{ id: 'd2', name: 'Deep', parent_id: 'd1' }],
					total: 1
				};
			}
			return {
				items: [{ id: 'f4', filename: 'leaf.md', directory_id: 'd2' }],
				directories: [],
				total: 1
			};
		});

		const tree = await collectKnowledgeTree(listDirectory as any);
		expect(tree.files.map((node) => `${node.file.id}:${node.relativePath}`)).toEqual([
			'f4:Guide/Deep/leaf.md',
			'f3:Guide/nested.md',
			'f1:root.md',
			'f2:second.md'
		]);
		expect(listDirectory).toHaveBeenCalledWith(null, 1);
		expect(listDirectory).toHaveBeenCalledWith(null, 2);
	});

	it('stops when the abort signal is already cancelled', async () => {
		const controller = new AbortController();
		controller.abort();
		await expect(
			collectKnowledgeTree(async () => ({ items: [], directories: [], total: 0 }), {
				signal: controller.signal
			})
		).rejects.toMatchObject({ name: 'AbortError' });
	});
});

describe('portable knowledge archive', () => {
	it('rewrites local attachments, dedupes repeated refs, skips externals and keeps structure', async () => {
		const { writer, entries } = fakeZip();
		const fetchBlob = vi.fn(async (fileId: string) => {
			if (fileId === 'img-main') return new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
			if (fileId === 'img-shared') return new Blob([new Uint8Array([4, 5])], { type: 'image/png' });
			throw new Error(`unexpected fetch ${fileId}`);
		});
		const fetchDocument = vi.fn(async (fileId: string) => {
			if (fileId === 'doc1') {
				return {
					file_id: 'doc1',
					filename: 'Guide/readme.md',
					content: [
						'# Guide',
						'![logo](./img-main.png)',
						'![shared](./local/a.png)',
						'`![code](./local/a.png)`',
						'![external](https://example.com/a.png)',
						'![missing](./gone.png)'
					].join('\n'),
					version: '3',
					attachments: [
						{ ref: './img-main.png', file_id: 'img-main', alt: 'logo', status: 'ready' },
						{ ref: './local/a.png', file_id: 'img-shared', alt: 'shared', status: 'ready' },
						{ ref: './local/a.png', file_id: 'img-shared', alt: 'dup', status: 'ready' },
						{ ref: 'https://example.com/a.png', file_id: 'external-id', alt: 'ext', status: 'external' },
						{ ref: './gone.png', file_id: null, alt: 'missing', status: 'missing' }
					],
					index_state: 'completed'
				};
			}
			if (fileId === 'doc2') {
				return {
					file_id: 'doc2',
					filename: 'Guide/sub/second.md',
					content: '![shared again](../../local/a.png)\n![by-url](/api/v1/files/img-shared/content)',
					version: '1',
					attachments: [
						{ ref: '../../local/a.png', file_id: 'img-shared', alt: 'shared', status: 'ready' },
						{ ref: '/api/v1/files/img-shared/content', file_id: 'img-shared', alt: 'url', status: 'ready' }
					],
					index_state: 'pending'
				};
			}
			throw new Error(`unexpected document ${fileId}`);
		});

		const result = await buildPortableKnowledgeZip(
			{ knowledgeId: 'kb1', knowledgeName: 'My Docs' },
			{
				listDirectory: async () => ({
					items: [
						{ id: 'doc1', filename: 'readme.md', directory_id: 'guide' },
						{ id: 'doc2', filename: 'second.md', directory_id: 'sub' },
						{ id: 'img-main', filename: 'img-main.png', directory_id: 'guide', meta: { content_type: 'image/png' } }
					],
					directories: [
						{ id: 'guide', name: 'Guide', parent_id: null },
						{ id: 'sub', name: 'sub', parent_id: 'guide' }
					],
					total: 3
				}),
				fetchDocument,
				fetchBlob,
				createZip: () => writer,
				now: () => new Date('2026-01-02T03:04:05Z')
			}
		);

		expect(result.filename).toBe('My Docs.zip');
		expect([...entries.keys()].sort()).toEqual(
			[
				'attachments/a.png',
				'documents/Guide/img-main.png',
				'documents/Guide/readme.md',
				'documents/Guide/sub/second.md',
				'index.html',
				'manifest.json'
			].sort()
		);

		const doc1 = String(entries.get('documents/Guide/readme.md'));
		expect(doc1).toContain('![logo](./img-main.png)');
		expect(doc1).toContain('![shared](../../attachments/a.png)');
		expect(doc1).toContain('`![code](./local/a.png)`');
		expect(doc1).toContain('![external](https://example.com/a.png)');
		expect(doc1).toContain('![missing](./gone.png)');

		const doc2 = String(entries.get('documents/Guide/sub/second.md'));
		expect(doc2).toContain('![shared again](../../../attachments/a.png)');
		expect(doc2).toContain('![by-url](../../../attachments/a.png)');

		expect(fetchBlob).toHaveBeenCalledTimes(2);
		expect(fetchBlob).toHaveBeenCalledWith('img-main');
		expect(fetchBlob).toHaveBeenCalledWith('img-shared');
		expect(fetchDocument).toHaveBeenCalledTimes(2);

		const manifest = JSON.parse(String(entries.get('manifest.json')));
		expect(manifest.format).toBe('open-webui-document-library');
		expect(manifest.knowledge_base).toEqual({ id: 'kb1', name: 'My Docs' });
		expect(manifest.totals.documents).toBe(2);
		expect(manifest.totals.files).toBe(1);
		expect(manifest.totals.attachments).toBe(1);
		expect(manifest.documents[0].attachments.find((a: any) => a.ref === './gone.png')).toMatchObject({
			status: 'missing',
			path: null,
			relative_path: null
		});
		expect(manifest.documents[1].attachments[0].relative_path).toBe(
			'../../../attachments/a.png'
		);
		expect(manifest.issues.some((issue: any) => issue.code === 'external_reference')).toBe(true);
		expect(manifest.issues.some((issue: any) => issue.code === 'missing')).toBe(true);
	});

	it('avoids overwriting duplicate attachment filenames from different refs', async () => {
		const { writer, entries } = fakeZip();
		const result = await buildPortableKnowledgeZip(
			{ knowledgeId: 'kb', knowledgeName: 'Dup' },
			{
				listDirectory: async () => ({
					items: [{ id: 'doc', filename: 'a.md' }],
					directories: [],
					total: 1
				}),
				fetchDocument: async () => ({
					file_id: 'doc',
					filename: 'a.md',
					content: '![1](./x/pic.png)\n![2](./y/pic.png)',
					attachments: [
						{ ref: './x/pic.png', file_id: 'i1', alt: '1', status: 'ready' },
						{ ref: './y/pic.png', file_id: 'i2', alt: '2', status: 'ready' }
					],
					index_state: 'completed'
				}),
				fetchBlob: async (id) => new Blob([id], { type: 'image/png' }),
				createZip: () => writer
			}
		);
		expect([...entries.keys()].filter((key) => key.startsWith('attachments/')).sort()).toEqual([
			'attachments/pic-2.png',
			'attachments/pic.png'
		]);
		expect(String(entries.get('documents/a.md'))).toContain('../attachments/pic.png');
		expect(String(entries.get('documents/a.md'))).toContain('../attachments/pic-2.png');
		expect(result.manifest.totals.attachments).toBe(2);
	});

	it('skips oversized attachments and records an issue instead of failing the archive', async () => {
		const { writer, entries } = fakeZip();
		const result = await buildPortableKnowledgeZip(
			{ knowledgeId: 'kb', knowledgeName: 'Big' },
			{
				limits: { maxFileBytes: 24 },
				listDirectory: async () => ({
					items: [{ id: 'doc', filename: 'a.md' }],
					directories: [],
					total: 1
				}),
				fetchDocument: async () => ({
					file_id: 'doc',
					filename: 'a.md',
					content: '![big](./big.png)',
					attachments: [{ ref: './big.png', file_id: 'big', alt: 'big', status: 'ready' }],
					index_state: 'completed'
				}),
				fetchBlob: async () => new Blob([new Uint8Array(64)], { type: 'image/png' }),
				createZip: () => writer
			}
		);
		expect([...entries.keys()]).not.toContain('attachments/big.png');
		expect(String(entries.get('documents/a.md'))).toContain('![big](./big.png)');
		expect(result.manifest.issues.some((issue) => issue.code === 'file_too_large')).toBe(true);
	});

	it('respects an aborted signal before packaging', async () => {
		const controller = new AbortController();
		controller.abort();
		await expect(
			buildPortableKnowledgeZip(
				{ knowledgeId: 'kb', knowledgeName: 'Abort' },
				{
					signal: controller.signal,
					listDirectory: async () => ({ items: [], directories: [], total: 0 }),
					fetchDocument: vi.fn(),
					fetchBlob: vi.fn()
				}
			)
		).rejects.toMatchObject({ name: 'AbortError' });
	});
});
