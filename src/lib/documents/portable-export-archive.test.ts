import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { fetchPortableKnowledgeArchive } from './portable-export';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('whole-library export through real API wiring', () => {
	it('uses authorized reads, skips external references and produces a portable zip', async () => {
		const calls: string[] = [];
		const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			calls.push(url);
			expect((init?.headers as Record<string, string>)?.authorization).toContain('Bearer tok');
			if (url.includes('/knowledge/kb/files?')) {
				return new Response(
					JSON.stringify({
						items: [{ id: 'doc1', filename: 'guide.md', directory_id: null }],
						directories: [],
						total: 1
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				);
			}
			if (url.includes('/knowledge/kb/documents/doc1')) {
				return new Response(
					JSON.stringify({
						file_id: 'doc1',
						filename: 'guide.md',
						content: '![local](./a.png)\n![ext](https://example.com/x.png)',
						version: 'v1',
						attachments: [
							{ ref: './a.png', file_id: 'img1', alt: 'a', status: 'ready' },
							{ ref: 'https://example.com/x.png', file_id: null, alt: 'x', status: 'external' }
						],
						index_state: 'completed'
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				);
			}
			if (url.includes('/files/img1/content')) {
				return new Response(new Uint8Array([1, 2, 3]), {
					status: 200,
					headers: { 'content-type': 'image/png' }
				});
			}
			throw new Error(`Unexpected request: ${url}`);
		});
		vi.stubGlobal('fetch', fetchMock);

		const result = await fetchPortableKnowledgeArchive({
			token: 'tok',
			knowledgeId: 'kb',
			knowledgeName: 'My KB'
		});
		expect(calls.some((url) => url.includes('example.com'))).toBe(false);
		expect(calls.some((url) => url.includes('/files/null'))).toBe(false);
		expect(calls.every((url) => url.includes('/api/v1/'))).toBe(true);

		const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
		expect(
			Object.keys(zip.files)
				.filter((key) => !zip.files[key].dir)
				.sort()
		).toEqual(['attachments/a.png', 'documents/guide.md', 'index.html', 'manifest.json']);
		const markdown = await zip.file('documents/guide.md')!.async('string');
		expect(markdown).toContain('![local](../attachments/a.png)');
		expect(markdown).toContain('![ext](https://example.com/x.png)');
		const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
		expect(manifest.totals).toMatchObject({ documents: 1, attachments: 1 });
		expect(manifest.issues.some((issue: any) => issue.code === 'external_reference')).toBe(true);
		vi.restoreAllMocks();
	});

	it('uses the bilingual helper rather than editing zh-CN bundles', () => {
		const panel = read(
			'../components/workspace/Knowledge/KnowledgeBase/DocumentsHealthPanel.svelte'
		);
		expect(panel).toContain('createBilingual');
		expect(panel).not.toContain('translation.json');
	});
});
