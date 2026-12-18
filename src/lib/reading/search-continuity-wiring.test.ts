import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '../..');
const read = (path: string) => readFileSync(join(src, path), 'utf8');

describe('search click-through respects reading continuity', () => {
	const markdown = read('lib/components/chat/FileNav/MarkdownDocument.svelte');
	const preview = read('lib/components/chat/FileNav/FilePreview.svelte');
	const viewer = read('lib/components/workspace/Knowledge/KnowledgeBase/FileViewer.svelte');
	const browser = read('lib/components/workspace/Knowledge/KnowledgeBase/Browser.svelte');

	it('skips stored anchor restore while search highlight owns the initial scroll', () => {
		expect(markdown).toContain('export let skipStoredRestore = false;');
		const restoreStart = markdown.indexOf('const restorePosition = () => {');
		const skipAt = markdown.indexOf('if (skipStoredRestore) return;', restoreStart);
		const loadAt = markdown.indexOf(
			'loadReadingPosition(window.localStorage, readingKey)',
			restoreStart
		);
		expect(restoreStart).toBeGreaterThan(-1);
		expect(skipAt).toBeGreaterThan(restoreStart);
		expect(loadAt).toBeGreaterThan(skipAt);
		expect(markdown).toContain('if (skipStoredRestore) readingKeeper.cancel();');
	});

	it('passes the search state from FileViewer through FilePreview into MarkdownDocument', () => {
		expect(viewer).toContain('skipStoredRestore={!!searchQuery.trim()}');
		expect(preview).toContain('export let skipStoredRestore = false;');
		expect(preview).toContain('{skipStoredRestore}');
		expect(viewer).toContain(
			'highlightSearchInContainer(container, query, WORKSPACE_SEARCH_HIGHLIGHT)'
		);
		expect(viewer).toContain('prepareReadingLayerChange();');
		expect(browser).toContain('searchQuery={selected.id === deepLinkTargetFileId ? deepLinkQuery');
	});

	it('keeps local reading restore when no search is active', () => {
		expect(markdown).toContain('readingKeeper.setKey(readingKey);');
		expect(markdown).toContain('const stored = loadReadingPosition(window.localStorage, readingKey);');
		expect(markdown).toContain('readingKeeper.restore(anchor, stored);');
	});
});
