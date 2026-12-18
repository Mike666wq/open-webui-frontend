import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '../../../..', 'src/lib');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const modal = read('components/layout/SearchModal.svelte');
const knowledgePreview = read('components/layout/Search/KnowledgePreview.svelte');
const recordingPreview = read('components/layout/Search/RecordingPreview.svelte');
const notePreview = read('components/layout/Search/NotePreview.svelte');
const recordingsPage = read('components/notes/Recordings.svelte');
const browser = read('components/workspace/Knowledge/KnowledgeBase/Browser.svelte');
const fileViewer = read('components/workspace/Knowledge/KnowledgeBase/FileViewer.svelte');
const zhCN = JSON.parse(read('i18n/locales/zh-CN/translation.json'));

describe('global search knowledge integration structure', () => {
	it('wires knowledge result kinds, labels, previews and error fallbacks in SearchModal', () => {
		expect(modal).toContain("import KnowledgePreview from './Search/KnowledgePreview.svelte';");
		expect(modal).toContain('knowledge: BookOpen');
		expect(modal).toContain('knowledge_file: DocumentPage');
		expect(modal).toContain('recording: Mic');
		expect(modal).toContain('searchKindLabel(type)');
		expect(modal).toContain('data-testid={`search-kind-${type}`}');
		expect(modal).toContain('data-kind={result.kind}');
		expect(modal).toContain('<KnowledgePreview result={selected} {query} />');
		expect(modal).toContain('<RecordingPreview result={selected} {query} />');
		expect(modal).toContain('searchResultTarget(result, query)');
		expect(modal).toContain('searchErrorKey(cause)');
		expect(modal).toContain('SearchRequestError');
		expect(modal).toContain("kind = 'all'");
		expect(modal).toContain('isExtendedSearchKind(requestedKind)');
		expect(modal).toContain('isExtendedSearchKind(item)');
		expect(modal).toContain('Personal knowledge');
		expect(modal).toContain('Shared knowledge');
		expect(modal).toContain('Personal recording');
	});

	it('renders recording transcript previews from search data without extra fetches', () => {
		expect(recordingPreview).toContain('result.preview || result.snippet');
		expect(recordingPreview).toContain('<HighlightedText {text} {query} />');
		expect(recordingPreview).not.toContain('fetch(');
		expect(recordingPreview).not.toContain('recordingRequest');
	});

	it('opens recording deep links through the existing Recordings page and detail route', () => {
		expect(recordingsPage).toContain("new URLSearchParams(location.search).get('id')");
		expect(recordingsPage).toContain(
			'recordingRequest<RecordingJob>(localStorage.token, `/${job.id}`)'
		);
		expect(recordingsPage).toContain('afterNavigate(');
		expect(recordingsPage).toContain('activeDeepLinkId');
	});

	it('fetches knowledge previews with daily/revocation error messages and highlight support', () => {
		expect(knowledgePreview).toContain('getKnowledgeDocument');
		expect(knowledgePreview).toContain('getKnowledgeById');
		expect(knowledgePreview).toContain('previewErrorMessage');
		expect(knowledgePreview).toContain('highlightSearchInContainer');
		expect(notePreview).toContain('previewErrorMessage');
		expect(notePreview).toContain('extractSearchTerms');
	});

	it('handles knowledge file deep links and in-document highlighting', () => {
		expect(browser).toContain("searchParams.get('file')");
		expect(browser).toContain("searchParams.get('search')");
		expect(browser).toContain('getKnowledgeDocument');
		expect(browser).toContain('searchQuery={selected.id === deepLinkTargetFileId ? deepLinkQuery');
		expect(browser).toContain('clearQueryParams');
		expect(fileViewer).toContain('export let searchQuery');
		expect(fileViewer).toContain('highlightSearchInContainer');
		expect(fileViewer).toContain('previewErrorKind(error)');
		expect(fileViewer).toContain('workspace-search-match');
	});

	it('defines zh-CN copy for new knowledge search labels and errors', () => {
		for (const key of [
			'Knowledge bases',
			'Knowledge files',
			'Recordings',
			'Personal recording',
			'No transcript preview available',
			'Personal knowledge',
			'Shared knowledge',
			'Search access was revoked or is not permitted. Check your permissions and try again.',
			'Too many searches. Wait a moment and try again.',
			'This knowledge base is no longer available or you no longer have access to it.',
			'This document is no longer available or you no longer have access to it.',
			'This note is no longer available or you no longer have access to it.',
			'Failed to load document preview'
		]) {
			expect(zhCN[key], `zh-CN missing: ${key}`).toBeTruthy();
		}
	});
});
