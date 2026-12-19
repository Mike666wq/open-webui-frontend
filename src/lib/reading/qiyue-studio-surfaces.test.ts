import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '../..');
const read = (path: string) => readFileSync(join(src, path), 'utf8');

describe('qiyue A reading studio surfaces', () => {
	it('marks note pages and the note reader with the note paper surface', () => {
		const page = read('lib/components/notes/NotesPage.svelte');
		const notes = read('lib/components/notes/Notes.svelte');
		const editor = read('lib/components/notes/NoteEditor.svelte');
		const editorPanel = read('lib/components/notes/NotePanel.svelte');

		expect(page).toContain('data-qy-paper="note"');
		expect(page).toContain('qy-notes-page');
		expect(notes).toContain('data-qy-paper="note"');
		expect(notes).toContain('qy-notes-list');
		expect(editor).toContain('data-qy-paper="note"');
		expect(editor).toContain('qy-note-editor');
		expect(editor).toContain('data-reader-active={$pageActive ? \'true\' : \'false\'}');
		expect(editorPanel.match(/data-qy-paper="note"/g)?.length).toBe(2);
	});

	it('marks knowledge lists, detail and material readers with the material paper surface', () => {
		const list = read('lib/components/workspace/Knowledge.svelte');
		const detail = read('lib/components/workspace/Knowledge/KnowledgeBase.svelte');
		const viewer = read('lib/components/workspace/Knowledge/KnowledgeBase/FileViewer.svelte');
		const document = read('lib/components/chat/FileNav/MarkdownDocument.svelte');
		const form = read('lib/components/workspace/Knowledge/KnowledgeEditor.svelte');

		expect(list).toContain('data-qy-paper="material"');
		expect(list).toContain('qy-knowledge-page');
		expect(detail).toContain('data-qy-paper="material"');
		expect(detail).toContain('qy-kb-page');
		expect(viewer).toContain('data-qy-paper="material"');
		expect(viewer).toContain('qy-file-reader');
		expect(document).toContain('data-qy-paper="material"');
		expect(document).toContain('document-reader relative flex h-full');
		expect(form).toContain('data-qy-paper="material"');
	});

	it('reuses the shared outline as a slim note rail and keeps Appearance on readers without shared navigation', () => {
		const outline = read('lib/components/notes/NoteOutline.svelte');
		const editor = read('lib/components/notes/NoteEditor.svelte');
		const viewer = read('lib/components/workspace/Knowledge/KnowledgeBase/FileViewer.svelte');

		expect(outline).toContain('export let rail = false;');
		expect(outline).toContain('note-outline-rail');
		expect(outline).toContain('jump(heading.pos)');
		expect(editor).toContain('<aside class="qy-note-outline-rail-host"');
		expect(editor).toContain('<NoteOutline {editor} rail />');
		expect(editor).toContain("import Appearance from '$lib/components/qiyue/Appearance.svelte'");
		expect(editor).toContain('<Appearance />');
		expect(viewer).toContain("import Appearance from '$lib/components/qiyue/Appearance.svelte'");
		expect(viewer).toContain('<Appearance />');
	});

	it('keeps the paper CSS scoped, token-driven and independent of user font scale or wallpaper', () => {
		const css = read('lib/styles/qiyue-studio.css');

		expect(css).not.toContain(':global');
		expect(css).not.toMatch(/^\s*(:root|html|body)\s*\{/m);
		expect(css).not.toContain('--app-text-scale:');
		for (const token of [
			'--qy-paper',
			'--qy-panel',
			'--qy-ink',
			'--qy-muted',
			'--qy-line',
			'--qy-accent',
			'--qy-scene-bg'
		]) {
			expect(css).toContain(token);
		}
		expect(css).toContain("[data-qy-paper='note']");
		expect(css).toContain("[data-qy-paper='material']");
		expect(css).toContain('--owui-reading-font-size');
		expect(css).toContain('--owui-reading-line-height');
		expect(css).toContain('--owui-paper-bg: var(--qy-paper-c)');
		expect(css).toContain('--owui-shell-ink: var(--qy-ink-c)');
		expect(css).toContain('@media (max-width: 640px)');
	});

	it('styles prose, captions, lists, editors, read-only and fullscreen states visibly', () => {
		const css = read('lib/styles/qiyue-studio.css');

		expect(css).toContain('.reading-prose');
		expect(css).toContain('.document-markdown');
		expect(css).toContain('figcaption');
		expect(css).toContain('.image-caption');
		expect(css).toContain('li::marker');
		expect(css).toContain('.ProseMirror');
		expect(css).toContain('.knowledge-doc-editor__textarea');
		expect(css).toContain("contenteditable='false'");
		expect(css).toContain('.note-expanded');
		expect(css).toContain('.reader-expanded');
		expect(css).toContain('::highlight(workspace-search-match)');
		expect(css).toContain('--owui-paper-selection-bg: var(--qy-accent-c)');
		expect(css).toContain('--owui-code-bg');
		expect(css).toContain('.reader-menu');
		expect(css).toContain('.reader-formatting-toolbar');
	});

	it('keeps the knowledge paper header editable without duplicate appearance triggers', () => {
		const detail = read('lib/components/workspace/Knowledge/KnowledgeBase.svelte');
		const viewer = read('lib/components/workspace/Knowledge/KnowledgeBase/FileViewer.svelte');
		const css = read('lib/styles/qiyue-studio.css');

		expect(detail).toContain('qy-kb-name-input');
		expect(detail).toContain('qy-kb-desc-input');
		expect(detail).toContain('bind:value={knowledge.name}');
		expect(detail).toContain('bind:value={knowledge.description}');
		expect(detail).toContain('qy-kb-id');
		expect(css).not.toContain('.qy-kb-title input:first-of-type');
		expect(css).toContain('.qy-kb-title .qy-kb-name-input');
		expect(css).toContain('.qy-kb-title .qy-kb-desc-input');
		expect(css).toContain('background: var(--qy-paper-c) !important');
		expect(viewer).toContain('{#if $qyShellState.ready && (expanded || !$qyShellState.visible)}');
		expect(css).toContain('.qy-note-editor .note-meta-row button[aria-label]');
	});

	it('yields the outer scene background to the legacy Mist appearance when active', () => {
		const scene = read('lib/styles/qiyue-scene.css');
		const css = read('lib/styles/qiyue-studio.css');

		expect(scene).toContain(
			"html[data-qy-scene]:not([data-owui-appearance='on']) #workspace-container"
		);
		expect(css).toContain(
			"html:not([data-owui-appearance='on']) :is(.qy-notes-page, .qy-knowledge-page, .qy-kb-page)"
		);
	});
});
