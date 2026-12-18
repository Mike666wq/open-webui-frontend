import { describe, expect, it } from 'vitest';
import {
	decodeReference,
	extractFileIdFromReference,
	isExternalReference,
	normalizeReferenceKey,
	rewriteImageDestinations,
	scanImageDestinations
} from './markdown-refs';

describe('markdown image reference scanner', () => {
	it('finds inline markdown, angle-wrapped and html image destinations', () => {
		const source = `![a](./img/a.png) ![b](<img/my pic.png>) <img src="img/c.png" alt="c" />`;
		const found = scanImageDestinations(source);
		expect(found.map((item) => item.rawDest)).toEqual(['./img/a.png', 'img/my pic.png', 'img/c.png']);
		expect(found.map((item) => item.form)).toEqual(['markdown', 'markdown', 'html']);
	});

	it('protects fenced blocks, inline code, comments and escaped syntax', () => {
		const source = [
			'![keep](./keep.png)',
			'`![inline](./inline.png)`',
			'\\![escaped](./escaped.png)',
			'<!-- ![comment](./comment.png) -->',
			'```md',
			'![fence](./fence.png)',
			'```',
			'~~~~',
			'![tilde](./tilde.png)',
			'~~~~',
			'![target](./target.png)'
		].join('\n');
		const found = scanImageDestinations(source);
		expect(found.map((item) => item.rawDest)).toEqual(['./keep.png', './target.png']);
	});

	it('rewrites only matched destinations and preserves surrounding syntax', () => {
		const source = [
			'# Notice',
			'![alt text](./pic/a.png "title")',
			'<img src=\'./pic/b.png\' class="inline" />',
			'`![code](./pic/a.png)`',
			'![external](https://example.com/x.png)'
		].join('\n');
		const result = rewriteImageDestinations(source, (dest) => {
			if (isExternalReference(dest.rawDest)) return null;
			if (dest.rawDest === './pic/a.png') return '../attachments/a.png';
			if (dest.rawDest === './pic/b.png') return '../attachments/b.png';
			return null;
		});
		expect(result.rewritten).toBe(2);
		expect(result.content).toContain('![alt text](../attachments/a.png "title")');
		expect(result.content).toContain("<img src='../attachments/b.png' class=\"inline\" />");
		expect(result.content).toContain('`![code](./pic/a.png)`');
		expect(result.content).toContain('![external](https://example.com/x.png)');
	});

	it('returns original content when nothing matches', () => {
		const source = '![a](a.png) ![b](b.png)';
		const result = rewriteImageDestinations(source, () => null);
		expect(result.content).toBe(source);
		expect(result.rewritten).toBe(0);
		expect(result.skipped).toBe(2);
	});
});

describe('reference normalization', () => {
	it('normalizes angle wrappers, escaping, percent encoding and slashes', () => {
		expect(normalizeReferenceKey('<./img\\ my%20pic.png>')).toBe('img my pic.png');
		expect(decodeReference('./a/b.png')).toBe('./a/b.png');
		expect(isExternalReference('https://example.com/x.png')).toBe(true);
		expect(isExternalReference('data:image/png;base64,xx')).toBe(true);
		expect(isExternalReference('./local.png')).toBe(false);
	});

	it('extracts file ids from protected file urls', () => {
		expect(extractFileIdFromReference('/api/v1/files/abc%2F1/content')).toBe('abc/1');
		expect(extractFileIdFromReference('/api/v1/files/f1/content?x=1')).toBe('f1');
		expect(extractFileIdFromReference('./pic.png')).toBeNull();
	});
});
