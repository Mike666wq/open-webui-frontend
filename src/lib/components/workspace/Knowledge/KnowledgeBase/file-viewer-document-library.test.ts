import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');

describe('knowledge document FileViewer integration', () => {
	it('uses the optional knowledgeId and document API in Markdown reading and editing', () => {
		const viewer = read('FileViewer.svelte');
		expect(viewer).toContain("export let knowledgeId = '';");
		expect(viewer).toContain('getKnowledgeDocument');
		expect(viewer).toContain('saveKnowledgeDocument');
		expect(viewer).toContain('listKnowledgeDocumentVersions');
		expect(viewer).toContain('getKnowledgeDocumentVersion');
		expect(viewer).toContain('uploadKnowledgeDocumentImage');
		expect(viewer).toContain('expectedVersion: docData.version');
		expect(viewer).toContain('requestId: docSaveRequestId');
		expect(viewer).toContain('<KnowledgeDocumentEditor');
		expect(viewer).toContain('<MarkdownDocument');
		expect(viewer).toContain('<DocumentAttachmentsPanel');
		expect(viewer).toContain('<DocumentVersionHistoryPanel');
		expect(viewer).toContain('buildOfflineKnowledgeDocumentZip');
		expect(viewer).toContain("readingKey={`knowledge:${$user?.id ?? 'anon'}:${file.id ?? name}`}");
		expect(viewer).toContain('resolveRenderedDocumentMarkdown');
	});

	it('saves Markdown source only through the document API and keeps legacy indexed editing off Markdown', () => {
		const viewer = read('FileViewer.svelte');
		expect(viewer).toContain('if (isMarkdownDoc) return;');
		expect(viewer).toContain('{#if writeAccess && !isMarkdownDoc}');
		const saveDocument = viewer.slice(
			viewer.indexOf('const saveDocument = async () =>'),
			viewer.indexOf('const restoreSelectedVersion = async')
		);
		expect(saveDocument).toContain('saveKnowledgeDocument');
		expect(saveDocument).toContain('docConflict');
		expect(saveDocument).toContain("copy('保存冲突，草稿已保留'");
		expect(saveDocument).not.toContain('updateFileDataContentById');
		expect(saveDocument).not.toContain("docDraft = ''");
	});

	it('falls back to the legacy read-only preview when the document service is unavailable', () => {
		const viewer = read('FileViewer.svelte');
		expect(viewer).toContain("docService = 'fallback'");
		expect(viewer).toContain('file-reader__notice');
		expect(viewer).toContain('Markdown 保存已停用');
		expect(viewer).toContain("legacyPreviewNeeded = !isMarkdownDoc || docService === 'fallback'");
		expect(viewer).toContain('enterDocFallback');
		expect(viewer).toContain('if (!knowledgeId || !file.id)');
	});

	it('supports conflict resolution, image repair/upload, versions and offline zip wiring', () => {
		const viewer = read('FileViewer.svelte');
		expect(viewer).toContain('Keep draft & load latest');
		expect(viewer).toContain('Discard draft & load latest');
		expect(viewer).toContain('const uploadEditorFiles');
		expect(viewer).toContain('const requestRepair');
		expect(viewer).toContain('const handleRepairPicked');
		expect(viewer).toContain('const restoreSelectedVersion');
		expect(viewer).toContain('const downloadOfflineZip');
		expect(viewer).toContain('on:dragover={handleReaderDragOver}');
		expect(viewer).toContain('on:drop={handleReaderDrop}');
	});

	it('keeps required reader layer and legacy-preview hooks intact', () => {
		const viewer = read('FileViewer.svelte');
		expect(viewer).toContain('prepareReadingLayerChange();\n\t\texpanded = !expanded;');
		expect(viewer).toContain('on:keydown|capture');
		expect(viewer).toContain('z-index: 999');
		expect(viewer).toContain('reader-menu');
		expect(viewer).toContain('getFilePreviewBlobById');
		expect(viewer).toContain("ext === 'ppt'");
		expect(viewer).toContain('fileOfficeSlides: result.images');
	});

	it('includes accessible image upload, attachment status and read-only version controls', () => {
		const editor = read('KnowledgeDocumentEditor.svelte');
		expect(editor).toContain('accept="image/*"');
		expect(editor).toContain('multiple');
		expect(editor).toContain('on:paste={handlePaste}');
		expect(editor).toContain('on:drop={handleDrop}');
		expect(editor).toContain('on:keydown={handleKeyDown}');
		expect(editor).toContain('bind:this={textareaElement}');
		expect(editor).toContain("copy('插入图片', 'Insert image')");

		const attachments = read('DocumentAttachmentsPanel.svelte');
		expect(attachments).toContain('attachmentStatusLabel');
		expect(attachments).toContain('readOnly');
		expect(attachments).toContain("copy('补图', 'Repair')");
		expect(attachments).toContain("copy('转存', 'Save copy')");

		const history = read('DocumentVersionHistoryPanel.svelte');
		expect(history).toContain('export let readOnly = false;');
		expect(history).toContain('{#if !readOnly}');
		expect(history).toContain('selectedVersion === currentVersion');
	});
});
