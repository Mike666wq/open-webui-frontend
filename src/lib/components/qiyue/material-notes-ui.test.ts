import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const read = (name: string) => readFileSync(join(here, name), 'utf8');

const materialNotes = read('MaterialNotes.svelte');
const materialReturnLink = read('MaterialReturnLink.svelte');
const helpers = read('materialNotes.ts');
const service = read('materialNotesService.ts');
const noteEditor = readFileSync(join(here, '../notes/NoteEditor.svelte'), 'utf8');
const fileViewer = readFileSync(
	join(here, '../workspace/Knowledge/KnowledgeBase/FileViewer.svelte'),
	'utf8'
);

describe('qiyue material notes linkage surfaces', () => {
	it('keeps the FileViewer mount props and offers a gated, portaled, paper-styled entry', () => {
		for (const prop of [
			'knowledgeId?: string',
			'fileId?: string',
			'fileName?: string',
			'fileMeta?: Record<string, any> | null',
			'external?: boolean',
			'mobile?: boolean',
			'unsavedDraft?: boolean',
			'confirmDiscard?: (message: string) => boolean'
		]) {
			expect(materialNotes).toContain(prop);
		}
		expect(materialNotes).toContain("import '$lib/styles/qiyue-studio.css'");
		expect(materialNotes).toContain('canUseNotes($config, $user)');
		expect(materialNotes).toContain('data-testid="material-notes-trigger"');
		expect(materialNotes).toContain('data-qy-paper="material"');
		expect(materialNotes).toContain('use:portal');
		expect(materialNotes).toContain('role="dialog"');
		expect(materialNotes).toContain('aria-modal="true"');
		expect(materialNotes).toContain('data-testid="material-notes-dialog"');
		expect(materialNotes).toContain('--qy-paper');
		expect(materialNotes).toContain('--qy-ink');
		expect(materialNotes).toContain('--qy-accent');
		expect(materialNotes).toContain('@media (max-width: 640px)');
		expect(materialNotes).toContain("event.key === 'Escape'");
		expect(materialNotes).toContain("event.key !== 'Tab'");
	});

	it('opens only real snapshot sources and verifies current-file note links via server APIs', () => {
		for (const symbol of [
			'sourceNoteOfFile',
			'probeMaterialFileMeta',
			'noteHrefWithReturn',
			'createSourceNoteForMaterial',
			'linkExistingNoteToMaterial',
			'loadMaterialLinkedNotes',
			'loadVerifiedFileNote',
			'searchWritableNotes',
			'describeApiError'
		]) {
			expect(materialNotes).toContain(symbol);
		}
		expect(materialNotes).toContain('data-testid="material-open-source-note"');
		expect(materialNotes).toContain('data-testid="material-file-note"');
		expect(materialNotes).toContain('data-testid="material-open-file-note"');
		expect(materialNotes).toContain('data-testid="material-create-note"');
		expect(materialNotes).toContain('data-testid="material-link-note"');
		expect(materialNotes).toContain('data-testid="material-linked-notes-more"');
		expect(materialNotes).toContain('data-testid="material-open-created-note"');
		expect(materialNotes).toContain('data-testid="material-retry-created-note"');
		expect(materialNotes).toContain('role="alert"');
		expect(materialNotes).toContain('created-unlinked');
		expect(materialNotes).toContain('loadVerifiedFileNote');
		expect(materialNotes).toContain('fileNote && fileNote.noteId !== snapshotSource?.noteId');
		expect(materialNotes).toContain('fileNote?.noteId === note.noteId');
	});

	it('distinguishes the current-file association from whole-knowledge-base linked notes', () => {
		expect(materialNotes).toContain('当前文件关联');
		expect(materialNotes).toContain('全知识库关联笔记');
		expect(materialNotes).toContain('未必对应这份文件');
		expect(materialNotes).toContain('已关联知识库');
		expect(materialNotes).toContain('data-testid="material-file-note"');
		expect(materialNotes).toContain('material-open-file-note');
	});

	it('uses neutral titles and does not write filenames or shared metadata', () => {
		expect(materialNotes).toContain("const defaultTitle = $derived(copy('新笔记', 'New Note'))");
		expect(materialNotes).not.toContain('material_source');
		expect(materialNotes).not.toContain('noteMeta');
		expect(materialNotes).not.toContain('updateNoteById');
		expect(materialNotes).not.toContain('syncNoteKnowledge');
		expect(materialNotes).not.toContain('uploadFile');
		for (const source of [materialNotes, helpers, service]) {
			expect(source).not.toContain('MATERIAL_RETURN_PARAM_NAME');
			expect(source).not.toContain('MATERIAL_SOURCE_META');
		}
		expect(helpers).not.toContain('materialMetaTrustedForUser');
		expect(helpers).not.toContain('withMaterialSourceMeta');
		expect(helpers).not.toContain('materialSourceMetaValue');
		expect(service).not.toContain('materialSourceMetaValue');
	});

	it('guards repeated clicks, partial failures and unsaved drafts', () => {
		expect(materialNotes).toContain('unsavedDraft?: boolean');
		expect(materialNotes).toContain('confirmDiscard');
		expect(materialNotes).toContain('window.confirm');
		expect(materialNotes).toContain('allowLeave()');
		expect(materialNotes).toContain(
			'if (!ref || creating || linkingNoteId || external || createdUnlinked) return;'
		);
		expect(materialNotes).toContain(
			'if (!ref || !pending || linkingNoteId || creating || external) return;'
		);
		expect(materialNotes).toContain(
			'if (!ref || !selected || linkingNoteId || creating || external) return;'
		);
		expect(materialNotes.replace(/\s+/g, ' ')).toContain(
			'disabled={creating || !creatingTitle.trim() || !!linkingNoteId || !!createdUnlinked}'
		);
		expect(materialNotes).toContain('{!!linkingNoteId || creating}');
		expect(materialNotes).toContain('retryCreatedUnlinked');
		expect(materialNotes).toContain('{ ...pending, linkError: result.error }');
	});

	it('binds note anchors at target phase so draft confirmation runs before SvelteKit link navigation', () => {
		expect(materialNotes).toContain('function noteLinkAction(node: HTMLAnchorElement, noteId: string)');
		expect(materialNotes).toContain("node.addEventListener('click', handleClick)");
		expect(materialNotes).toContain('use:noteLinkAction={note.noteId}');
		expect(materialNotes).toContain('use:noteLinkAction={snapshotSource.noteId}');
		expect(materialNotes).toContain('use:noteLinkAction={fileNote.noteId}');
		expect(materialNotes).toContain('use:noteLinkAction={createdUnlinked.noteId}');
		expect(materialNotes).not.toContain('onclick={(event) => onNoteAnchorClick');
	});

	it('protects external read-only knowledge and makes no automatic external requests', () => {
		expect(materialNotes).toContain('external = false');
		expect(materialNotes).toContain('外部知识库为只读');
		expect(materialNotes).toContain('不复制或发送资料正文');
		expect(materialNotes).not.toContain('onMount');
		expect(materialNotes).not.toContain('setInterval');
		expect(materialNotes).not.toContain('fetch(');
		expect(materialNotes).toContain('function openPanel()');
		expect(materialNotes).toContain('function startPanelLoads()');
		expect(materialNotes).toContain('void loadFileNote();');
	});

	it('keeps the service on existing link/list APIs without meta or body writes', () => {
		expect(service).toContain("from '$lib/apis/notes'");
		expect(service).toContain('createNewNote');
		expect(service).toContain('linkNoteKnowledge');
		expect(service).toContain('getKnowledgeLinkedNotes');
		expect(service).toContain('getNoteKnowledgeLinks');
		expect(service).toContain('searchNotes');
		expect(service).toContain("from '$lib/apis/files'");
		expect(service).toContain('getFileById');
		expect(service).toContain('loadVerifiedFileNote');
		expect(service).toContain('isNoteLinkedToKnowledge');
		expect(service).toContain('rememberMaterialFileNote');
		expect(service).not.toContain('updateNoteById');
		expect(service).not.toContain('syncNoteKnowledge');
		expect(service).not.toContain('uploadFile');
		expect(service).not.toContain('putKnowledgeFile');
		expect(service).not.toContain('fetch(');
		expect(helpers).not.toContain('fetch(');
		expect(helpers).not.toContain('localStorage.');
	});

	it('returns to the exact material file via a read-only route link without shared metadata', () => {
		expect(materialReturnLink).toContain('resolveMaterialReturn');
		expect(materialReturnLink).toContain('materialReturnHref');
		expect(materialReturnLink).toContain('data-testid="material-return-link"');
		expect(materialReturnLink).toMatch(/\n\s*\{href\}\s*\n/);
		expect(materialReturnLink).toContain('noteId?: string');
		expect(materialReturnLink).toContain('mobile?: boolean');
		expect(materialReturnLink).toContain('@media (max-width: 640px)');
		expect(materialReturnLink).not.toContain('noteMeta');
		expect(materialReturnLink).not.toContain('noteOwnerId');
		expect(materialReturnLink).not.toContain('materialMetaTrustedForUser');
		expect(materialReturnLink).not.toContain('getFileById');
		expect(materialReturnLink).not.toContain('updateNoteById');
		expect(materialReturnLink).not.toContain('createNewNote');
		expect(materialReturnLink).not.toContain('linkNoteKnowledge');
		expect(materialReturnLink).not.toContain('fetch(');
	});

	it('mounts the notes entry in the FileViewer toolbar without removing existing actions', () => {
		expect(fileViewer).toContain("import MaterialNotes from '$lib/components/qiyue/MaterialNotes.svelte';");
		const normalized = fileViewer.replace(/\s+/g, ' ');
		expect(normalized).toContain(
			'<MaterialNotes {knowledgeId} fileId={file.id ?? \'\'} fileName={displayName} fileMeta={file.meta ?? null} {mobile} unsavedDraft={docEditing && hasDocChanges} />'
		);
		expect(fileViewer).toContain('data-viewer-ask-material');
		expect(fileViewer).toContain('data-testid="file-ask-material"');
		expect(fileViewer).toContain('data-viewer-actions-trigger');
		const mountIndex = fileViewer.indexOf('<MaterialNotes');
		const actionsIndex = fileViewer.indexOf('file-reader__actions');
		expect(actionsIndex).toBeGreaterThan(-1);
		expect(mountIndex).toBeGreaterThan(actionsIndex);
	});

	it('mounts the return chip directly in NoteEditor outside edit mode without shared meta', () => {
		expect(noteEditor).toContain(
			"import MaterialReturnLink from '$lib/components/qiyue/MaterialReturnLink.svelte';"
		);
		expect(noteEditor).toMatch(
			/\{#if note && !editMode\}\s*<MaterialReturnLink\s+noteId=\{note\?\.id \?\? id \?\? ''\}\s+mobile=\{\$mobile\}\s*\/>\s*\{\/if\}/
		);
		const actionsIndex = noteEditor.indexOf('note-header__actions');
		const mountIndex = noteEditor.indexOf('<MaterialReturnLink');
		expect(actionsIndex).toBeGreaterThan(-1);
		expect(mountIndex).toBeGreaterThan(actionsIndex);
		const mountSnippet = noteEditor.slice(mountIndex, noteEditor.indexOf('/>', mountIndex) + 2);
		expect(mountSnippet).not.toContain('noteMeta');
		expect(mountSnippet).not.toContain('noteOwnerId');
	});
});
