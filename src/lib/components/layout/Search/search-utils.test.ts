import { describe, expect, it } from 'vitest';
import {
	extractSearchTerms,
	groupSearchResults,
	isExtendedSearchKind,
	isKnowledgeKind,
	orderedSearchKinds,
	previewErrorMessage,
	previewErrorKind,
	prioritizeSearchResults,
	resolveSearchTarget,
	searchErrorKey,
	searchKindLabel,
	searchResultPath,
	searchResultTarget
} from './search-utils';
import type { SearchResult } from '$lib/apis/search';

const baseResult = (overrides: Partial<SearchResult>): SearchResult => ({
	id: 'note:n1',
	kind: 'note',
	title: 'Title',
	context: 'Personal note',
	snippet: 'snippet',
	preview: 'preview',
	url: '/notes/n1?page=main&search=term',
	updated_at: 1,
	shared: false,
	pinned: false,
	...overrides
});

describe('search kinds and context labels', () => {
	it('labels the new knowledge kinds and knows which kinds are knowledge', () => {
		expect(searchKindLabel('knowledge')).toBe('Knowledge bases');
		expect(searchKindLabel('knowledge_file')).toBe('Knowledge files');
		expect(searchKindLabel('recording')).toBe('Recordings');
		expect(searchKindLabel('unknown-kind')).toBe('Results');
		expect(isKnowledgeKind('knowledge')).toBe(true);
		expect(isKnowledgeKind('knowledge_file')).toBe(true);
		expect(isKnowledgeKind('note')).toBe(false);
		expect(isKnowledgeKind('recording')).toBe(false);
		expect(isExtendedSearchKind('recording')).toBe(true);
		expect(isExtendedSearchKind('knowledge')).toBe(true);
		expect(isExtendedSearchKind('knowledge_file')).toBe(true);
		expect(isExtendedSearchKind('note')).toBe(false);
		expect(isExtendedSearchKind('all')).toBe(false);
	});
});

describe('search result navigation targets', () => {
	it('resolves knowledge target ids from payload fields and URLs', () => {
		expect(
			resolveSearchTarget(
				baseResult({
					id: 'knowledge_file:f1',
					kind: 'knowledge_file',
					knowledge_id: 'kb1',
					file_id: 'f1',
					url: '/workspace/knowledge/kb1?file=f1'
				})
			)
		).toEqual({ knowledgeId: 'kb1', fileId: 'f1', recordingId: '', noteId: '' });

		expect(
			resolveSearchTarget(
				baseResult({
					id: 'knowledge_file:f2',
					kind: 'knowledge_file',
					url: '/workspace/knowledge/kb2?file=f2'
				})
			)
		).toEqual({ knowledgeId: 'kb2', fileId: 'f2', recordingId: '', noteId: '' });

		expect(
			resolveSearchTarget(
				baseResult({
					id: 'recording:r1',
					kind: 'recording',
					recording_id: 'r1',
					url: '/notes/recordings?id=r1'
				})
			)
		).toEqual({ knowledgeId: '', fileId: '', recordingId: 'r1', noteId: '' });

		expect(
			resolveSearchTarget(
				baseResult({
					id: 'recording:r2',
					kind: 'recording',
					url: '/notes/recordings?id=r2'
				})
			)
		).toMatchObject({ recordingId: 'r2', noteId: '' });

		expect(resolveSearchTarget(baseResult({}))).toEqual({
			knowledgeId: '',
			fileId: '',
			recordingId: '',
			noteId: 'n1'
		});
	});

	it('adds the active query for knowledge files and notes without breaking page params', () => {
		expect(
			searchResultTarget(
				baseResult({
					id: 'knowledge_file:f1',
					kind: 'knowledge_file',
					knowledge_id: 'kb1',
					file_id: 'f1',
					url: '/workspace/knowledge/kb1?file=f1'
				}),
				'alpha beta'
			)
		).toBe('/workspace/knowledge/kb1?file=f1&search=alpha+beta');

		expect(
			searchResultTarget(
				baseResult({
					id: 'recording:r1',
					kind: 'recording',
					recording_id: 'r1',
					url: '/notes/recordings?id=r1'
				}),
				'alpha beta'
			)
		).toBe('/notes/recordings?id=r1');
		expect(
			searchResultTarget(
				baseResult({
					id: 'recording:r2',
					kind: 'recording',
					recording_id: 'r2',
					url: ''
				}),
				'alpha'
			)
		).toBe('/notes/recordings?id=r2');
		expect(
			searchResultTarget(
				baseResult({
					id: 'recording:r3',
					kind: 'recording',
					recording_id: 'r/3',
					url: '/notes/recordings'
				}),
				'alpha'
			)
		).toBe('/notes/recordings?id=r%2F3');

		expect(searchResultTarget(baseResult({}), 'alpha')).toBe('/notes/n1?page=main&search=term');
		expect(searchResultTarget(baseResult({ url: '/notes/n1?page=main' }), 'alpha beta')).toBe(
			'/notes/n1?page=main&search=alpha+beta'
		);
		expect(
			searchResultTarget(
				baseResult({
					id: 'knowledge:kb1',
					kind: 'knowledge',
					knowledge_id: 'kb1',
					url: '/workspace/knowledge/kb1'
				}),
				'alpha'
			)
		).toBe('/workspace/knowledge/kb1');
	});

	it('constructs deep links when an older response omits the url', () => {
		expect(
			searchResultTarget(
				baseResult({
					id: 'knowledge_file:f1',
					kind: 'knowledge_file',
					knowledge_id: 'kb1',
					file_id: 'f1',
					url: ''
				}),
				'term'
			)
		).toBe('/workspace/knowledge/kb1?file=f1&search=term');
	});
});

