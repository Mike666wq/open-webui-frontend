/**
 * Per-user, per-document reading position storage. Values are scroll offsets
 * into a specific reader; callers clamp them against the current content.
 */
export type ReadingStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type StoredReadingAnchor = {
	quote: string;
	prefix: string;
	offset: number;
	progress: number;
	scrollTop: number;
	/** Character offset inside the content root, disambiguating repeated text. */
	charOffset?: number;
};

export const readingPositionKey = (readingKey: string) => `owui:reading-position:${readingKey}`;

export function loadReadingPosition(
	storage: ReadingStorage | null | undefined,
	readingKey: string
): number | null {
	if (!storage || !readingKey) return null;
	try {
		const raw = storage.getItem(readingPositionKey(readingKey));
		if (!raw) return null;
		const value = JSON.parse(raw) as { scrollTop?: unknown };
		const scrollTop = Number(value?.scrollTop);
		return Number.isFinite(scrollTop) && scrollTop > 0 ? scrollTop : 0;
	} catch {
		return null;
	}
}

const normalizeAnchor = (value: unknown): StoredReadingAnchor | null => {
	if (!value || typeof value !== 'object') return null;
	const anchor = value as Record<string, unknown>;
	if (typeof anchor.quote !== 'string' || !anchor.quote.trim()) return null;
	const offset = Number(anchor.offset);
	const progress = Number(anchor.progress);
	const scrollTop = Number(anchor.scrollTop);
	const charOffset = Number(anchor.charOffset);
	if (!Number.isFinite(offset) || !Number.isFinite(progress)) return null;
	return {
		quote: anchor.quote.slice(0, 96),
		prefix: typeof anchor.prefix === 'string' ? anchor.prefix.slice(-32) : '',
		offset: Math.round(offset * 100) / 100,
		progress: Math.max(0, Math.min(1, progress)),
		scrollTop: Number.isFinite(scrollTop) ? Math.max(0, Math.round(scrollTop)) : 0,
		...(Number.isFinite(charOffset) && charOffset >= 0
			? { charOffset: Math.round(charOffset) }
			: {})
	};
};

export function loadReadingAnchor(
	storage: ReadingStorage | null | undefined,
	readingKey: string
): StoredReadingAnchor | null {
	if (!storage || !readingKey) return null;
	try {
		const raw = storage.getItem(readingPositionKey(readingKey));
		if (!raw) return null;
		return normalizeAnchor((JSON.parse(raw) as { anchor?: unknown })?.anchor);
	} catch {
		return null;
	}
}

export function saveReadingPosition(
	storage: ReadingStorage | null | undefined,
	readingKey: string,
	scrollTop: number,
	anchor?: StoredReadingAnchor | null
): void {
	if (!storage || !readingKey || !Number.isFinite(scrollTop)) return;
	try {
		const normalized = normalizeAnchor(anchor);
		storage.setItem(
			readingPositionKey(readingKey),
			JSON.stringify({
				scrollTop: Math.max(0, Math.round(scrollTop)),
				...(normalized ? { anchor: normalized } : {})
			})
		);
	} catch {
		// Private mode or full storage: reading must continue without persistence.
	}
}

/** Nearest active heading index for a scrolled reading container. */
export function activeHeadingIndex(
	headings: Array<{ top: number; bottom: number }>,
	containerTop: number,
	offset = 112
): number {
	if (!headings.length) return -1;
	let active = 0;
	for (let index = 0; index < headings.length; index++) {
		if (headings[index].top - containerTop <= offset) active = index;
		else break;
	}
	return active;
}
