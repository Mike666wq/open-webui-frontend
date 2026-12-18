import { describe, expect, it, vi } from 'vitest';
import {
	PORTABLE_OFFLINE_INDEX_PATH,
	buildPortableOfflineReaderHtml,
	type PortableOfflineEntry,
	type PortableOfflineReaderData
} from './portable-offline-reader';
import { buildPortableKnowledgeZip, type PortableZipWriter } from './portable-export';

const sampleData = (): PortableOfflineReaderData => ({
	knowledgeName: '我的知识库 </script><script>alert(1)</script>',
	exportedAt: '2026-01-02T03:04:05.000Z',
	entries: [
		{
			kind: 'document',
			file_id: 'doc1',
			title: '指南.md',
			path: 'documents/指南/指南.md',
			display_path: '指南/指南.md',
			source: [
				'# 标题',
				'',
				'![图](../attachments/图%201.png)',
				'![外链](https://example.com/x.png)',
				'![脚本](javascript:alert(1))',
				'[外部](https://example.com/page)',
				'[本地](../other.md)',
				'<script>alert(1)</script>',
				'<img src=x onerror=alert(1)>',
				'```html',
				'<img src=x onerror=alert(1)>',
				'```'
			].join('\n'),
			version: 'v1',
			index_state: 'completed'
		},
		{
			kind: 'file',
			file_id: 'doc2',
			title: 'other.md',
			path: 'documents/指南/other.md',
			display_path: '指南/other.md',
			size: 10,
			content_type: 'text/markdown'
		},
		{
			kind: 'attachment',
			file_id: 'img1',
			title: '图 1.png',
			path: 'attachments/图 1.png',
			display_path: '附件/图 1.png',
			size: 68,
			content_type: 'image/png'
		}
	]
});

type OfflinePayload = {
	knowledgeName: string;
	exportedAt: string;
	entries: PortableOfflineEntry[];
};

const extractDataJson = (html: string): OfflinePayload => {
	const match = /<script type="application\/json" id="offline-data">([\s\S]*?)<\/script>/.exec(
		html
	);
	expect(match).not.toBeNull();
	return JSON.parse(match![1]);
};

const extractAppScript = (html: string): string => {
	const match = /<script id="offline-reader-app">([\s\S]*?)<\/script>/.exec(html);
	expect(match).not.toBeNull();
	return match![1];
};

