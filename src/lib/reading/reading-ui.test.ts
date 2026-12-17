import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '../..');
const read = (path: string) => readFileSync(join(src, path), 'utf8');

describe('notes reading experience', () => {
	const editor = read('lib/components/notes/NoteEditor.svelte');

	it('wraps long titles in their own resizable row with an explicit edit switch', () => {
		expect(editor).toContain('note-title-row');
		expect(editor).toContain('note-title-input');
		expect(editor).toContain('</textarea>');
		expect(editor).toContain("on:click={enterEditing}");
		expect(editor).toContain("$i18n.t('Finish editing')");
		expect(editor).toContain('editMode = !!note.write_access && $pageUrl.searchParams.get(\'edit\') === \'1\'');
	});

	it('keeps reading mode non-editable and flushes before leaving edit mode', () => {
		expect(editor).toContain('editable={versionIdx === null && note?.write_access && editMode}');
		expect(editor).toContain('const finishEditing = async () =>');
		expect(editor).toContain('await flushActivePage();');
		expect(editor).toContain("saveState = 'error'");
	});

	it('persists page content and keeps undo, save state, permissions, recording and assistant', () => {
		expect(editor).toContain('page_revision: revision');
		expect(editor).toContain('page_id: pageId');
		expect(editor).toContain('ack?.revision !== revision + 1');
		expect(editor).toContain('local.revision = ack.revision');
		expect(editor).toContain('await savingPage');
		expect(editor).toContain('savedPageSnapshots[page.id] !== pageContentSnapshot(page)');
		expect(editor).toContain("aria-label={$i18n.t('Undo')}");
		expect(editor).toContain("aria-label={$i18n.t('Redo')}");
		expect(editor).toContain('note?.write_access ? openKnowledgeModal : null');
		expect(editor).toContain('on:click={openNoteChat}');
		expect(editor).toContain('<RecordMenu');
		expect(editor).toContain("$i18n.t('Saved')");
		expect(editor).toContain("$i18n.t('Save failed')");
	});

	it('uses the shared reading column, outline and per-user position storage', () => {
		expect(editor).toContain('note-reading-column');
		expect(editor).toContain('reading-prose');
		expect(editor).toContain('loading');
		expect(editor).toContain('loadReadingPosition');
		expect(editor).toContain('saveReadingPosition');
		expect(editor).toContain('readingPositionKey');
		expect(editor).toContain('<NoteOutline');
	});

	it('opens newly created notes directly in edit mode', () => {
		for (const path of [
			'lib/components/notes/Notes.svelte',
			'lib/components/notes/NotesPage.svelte',
			'lib/components/notes/CreateNote.svelte',
			'lib/components/chat/MessageInput.svelte',
			'lib/components/layout/Sidebar/RecursiveFolder.svelte',
			'lib/components/layout/Sidebar.svelte',
			'lib/components/chat/Placeholder/FolderNotes.svelte'
		]) {
			expect(read(path), path).toContain('/notes/${');
			expect(read(path), path).toMatch(/notes\/\$\{[^}]+\}\?edit=1/);
		}
	});
});

describe('notes list memory and recordings detail', () => {
	const notes = read('lib/components/notes/Notes.svelte');
	const recordings = read('lib/components/notes/Recordings.svelte');

	it('remembers filters, sort and scroll per user in the tab session', () => {
		expect(notes).toContain('owui:notes-list:');
		expect(notes).toContain('saveListState');
		expect(notes).toContain('restoreListState');
		expect(notes).toContain('scrollTop');
		expect(notes).toContain('onDestroy(saveListState)');
		expect(notes).toContain('PageTitle');
	});

	it('shows recording details first on narrow layouts and preserves the list position', () => {
		expect(recordings).toContain("matchMedia('(max-width: 1023px)')");
		expect(recordings).toContain('compactListVisible');
		expect(recordings).toContain('savedListScroll');
		expect(recordings).toContain('recordings-detail-mode');
		expect(recordings).toContain("$i18n.t('Back to tasks')");
		expect(recordings).toContain('PageTitle');
		expect(recordings).toContain('compactReading');
	});
});

