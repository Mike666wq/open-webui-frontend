import { describe, expect, it } from 'vitest';
import {
	anchorScrollTarget,
	fallbackScrollTarget,
	findQuoteIndex,
	pickVisibleLine
} from './anchor';
import {
	loadReadingAnchor,
	loadReadingPosition,
	saveReadingPosition
} from './position';

const memoryStorage = () => {
	const values = new Map<string, string>();
	return {
		values,
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => values.set(key, value),
		removeItem: (key: string) => values.delete(key)
	};
};

describe('visible reading anchor selection', () => {
	it('skips a partially clipped top line when a full line is visible', () => {
		const partial = { top: -18, bottom: 12, left: 0, right: 200, width: 200, height: 30 };
		const full = { top: 30, bottom: 60, left: 0, right: 220, width: 220, height: 30 };
		const below = { top: 120, bottom: 150, left: 0, right: 120, width: 120, height: 30 };
		expect(pickVisibleLine([partial, full, below], 0, 100)).toBe(full);
		expect(pickVisibleLine([partial, below], 0, 100)).toBe(partial);
		expect(pickVisibleLine([below], 0, 100)).toBeNull();
	});

	it('matches repeated quotes using the preceding prefix', () => {
		const text = '第一段重复句子，第二段重复句子，结束。';
		expect(findQuoteIndex(text, '重复句子', '第二段')).toBe(11);
		expect(findQuoteIndex(text, '重复句子', '不存在')).toBe(-1);
		expect(findQuoteIndex(text, '重复句子')).toBe(3);
		expect(findQuoteIndex(text, '')).toBe(-1);
	});

	it('computes a clamped scroll delta that aligns the anchor offset', () => {
		expect(
			anchorScrollTarget({
				currentOffset: 180,
				desiredOffset: 12,
				currentScrollTop: 0,
				maxScrollTop: 2000
			})
		).toBe(168);
		expect(
			anchorScrollTarget({
				currentOffset: 20,
				desiredOffset: 120,
				currentScrollTop: 500,
				maxScrollTop: 2000
			})
		).toBe(400);
		expect(
			anchorScrollTarget({
				currentOffset: 20,
				desiredOffset: 120,
				currentScrollTop: 10,
				maxScrollTop: 2000
			})
		).toBe(0);
		expect(
			anchorScrollTarget({
				currentOffset: 900,
				desiredOffset: 20,
				currentScrollTop: 1800,
				maxScrollTop: 2000
			})
		).toBe(2000);
	});

	it('falls back by progress or scroll offset when the quote disappears', () => {
		const anchor = { quote: '句子', prefix: '', offset: 12, progress: 0.5, scrollTop: 900 };
		expect(fallbackScrollTarget(anchor, 1000)).toBe(500);
		expect(fallbackScrollTarget(anchor, 5000)).toBe(2500);
		expect(
			fallbackScrollTarget({ ...anchor, progress: 0, scrollTop: 120 }, 1000)
		).toBe(120);
		expect(
			fallbackScrollTarget({ ...anchor, progress: 0, scrollTop: 120 }, 80)
		).toBe(80);
	});
});

describe('persisted reading anchors', () => {
	it('stores scrollTop and anchor together, keeping legacy data readable', () => {
		const storage = memoryStorage();
		saveReadingPosition(storage, 'note:user:note:page', 768.4, {
			quote: '正在阅读的句子',
			prefix: '之前的内容',
			offset: 12.345,
			progress: 0.42,
			scrollTop: 768
		});
		expect(loadReadingPosition(storage, 'note:user:note:page')).toBe(768);
		const anchor = loadReadingAnchor(storage, 'note:user:note:page');
		expect(anchor).toEqual({
			quote: '正在阅读的句子',
			prefix: '之前的内容',
			offset: 12.35,
			progress: 0.42,
			scrollTop: 768
		});

		// Older entries only contain scrollTop and must continue to restore.
		storage.setItem('owui:reading-position:legacy', JSON.stringify({ scrollTop: 321 }));
		expect(loadReadingPosition(storage, 'legacy')).toBe(321);
		expect(loadReadingAnchor(storage, 'legacy')).toBeNull();

		storage.setItem(
			'owui:reading-position:bad',
			JSON.stringify({ scrollTop: 10, anchor: { quote: '', offset: 'x' } })
		);
		expect(loadReadingAnchor(storage, 'bad')).toBeNull();
		expect(loadReadingAnchor(null, 'note:user:note:page')).toBeNull();
	});
});
