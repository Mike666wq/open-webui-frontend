import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '../..');
const read = (path: string) => readFileSync(join(src, path), 'utf8');

describe('note search direct-open reading position', () => {
	const editor = read('lib/components/notes/NoteEditor.svelte');
	const searchStart = editor.indexOf(
		"$: if (editor && note?.id === id && $pageUrl.searchParams.get('search'))"
	);
	const activateStart = editor.indexOf('function activatePage(requested: string)');
	const activateEnd = editor.indexOf('async function flushActivePage()', activateStart);

	it('gives a matching search result ownership of the initial scroll', () => {
		const searchBlock = editor.slice(searchStart, activateStart);
		const matchGuard = searchBlock.indexOf('const match = matches[0];');
		const emptyGuard = searchBlock.indexOf('if (!match) return;');
		const ownedAt = searchBlock.indexOf('searchOwnedKey = key;');
		const cancelAt = searchBlock.indexOf('readingKeeper.cancel();');
		const scrollAt = searchBlock.indexOf('editor.commands.scrollIntoView();');
		const explicitScrollAt = searchBlock.indexOf('coordsAtPos(match.from)');

		expect(searchStart).toBeGreaterThan(-1);
		expect(matchGuard).toBeGreaterThan(-1);
		expect(emptyGuard).toBeGreaterThan(matchGuard);
		expect(ownedAt).toBeGreaterThan(emptyGuard);
		expect(cancelAt).toBeGreaterThan(ownedAt);
		expect(scrollAt).toBeGreaterThan(cancelAt);
		expect(explicitScrollAt).toBeGreaterThan(scrollAt);
	});

	it('skips stored restore only when search owns the active page position', () => {
		const activate = editor.slice(activateStart, activateEnd);
		const ownedGuard = activate.indexOf('if (searchKey && searchOwnedKey === searchKey)');
		const cancelAt = activate.indexOf('readingKeeper.cancel();', ownedGuard);
		const restoreAt = activate.indexOf(
			'readingKeeper.restore(anchor, stored ?? pageScroll[target.id] ?? 0);',
			ownedGuard
		);

		expect(activateStart).toBeGreaterThan(-1);
		expect(ownedGuard).toBeGreaterThan(-1);
		expect(cancelAt).toBeGreaterThan(ownedGuard);
		expect(restoreAt).toBeGreaterThan(cancelAt);
		expect(activate.slice(cancelAt, restoreAt)).toContain('} else {');
	});
});