describe('knowledge Markdown reading', () => {
	const document = read('lib/components/chat/FileNav/MarkdownDocument.svelte');
	const viewer = read('lib/components/workspace/Knowledge/KnowledgeBase/FileViewer.svelte');
	const preview = read('lib/components/chat/FileNav/FilePreview.svelte');
	const browser = read('lib/components/workspace/Knowledge/KnowledgeBase/Browser.svelte');
	const css = read('lib/styles/mist-reading.css');

	it('shares the 18px/1.85/700px reading typography with notes', () => {
		expect(css).toContain('--owui-reading-font-size, 18px');
		expect(css).toContain('--owui-reading-line-height, 1.85');
		expect(css).toContain('--owui-reading-page-width, 700px');
		expect(css).toContain('padding-inline: 20px');
		expect(css).toContain('overflow-x: auto');
		expect(css).toContain('white-space: var(--owui-code-white-space');
	});

	it('renders a collapsible, following outline with remembered position', () => {
		expect(document).toContain('reading-prose');
		expect(document).toContain('reading-column');
		expect(document).toContain('document-outline');
		expect(document).toContain('jumpToHeading');
		expect(document).toContain('updateActiveHeading');
		expect(document).toContain('loadReadingPosition');
		expect(document).toContain('saveReadingPosition');
		expect(document).toContain('Collapse outline');
		expect(document).toContain('Expand outline');
	});

	it('passes a per-user knowledge reading key through FilePreview', () => {
		expect(preview).toContain('export let readingKey');
		expect(preview).toContain('{readingKey}');
		expect(viewer).toContain("readingKey={`knowledge:${$user?.id ?? 'anon'}:${file.id ?? name}`}");
		expect(viewer).toContain('PageTitle');
	});

	it('keeps mobile knowledge reading single-page with return and state preservation', () => {
		expect(browser).toContain('listScrollTop');
		expect(browser).toContain('onViewerChange');
		expect(browser).toContain('captureListScroll');
		expect(read('lib/components/workspace/Knowledge/KnowledgeBase.svelte')).toContain('mobileReading');
		expect(read('lib/components/workspace/Knowledge/KnowledgeBase/Files.svelte')).toContain('data-files-scroll');
	});
});

describe('slide labels and fallbacks', () => {
	it('translates knowledge search and slide controls in zh-CN', () => {
		const zh = JSON.parse(read('lib/i18n/locales/zh-CN/translation.json'));
		const en = JSON.parse(read('lib/i18n/locales/en-US/translation.json'));
		for (const key of [
			'Search Collection',
			'Previous slide',
			'Next slide',
			'Slide preview',
			'Page preview',
			'Slides',
			'Finish editing',
			'Back to tasks',
			'Document outline'
		]) {
			expect(zh[key], `zh-CN missing ${key}`).toBeTruthy();
			expect(zh[key], `zh-CN untranslated ${key}`).not.toBe(key);
			expect(en[key], `en-US missing ${key}`).toBeTruthy();
		}
		expect(read('lib/components/common/PptxPreview.svelte')).toContain("$i18n.t('Previous slide')");
		expect(read('lib/components/common/PptxPreview.svelte')).toContain("$i18n.t('Next slide')");
		expect(read('lib/components/chat/FileNav/FilePreview.svelte')).toContain("$i18n.t('Slide')");
	});
});

describe('reading appearance and titles', () => {
	it('exposes reading width, font and line-height controls', () => {
		const editor = read('lib/components/appearance/AppearanceEditor.svelte');
		expect(editor).toContain("copy('阅读页宽', 'Reading width')");
		expect(editor).toContain("copy('正文字体', 'Reading font')");
		expect(editor).toContain("copy('正文行距', 'Line height')");
		expect(editor).toContain("setReading('fontFamily'");
	});

	it('updates page-tab titles on direct refresh for notes and recordings', () => {
		for (const path of [
			'lib/components/notes/Notes.svelte',
			'lib/components/notes/Recordings.svelte',
			'lib/components/workspace/Knowledge/KnowledgeBase.svelte',
			'lib/components/workspace/Knowledge/KnowledgeBase/FileViewer.svelte'
		]) {
			expect(read(path), path).toContain('<PageTitle');
		}
	});
});

