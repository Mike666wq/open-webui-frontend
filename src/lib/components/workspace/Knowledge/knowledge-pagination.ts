/**
 * Pagination state for the workspace knowledge list.
 *
 * The search API can return a trailing page that is empty, shorter than the
 * page size, or repeats rows already loaded (for example after a concurrent
 * update shifts the offset). Keep loading only while there is evidence of
 * more rows: rows remain, at least one row is new, and the real total has not
 * been reached.
 */
export type KnowledgePageItem = { id: string };

export function mergeKnowledgePage<T extends KnowledgePageItem>(
	existing: T[] | null,
	pageItems: T[],
	total: number | null | undefined,
	page: number
): { items: T[]; allItemsLoaded: boolean } {
	const safeTotal =
		typeof total === 'number' && Number.isFinite(total) && total >= 0 ? total : null;
	const isFirstPage = page <= 1;

	if (isFirstPage) {
		return {
			items: pageItems,
			allItemsLoaded:
				pageItems.length === 0 || (safeTotal !== null && pageItems.length >= safeTotal)
		};
	}

	const currentItems = existing ?? [];
	const existingIds = new Set(currentItems.map((item) => item.id));
	const newItems = pageItems.filter((item) => !existingIds.has(item.id));
	const items = [...currentItems, ...newItems];
	const reachedTotal = safeTotal !== null && items.length >= safeTotal;

	return {
		items,
		allItemsLoaded: pageItems.length === 0 || newItems.length === 0 || reachedTotal
	};
}
