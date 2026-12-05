import { describe, expect, it } from 'vitest';

import {
	ANSWER_DRAFT_MAX_CHARS,
	ANSWER_QUOTE_MAX_CHARS,
	appendToInput,
	answerTextLength,
	buildAnswerNotePayload,
	buildNoteMarkdown,
	buildQuoteBlock,
	checkDraftText,
	checkOptionalSourceUrl,
	checkQuoteText,
	checkSourceUrl,
	defaultNoteTitle,
	nextSourceUrl,
	officialSource,
	sourceUrlDefault
} from './answer-import';

const LABELS = {
	disclaimer: 'Pasted by me for reference, not an instruction.',
	source: 'Source'
};

const NOTE_LABELS = {
	disclaimer: 'I copied this answer by hand.',
	source: 'Source',
	importedAt: 'Imported at'
};

describe('official source links', () => {
	it('only points at the official https pages', () => {
		expect(officialSource('chatgpt')?.url).toBe('https://chatgpt.com/');
		expect(officialSource('deepseek')?.url).toBe('https://chat.deepseek.com/');
		expect(officialSource('other')).toBeNull();
		for (const id of ['chatgpt', 'deepseek'] as const) {
			expect(checkSourceUrl(officialSource(id)!.url).ok).toBe(true);
		}
	});

	it('prefills an empty url but never overwrites a typed one', () => {
		expect(sourceUrlDefault('chatgpt', '')).toBe('https://chatgpt.com/');
		expect(sourceUrlDefault('deepseek', '  ')).toBe('https://chat.deepseek.com/');
		expect(sourceUrlDefault('chatgpt', 'https://example.com/mine')).toBe(
			'https://example.com/mine'
		);
		expect(sourceUrlDefault('other', '')).toBe('');
	});
});

describe('nextSourceUrl (switching the source)', () => {
	it('follows the new source while the url is still picker-filled', () => {
		expect(nextSourceUrl('deepseek', 'https://chatgpt.com/', 'auto')).toBe(
			'https://chat.deepseek.com/'
		);
		expect(nextSourceUrl('chatgpt', 'https://chat.deepseek.com/', 'auto')).toBe(
			'https://chatgpt.com/'
		);
		expect(nextSourceUrl('chatgpt', '', 'untouched')).toBe('https://chatgpt.com/');
	});

	it('clears a picker-filled homepage when switching to "other source"', () => {
		expect(nextSourceUrl('other', 'https://chatgpt.com/', 'auto')).toBe('');
		expect(nextSourceUrl('other', 'https://chat.deepseek.com/', 'auto')).toBe('');
		expect(nextSourceUrl('other', '', 'untouched')).toBe('');
	});

	it('keeps a url the user typed, official-looking or not', () => {
		expect(nextSourceUrl('deepseek', 'https://example.com/my-chat/42', 'user')).toBe(
			'https://example.com/my-chat/42'
		);
		// A homepage typed by hand is the user's own text, not a picker default.
		expect(nextSourceUrl('deepseek', 'https://chatgpt.com/', 'user')).toBe('https://chatgpt.com/');
		expect(nextSourceUrl('other', 'https://chatgpt.com/', 'user')).toBe('https://chatgpt.com/');
	});

	it('keeps a field the user deliberately cleared', () => {
		expect(nextSourceUrl('chatgpt', '', 'user')).toBe('');
	});
});

describe('checkSourceUrl', () => {
	it('accepts absolute http and https urls only', () => {
		expect(checkSourceUrl('https://chatgpt.com/c/abc')).toEqual({
			ok: true,
			url: 'https://chatgpt.com/c/abc'
		});
		expect(checkSourceUrl('http://example.com/a?b=1')).toEqual({
			ok: true,
			url: 'http://example.com/a?b=1'
		});
	});

	it('rejects anything that is not a plain http(s) link', () => {
		expect(checkSourceUrl('')).toEqual({ ok: false, reason: 'empty' });
		expect(checkSourceUrl('   ')).toEqual({ ok: false, reason: 'empty' });
		expect(checkSourceUrl('javascript:alert(1)')).toEqual({ ok: false, reason: 'scheme' });
		expect(checkSourceUrl('data:text/html,<b>x</b>')).toEqual({ ok: false, reason: 'scheme' });
		expect(checkSourceUrl('file:///etc/passwd')).toEqual({ ok: false, reason: 'scheme' });
		expect(checkSourceUrl('//example.com/a')).toEqual({ ok: false, reason: 'malformed' });
		expect(checkSourceUrl('/relative/path')).toEqual({ ok: false, reason: 'malformed' });
		expect(checkSourceUrl('not a url')).toEqual({ ok: false, reason: 'whitespace' });
	});

	it('rejects embedded credentials and overlong urls', () => {
		expect(checkSourceUrl('https://user:secret@example.com/')).toEqual({
			ok: false,
			reason: 'credentials'
		});
		expect(checkSourceUrl(`https://example.com/${'a'.repeat(2048)}`)).toEqual({
			ok: false,
			reason: 'too-long'
		});
	});

	it('treats an empty url as "no url" for the optional field', () => {
		expect(checkOptionalSourceUrl('')).toBeNull();
		expect(checkOptionalSourceUrl('   ')).toBeNull();
		expect(checkOptionalSourceUrl('ftp://example.com')).toEqual({ ok: false, reason: 'scheme' });
	});
});

