import { describe, expect, it } from 'vitest';
import { createBilingual } from '$lib/utils/bilingual';
import {
	attachmentStatusLabel,
	findSourceAnchor,
	indexStateLabel,
	issueLabel,
	splitHighlightedContent
} from './health';

const zh = createBilingual('zh-CN');
const en = createBilingual('en-US');

describe('document health helpers', () => {
	it('locates exact, decoded and basename references with line numbers', () => {
		const content = [
			'# Guide',
			'First line.',
			'![shot](./img/my%20shot.png)',
			'<img src="/api/v1/files/abc/content" />'
		].join('\n');
		const exact = findSourceAnchor(content, './img/my%20shot.png');
		expect(exact?.line).toBe(3);
		expect(exact?.preview).toContain('shot');

		const decoded = findSourceAnchor(content, './img/my shot.png');
		expect(decoded?.start).toBeGreaterThan(0);

		const basename = findSourceAnchor(content, '/api/v1/files/abc/content');
		expect(basename?.line).toBe(4);

		expect(findSourceAnchor(content, 'not-there.png')).toBeNull();
	});

	it('splits content into highlighted slices around the first match', () => {
		const content = 'before ![x](a.png) after';
		const { segments, anchor } = splitHighlightedContent(content, 'a.png');
		expect(anchor?.start).toBe(12);
		expect(segments.map((s) => s.text).join('')).toBe(content);
		expect(segments.find((s) => s.highlight)?.text).toBe('a.png');
	});

	it('provides bilingual labels for common issue and attachment codes', () => {
		expect(issueLabel('missing_attachment', zh)).toBe('附件缺失');
		expect(issueLabel('missing_attachment', en)).toBe('Missing attachment');
		expect(issueLabel('custom_code', en)).toBe('custom code');
		expect(attachmentStatusLabel('ready', zh)).toBe('可用');
		expect(attachmentStatusLabel('ambiguous', en)).toBe('Ambiguous');
		expect(indexStateLabel('completed', zh)).toBe('已索引');
		expect(indexStateLabel(null, en)).toBe('Index state unknown');
	});
});
