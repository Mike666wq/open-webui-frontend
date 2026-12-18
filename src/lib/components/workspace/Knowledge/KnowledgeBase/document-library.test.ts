import { describe, expect, it } from 'vitest';
import {
	attachmentRefKeys,
	attachmentStatusLabel,
	countUnresolvedAttachments,
	effectiveAttachmentStatus,
	insertMarkdownImage,
	isMarkdownDocumentName,
	normalizeDocumentAttachments,
	reconcileDocumentAttachments,
	replaceAttachmentReference,
	resolveRenderedDocumentMarkdown
} from './document-library';
import type { KnowledgeDocumentAttachment } from '$lib/apis/knowledge/documents';

const att = (
	ref: string,
	status: KnowledgeDocumentAttachment['status'],
	file_id: string | null = null,
	alt = ''
): KnowledgeDocumentAttachment => ({ ref, file_id, alt, status });

describe('document library pure helpers', () => {
	it('recognizes Markdown document names only', () => {
		expect(isMarkdownDocumentName('guide.md')).toBe(true);
		expect(isMarkdownDocumentName('GUIDE.MARKDOWN')).toBe(true);
		expect(isMarkdownDocumentName('notes.mdx')).toBe(true);
		expect(isMarkdownDocumentName('guide.pdf')).toBe(false);
		expect(isMarkdownDocumentName('')).toBe(false);
	});

	it('normalizes attachment lists and drops malformed rows', () => {
		expect(
			normalizeDocumentAttachments([
				{ ref: './a.png', file_id: '', alt: 3, status: 'ready' } as any,
				{ file_id: 'no-ref' } as any,
				null as any,
				{ ref: 'https://x/y.png', file_id: null, alt: 'y', status: 'external' }
			])
		).toEqual([
			{ ref: './a.png', file_id: null, alt: '', status: 'ready' },
			{ ref: 'https://x/y.png', file_id: null, alt: 'y', status: 'external' }
		]);
	});

	it('resolves effective status from local URL maps without blocking on missing images', () => {
		const ready = att('./a.png', 'ready', 'img-1');
		expect(effectiveAttachmentStatus(ready, { './a.png': 'blob:1' }, {})).toBe('ready');
		expect(effectiveAttachmentStatus(ready, {}, { './a.png': true })).toBe('unavailable');
		expect(effectiveAttachmentStatus(ready, {}, {})).toBe('loading');
		expect(effectiveAttachmentStatus(att('./no-id.png', 'ready'), {}, {})).toBe('unavailable');
		expect(effectiveAttachmentStatus(att('./m.png', 'missing'), {}, {})).toBe('missing');
		expect(effectiveAttachmentStatus(att('./amb.png', 'ambiguous'), {}, {})).toBe('ambiguous');
		expect(effectiveAttachmentStatus(att('https://x', 'external'), {}, {})).toBe('external');
	});

	it('renders placeholders for unresolved images while rewriting ready images to blob URLs', () => {
		const content = [
			'# Title',
			'![](./missing.png)',
			'![](./ambiguous.png)',
			'![](./ready.png)',
			'![](./loading.png)',
			'![](https://example.com/ext.png)',
			'```md',
			'![](./missing.png)',
			'```'
		].join('\n');
		const attachments = [
			att('./missing.png', 'missing', null, 'Missing alt'),
			att('./ambiguous.png', 'ambiguous', null, 'Amb alt'),
			att('./ready.png', 'ready', 'img-1', 'Ready alt'),
			att('./loading.png', 'ready', 'img-2', 'Loading alt'),
			att('https://example.com/ext.png', 'external', null, 'Ext')
		];
		const rendered = resolveRenderedDocumentMarkdown({
			content,
			attachments,
			attachmentUrls: { './ready.png': 'blob:ready' },
			failedRefs: {},
			labels: { missing: 'MISSING', ambiguous: 'AMBIG', unavailable: 'UNAVAIL', loading: 'LOADING' }
		});
		expect(rendered).toContain('![](./ready.png)'.replace('./ready.png', 'blob:ready'));
		expect(rendered).toContain('![](https://example.com/ext.png)');
		expect(rendered).toContain(encodeURIComponent('MISSING'));
		expect(rendered).toContain(encodeURIComponent('AMBIG'));
		expect(rendered).toContain(encodeURIComponent('LOADING'));
		// Code fence is untouched (still original missing ref inside the fence, no data URL).
		expect(rendered.match(/data:image\/svg\+xml/g)?.length).toBe(3);
		expect(rendered).toContain('```md\n![](./missing.png)\n```');
	});

	it('inserts Markdown images at the selection with safe alt and URL encoding', () => {
		const result = insertMarkdownImage('hello world', 5, 5, 'a [b]\nc', 'https://x/y z.png');
		expect(result.insertion).toBe('![a \\[b\\] c](<https://x/y z.png>)');
		expect(result.content).toBe('hello![a \\[b\\] c](<https://x/y z.png>) world');
		expect(result.selectionStart).toBe(5 + result.insertion.length);
		const replaced = insertMarkdownImage('abcdef', 1, 4, 'pic', '/api/v1/files/id/content');
		expect(replaced.content).toBe('a![pic](/api/v1/files/id/content)ef');
	});

	it('replaces all matching refs while preserving alt, title, HTML src and code fences', () => {
		const content = [
			'![alt](./old.png "title")',
			'<img src="./old.png" alt="x">',
			'![](./other.png)',
			'```html',
			'<img src="./old.png">',
			'```'
		].join('\n');
		const attachment = att('./old.png', 'missing');
		const next = replaceAttachmentReference(content, attachment, '/api/v1/files/new/content');
		expect(next).toContain('![alt](/api/v1/files/new/content "title")');
		expect(next).toContain('<img src="/api/v1/files/new/content" alt="x">');
		expect(next).toContain('![](./other.png)');
		expect(next).toContain('```html\n<img src="./old.png">\n```');
	});

	it('reconciles server and local attachments against current draft content and dedupes by file id', () => {
		const draft = '![](./new-ref.png) and ![](./local.png)';
		const server = [
			att('./removed-ref.png', 'missing'),
			att('./new-ref.png', 'ready', 'shared-id')
		];
		const local = [
			att('./local.png', 'ready', 'local-id'),
			att('./removed-local.png', 'ready', 'other')
		];
		expect(reconcileDocumentAttachments(draft, server, local)).toEqual([
			att('./new-ref.png', 'ready', 'shared-id'),
			att('./local.png', 'ready', 'local-id')
		]);
		// A server entry and a local entry for the same file id collapse to one attachment.
		expect(
			reconcileDocumentAttachments(draft, server, [att('./local.png', 'ready', 'shared-id')])
		).toEqual([att('./new-ref.png', 'ready', 'shared-id')]);
	});

	it('counts unresolved attachments except ready and external, and labels statuses bilingually', () => {
		const attachments = [
			att('./ready.png', 'ready', 'img-1'),
			att('./missing.png', 'missing'),
			att('./ambiguous.png', 'ambiguous'),
			att('https://x', 'external'),
			att('./loading.png', 'ready', 'img-2'),
			att('./unavailable.png', 'unavailable')
		];
		expect(countUnresolvedAttachments(attachments, { './ready.png': 'blob:1' }, {})).toBe(4);
		const copy = (zh: string, en: string) => `${zh}/${en}`;
		expect(attachmentStatusLabel('missing', copy)).toBe('缺图/Missing');
		expect(attachmentStatusLabel('ready', copy)).toBe('就绪/Ready');
		expect(attachmentStatusLabel('external', copy)).toBe('外部链接/External');
		expect(attachmentStatusLabel('loading', copy)).toBe('加载中/Loading');
		expect(attachmentStatusLabel('unavailable', copy)).toBe('不可用/Unavailable');
	});

	it('matches equivalent encoded and angle-bracket attachment refs', () => {
		const keys = attachmentRefKeys('<./a b.png#frag>');
		expect(keys).toContain('./a b.png');
		expect(keys).toContain('./a b.png#frag');
	});
});