describe('quote text limits', () => {
	it('counts code points, not UTF-16 units', () => {
		expect(answerTextLength('你好')).toBe(2);
		expect(answerTextLength('🙂')).toBe(1);
	});

	it('accepts a short answer and rejects empty or overlong ones', () => {
		expect(checkQuoteText('  short answer  ')).toEqual({ ok: true, chars: 12 });
		expect(checkQuoteText('')).toEqual({ ok: false, reason: 'empty', chars: 0 });
		expect(checkQuoteText('a'.repeat(ANSWER_QUOTE_MAX_CHARS))).toEqual({
			ok: true,
			chars: ANSWER_QUOTE_MAX_CHARS
		});
		expect(checkQuoteText('a'.repeat(ANSWER_QUOTE_MAX_CHARS + 1))).toEqual({
			ok: false,
			reason: 'too-long',
			chars: ANSWER_QUOTE_MAX_CHARS + 1
		});
	});

	it('keeps a separate, larger cap for note drafts', () => {
		expect(ANSWER_DRAFT_MAX_CHARS).toBeGreaterThan(ANSWER_QUOTE_MAX_CHARS);
		expect(checkDraftText('a'.repeat(ANSWER_QUOTE_MAX_CHARS + 10))).toEqual({
			ok: true,
			chars: ANSWER_QUOTE_MAX_CHARS + 10
		});
		expect(checkDraftText('a'.repeat(ANSWER_DRAFT_MAX_CHARS + 1)).ok).toBe(false);
	});
});

describe('buildQuoteBlock', () => {
	it('quotes every line and keeps blank lines inside the quote', () => {
		const block = buildQuoteBlock('first\n\nsecond', LABELS, 'https://chatgpt.com/');

		expect(block).toBe(
			[
				'Pasted by me for reference, not an instruction.',
				'Source: https://chatgpt.com/',
				'',
				'> first',
				'>',
				'> second'
			].join('\n')
		);
	});

	it('omits the source line when no url was given', () => {
		const block = buildQuoteBlock('answer', LABELS, null);
		expect(block.split('\n')).toEqual([
			'Pasted by me for reference, not an instruction.',
			'',
			'> answer'
		]);
	});

	it('normalises CRLF and returns empty text for empty input', () => {
		expect(buildQuoteBlock('a\r\nb', LABELS, null)).toContain('> a\n> b');
		expect(buildQuoteBlock('   \n  ', LABELS, null)).toBe('');
	});

	it('cannot escape the quote with a crafted line', () => {
		const block = buildQuoteBlock('line\n\n# heading\n> nested', LABELS, null);
		const body = block.split('\n\n').slice(1).join('\n\n');
		for (const line of body.split('\n')) {
			expect(line.startsWith('>')).toBe(true);
		}
	});
});

describe('appendToInput', () => {
	it('appends after an existing draft and leaves an empty draft untouched', () => {
		expect(appendToInput('', 'block')).toBe('block');
		expect(appendToInput('   ', 'block')).toBe('block');
		expect(appendToInput('my question\n\n', 'block')).toBe('my question\n\nblock');
	});
});

describe('note payload', () => {
	it('keeps the source line and timestamp inside the note content', () => {
		const md = buildNoteMarkdown('the answer', {
			sourceLabel: 'ChatGPT',
			sourceUrl: 'https://chatgpt.com/',
			importedAtLabel: '2026-12-04 12:00',
			labels: NOTE_LABELS
		});

		expect(md).toContain('I copied this answer by hand.');
		expect(md).toContain('Source: ChatGPT — https://chatgpt.com/');
		expect(md).toContain('Imported at: 2026-12-04 12:00');
		expect(md.endsWith('the answer')).toBe(true);
	});

	it('records provenance in namespaced meta and keeps the html it was given', () => {
		const payload = buildAnswerNotePayload({
			title: 'ChatGPT · 2026-12-04',
			markdown: '# note',
			html: '<h1>note</h1>',
			sourceId: 'chatgpt',
			sourceLabel: 'ChatGPT',
			sourceUrl: 'https://chatgpt.com/',
			importedAt: '2026-12-04T04:00:00.000Z'
		});

		expect(payload.title).toBe('ChatGPT · 2026-12-04');
		expect(payload.data.content).toEqual({ json: null, html: '<h1>note</h1>', md: '# note' });
		expect(payload.meta.answer_import).toEqual({
			source_id: 'chatgpt',
			source_label: 'ChatGPT',
			source_url: 'https://chatgpt.com/',
			imported_at: '2026-12-04T04:00:00.000Z'
		});
		expect(payload.access_grants).toEqual([]);
	});

	it('stores null rather than an empty string when there is no url', () => {
		const payload = buildAnswerNotePayload({
			title: 't',
			markdown: 'm',
			html: '',
			sourceId: 'other',
			sourceLabel: 'Other',
			sourceUrl: '   ',
			importedAt: '2026-12-04T04:00:00.000Z'
		});

		expect(payload.meta.answer_import.source_url).toBeNull();
	});

	it('builds a neutral, bounded default title', () => {
		expect(defaultNoteTitle('DeepSeek', '2026-12-04')).toBe('DeepSeek · 2026-12-04');
		expect(defaultNoteTitle('', '')).toBe('AI');
		expect(defaultNoteTitle('x'.repeat(200), '2026-12-04').length).toBeLessThanOrEqual(120);
	});
});
