import { describe, expect, it } from 'vitest';
import { mergeKnowledgePage } from './knowledge-pagination';

type Item = { id: string };

const items = (...ids: string[]): Item[] => ids.map((id) => ({ id }));

describe('mergeKnowledgePage', () => {
	it('starts on page one and can continue when total has more rows', () => {
		const first = mergeKnowledgePage(null, items('a', 'b'), 5, 1);
		expect(first.items.map((item) => item.id)).toEqual(['a', 'b']);
		expect(first.allItemsLoaded).toBe(false);

		const second = mergeKnowledgePage(first.items, items('c', 'd'), 5, 2);
		expect(second.items.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd']);
		expect(second.allItemsLoaded).toBe(false);
	});

	it('stops on the last page when the real total is reached', () => {
		const result = mergeKnowledgePage(items('a', 'b', 'c'), items('d', 'e'), 5, 2);
		expect(result.items.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
		expect(result.allItemsLoaded).toBe(true);
	});

	it('stops when a repeated page adds no new rows, even if total is larger', () => {
		const result = mergeKnowledgePage(items('a', 'b', 'c'), items('a', 'b', 'c'), 20, 2);
		expect(result.items.map((item) => item.id)).toEqual(['a', 'b', 'c']);
		expect(result.allItemsLoaded).toBe(true);
	});

	it('stops on an empty trailing page and on a first page that already covers total', () => {
		expect(mergeKnowledgePage(items('a'), [], 2, 2).allItemsLoaded).toBe(true);
		expect(mergeKnowledgePage(null, items('a', 'b'), 2, 1).allItemsLoaded).toBe(true);
		expect(mergeKnowledgePage(null, [], 0, 1).allItemsLoaded).toBe(true);
	});

	it('keeps loading without a usable total while new rows keep arriving', () => {
		const second = mergeKnowledgePage(items('a'), items('b'), null, 2);
		expect(second.items.map((item) => item.id)).toEqual(['a', 'b']);
		expect(second.allItemsLoaded).toBe(false);

		const duplicate = mergeKnowledgePage(second.items, items('b'), null, 3);
		expect(duplicate.items.map((item) => item.id)).toEqual(['a', 'b']);
		expect(duplicate.allItemsLoaded).toBe(true);
	});

	it('resets to page one for a new search and can paginate the new results again', () => {
		const previous = mergeKnowledgePage(items('old-1', 'old-2'), items('old-3'), 3, 2);
		expect(previous.allItemsLoaded).toBe(true);

		const first = mergeKnowledgePage(previous.items, items('new-1', 'new-2'), 4, 1);
		expect(first.items.map((item) => item.id)).toEqual(['new-1', 'new-2']);
		expect(first.allItemsLoaded).toBe(false);

		const second = mergeKnowledgePage(first.items, items('new-3', 'new-4'), 4, 2);
		expect(second.items.map((item) => item.id)).toEqual([
			'new-1',
			'new-2',
			'new-3',
			'new-4'
		]);
		expect(second.allItemsLoaded).toBe(true);
	});
});
