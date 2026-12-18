import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '../..');
const read = (path: string) => readFileSync(join(src, path), 'utf8');

describe('cross-device reading continuity wiring', () => {
	it('shares one optional, dismissible prompt component for notes and knowledge Markdown', () => {
		const prompt = read('lib/reading/ReadingContinuityPrompt.svelte');
		expect(prompt).toContain('data-reading-continuity-prompt');
		expect(prompt).toContain('role="status"');
		expect(prompt).toContain('aria-live="polite"');
		expect(prompt).toContain('继续上次阅读');
		expect(prompt).toContain('Continue reading');
		expect(prompt).toContain('onDismiss');
		expect(prompt).toContain('position: fixed');
		expect(prompt).toContain('min-height: 2.5rem');

		const note = read('lib/components/notes/NoteEditor.svelte');
		expect(note).toContain('createReadingContinuity');
		expect(note).toContain('noteReadingProgressTarget');
		expect(note).toContain('ReadingContinuityPrompt');
		expect(note).toContain('readingContinuity.dispose()');
		expect(note).toContain('readingContinuity.acceptPrompt()');
		expect(note).toContain('readingContinuity.dismissPrompt()');
		// Existing local restore and fullscreen same-sentence hooks stay in place.
		expect(note).toContain('loadReadingAnchor(localStorage');
		expect(note).toContain('readingKeeper.restore(anchor');
		expect(note).toContain("prepareReadingLayerChange();\n\t\texpandedNote = !expandedNote;");

		const markdown = read('lib/components/chat/FileNav/MarkdownDocument.svelte');
		expect(markdown).toContain('createReadingContinuity');
		expect(markdown).toContain('knowledgeReadingProgressTarget');
		expect(markdown).toContain('ReadingContinuityPrompt');
		expect(markdown).toContain('readingContinuity.dispose()');
		expect(markdown).toContain('loadReadingAnchor(window.localStorage');
		expect(markdown).toContain('readingKeeper.setKey(readingKey)');
	});

	it('never posts document text and only uses numeric progress fields', () => {
		const api = read('lib/apis/reading-progress.ts');
		expect(api).toContain('/reading-progress/${target.kind}/${encodeURIComponent(target.resourceId)}');
		expect(api).toContain('expected_updated_at');
		expect(api).toContain('response.status === 409');
		expect(api).toContain("status: 'unavailable'");
		expect(api).not.toContain('content:');
		expect(api).not.toContain('quote:');
		expect(api).not.toContain('text:');
	});
});
