import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('unified document workspace wiring', () => {
	it('links knowledge, notes and recordings without replacing existing sidebar entries', () => {
		const nav = read('./DocumentWorkspaceNav.svelte');
		expect(nav).toContain('href="/workspace/knowledge"');
		expect(nav).toContain('href="/notes"');
		expect(nav).toContain('href="/notes/recordings"');
		expect(nav).toContain('enable_recording_documents');
		expect(nav).toContain('createBilingual');

		const sidebar = read('../../layout/Sidebar.svelte');
		expect(sidebar).toContain("DEFAULT_PINNED_ITEMS = ['notes', 'recordings', 'workspace']");
	});

	it('mounts health and portable export entry points on knowledge surfaces', () => {
		const home = read('../Knowledge.svelte');
		expect(home).toContain('DocumentWorkspaceNav');
		expect(home).toContain('fetchPortableKnowledgeArchive');
		expect(home).toContain('triggerBlobDownload');
		expect(home).toContain('healthHandler');
		expect(home).not.toContain('exportKnowledgeById');

		const detail = read('./KnowledgeBase.svelte');
		expect(detail).toContain('DocumentWorkspaceNav');
		expect(detail).toContain('fetchPortableKnowledgeArchive');
		expect(detail).toContain('browser?.openHealth()');
		expect(detail).toContain('portableExportHandler');
	});

	it('wires the health panel into the browser and passes knowledgeId to FileViewer', () => {
		const browser = read('./KnowledgeBase/Browser.svelte');
		expect(browser).toContain('DocumentsHealthPanel');
		expect(browser).toContain('knowledgeId={knowledge.id}');
		expect(browser).toContain('openHealth');
	});

	it('health panel calls the real read-only APIs and highlights the source reference', () => {
		const panel = read('./KnowledgeBase/DocumentsHealthPanel.svelte');
		expect(panel).toContain('getKnowledgeDocumentsHealth');
		expect(panel).toContain('getKnowledgeDocument');
		expect(panel).toContain('splitHighlightedContent');
		expect(panel).toContain('<mark bind:this={markEl}');
		expect(panel).toContain('scrollIntoView');
	});
});
