import { describe, expect, it, vi } from 'vitest';
import {
	activeHeadingIndex,
	loadReadingPosition,
	readingPositionKey,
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

describe('reading position storage', () => {
	it('remembers an independent position per user and document', () => {
		const storage = memoryStorage();
		saveReadingPosition(storage, 'kb:user-a:file-1', 480.4);
		saveReadingPosition(storage, 'kb:user-b:file-1', 120);
		saveReadingPosition(storage, 'note:user-a:note-1:p1', 900);

		expect(loadReadingPosition(storage, 'kb:user-a:file-1')).toBe(480);
		expect(loadReadingPosition(storage, 'kb:user-b:file-1')).toBe(120);
		expect(loadReadingPosition(storage, 'note:user-a:note-1:p1')).toBe(900);
		expect(loadReadingPosition(storage, 'kb:user-a:missing')).toBeNull();
		expect(storage.values.has(readingPositionKey('kb:user-a:file-1'))).toBe(true);
	});

	it('ignores malformed values and storage failures', () => {
		const storage = memoryStorage();
		storage.setItem(readingPositionKey('doc'), 'not json');
		expect(loadReadingPosition(storage, 'doc')).toBeNull();
		expect(loadReadingPosition(null, 'doc')).toBeNull();
		expect(() => saveReadingPosition(null, 'doc', 10)).not.toThrow();

		const throwing = {
			getItem: vi.fn(() => {
				throw new Error('blocked');
			}),
			setItem: vi.fn(() => {
				throw new Error('quota');
			}),
			removeItem: vi.fn()
		};
		expect(loadReadingPosition(throwing, 'doc')).toBeNull();
		expect(() => saveReadingPosition(throwing, 'doc', 20)).not.toThrow();
	});
});

describe('active heading tracking', () => {
	const headings = [
		{ top: 0, bottom: 40 },
		{ top: 300, bottom: 340 },
		{ top: 700, bottom: 740 }
	];
	it('follows the last heading above the reading line', () => {
		expect(activeHeadingIndex(headings, 0, 112)).toBe(0);
		expect(activeHeadingIndex(headings, 200, 112)).toBe(1);
		expect(activeHeadingIndex(headings, 600, 112)).toBe(2);
		expect(activeHeadingIndex([], 0)).toBe(-1);
	});
});
