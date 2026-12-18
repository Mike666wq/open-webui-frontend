import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	getReadingProgress,
	normalizeReadingProgress,
	normalizeReadingUpdatedAt,
	putReadingProgress,
	readingProgressUrl
} from './reading-progress';

const jsonResponse = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});

describe('reading progress API protocol', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('builds note and file paths with the required query rules', () => {
		expect(
			readingProgressUrl({ kind: 'note', resourceId: 'note/1', pageId: 'page 2' })
		).toBe('/api/v1/reading-progress/note/note%2F1?page_id=page%202');
		expect(readingProgressUrl({ kind: 'file', resourceId: 'file 1' })).toBe(
			'/api/v1/reading-progress/file/file%201'
		);
		expect(readingProgressUrl({ kind: 'file', resourceId: 'file1', pageId: 'ignored' })).toBe(
			'/api/v1/reading-progress/file/file1'
		);
		expect(() =>
			readingProgressUrl({ kind: 'note', resourceId: 'note1', pageId: '' })
		).toThrow('page_id');
	});

	it('GETs progress with auth and normalizes missing/null values', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(jsonResponse({ progress: 0.42, updated_at: 1700000000123 }))
			.mockResolvedValueOnce(jsonResponse({ progress: null, updated_at: 0 }));
		vi.stubGlobal('fetch', fetchMock);

		const first = await getReadingProgress('tok', {
			kind: 'file',
			resourceId: 'doc1'
		});
		expect(first).toEqual({ status: 'ok', progress: 0.42, updated_at: 1700000000123 });
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/v1/reading-progress/file/doc1');
		expect(init.method).toBe('GET');
		expect(init.headers.authorization).toBe('Bearer tok');

		const second = await getReadingProgress('tok', {
			kind: 'note',
			resourceId: 'note1',
			pageId: 'page1'
		});
		expect(second).toEqual({ status: 'ok', progress: null, updated_at: 0 });
		expect(fetchMock.mock.calls[1][0]).toBe(
			'/api/v1/reading-progress/note/note1?page_id=page1'
		);
	});

	it('PUTs only numeric progress fields and expected_updated_at', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValue(jsonResponse({ progress: 0.5, updated_at: 1700000000999 }));
		vi.stubGlobal('fetch', fetchMock);

		const result = await putReadingProgress(
			'tok',
			{ kind: 'note', resourceId: 'note1', pageId: 'page1' },
			{ progress: 0.5, expected_updated_at: 1700000000123 }
		);
		expect(result).toEqual({ status: 'ok', progress: 0.5, updated_at: 1700000000999 });
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/v1/reading-progress/note/note1?page_id=page1');
		expect(init.method).toBe('PUT');
		expect(init.headers.authorization).toBe('Bearer tok');
		expect(init.headers['Content-Type']).toBe('application/json');
		expect(JSON.parse(init.body)).toEqual({
			progress: 0.5,
			expected_updated_at: 1700000000123
		});
		expect(Object.keys(JSON.parse(init.body)).sort()).toEqual([
			'expected_updated_at',
			'progress'
		]);
	});

	it('treats 409 as conflict for re-read and user choice', async () => {
		const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ detail: 'conflict' }, 409));
		vi.stubGlobal('fetch', fetchMock);
		await expect(
			putReadingProgress(
				'tok',
				{ kind: 'file', resourceId: 'f1' },
				{ progress: 0.3, expected_updated_at: 10 }
			)
		).resolves.toEqual({ status: 'conflict' });
	});

	it('quietly degrades on unavailable services and permissions without throwing', async () => {
		for (const status of [401, 403, 404, 405, 501, 502, 503]) {
			const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ detail: 'nope' }, status));
			vi.stubGlobal('fetch', fetchMock);
			await expect(
				getReadingProgress('tok', { kind: 'file', resourceId: 'f1' })
			).resolves.toEqual({ status: 'unavailable' });
			await expect(
				putReadingProgress(
					'tok',
					{ kind: 'file', resourceId: 'f1' },
					{ progress: 0.2, expected_updated_at: 1 }
				)
			).resolves.toEqual({ status: 'unavailable' });
		}

		const networkError = vi.fn().mockRejectedValue(new Error('offline'));
		vi.stubGlobal('fetch', networkError);
		await expect(
			getReadingProgress('tok', { kind: 'file', resourceId: 'f1' })
		).resolves.toEqual({ status: 'unavailable' });
	});

	it('does not call the network without a token or valid target', async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
		await expect(
			getReadingProgress('', { kind: 'file', resourceId: 'f1' })
		).resolves.toEqual({ status: 'unavailable' });
		await expect(
			getReadingProgress('tok', { kind: 'note', resourceId: 'n1' })
		).resolves.toEqual({ status: 'unavailable' });
		await expect(
			putReadingProgress(
				'tok',
				{ kind: 'note', resourceId: 'n1', pageId: '' },
				{ progress: 0.2, expected_updated_at: 0 }
			)
		).resolves.toEqual({ status: 'unavailable' });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('clamps out-of-range progress and rejects invalid timestamps', () => {
		expect(normalizeReadingProgress(-1)).toBe(0);
		expect(normalizeReadingProgress(2)).toBe(1);
		expect(normalizeReadingProgress('0.25')).toBe(0.25);
		expect(normalizeReadingProgress('nope')).toBeNull();
		expect(normalizeReadingUpdatedAt(-5)).toBe(0);
		expect(normalizeReadingUpdatedAt('123')).toBe(123);
	});
});