describe('search and preview error classification', () => {
	it('distinguishes revoked or removed resources from transient errors', () => {
		expect(previewErrorKind(Object.assign(new Error('Forbidden'), { status: 403 }))).toBe(
			'revoked'
		);
		expect(previewErrorKind({ status: 404 })).toBe('revoked');
		expect(previewErrorKind('Knowledge base not found')).toBe('revoked');
		expect(previewErrorKind('The document is no longer available')).toBe('revoked');
		expect(previewErrorKind(new Error('Network error'))).toBe('unavailable');
		expect(previewErrorKind({ status: 503 })).toBe('unavailable');
	});

	it('maps preview failures to localized messages', () => {
		const translate = (key: string) => `[${key}]`;
		expect(previewErrorMessage({ status: 404 }, 'knowledge', translate)).toBe(
			'[This knowledge base is no longer available or you no longer have access to it.]'
		);
		expect(previewErrorMessage({ status: 404 }, 'document', translate)).toBe(
			'[This document is no longer available or you no longer have access to it.]'
		);
		expect(previewErrorMessage({ status: 404 }, 'note', translate)).toBe(
			'[This note is no longer available or you no longer have access to it.]'
		);
		expect(previewErrorMessage(new Error('offline'), 'document', translate)).toBe(
			'[Failed to load document preview]'
		);
		expect(previewErrorMessage(new Error('offline'), 'note', translate)).toBe(
			'[Failed to load note preview]'
		);
	});

	it('maps HTTP status codes to actionable search errors', () => {
		expect(searchErrorKey({ status: 401 })).toBe('Your session expired. Sign in again to search.');
		expect(searchErrorKey({ status: 403 })).toContain('revoked');
		expect(searchErrorKey({ status: 429 })).toContain('Too many searches');
		expect(searchErrorKey({ status: 422 })).toContain('Clear filters');
		expect(searchErrorKey({ status: 503 })).toContain('temporarily unavailable');
		expect(searchErrorKey(new TypeError('fetch failed'))).toContain('connection');
		expect(searchErrorKey(new Error('other'))).toBe('Search is unavailable. Please try again.');
	});
});

describe('search query terms', () => {
	it('deduplicates terms in order and respects the limit', () => {
		expect(extractSearchTerms('Alpha beta ALPHA  gamma', 2)).toEqual(['alpha', 'beta']);
		expect(extractSearchTerms('   ')).toEqual([]);
	});
});

describe('material and note first search ordering', () => {
	it('orders categories with knowledge, files, notes and recordings before chat', () => {
		expect(orderedSearchKinds(['chat', 'message', 'knowledge_file', 'note', 'recording', 'knowledge'])).toEqual([
			'knowledge',
			'knowledge_file',
			'note',
			'recording',
			'chat',
			'message'
		]);
		// Legacy servers that only advertise chat-related kinds keep working.
		expect(orderedSearchKinds(['chat', 'message', 'note', 'unknown'])).toEqual([
			'note',
			'chat',
			'message'
		]);
		expect(orderedSearchKinds([])).toEqual([]);
	});

	it('sorts results stably by priority and groups them with flat indexes', () => {
		const items = [
			baseResult({ id: 'chat:c1', kind: 'chat', title: 'Chat one' }),
			baseResult({ id: 'note:n2', kind: 'note', title: 'Note two' }),
			baseResult({ id: 'knowledge:k1', kind: 'knowledge', title: 'Course' }),
			baseResult({ id: 'note:n1', kind: 'note', title: 'Note one' }),
			baseResult({ id: 'recording:r1', kind: 'recording', title: 'Lecture' }),
			baseResult({ id: 'knowledge_file:f1', kind: 'knowledge_file', title: 'Chapter 1' }),
			baseResult({ id: 'chat:c2', kind: 'chat', title: 'Chat two' })
		];
		expect(prioritizeSearchResults(items).map((item) => item.id)).toEqual([
			'knowledge:k1',
			'knowledge_file:f1',
			'note:n2',
			'note:n1',
			'recording:r1',
			'chat:c1',
			'chat:c2'
		]);

		const groups = groupSearchResults(items);
		expect(groups.map((group) => group.kind)).toEqual([
			'knowledge',
			'knowledge_file',
			'note',
			'recording',
			'chat'
		]);
		expect(groups.flatMap((group) => group.items.map((entry) => entry.result.id))).toEqual([
			'knowledge:k1',
			'knowledge_file:f1',
			'note:n2',
			'note:n1',
			'recording:r1',
			'chat:c1',
			'chat:c2'
		]);
		expect(groups.flatMap((group) => group.items.map((entry) => entry.index))).toEqual([
			0, 1, 2, 3, 4, 5, 6
		]);
	});

	it('derives a readable source path from the result context and title', () => {
		const localize = (value: string) =>
			value === 'Personal knowledge' ? '个人知识库' : value;
		expect(
			searchResultPath(
				baseResult({
					kind: 'knowledge_file',
					title: '第三章 传输层.pdf',
					context: '计算机网络'
				})
			)
		).toEqual(['计算机网络', '第三章 传输层.pdf']);
		expect(
			searchResultPath(
				baseResult({ kind: 'knowledge', title: '计算机网络', context: 'Personal knowledge' }),
				localize
			)
		).toEqual(['个人知识库', '计算机网络']);
		expect(
			searchResultPath({
				kind: 'recording',
				title: '第 08 讲',
				context: ''
			})
		).toEqual(['Recordings', '第 08 讲']);
		expect(
			searchResultPath({
				kind: 'note',
				title: '课堂笔记',
				context: '课堂笔记'
			})
		).toEqual(['课堂笔记']);
	});
});
