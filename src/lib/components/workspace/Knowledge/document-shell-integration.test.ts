import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('document pages integration with the qiyue outer shell', () => {
	it('tracks the new shell and only renders a local fallback when it is missing or hidden', () => {
		const nav = read('./DocumentWorkspaceNav.svelte');

		expect(nav).toContain('[data-qy-shell]');
		expect(nav).toContain('MutationObserver');
		expect(nav).toContain('getClientRects()');
		expect(nav).toContain('fullscreenchange');
		expect(nav).toContain('qyShellState');
		expect(nav).toContain('showLegacyNav = shellReady && !shellPresent');
		expect(nav).toContain('showFallbackAppearance = shellReady && shellPresent && !shellVisible');
		expect(nav).toContain('qy-workspace-nav__fallback');
		// Legacy fallback keeps the existing permission gates and links.
		expect(nav).toContain('href="/workspace/knowledge"');
		expect(nav).toContain('href="/notes"');
		expect(nav).toContain('href="/notes/recordings"');
		expect(nav).toContain('canKnowledge');
		expect(nav).toContain('canNotes');
		expect(nav).toContain('canRecordings');
		expect(nav).toContain('data-testid="document-workspace-search-trigger"');
		expect(nav).toContain('showSearch.set(true)');
	});

	it('scopes shell observation to shell and layout nodes and disconnects it', () => {
		const nav = read('./DocumentWorkspaceNav.svelte');

		expect(nav).not.toMatch(/subtree\s*:\s*true/);
		expect(nav).toContain('layoutContainerSelector');
		expect(nav).toContain('attributeFilter: watchedAttributes');
		expect(nav).toContain('observer.disconnect()');
		expect(nav).toContain('cancelAnimationFrame(frame)');
		expect(nav).toContain("window.removeEventListener('resize', schedule)");
		expect(nav).toContain("document.removeEventListener('fullscreenchange', schedule)");
	});

	it('renders the knowledge list as an integrated page with inline create and restore', () => {
		const knowledge = read('../Knowledge.svelte');

		expect(knowledge).toContain('qy-knowledge-heading__text');
		expect(knowledge).toContain('qy-knowledge-heading__actions');
		expect(knowledge).toContain('data-testid="knowledge-create-button"');
		expect(knowledge).toContain('showCreateModal = true');
		expect(knowledge).toContain('canCreate');
		expect(knowledge).toContain('$user?.permissions?.workspace?.knowledge');
		expect(knowledge).toContain('<KnowledgeArchiveRestore items={items} onRestored={init} />');
		expect(knowledge).not.toContain('qy-knowledge-nav');
		expect(knowledge).not.toContain('workspaceActions.set');
		expect(knowledge).toContain('qy-knowledge-search');
		expect(knowledge).toContain('qy-knowledge-filters');
		expect(knowledge).toContain('<DocumentWorkspaceNav active="knowledge" />');
		expect(knowledge).toContain('searchKnowledgeBases(');
		expect(knowledge).toContain('workspaceViewOption');
		expect(knowledge).toContain('workspaceKnowledgeSourceOption');
	});

	it('keeps notes and recordings page actions while dropping the duplicate secondary nav row', () => {
		const notes = read('../../notes/Notes.svelte');
		expect(notes).toContain('<DocumentWorkspaceNav active="notes" />');
		expect(notes).not.toContain('qy-notes-nav');
		expect(notes).toContain('<SplitCreateButton');

		const recordings = read('../../notes/Recordings.svelte');
		expect(recordings).toContain('recording-back');
		expect(recordings).toContain('data-testid="toggle-upload-panel"');
		expect(recordings).toContain('<DocumentWorkspaceNav active="recordings" />');
	});

	it('rebuilds the notes list as an integrated recent-first sheet with inline filters', () => {
		const notes = read('../../notes/Notes.svelte');
		expect(notes).toContain('qy-notes-heading');
		expect(notes).toContain('qy-notes-heading__text');
		expect(notes).toContain('qy-notes-heading__actions');
		expect(notes).toContain('qy-notes-search');
		expect(notes).toContain('qy-notes-filters');
		expect(notes).toContain("let sortKey = 'updated_at';");
		expect(notes).toContain('groupNotes(items)');
		expect(notes).toContain('saveListState');
		expect(notes).toContain('restoreListState');

		const css = read('../../../styles/qiyue-studio.css');
		const notesSection = css.slice(
			css.indexOf('.qy-notes-list {'),
			css.indexOf('.qy-note-editor {')
		);
		expect(notesSection).not.toContain('max-width: 1040px');
		expect(notesSection).not.toContain('box-shadow: var(--qy-shadow)');
		expect(notesSection).not.toContain('margin: 0 auto');
		expect(notesSection).toContain('.qy-notes-heading');
		expect(notesSection).toContain('.qy-notes-search');
		expect(notesSection).toContain('text-shadow: none');
	});

	it('keeps recording deep links and continuation while surfacing transcript and real outputs', () => {
		const recordings = read('../../notes/Recordings.svelte');

		for (const id of [
			'recording-transcript',
			'recording-source',
			'recording-organize',
			'recording-summary-documents',
			'recording-knowledge'
		]) {
			expect(recordings).toContain(`id="${id}"`);
		}
		expect(recordings).toContain('class="recording-path"');
		expect(recordings).toContain('href="#recording-transcript"');
		expect(recordings).toContain('href="#recording-source"');
		expect(recordings).toContain('href="#recording-organize"');
		expect(recordings).toContain('href="#recording-knowledge"');
		// Real existing flows stay intact.
		expect(recordings).toContain("new URLSearchParams(location.search).get('id')");
		expect(recordings).toContain('Retry unfinished segments');
		expect(recordings).toContain('Restart full transcription');
		expect(recordings).toContain('class="transcript-card" id="recording-transcript"');
		expect(recordings).toContain('matchMedia(\'(max-width: 1023px)\')');
		expect(recordings).not.toContain('box-shadow: 0 20px 46px');
		expect(recordings).not.toContain('box-shadow: 0 16px 36px');
	});

	it('keeps reader appearance only for fullscreen or a hidden shell', () => {
		const editor = read('../../notes/NoteEditor.svelte');
		const viewer = read('./KnowledgeBase/FileViewer.svelte');

		expect(editor).toContain("import { qyShellState } from '$lib/components/workspace/Knowledge/DocumentWorkspaceNav.svelte'");
		expect(editor).toContain('{#if $qyShellState.ready && (expandedNote || !$qyShellState.visible)}');
		expect(viewer).toContain("import { qyShellState } from '../DocumentWorkspaceNav.svelte'");
		expect(viewer).toContain('{#if $qyShellState.ready && (expanded || !$qyShellState.visible)}');
	});

	it('removes the floating knowledge card and fixes dark-system light-paper contrast', () => {
		const css = read('../../../styles/qiyue-studio.css');
		const knowledgeSection = css.slice(
			css.indexOf('.qy-knowledge-page {'),
			css.indexOf('Knowledge base detail + browser shell')
		);

		expect(knowledgeSection).not.toContain('max-width: 1120px');
		expect(knowledgeSection).not.toContain('box-shadow: var(--qy-shadow)');
		expect(knowledgeSection).not.toContain('margin: 0 auto');
		expect(knowledgeSection).toContain('.qy-knowledge-heading__actions');
		expect(knowledgeSection).toContain('.qy-knowledge-create');
		expect(knowledgeSection).toContain('.qy-knowledge-search');
		expect(knowledgeSection).toContain('text-shadow: none');
		expect(knowledgeSection).toContain('--qy-ink-c');
		expect(knowledgeSection).toContain('--qy-muted-c');
		expect(css).toContain('text-shadow: none !important;');
		expect(css).toContain('.qy-knowledge-tools input::placeholder,');
		expect(css).toContain('background-color: transparent !important;');
		expect(css).toContain('-webkit-text-fill-color: var(--qy-ink-c) !important;');
		// The legacy Mist canvas used a dark navy value under a dark system;
		// re-point it to the local paper so the unselected preview pane is not a hole.
		expect(css).toContain('--mist-canvas: var(--qy-paper-c);');
	});

	it('stops knowledge pagination at the real total or when a repeated page adds nothing', () => {
		const knowledge = read('../Knowledge.svelte');

		expect(knowledge).toContain("import { mergeKnowledgePage } from './Knowledge/knowledge-pagination'");
		expect(knowledge).toContain('if (allItemsLoaded || itemsLoading) return;');
		expect(knowledge).toContain('mergeKnowledgePage(items, pageItems, res.total, page)');
		expect(knowledge).toContain('allItemsLoaded = merged.allItemsLoaded;');
		expect(knowledge).toContain('page = 1;');
		expect(knowledge).toContain('allItemsLoaded = false;');
	});

	it('does not subtract the sidebar width twice on the recordings page', () => {
		const recordings = read('../../notes/Recordings.svelte');

		expect(recordings).not.toContain('max-w-[calc(100%-var(--sidebar-width))]');
		expect(recordings).not.toContain('showSidebar');
		expect(recordings).toContain('class="recordings-page w-full min-w-0 h-full overflow-y-auto"');
	});

	it('keeps 375px sort buttons, title hit areas and small secondary text comfortably readable', () => {
		const css = read('../../../styles/qiyue-studio.css');
		const knowledge = read('../Knowledge.svelte');

		expect(knowledge).toContain('qy-knowledge-title__text');
		expect(css).toContain('qy-knowledge-title__text');
		expect(css).toContain('min-height: 34px;');
		expect(css).toMatch(/\.qy-notes-sort button\s*\{[^}]*font-size: 0\.78rem;/s);
		expect(css).toMatch(
			/\.qy-notes-sort button\s*\{\s*min-width: 40px;\s*min-height: 40px;\s*font-size: 0\.8rem;/s
		);
		expect(css).toMatch(
			/\.qy-knowledge-row \.qy-knowledge-title,[\s\S]*?min-height: 40px;/s
		);
		expect(css).toContain('font-size: 0.8rem !important;');
		expect(css).toContain('font-size: 0.75rem !important;');
	});

	it('keeps narrow knowledge filters and rows content-sized with an accessible menu', () => {
		const css = read('../../../styles/qiyue-studio.css');
		const knowledge = read('../Knowledge.svelte');

		expect(knowledge).not.toContain('@max-[36rem]:grid-cols-[minmax(0,1fr)_9.5rem]');
		expect(knowledge.match(/@max-\[36rem\]:grid-cols-\[minmax\(0,1fr\)_auto\]/g)).toHaveLength(2);
		expect(knowledge).toContain('qy-knowledge-title-wrap min-w-0');
		expect(knowledge).toContain('qy-knowledge-badges');
		expect(css).toMatch(
			/\.qy-knowledge-filters button\[aria-expanded\]\s*\{[\s\S]*?flex: 0 0 auto !important;[\s\S]*?width: auto !important;/s
		);
		expect(css).toContain(
			".qy-knowledge-filters button[aria-expanded] > :is(.truncate, [class*='truncate'])"
		);
		expect(css).toMatch(/\.qy-knowledge-badges\s*\{[\s\S]*?flex: none;/s);
		expect(css).toMatch(/\.qy-knowledge-row \.qy-knowledge-title-wrap\s*\{\s*flex: 1 1 0%;/s);
		expect(css).toMatch(
			/\.qy-knowledge-row \[data-knowledge-row-actions\] button\[aria-label\]\s*\{\s*min-width: 40px;\s*min-height: 40px;/s
		);
	});
});
