import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { buildOfflineKnowledgeDocumentZip } from './document-zip';
import type { KnowledgeDocumentAttachment } from '$lib/apis/knowledge/documents';

const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);

const att = (
	ref: string,
	status: KnowledgeDocumentAttachment['status'],
	file_id: string | null = null,
	alt = ''
): KnowledgeDocumentAttachment => ({ ref, file_id, alt, status });

describe('offline single-document zip', () => {
	it('bundles the Markdown and authorized assets once per file id with relative paths', async () => {
		const content = [
			'# Guide',
			'![](./a.png)',
			'![again](./a.png "t")',
			'![](./missing.png)',
			'![](https://example.com/x.png)'
		].join('\n');
		const attachments = [
			att('./a.png', 'ready', 'img-1', 'a'),
			att('./missing.png', 'missing', null, 'm'),
			att('https://example.com/x.png', 'external', null, 'x')
		];
		const loadBlob = vi.fn(async (fileId: string) => {
			expect(fileId).toBe('img-1');
			return new Blob([pngBytes], { type: 'image/png' });
		});

		const result = await buildOfflineKnowledgeDocumentZip({
			filename: '../folder/guide.md',
			content,
			attachments,
			loadBlob
		});
		expect(result.markdownFilename).toBe('guide.md');
		expect(loadBlob).toHaveBeenCalledTimes(1);
		expect(result.assets).toEqual([{ fileId: 'img-1', path: 'assets/img-1.png' }]);
		expect(result.missing).toEqual(['./missing.png']);

		const zip = await JSZip.loadAsync(result.bytes);
		expect(
			Object.keys(zip.files)
				.filter((path) => !path.endsWith('/'))
				.sort()
		).toEqual(['assets/img-1.png', 'guide.md']);
		const markdown = await zip.file('guide.md')!.async('string');
		expect(markdown).toContain('![](./assets/img-1.png)');
		expect(markdown).toContain('![again](./assets/img-1.png "t")');
		expect(markdown).toContain('![](./missing.png)');
		expect(markdown).toContain('![](https://example.com/x.png)');
		expect(new Uint8Array(await zip.file('assets/img-1.png')!.async('uint8array'))).toEqual(
			pngBytes
		);
		// Caller content is never mutated.
		expect(content).toContain('![](./a.png)');
	});

	it('records missing assets when an authorized download fails and keeps the reference untouched', async () => {
		const result = await buildOfflineKnowledgeDocumentZip({
			filename: 'doc.md',
			content: '![](./broken.png)',
			attachments: [att('./broken.png', 'ready', 'img-9')],
			loadBlob: async () => null
		});
		expect(result.assets).toEqual([]);
		expect(result.missing).toEqual(['./broken.png']);
		const zip = await JSZip.loadAsync(result.bytes);
		expect(await zip.file('doc.md')!.async('string')).toBe('![](./broken.png)');
	});

	it('falls back to MIME-based extension when the reference has no extension', async () => {
		const result = await buildOfflineKnowledgeDocumentZip({
			filename: 'doc.md',
			content: '![](https://cdn/img?id=1)',
			attachments: [att('https://cdn/img?id=1', 'ready', 'img-webp')],
			loadBlob: async () => new Blob([pngBytes], { type: 'image/webp' })
		});
		expect(result.assets).toEqual([{ fileId: 'img-webp', path: 'assets/img-webp.webp' }]);
		const zip = await JSZip.loadAsync(result.bytes);
		expect(await zip.file('doc.md')!.async('string')).toBe('![](./assets/img-webp.webp)');
	});
});