describe('fullscreen and focus reflow keep the visible text anchor', () => {
	it('routes fullscreen moves and layout chrome changes through reading layer events', () => {
		const layer = read('lib/components/common/focusLayer.ts');
		expect(layer).toContain("notifyReadingLayer(node, 'before')");
		expect(layer).toContain("notifyReadingLayer(node, 'after')");
		expect(layer).toContain('inerted');
		const chrome = read('lib/components/layout/PageChromeControls.svelte');
		expect(chrome).toContain('initPageChrome');
		const store = read('lib/utils/page-chrome.ts');
		expect(store).toContain('prepareReadingLayerChange');
		expect(store).toContain('completeReadingLayerChange');
	});
	it('keeps reading page-layout controls in the existing top menus instead of over the text', () => {
		const chrome = read('lib/components/layout/PageChromeControls.svelte');
		expect(chrome).toContain(':global(html:has(.note-root, .file-reader)) .chrome-dock');
		const noteMenu = read('lib/components/notes/Notes/NoteMenu.svelte');
		expect(noteMenu).toContain('showPageLayout');
		expect(noteMenu).toContain('togglePageTopbar');
		expect(noteMenu).toContain('togglePageNavigation');
		const editor = read('lib/components/notes/NoteEditor.svelte');
		expect(editor).toContain('showPageLayout');
		const viewer = read('lib/components/workspace/Knowledge/KnowledgeBase/FileViewer.svelte');
		expect(viewer).toContain('togglePageTopbar');
		expect(viewer).toContain('restorePageChrome');
	});
	it('gives the note code copy button its own header row instead of overlapping code', () => {
		const input = read('lib/components/common/RichTextInput.svelte');
		expect(input).toContain("header.className = 'note-code-header'");
		expect(input).toContain('dom.append(header, pre)');
		expect(input).not.toContain('absolute end-2 top-2');
		const css = read('lib/styles/mist-reading.css');
		expect(css).toContain('.note-code-header');
	});
	it('captures before the fullscreen class change and restores in both note and knowledge readers', () => {
		const editor = read('lib/components/notes/NoteEditor.svelte');
		expect(editor).toContain('createReadingKeeper');
		expect(editor).toContain("prepareReadingLayerChange();\n\t\texpandedNote = !expandedNote;");
		expect(editor).toContain('on:keydown|capture');
		expect(editor).toContain('readingKeeper.restore(anchor, stored ?? pageScroll[target.id] ?? 0)');
		expect(editor).toContain('readingKeeper.capture()');
		const viewer = read('lib/components/workspace/Knowledge/KnowledgeBase/FileViewer.svelte');
		expect(viewer).toContain('prepareReadingLayerChange();\n\t\texpanded = !expanded;');
		expect(viewer).toContain('on:keydown|capture');
		expect(viewer).toContain('z-index: 999');
	});
	it('uses visible-text anchors in the knowledge scroll container and switches keys safely', () => {
		const document = read('lib/components/chat/FileNav/MarkdownDocument.svelte');
		expect(document).toContain('createReadingKeeper');
		expect(document).toContain('loadReadingAnchor');
		expect(document).toContain('readingKeeper.setKey(readingKey)');
		expect(document).toContain('readingKeeper.restore(anchor, stored)');
		expect(document).toContain('readingKeeper.isRestoring()');
	});
	it('keeps note edits in the same editor and saves anchors with positions', () => {
		const editor = read('lib/components/notes/NoteEditor.svelte');
		expect(editor).toContain('const anchor = readingKeeper.capture();');
		expect(editor).toContain('editable={versionIdx === null && note?.write_access && editMode}');
		const position = read('lib/reading/position.ts');
		expect(position).toContain('loadReadingAnchor');
		expect(position).toContain('anchor?: StoredReadingAnchor | null');
	});
});

describe('reading follow-up polish and safeguards', () => {
	it('keeps the note assistant hidden by default but mounted and invokable', () => {
		const editor = read('lib/components/notes/NoteEditor.svelte');
		expect(editor).toContain('class:note-assistant-hidden={!noteChatExpanded}');
		expect(editor).toContain('note-assistant-dock');
		expect(editor).toContain('note-header__assistant-compact');
		expect(editor).toContain('on:click={openNoteChat}');
		expect(editor).toContain('if (!editMode) return;');
		expect(editor).toContain('rememberScrollPosition(true);');
	});
	it('compacts the mobile reading header on scroll and keeps the back button', () => {
		const editor = read('lib/components/notes/NoteEditor.svelte');
		expect(editor).toContain('updateCompactReadingHeader');
		expect(editor).toContain('note-header--compact');
		expect(editor).toContain('beforeScroll + delta');
		expect(editor).toContain('class:note-reading--assistant-open={noteChatExpanded}');
	});
	it('renders Tiptap tables inside a local scroll wrapper and keeps math out of anchors', () => {
		expect(read('lib/components/common/RichTextInput.svelte')).toContain('renderWrapper: true');
		const anchor = read('lib/reading/anchor.ts');
		expect(anchor).toContain('.katex, .katex-display');
		expect(anchor).toContain('charOffset');
		expect(anchor).toContain('nodeTextOffset');
		const css = read('lib/styles/mist-reading.css');
		expect(css).toContain('--owui-paper-bg');
		expect(css).toContain('--owui-code-bg');
		expect(css).toContain('var(--owui-reading-font-size, 18px) * 0.92');
	});
	it('keeps the layout control on the body layer above page-tab drawers', () => {
		const chrome = read('lib/components/layout/PageChromeControls.svelte');
		expect(chrome).toContain('document.body.append(dock)');
		expect(chrome).toContain('z-index: 1000');
		expect(chrome).toContain('min-height: 40px !important');
	});
});

