import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('document UI refinement', () => {
	it('keeps notes compact rows keyboard-accessible without nesting interactive controls', () => {
		const notes = read('../../notes/Notes.svelte');
		const compactStart = notes.indexOf('{#each notesList as note, idx (note.id)}');
		const compactEnd = notes.indexOf("{:else if displayOption === 'grid'}", compactStart);
		expect(compactStart).toBeGreaterThan(-1);
		expect(compactEnd).toBeGreaterThan(compactStart);
		const compactRows = notes.slice(compactStart, compactEnd);

		expect(compactRows).not.toMatch(/<button\b[^>]*aria-label=\{\$i18n\.t\('Open note'\)\}/);
		expect(compactRows).toContain('href={`/notes/${note.id}`}');
		expect(compactRows).toContain("aria-label={`${$i18n.t('Open note')}: ${note.title}`}");
		expect(compactRows).toMatch(/<\/a>\s*<div class="ml-2/);
		expect(compactRows).toContain('<NoteMenu');
	});

	it('adds the unified workspace navigation and retry state to notes', () => {
		const notes = read('../../notes/Notes.svelte');

		expect(notes).toContain('<DocumentWorkspaceNav active="notes" />');
		expect(notes).not.toContain('Transcription tasks');
		expect(notes).toContain('data-notes-load-error');
		expect(notes).toContain('retryNotesLoad');
		expect(notes).toContain('itemsError = describeApiError(');
		expect(notes).toContain('{:else if !itemsError || itemsLoading}');
	});

	it('surfaces knowledge list failures with retry and keeps existing items', () => {
		const knowledge = read('../Knowledge.svelte');

		expect(knowledge).toContain('itemsError = describeApiError(');
		expect(knowledge).toContain('const retryKnowledgeLoad = () => {');
		expect(knowledge).toContain('data-knowledge-load-error');
		expect(knowledge).toContain('{:else if !itemsError || itemsLoading}');
		expect(knowledge).not.toContain('return [];');
	});

	it('shows only human-readable knowledge metadata', () => {
		const knowledge = read('../Knowledge.svelte');

		expect(knowledge).not.toContain('Object.entries(item.meta)');
		expect(knowledge).not.toContain('${key}: ${value}');
		expect(knowledge).not.toContain('auth_mode');
		expect(knowledge).toContain('return [fileCount, item.description].filter(Boolean).join');
	});

	it('exposes health and export in the knowledge row menu for read-only users without delete', () => {
		const knowledge = read('../Knowledge.svelte');
		const itemMenu = read('./ItemMenu.svelte');

		expect(knowledge).toContain('data-knowledge-row-actions');
		expect(knowledge).toContain("item?.meta?.source !== 'external'");
		expect(knowledge).toContain("canDelete={!!item?.write_access || $user?.role === 'admin'}");
		expect(knowledge).toContain("onHealth={item?.meta?.source === 'external'");
		expect(knowledge).toContain("onExport={item?.meta?.source === 'external'");
		expect(itemMenu).toContain('export let canDelete = true;');
		expect(itemMenu).toContain('{#if canDelete}');
	});

	it('moves health and export into a narrow-screen menu on the knowledge header', () => {
		const detail = read('./KnowledgeBase.svelte');

		expect(detail).toContain('data-mobile-health');
		expect(detail).toContain('data-mobile-export');
		expect(detail).toContain('class="sm:hidden"');
		expect(detail.match(/hidden h-8 .* sm:inline-flex/g)?.length).toBe(2);
		expect(detail).toContain('browser?.openHealth()');
		expect(detail).toContain('portableExportHandler');
	});

	it('folds read-only attachments and history into the file viewer overflow menu on narrow screens', () => {
		const viewer = read('./KnowledgeBase/FileViewer.svelte');

		expect(
			viewer.match(
				/file-reader__action--muted hidden shrink-0 rounded px-1 py-0\.5 sm:inline-flex/g
			)?.length
		).toBe(2);
		expect(viewer).toContain('data-mobile-doc-panels');
		expect(viewer).toContain('data-mobile-attachments');
		expect(viewer).toContain('data-mobile-history');
		expect(viewer).toContain("togglePanel('attachments')");
		expect(viewer).toContain("togglePanel('history')");
		expect(viewer).toContain('actionsOpen = false');
	});
});