describe('portable offline reader html', () => {
	it('is a self-contained Chinese responsive page with strict offline CSP', () => {
		const html = buildPortableOfflineReaderHtml(sampleData());
		expect(PORTABLE_OFFLINE_INDEX_PATH).toBe('index.html');
		expect(html.startsWith('<!doctype html>')).toBe(true);
		expect(html).toContain('<html lang="zh-CN">');
		expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
		expect(html).toContain('搜索文件名');
		expect(html).toContain('打开原件');
		expect(html).toContain('@media (max-width: 800px)');
		expect(html).toContain(
			"default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'"
		);
		expect(html).not.toContain('<script src=');
		expect(html).not.toContain('<link rel="stylesheet"');
		expect(html).not.toContain('@import');
		expect(html).not.toMatch(/url\(\s*['"]?https?:/i);
		expect(html).not.toContain('fetch(');
		expect(html).not.toContain('XMLHttpRequest');
		expect(html).not.toContain('WebSocket');
		expect(html).not.toContain('sendBeacon');
	});

	it('escapes embedded JSON so content cannot break out into executable script', () => {
		const html = buildPortableOfflineReaderHtml(sampleData());
		expect(html.match(/<\/script>/g)?.length).toBe(2);
		expect(html).not.toContain('</script><script>alert(1)</script>');
		expect(html).not.toContain('<script>alert(1)</script>');
		expect(html).not.toContain('<img src=x onerror=alert(1)>');
		expect(html).toContain('\\u003c/script\\u003e');
		expect(html).toContain('\\u003cimg src=x onerror=alert(1)\\u003e');
		const parsed = extractDataJson(html);
		expect(parsed.knowledgeName).toContain('</script>');
		expect(parsed.entries[0].source).toContain('<script>alert(1)</script>');
		expect(parsed.entries[1]).toMatchObject({
			kind: 'file',
			path: 'documents/指南/other.md',
			display_path: '指南/other.md'
		});
		expect(parsed.entries[2]).toMatchObject({
			kind: 'attachment',
			path: 'attachments/图 1.png',
			display_path: '附件/图 1.png'
		});
	});

	it('renders markdown only through safe DOM APIs, blocks raw HTML and external loading', () => {
		const script = extractAppScript(buildPortableOfflineReaderHtml(sampleData()));
		for (const forbidden of [
			'innerHTML',
			'outerHTML',
			'insertAdjacentHTML',
			'document.write',
			'eval(',
			'new Function',
			'fetch(',
			'XMLHttpRequest',
			'WebSocket',
			'sendBeacon',
			'EventSource',
			'importScripts',
			'navigator.sendBeacon'
		]) {
			expect(script, `forbidden API ${forbidden}`).not.toContain(forbidden);
		}
		expect(script).not.toMatch(/https?:\/\//i);
		expect(script).toContain('createTextNode');
		expect(script).toContain('textContent');
		expect(script).toContain('cleanArchivePath');
		expect(script).toContain('resolveArchivePath');
		expect(script).toContain('externalDestination');
		expect(script).toContain('image-placeholder');
		expect(script).toContain('external-link');
		expect(script).toContain('encodeURIComponent');
		expect(script).toContain('没有匹配的文件名');
	});

	it('keeps archive index wiring while preserving manifest shape and size limits', async () => {
		const entries = new Map<string, Blob | string>();
		const writer: PortableZipWriter = {
			addBlob(path, blob) {
				entries.set(path, blob);
			},
			addText(path, text) {
				entries.set(path, text);
			},
			async generate() {
				return new Blob(['zip'], { type: 'application/zip' });
			}
		};
		const fetchBlob = vi.fn(async (fileId: string) => {
			if (fileId === 'img1') return new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
			if (fileId === 'img-tree') {
				return new Blob([new Uint8Array([9, 8, 7])], { type: 'image/png' });
			}
			if (fileId === 'big') return new Blob([new Uint8Array(2048)], { type: 'image/png' });
			throw new Error(`unexpected ${fileId}`);
		});
		const result = await buildPortableKnowledgeZip(
			{ knowledgeId: 'kb', knowledgeName: '知识库 </script>' },
			{
				limits: { maxFileBytes: 1024 },
				listDirectory: async () => ({
					items: [
						{ id: 'doc1', filename: 'readme.md', directory_id: 'd1' },
						{ id: 'doc2', filename: '../escape.md', directory_id: 'd1' },
						{
							id: 'img-tree',
							filename: 'tree.png',
							directory_id: 'd1',
							meta: { content_type: 'image/png' }
						}
					],
					directories: [{ id: 'd1', name: 'Guide', parent_id: null }],
					total: 3
				}),
				fetchDocument: async (fileId) => {
					if (fileId === 'doc1') {
						return {
							file_id: 'doc1',
							filename: 'readme.md',
							content: [
								'# 指南',
								'![本地](./pic.png)',
								'![大图](./big.png)',
								'![外链](https://example.com/a.png)',
								'<img src=x onerror=alert(1)>'
							].join('\n'),
							attachments: [
								{ ref: './pic.png', file_id: 'img1', alt: 'pic', status: 'ready' },
								{ ref: './big.png', file_id: 'big', alt: 'big', status: 'ready' },
								{ ref: 'https://example.com/a.png', file_id: null, alt: 'ext', status: 'external' }
							],
							version: 7,
							index_state: 'completed'
						};
					}
					return {
						file_id: 'doc2',
						filename: '../escape.md',
						content: '# 第二篇',
						attachments: [],
						version: '2',
						index_state: 'pending'
					};
				},
				fetchBlob,
				createZip: () => writer,
				now: () => new Date('2026-03-04T05:06:07.000Z')
			}
		);

		expect(entries.has('index.html')).toBe(true);
		expect(
			Array.from(entries.keys()).every((path) =>
				path.split('/').every((segment) => segment !== '..' && segment !== '.')
			)
		).toBe(true);
		const indexHtml = String(entries.get('index.html'));
		expect(indexHtml).toContain('知识库 \\u003c/script\\u003e');
		const data = extractDataJson(indexHtml);
		expect(data.exportedAt).toBe('2026-03-04T05:06:07.000Z');
		expect(data.entries.map((entry) => entry.path)).toEqual(
			expect.arrayContaining([
				'documents/Guide/readme.md',
				'documents/Guide/.._escape.md',
				'documents/Guide/tree.png',
				'attachments/pic.png'
			])
		);
		expect(data.entries.find((entry) => entry.kind === 'attachment')).toMatchObject({
			path: 'attachments/pic.png',
			display_path: '附件/pic.png'
		});
		expect(data.entries.find((entry) => entry.file_id === 'doc1')?.source).toContain(
			'../../attachments/pic.png'
		);
		expect(data.entries.find((entry) => entry.file_id === 'doc1')?.version).toBe(7);

		const manifest = JSON.parse(String(entries.get('manifest.json'))) as {
			documents: Array<{ path?: string }>;
			files: unknown[];
			attachments: unknown[];
			issues: Array<{ code?: string }>;
			totals: { documents: number };
		};
		expect(Object.keys(manifest).sort()).toEqual(
			[
				'attachments',
				'documents',
				'exported_at',
				'files',
				'format',
				'issues',
				'knowledge_base',
				'totals',
				'version'
			].sort()
		);
		expect(manifest.documents).toHaveLength(2);
		expect(manifest.files).toHaveLength(1);
		expect(manifest.attachments).toHaveLength(1);
		expect(manifest.issues.some((issue) => issue.code === 'file_too_large')).toBe(true);
		expect(manifest.documents.some((entry) => entry.path === 'index.html')).toBe(false);
		// The generated reader is metadata like manifest.json and does not alter
		// source limits, totals, or fetched source blobs.
		expect(fetchBlob).toHaveBeenCalledTimes(3);
		expect(result.manifest.totals.documents).toBe(2);
	});
});