describe('reader glass, tree and duplicate-title polish', () => {
	it('uses a continuous frosted file-tree panel with transparent resting rows and interaction highlights', () => {
		const browser = read('lib/components/workspace/Knowledge/KnowledgeBase/Browser.svelte');
		expect(browser).toContain('data-knowledge-browser');
		expect(browser).toContain('data-knowledge-browser-shell');
		const row = read('lib/components/workspace/Knowledge/KnowledgeBase/EntryRow.svelte');
		expect(row).toContain("data-active={active || dragOver ? 'true' : 'false'}");
		const css = read('lib/styles/mist-app.css');
		expect(css).toContain('#workspace-container');
		expect(css).not.toContain('#workspace-container#workspace-container');
		expect(css).toContain('[data-knowledge-browser-shell]');
		expect(css).toContain('[data-knowledge-browser]');
		expect(css).toContain('--owui-shell-nav-plate');
		expect(css).toContain('backdrop-filter: blur(var(--mist-navigation-blur, 18px))');
		expect(css).toContain('[data-knowledge-row][data-active=\'true\']');
		expect(css).toContain('background-color: transparent !important;');
		expect(css).toContain("[role='presentation']:not([data-knowledge-row])");
	});

	it('prefers the outline popover when the reading pane is narrow and keeps the user toggle', () => {
		const document = read('lib/components/chat/FileNav/MarkdownDocument.svelte');
		expect(document).toContain('OUTLINE_INLINE_MIN_WIDTH');
		expect(document).toContain('ResizeObserver');
		expect(document).toContain('class:document-reader--narrow={narrowReader}');
		expect(document).toContain('{#if outline.length && !narrowReader}');
		expect(document).toContain('outlineOpen');
		expect(document).toContain('mobileOutlineOpen');
		expect(document).toContain('document-reader--narrow .document-outline');
		expect(document).toContain('document-outline-trigger');
	});

	it('visually dedupes an identical note page title without changing the editable title or page control', () => {
		const editor = read('lib/components/notes/NoteEditor.svelte');
		expect(editor).toContain('pageSelectorTitle');
		expect(editor).toContain('pageSelectorRepeatsTitle');
		expect(editor).toContain(
			"pageSelectorTitle.trim() === (note?.title || '').trim()"
		);
		expect(editor).toContain('data-page-title-deduped={pageSelectorRepeatsTitle');
		expect(editor).toContain('{#if !pageSelectorRepeatsTitle}');
		expect(editor).toContain('bind:value={note.title}');
		expect(editor).toContain('showNoteTabs = !showNoteTabs;');
	});

	it('visually dedupes a matching leading body H1 only while reading without touching storage', () => {
		const editor = read('lib/components/notes/NoteEditor.svelte');
		const css = read('lib/styles/mist-reading.css');
		expect(editor).toContain("from './body-title-dedupe'");
		expect(editor).toContain('findFirstContentBlockHeading');
		expect(editor).toContain('titleMatchesBodyHeading');
		expect(editor).toContain('bodyHeadingRepeatsTitle');
		expect(editor).toContain('visuallyDedupeBodyHeading');
		expect(editor).toContain('!editMode && !compactReadingHeader');
		expect(editor).toContain(
			"data-note-body-title-deduped={visuallyDedupeBodyHeading ? 'true' : 'false'}"
		);
		expect(editor).toContain("data-note-title-duplicate");
		expect(editor).toContain('applyDuplicateHeadingMarker');
		expect(editor).toContain('toggleExpandedNote');
		expect(editor).toContain('void tick().then(applyDuplicateHeadingMarker);');
		expect(editor).toContain('bind:value={note.title}');
		expect(css).toContain(
			".note-reading[data-note-body-title-deduped='true']\n\t.ProseMirror\n\th1[data-note-title-duplicate='true']"
		);
		expect(css).toContain('height: 0 !important;');
		expect(css).toContain('overflow: hidden !important;');
		expect(css).toContain('opacity: 0 !important;');
		expect(editor).not.toContain("note.title = firstContentHeading");
	});
});
