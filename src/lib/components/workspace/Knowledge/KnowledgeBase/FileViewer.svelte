<script lang="ts">
	import '$lib/styles/qiyue-studio.css';
	import Appearance from '$lib/components/qiyue/Appearance.svelte';
	import MaterialNotes from '$lib/components/qiyue/MaterialNotes.svelte';
	import { qyShellState } from '../DocumentWorkspaceNav.svelte';
	import { rememberReadingFileOwner } from '$lib/components/qiyue/homeData';
	import { focusLayer } from '$lib/components/common/focusLayer';
	import { prepareReadingLayerChange } from '$lib/reading/anchor';
	import {
		blobToImageDataUrl,
		renderAuthenticatedImportImages
	} from '$lib/components/notes/markdown-import';
	import { getContext, onDestroy, onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import DOMPurify from 'dompurify';
	import { v4 as uuidv4 } from 'uuid';
	import { isCodeFile } from '$lib/utils/codeHighlight';
	import {
		FileContentError,
		getFileBlobById,
		getFileIndexedText,
		getFilePreviewBlobById,
		updateFileDataContentById
	} from '$lib/apis/files';
	import {
		getKnowledgeDocument,
		getKnowledgeDocumentVersion,
		isFallbackDocumentError,
		isKnowledgeDocumentConflictError,
		knowledgeFileContentUrl,
		listKnowledgeDocumentVersions,
		saveKnowledgeDocument,
		uploadKnowledgeDocumentImage,
		type KnowledgeDocument,
		type KnowledgeDocumentAttachment,
		type KnowledgeDocumentVersionSummary
	} from '$lib/apis/knowledge/documents';
	import FilePreview from '$lib/components/chat/FileNav/FilePreview.svelte';
	import FileCodeEditor from '$lib/components/chat/FileNav/FileCodeEditor.svelte';
	import MarkdownDocument from '$lib/components/chat/FileNav/MarkdownDocument.svelte';
	import KnowledgeDocumentEditor from './KnowledgeDocumentEditor.svelte';
	import DocumentAttachmentsPanel from './DocumentAttachmentsPanel.svelte';
	import DocumentVersionHistoryPanel from './DocumentVersionHistoryPanel.svelte';
	import {
		attachmentStatusLabel,
		countUnresolvedAttachments,
		effectiveAttachmentStatus,
		insertMarkdownImage,
		isMarkdownDocumentName,
		normalizeDocumentAttachments,
		reconcileDocumentAttachments,
		replaceAttachmentReference,
		resolveRenderedDocumentMarkdown
	} from './document-library';
	import { buildOfflineKnowledgeDocumentZip } from './document-zip';
	import Dropdown from '$lib/components/common/Dropdown.svelte';
	import DropdownMenu from '$lib/components/common/DropdownMenu.svelte';
	import DropdownSub from '$lib/components/common/DropdownSub.svelte';
	import AdjustmentsHorizontal from '$lib/components/icons/AdjustmentsHorizontal.svelte';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import ChevronLeft from '$lib/components/icons/ChevronLeft.svelte';
	import EllipsisHorizontal from '$lib/components/icons/EllipsisHorizontal.svelte';
	import { user, visibleControls, WEBUI_NAME } from '$lib/stores';
	import {
		canAttachMaterialFile,
		materialAskHref,
		stageMaterialAskRequest
	} from '$lib/components/chat/materialAsk';
	import {
		pageChromeState,
		restorePageChrome,
		togglePageNavigation,
		togglePageTopbar
	} from '$lib/utils/page-chrome';
	import PageTitle from '$lib/components/common/PageTitle.svelte';
	import { fileName, type KnowledgeFile, type ViewerState, newViewerState } from './types';
	import {
		clearSearchHighlight,
		highlightSearchInContainer,
		WORKSPACE_SEARCH_HIGHLIGHT
	} from '$lib/components/layout/Search/search-highlight';
	import { previewErrorKind } from '$lib/components/layout/Search/search-utils';

	export let file: KnowledgeFile;
	export let writeAccess = false;
	/** Optional knowledge base id supplied by the parent for the document API. */
	export let knowledgeId = '';
	export let mobile = false;
	export let state: ViewerState = newViewerState();
	export let onClose = () => {};
	export let onSaved = async () => {};
	export let saving = false;
	export let searchQuery = '';
	const i18n = getContext<any>('i18n');
	let zh = false;
	$: zh = String($i18n?.language ?? '')
		.toLowerCase()
		.startsWith('zh');
	const copy = (chinese: string, english: string) => (zh ? chinese : english);
	let expanded = false;
	let actionsOpen = false;
	const toggleExpanded = () => {
		prepareReadingLayerChange();
		expanded = !expanded;
	};
	let previewData: Record<string, any> = {};
	let rawImportedMarkdown: string | null = null;
	let loading = false;
	let indexedLoading = false;
	let previewError = '';
	let indexedError = '';
	let sourceToggle = false;
	let showRaw = false;
	let previewName = fileName(file);
	let request = 0;
	let originalLoaded = false;
	let controller: AbortController;
	let indexedController: AbortController;
	let objectUrl = '';
	let workbook: any = null;
	let selectedExcelSheet = '';
	let excelSheetNames: string[] = [];
	let indexedEditor: FileCodeEditor;
	let mounted = false;
	let readerRoot: HTMLDivElement;
	let searchKey = '';
	let searchTicket = 0;
	type DocumentServiceState = 'idle' | 'loading' | 'available' | 'fallback' | 'error';
	let docService: DocumentServiceState = 'idle';
	let docLoadGeneration = 0;
	let docInitKey = '';
	let docController: AbortController | null = null;
	let docImageController: AbortController | null = null;
	let docData: KnowledgeDocument | null = null;
	let docDraft = '';
	let docAttachments: KnowledgeDocumentAttachment[] = [];
	let docAttachmentUrls: Record<string, string> = {};
	let docFailedRefs: Record<string, boolean> = {};
	let ownedDocumentObjectUrls: string[] = [];
	let docEditing = false;
	let docSaving = false;
	let docUploading = false;
	let docRestoring = false;
	let docReloading = false;
	let docDownloadingZip = false;
	let docConflict = '';
	let docFallbackReason = '';
	let docSaveRequestId = '';
	let docSaveRequestKey = '';
	let activePanel: 'attachments' | 'history' | null = null;
	let repairInput: HTMLInputElement;
	let repairTarget: KnowledgeDocumentAttachment | null = null;
	let versions: KnowledgeDocumentVersionSummary[] = [];
	let versionsLoading = false;
	let versionsError = '';
	let versionsLoadedFor = '';
	let selectedVersion = '';
	let selectedVersionDoc: KnowledgeDocument | null = null;
	let selectedVersionLoading = false;
	let versionRequest = 0;
	let versionsRequest = 0;
	let name = fileName(file);
	let isMarkdownDoc = isMarkdownDocumentName(name);
	let displayName = name;
	let noOriginal = false;
	let legacyPreviewNeeded = true;
	let hasDocChanges = false;
	let unresolvedAttachmentCount = 0;
	let placeholderLabels = {
		missing: 'Image missing',
		ambiguous: 'Multiple image matches',
		unavailable: 'Image unavailable',
		loading: 'Loading image...'
	};
	let resolvedDocContent = '';
	$: name = fileName(file);
	$: isMarkdownDoc = isMarkdownDocumentName(name);
	$: displayName = docData?.filename || name;
	let canAskMaterial = false;
	$: canAskMaterial =
		!!file?.id &&
		!!knowledgeId &&
		!!$user?.id &&
		!saving &&
		canAttachMaterialFile({ visibleControls: $visibleControls, user: $user });
	const askMaterial = () => {
		if (!canAskMaterial) return;
		const staged = stageMaterialAskRequest({
			file,
			knowledgeId,
			userId: $user?.id,
			fileName: displayName
		});
		if (!staged) return;
		const href = materialAskHref(staged.ref);
		if (!href) return;
		actionsOpen = false;
		void goto(href);
	};
	// Single write point for the per-user file → knowledge base locator index,
	// alongside the `knowledge:<user>:<fileId>` reading key built below.
	$: if (mounted && knowledgeId && file?.id && $user?.id) {
		rememberReadingFileOwner(
			typeof localStorage !== 'undefined' ? localStorage : null,
			$user.id,
			String(file.id),
			String(knowledgeId),
			displayName
		);
	}
	$: noOriginal = file.has_original === false || !!state.originalUnavailable;
	$: legacyPreviewNeeded = !isMarkdownDoc || docService === 'fallback';
	$: hasDocChanges = !!docData && docDraft !== docData.content;
	$: unresolvedAttachmentCount = countUnresolvedAttachments(
		docAttachments,
		docAttachmentUrls,
		docFailedRefs
	);
	$: placeholderLabels = zh
		? {
				missing: '图片缺失',
				ambiguous: '图片匹配不唯一',
				unavailable: '图片不可用',
				loading: '图片加载中…'
			}
		: {
				missing: 'Image missing',
				ambiguous: 'Multiple image matches',
				unavailable: 'Image unavailable',
				loading: 'Loading image...'
			};
	$: resolvedDocContent = docData
		? resolveRenderedDocumentMarkdown({
				content: docData.content,
				attachments: docAttachments,
				attachmentUrls: docAttachmentUrls,
				failedRefs: docFailedRefs,
				labels: placeholderLabels
			})
		: '';
	$: if (
		mounted &&
		state.mode === 'indexed' &&
		state.indexed === null &&
		!indexedLoading &&
		!indexedError
	)
		loadIndexed();
	$: if (
		mounted &&
		state.mode === 'preview' &&
		!noOriginal &&
		legacyPreviewNeeded &&
		!originalLoaded &&
		!loading &&
		!previewError
	)
		loadOriginal();
	$: if (noOriginal) state.mode = 'indexed';
	$: if (mounted && isMarkdownDoc) {
		const key = `${knowledgeId}:${file.id ?? ''}`;
		if (key !== docInitKey) {
			docInitKey = key;
			void loadDocumentLibrary();
		}
	}

	const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
	const loadIndexed = async () => {
		indexedController?.abort();
		indexedController = new AbortController();
		const signal = indexedController.signal;
		indexedLoading = true;
		indexedError = '';
		try {
			const content = await getFileIndexedText(localStorage.token, file.id!, signal);
			if (!signal.aborted)
				state = {
					...state,
					indexed: content,
					draft: state.editing && state.indexed !== null ? state.draft : content
				};
		} catch (error) {
			if (!signal.aborted) {
				indexedError = message(error);
				toast.error($i18n.t('Failed to load file content.'));
			}
		} finally {
			if (!signal.aborted) indexedLoading = false;
		}
	};
	const selectSheet = async (sheet: string) => {
		const key = request;
		const { excelToTable } = await import('$lib/utils/excelToTable');
		const result = await excelToTable(workbook.Sheets[sheet]);
		if (key !== request) return;
		selectedExcelSheet = sheet;
		previewData = { fileOfficeHtml: DOMPurify.sanitize(result.html) };
	};
	const loadOriginal = async () => {
		controller?.abort();
		controller = new AbortController();
		const signal = controller.signal;
		const key = ++request;
		loading = true;
		previewError = '';
		previewData = {};
		rawImportedMarkdown = null;
		sourceToggle = false;
		if (objectUrl) URL.revokeObjectURL(objectUrl);
		objectUrl = '';
		try {
			const blob = await getFileBlobById(localStorage.token, file.id!, { signal });
			if (signal.aborted || key !== request) return;
			const mime = (file.meta?.content_type || blob.type).split(';')[0].toLowerCase();
			const ext = name.split('.').pop()?.toLowerCase() || '';
			const codeFile = isCodeFile(name);
			let data: Record<string, any>;
			previewName = name;
			if (mime === 'application/pdf' || ext === 'pdf')
				data = { filePdfData: await blob.arrayBuffer() };
			else if (ext === 'svg' || mime === 'image/svg+xml') {
				previewName = `${name}.svg`;
				data = { fileContent: await blob.text() };
				sourceToggle = true;
			} else if (mime.startsWith('image/') || /^(png|jpe?g|gif|webp|avif|bmp|ico)$/.test(ext)) {
				objectUrl = URL.createObjectURL(blob);
				data = { fileImageUrl: objectUrl };
			} else if (mime.startsWith('audio/') || /^(mp3|wav|ogg|m4a|flac)$/.test(ext)) {
				objectUrl = URL.createObjectURL(blob);
				data = { fileAudioUrl: objectUrl };
			} else if ((!codeFile && mime.startsWith('video/')) || /^(mp4|webm|mov)$/.test(ext)) {
				objectUrl = URL.createObjectURL(blob);
				data = { fileVideoUrl: objectUrl };
			} else if (ext === 'docx' || mime.includes('wordprocessingml'))
				data = { fileDocxData: await blob.arrayBuffer() };
			else if (ext === 'xlsx' || mime.includes('spreadsheetml')) {
				const XLSX = await import('xlsx');
				const bytes = await blob.arrayBuffer();
				if (signal.aborted || key !== request) return;
				workbook = XLSX.read(bytes, { type: 'array' });
				excelSheetNames = workbook.SheetNames;
				if (!excelSheetNames.length) throw new Error('This workbook has no sheets.');
				await selectSheet(excelSheetNames[0]);
				data = previewData;
			} else if (ext === 'pptx' || mime.includes('presentationml')) {
				const { pptxToImages } = await import('$lib/utils/pptxToHtml');
				const result = await pptxToImages(await blob.arrayBuffer());
				data = { fileOfficeSlides: result.images };
			} else if (ext === 'ppt' || mime === 'application/vnd.ms-powerpoint') {
				// LibreOffice converts legacy PPT server-side; the browser then uses
				// the same slide renderer as native PPTX.
				const { pptxToImages } = await import('$lib/utils/pptxToHtml');
				const previewBlob = await getFilePreviewBlobById(localStorage.token, file.id!, {
					signal
				});
				if (signal.aborted || key !== request) return;
				const result = await pptxToImages(await previewBlob.arrayBuffer());
				previewName = name.replace(/\.ppt$/i, '.pptx');
				if (previewName === name) previewName = `${name}.pptx`;
				data = { fileOfficeSlides: result.images };
			} else if (
				mime.startsWith('text/') ||
				codeFile ||
				/^(md|markdown|mdx|txt|csv|tsv|json|jsonc|jsonl|json5|html?|xml|ya?ml|toml|ini|log|py|js|ts|tsx|jsx|css|sh|sql|rs|go|java|c|cpp|h|ipynb)$/.test(
					ext
				) ||
				mime.includes('json')
			) {
				let text = await blob.text();
				if (
					(file.meta?.data as any)?.markdown_import?.version === 2 &&
					/\.(md|markdown|txt)$/i.test(name)
				) {
					rawImportedMarkdown = text;
					text = await renderAuthenticatedImportImages(text, async (id) =>
						blobToImageDataUrl(await getFileBlobById(localStorage.token, id, { signal }))
					);
				}
				data = { fileContent: text };
				if (mime === 'text/csv' && ext !== 'csv') previewName = `${name}.csv`;
				if (mime === 'text/html' && !/^html?$/.test(ext)) previewName = `${name}.html`;
				if (mime.includes('json') && !/^(json|jsonc|jsonl|json5|ipynb)$/.test(ext))
					previewName = `${name}.json`;
				sourceToggle = /\.(md|markdown|mdx|csv|tsv|json|jsonc|jsonl|json5|html?|svg|ipynb)$/i.test(
					previewName
				);
			} else throw new Error('Preview is not available for this file type.');
			if (signal.aborted || key !== request) return;
			previewData = data;
			originalLoaded = true;
		} catch (error) {
			if (!signal.aborted && key === request) {
				if (error instanceof FileContentError && error.status === 404)
					state = { ...state, originalUnavailable: true, mode: 'indexed' };
				else previewError = message(error);
			}
		} finally {
			if (!signal.aborted && key === request) loading = false;
		}
	};
	const download = async () => {
		try {
			const blob = await getFileBlobById(
				localStorage.token,
				file.id!,
				noOriginal ? { filename: name } : { attachment: true }
			);
			const url = URL.createObjectURL(blob);
			const link = document.createElement('a');
			link.href = url;
			link.download = noOriginal && !name.endsWith('.txt') ? `${name}.txt` : name;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch (error) {
			toast.error(message(error));
		}
	};
	const save = async () => {
		// Markdown documents are saved only through the document API (never indexed text).
		if (isMarkdownDoc) return;
		if (!writeAccess || saving || !state.editing || state.indexed === null) return;
		state.draft = indexedEditor?.getValue() ?? state.draft;
		saving = true;
		try {
			const result = await updateFileDataContentById(localStorage.token, file.id!, state.draft);
			state = { ...state, indexed: result.content, draft: result.content, editing: false };
			toast.success($i18n.t('File content updated successfully.'));
			await onSaved();
		} catch (error) {
			toast.error(message(error));
		} finally {
			saving = false;
		}
	};
	const revokeDocumentObjectUrls = () => {
		if (!ownedDocumentObjectUrls.length) return;
		ownedDocumentObjectUrls.forEach((url) => URL.revokeObjectURL(url));
		ownedDocumentObjectUrls = [];
	};
	const documentBusy = () =>
		docSaving || docUploading || docRestoring || docReloading || docDownloadingZip;
	const collectImagesFromTransfer = (transfer: DataTransfer | null | undefined): File[] => {
		if (!transfer) return [];
		const result: File[] = [];
		const seen = new Set<File>();
		const add = (item: File | null | undefined) => {
			if (!item || seen.has(item)) return;
			if (
				!item.type.startsWith('image/') &&
				!/\.(png|jpe?g|gif|webp|svg|bmp|avif|heic|heif)$/i.test(item.name || '')
			)
				return;
			seen.add(item);
			result.push(item);
		};
		for (const file of Array.from(transfer.files ?? [])) add(file);
		for (const item of Array.from(transfer.items ?? [])) {
			if (item.kind === 'file') add(item.getAsFile());
		}
		return result;
	};

	const enterDocFallback = (generation: number, reason: string) => {
		if (generation !== docLoadGeneration) return;
		docController?.abort();
		docImageController?.abort();
		revokeDocumentObjectUrls();
		docService = 'fallback';
		docFallbackReason = reason;
		docData = null;
		docDraft = '';
		docAttachments = [];
		docAttachmentUrls = {};
		docFailedRefs = {};
		docEditing = false;
		docConflict = '';
		docSaveRequestId = '';
		docSaveRequestKey = '';
		activePanel = null;
		versions = [];
		versionsLoadedFor = '';
		versionsError = '';
		versionsLoading = false;
		selectedVersion = '';
		selectedVersionDoc = null;
		selectedVersionLoading = false;
		repairTarget = null;
		previewError = '';
		previewData = {};
		rawImportedMarkdown = null;
		loading = false;
		originalLoaded = false;
		sourceToggle = false;
		indexedError = '';
		indexedLoading = false;
		if (objectUrl) {
			URL.revokeObjectURL(objectUrl);
			objectUrl = '';
		}
		originalLoaded = false;
		state = { ...state, mode: 'preview', indexed: null, draft: '', editing: false };
	};

	const loadDocumentAttachmentImages = async (
		generation: number,
		attachments: KnowledgeDocumentAttachment[]
	) => {
		docImageController?.abort();
		const controller = new AbortController();
		docImageController = controller;
		revokeDocumentObjectUrls();
		const initialUrls: Record<string, string> = {};
		const initialFailed: Record<string, boolean> = {};
		for (const attachment of attachments) {
			if (attachment.status === 'external') initialUrls[attachment.ref] = attachment.ref;
			if (attachment.status === 'ready' && !attachment.file_id)
				initialFailed[attachment.ref] = true;
		}
		docAttachmentUrls = initialUrls;
		docFailedRefs = initialFailed;
		const token = localStorage.token;
		const fileIdToUrl = new Map<string, string>();
		const ready = attachments.filter(
			(attachment) => attachment.status === 'ready' && !!attachment.file_id
		);
		await Promise.all(
			ready.map(async (attachment) => {
				const fileId = attachment.file_id!;
				let url = fileIdToUrl.get(fileId);
				if (!url) {
					try {
						const blob = await getFileBlobById(token, fileId, { signal: controller.signal });
						if (generation !== docLoadGeneration || controller.signal.aborted) return;
						url = URL.createObjectURL(blob);
						ownedDocumentObjectUrls = [...ownedDocumentObjectUrls, url];
						fileIdToUrl.set(fileId, url);
					} catch {
						if (generation !== docLoadGeneration || controller.signal.aborted) return;
						docFailedRefs = { ...docFailedRefs, [attachment.ref]: true };
						return;
					}
				}
				if (generation !== docLoadGeneration || controller.signal.aborted) return;
				docAttachmentUrls = { ...docAttachmentUrls, [attachment.ref]: url! };
			})
		);
	};

	const loadDocumentLibrary = async () => {
		const generation = ++docLoadGeneration;
		docController?.abort();
		const controller = new AbortController();
		docController = controller;
		docImageController?.abort();
		revokeDocumentObjectUrls();
		docData = null;
		docDraft = '';
		docAttachments = [];
		docAttachmentUrls = {};
		docFailedRefs = {};
		docEditing = false;
		docSaving = false;
		docUploading = false;
		docRestoring = false;
		docReloading = false;
		docDownloadingZip = false;
		docConflict = '';
		docFallbackReason = '';
		docSaveRequestId = '';
		docSaveRequestKey = '';
		activePanel = null;
		versions = [];
		versionsLoadedFor = '';
		versionsError = '';
		versionsLoading = false;
		selectedVersion = '';
		selectedVersionDoc = null;
		selectedVersionLoading = false;
		repairTarget = null;
		previewError = '';
		previewData = {};
		rawImportedMarkdown = null;
		loading = false;
		originalLoaded = false;
		sourceToggle = false;
		docService = 'loading';

		if (!knowledgeId || !file.id) {
			enterDocFallback(generation, copy('缺少知识库标识', 'Knowledge base id missing'));
			return;
		}

		try {
			const doc = await getKnowledgeDocument(localStorage.token, knowledgeId, file.id, {
				signal: controller.signal
			});
			if (generation !== docLoadGeneration) return;
			docData = doc;
			docDraft = doc.content;
			docAttachments = normalizeDocumentAttachments(doc.attachments);
			docService = 'available';
			docConflict = '';
			state = { ...state, mode: 'preview' };
			void loadDocumentAttachmentImages(generation, docAttachments);
		} catch (error) {
			if (generation !== docLoadGeneration) return;
			if (
				controller.signal.aborted ||
				(error instanceof DOMException && error.name === 'AbortError')
			)
				return;
			if (isFallbackDocumentError(error)) {
				if (searchQuery.trim() && previewErrorKind(error) === 'revoked') {
					docFallbackReason = copy(
						'文档不存在或访问权限已撤销。',
						'This document is no longer available or access was revoked.'
					);
					docService = 'error';
				} else {
					enterDocFallback(generation, message(error));
				}
			} else {
				docFallbackReason = message(error);
				docService = 'error';
			}
		}
	};

	const togglePanel = (panel: 'attachments' | 'history') => {
		if (!docData || docService !== 'available') return;
		activePanel = activePanel === panel ? null : panel;
		if (activePanel === 'history') void loadDocumentVersions();
	};

	const loadDocumentVersions = async (force = false) => {
		if (!docData || !knowledgeId || !file.id) return;
		const key = `${docData.version}:${file.id}`;
		if (!force && versionsLoadedFor === key) return;
		const ticket = ++versionsRequest;
		versionsLoading = true;
		versionsError = '';
		try {
			const response = await listKnowledgeDocumentVersions(
				localStorage.token,
				knowledgeId,
				file.id
			);
			if (ticket !== versionsRequest) return;
			versions = response.items;
			versionsLoadedFor = key;
		} catch (error) {
			if (ticket !== versionsRequest) return;
			versions = [];
			versionsError = message(error);
		} finally {
			if (ticket === versionsRequest) versionsLoading = false;
		}
	};

	const selectDocumentVersion = async (version: string) => {
		if (!docData || !knowledgeId || !file.id) return;
		selectedVersion = version;
		selectedVersionDoc = null;
		selectedVersionLoading = true;
		const ticket = ++versionRequest;
		try {
			const doc = await getKnowledgeDocumentVersion(
				localStorage.token,
				knowledgeId,
				file.id,
				version
			);
			if (ticket !== versionRequest) return;
			selectedVersionDoc = doc;
		} catch (error) {
			if (ticket !== versionRequest) return;
			selectedVersionDoc = null;
			versionsError = message(error);
		} finally {
			if (ticket === versionRequest) selectedVersionLoading = false;
		}
	};

	const reloadLatestDocument = async (keepDraft = false) => {
		if (!knowledgeId || !file.id || docService !== 'available') return;
		if (documentBusy()) return;
		docReloading = true;
		const generation = docLoadGeneration;
		docController?.abort();
		const controller = new AbortController();
		docController = controller;
		try {
			const latest = await getKnowledgeDocument(localStorage.token, knowledgeId, file.id, {
				signal: controller.signal
			});
			if (generation !== docLoadGeneration) return;
			const preserve = keepDraft && docEditing;
			docData = latest;
			if (preserve) {
				docAttachments = reconcileDocumentAttachments(docDraft, latest.attachments, docAttachments);
				docEditing = true;
			} else {
				docDraft = latest.content;
				docAttachments = normalizeDocumentAttachments(latest.attachments);
				docEditing = false;
				docSaveRequestId = '';
				docSaveRequestKey = '';
			}
			docConflict = '';
			docService = 'available';
			versionsLoadedFor = '';
			const nextGeneration = ++docLoadGeneration;
			await loadDocumentAttachmentImages(nextGeneration, docAttachments);
			toast.success(copy('已载入最新文档版本', 'Loaded the latest document version'));
		} catch (error) {
			if (generation !== docLoadGeneration) return;
			if (error instanceof DOMException && error.name === 'AbortError') return;
			toast.error(message(error));
		} finally {
			docReloading = false;
		}
	};

	const startEditing = () => {
		if (!writeAccess || docService !== 'available' || !docData || documentBusy()) return;
		docDraft = docData.content;
		docConflict = '';
		docSaveRequestId = '';
		docSaveRequestKey = '';
		docEditing = true;
	};

	const cancelEditing = () => {
		if (documentBusy()) return;
		if (
			hasDocChanges &&
			typeof window !== 'undefined' &&
			typeof window.confirm === 'function' &&
			!window.confirm(copy('放弃未保存的修改？', 'Discard unsaved changes?'))
		)
			return;
		docEditing = false;
		docConflict = '';
		docDraft = docData?.content ?? '';
		docAttachments = normalizeDocumentAttachments(docData?.attachments);
		docSaveRequestId = '';
		docSaveRequestKey = '';
		if (docService === 'available' && docData) {
			void loadDocumentAttachmentImages(++docLoadGeneration, docAttachments);
		}
	};

	const handleDocInput = (value: string) => {
		docDraft = value;
	};

	const saveDocument = async () => {
		if (
			!writeAccess ||
			docService !== 'available' ||
			!docData ||
			!knowledgeId ||
			!file.id ||
			!docEditing ||
			docConflict ||
			documentBusy()
		)
			return;
		const key = `${docData.version}\n${docDraft}`;
		if (docSaveRequestKey !== key || !docSaveRequestId) {
			docSaveRequestKey = key;
			docSaveRequestId = uuidv4();
		}
		docSaving = true;
		try {
			const saved = await saveKnowledgeDocument(localStorage.token, knowledgeId, file.id, {
				content: docDraft,
				expectedVersion: docData.version,
				requestId: docSaveRequestId
			});
			docData = saved;
			docDraft = saved.content;
			docAttachments = normalizeDocumentAttachments(saved.attachments);
			docEditing = false;
			docConflict = '';
			docSaveRequestId = '';
			docSaveRequestKey = '';
			versionsLoadedFor = '';
			selectedVersion = '';
			selectedVersionDoc = null;
			const generation = ++docLoadGeneration;
			await loadDocumentAttachmentImages(generation, docAttachments);
			if (activePanel === 'history') await loadDocumentVersions(true);
			toast.success(copy('文档已保存', 'Document saved'));
			try {
				await onSaved();
			} catch (error) {
				toast.error(message(error));
			}
		} catch (error) {
			if (isKnowledgeDocumentConflictError(error)) {
				docConflict =
					error.message ||
					copy(
						'文档已在其他位置修改，请处理冲突。',
						'The document changed elsewhere; resolve the conflict.'
					);
				toast.error(copy('保存冲突，草稿已保留', 'Save conflict; your draft was kept'));
			} else {
				toast.error(message(error));
			}
		} finally {
			docSaving = false;
		}
	};

	const restoreSelectedVersion = async (version: string) => {
		if (
			!writeAccess ||
			docService !== 'available' ||
			!docData ||
			!knowledgeId ||
			!file.id ||
			!selectedVersionDoc ||
			selectedVersion !== version ||
			documentBusy() ||
			docConflict
		)
			return;
		if (version === docData.version) return;
		if (
			docEditing &&
			hasDocChanges &&
			typeof window !== 'undefined' &&
			typeof window.confirm === 'function' &&
			!window.confirm(
				copy(
					'恢复该版本会覆盖当前草稿，继续吗？',
					'Restoring this version replaces your draft. Continue?'
				)
			)
		)
			return;
		docRestoring = true;
		try {
			const restored = await saveKnowledgeDocument(localStorage.token, knowledgeId, file.id, {
				content: selectedVersionDoc.content,
				expectedVersion: docData.version,
				requestId: uuidv4()
			});
			docData = restored;
			docDraft = restored.content;
			docAttachments = normalizeDocumentAttachments(restored.attachments);
			docEditing = false;
			docConflict = '';
			docSaveRequestId = '';
			docSaveRequestKey = '';
			versionsLoadedFor = '';
			selectedVersion = '';
			selectedVersionDoc = null;
			const generation = ++docLoadGeneration;
			await loadDocumentAttachmentImages(generation, docAttachments);
			if (activePanel === 'history') await loadDocumentVersions(true);
			toast.success(copy('已恢复所选版本', 'Restored the selected version'));
			try {
				await onSaved();
			} catch (error) {
				toast.error(message(error));
			}
		} catch (error) {
			if (isKnowledgeDocumentConflictError(error)) {
				docConflict =
					error.message ||
					copy(
						'文档已在其他位置修改，请处理冲突。',
						'The document changed elsewhere; resolve the conflict.'
					);
				toast.error(copy('恢复冲突，当前草稿已保留', 'Restore conflict; your draft was kept'));
			} else {
				toast.error(message(error));
			}
		} finally {
			docRestoring = false;
		}
	};

	const uploadEditorFiles = async (files: File[], selection: { start: number; end: number }) => {
		if (!files.length) return;
		if (!writeAccess) {
			toast.error(copy('没有编辑权限', 'No write access'));
			return;
		}
		if (docService !== 'available' || !docData || !knowledgeId || !file.id) return;
		if (docConflict) {
			toast.error(
				copy('请先处理冲突，再插入图片。', 'Resolve the conflict before inserting images.')
			);
			return;
		}
		if (documentBusy()) return;
		const images = files.filter(
			(item) =>
				item.type.startsWith('image/') ||
				/\.(png|jpe?g|gif|webp|svg|bmp|avif|heic|heif)$/i.test(item.name || '')
		);
		if (!images.length) {
			toast.error(copy('仅支持插入图片文件', 'Only image files can be inserted'));
			return;
		}
		const generation = docLoadGeneration;
		docUploading = true;
		let cursor = { start: selection.start, end: selection.end };
		let inserted = 0;
		try {
			for (const image of images) {
				try {
					const uploaded = await uploadKnowledgeDocumentImage({
						token: localStorage.token,
						knowledgeId,
						file: image,
						documentFilename: docData.filename || name,
						directoryId: file.directory_id ?? null
					});
					if (generation !== docLoadGeneration) return;
					const attachment: KnowledgeDocumentAttachment = {
						ref: uploaded.url,
						file_id: uploaded.fileId,
						alt: image.name || uploaded.filename,
						status: 'ready'
					};
					const objectUrl = URL.createObjectURL(image);
					ownedDocumentObjectUrls = [...ownedDocumentObjectUrls, objectUrl];
					docAttachmentUrls = { ...docAttachmentUrls, [attachment.ref]: objectUrl };
					const result = insertMarkdownImage(
						docDraft,
						cursor.start,
						cursor.end,
						image.name || uploaded.filename,
						uploaded.url
					);
					docDraft = result.content;
					cursor = { start: result.selectionStart, end: result.selectionEnd };
					docAttachments = [...docAttachments, attachment];
					inserted += 1;
				} catch (error) {
					toast.error(message(error));
				}
			}
			if (inserted > 0) {
				toast.success(
					zh
						? `已插入 ${inserted} 张图片`
						: `Inserted ${inserted} ${inserted === 1 ? 'image' : 'images'}`
				);
			}
		} finally {
			docUploading = false;
		}
	};

	const requestRepair = (attachment: KnowledgeDocumentAttachment) => {
		if (!writeAccess || docService !== 'available' || !docData || documentBusy()) return;
		if (docConflict) {
			toast.error(
				copy('请先处理冲突，再修补图片。', 'Resolve the conflict before repairing images.')
			);
			return;
		}
		repairTarget = attachment;
		repairInput?.click();
	};

	const handleRepairPicked = async (event: Event) => {
		const input = event.currentTarget as HTMLInputElement;
		const picked = Array.from(input.files ?? []).find(
			(item) =>
				item.type.startsWith('image/') ||
				/\.(png|jpe?g|gif|webp|svg|bmp|avif|heic|heif)$/i.test(item.name || '')
		);
		input.value = '';
		const attachment = repairTarget;
		repairTarget = null;
		if (!picked || !attachment) return;
		if (
			!writeAccess ||
			docService !== 'available' ||
			!docData ||
			!knowledgeId ||
			!file.id ||
			documentBusy() ||
			docConflict
		)
			return;
		const generation = docLoadGeneration;
		docUploading = true;
		try {
			const uploaded = await uploadKnowledgeDocumentImage({
				token: localStorage.token,
				knowledgeId,
				file: picked,
				documentFilename: docData.filename || name,
				directoryId: file.directory_id ?? null
			});
			if (generation !== docLoadGeneration) return;
			const oldRef = attachment.ref;
			docDraft = replaceAttachmentReference(docDraft, attachment, uploaded.url);
			const objectUrl = URL.createObjectURL(picked);
			ownedDocumentObjectUrls = [...ownedDocumentObjectUrls, objectUrl];
			const nextUrls = { ...docAttachmentUrls };
			delete nextUrls[oldRef];
			nextUrls[uploaded.url] = objectUrl;
			docAttachmentUrls = nextUrls;
			const nextFailed = { ...docFailedRefs };
			delete nextFailed[oldRef];
			docFailedRefs = nextFailed;
			docAttachments = docAttachments.map((item) =>
				item === attachment || item.ref === oldRef
					? {
							ref: uploaded.url,
							file_id: uploaded.fileId,
							alt: attachment.alt || uploaded.filename,
							status: 'ready'
						}
					: item
			);
			if (!docEditing) docEditing = true;
			toast.success(copy('已替换图片，保存后生效', 'Image replaced; save to apply'));
		} catch (error) {
			toast.error(message(error));
		} finally {
			docUploading = false;
		}
	};

	const downloadOfflineZip = async () => {
		if (docService !== 'available' || !docData || !file.id || docDownloadingZip) return;
		docDownloadingZip = true;
		try {
			const content = docEditing ? docDraft : docData.content;
			const relevantAttachments = reconcileDocumentAttachments(content, docAttachments, []);
			const result = await buildOfflineKnowledgeDocumentZip({
				filename: docData.filename || name,
				content,
				attachments: relevantAttachments,
				loadBlob: async (fileId) => {
					try {
						return await getFileBlobById(localStorage.token, fileId);
					} catch {
						return null;
					}
				}
			});
			const blob = new Blob([result.bytes as unknown as BlobPart], {
				type: 'application/zip'
			});
			const url = URL.createObjectURL(blob);
			const link = document.createElement('a');
			link.href = url;
			const zipName = result.markdownFilename.replace(/\.[^.]+$/, '') || 'document';
			link.download = `${zipName}.zip`;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
			if (result.missing.length) {
				toast.warning(
					zh
						? `离线包已下载，${result.missing.length} 张缺失图片未包含`
						: `Offline zip downloaded without ${result.missing.length} missing ${result.missing.length === 1 ? 'image' : 'images'}`
				);
			} else {
				toast.success(copy('离线包已下载', 'Offline zip downloaded'));
			}
		} catch (error) {
			toast.error(message(error));
		} finally {
			docDownloadingZip = false;
		}
	};

	const handleReaderDragOver = (event: DragEvent) => {
		if (!(isMarkdownDoc && docService === 'available' && docData)) return;
		const types = Array.from(event.dataTransfer?.types ?? []);
		if (types.includes('Files')) event.preventDefault();
	};

	const handleReaderDrop = (event: DragEvent) => {
		if (!(isMarkdownDoc && docService === 'available' && docData)) return;
		const files = collectImagesFromTransfer(event.dataTransfer);
		if (!files.length) return;
		event.preventDefault();
		event.stopPropagation();
		if (!writeAccess) {
			toast.error(copy('没有编辑权限', 'No write access'));
			return;
		}
		if (!docEditing) {
			toast.error(
				copy('请先点击“编辑原文”后再拖入图片', 'Choose “Edit source” before dropping images')
			);
			return;
		}
		if (docConflict) {
			toast.error(
				copy('请先处理冲突，再插入图片。', 'Resolve the conflict before inserting images.')
			);
			return;
		}
		void uploadEditorFiles(files, { start: docDraft.length, end: docDraft.length });
	};
	onMount(() => {
		mounted = true;
	});
	const applySearchHighlight = async () => {
		const ticket = ++searchTicket;
		const query = searchQuery.trim();
		if (!query) {
			clearSearchHighlight(WORKSPACE_SEARCH_HIGHLIGHT);
			return;
		}
		await tick();
		await tick();
		if (ticket !== searchTicket || !mounted || !readerRoot) return;
		const container =
			readerRoot.querySelector<HTMLElement>('.document-markdown') ??
			readerRoot.querySelector<HTMLElement>('.file-reader__content');
		if (container) {
			highlightSearchInContainer(container, query, WORKSPACE_SEARCH_HIGHLIGHT);
		}
	};
	$: if (mounted) {
		const nextSearchKey = `${searchQuery}\0${docService}\0${docData?.version ?? ''}\0${
			docData?.content?.length ?? 0
		}\0${state.mode}\0${originalLoaded}\0${indexedLoading}`;
		if (nextSearchKey !== searchKey) {
			searchKey = nextSearchKey;
			void applySearchHighlight();
		}
	}
	onDestroy(() => {
		++request;
		++docLoadGeneration;
		++versionRequest;
		++versionsRequest;
		++searchTicket;
		clearSearchHighlight(WORKSPACE_SEARCH_HIGHLIGHT);
		controller?.abort();
		indexedController?.abort();
		docController?.abort();
		docImageController?.abort();
		revokeDocumentObjectUrls();
		if (objectUrl) URL.revokeObjectURL(objectUrl);
	});
</script>

<svelte:window
	on:keydown|capture={(e) => {
		if (expanded && e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			e.stopImmediatePropagation();
			toggleExpanded();
		}
	}}
/>
<!-- LICENSE covers this Open WebUI browser-title identifier.
	Do not alter, remove, obscure, or replace it except as LICENSE permits:
	https://docs.openwebui.com/license. -->
<PageTitle title={`${name} / ${$WEBUI_NAME}`} />
<div
	bind:this={readerRoot}
	data-qy-paper="material"
	use:focusLayer={expanded}
	class:reader-expanded={expanded}
	role={expanded ? 'dialog' : undefined}
	aria-modal={expanded ? true : undefined}
	aria-label={expanded ? name : undefined}
	class="file-reader qy-file-reader flex h-full min-h-0 min-w-0 flex-1 flex-col"
	on:dragover={handleReaderDragOver}
	on:drop={handleReaderDrop}
>
	<input
		bind:this={repairInput}
		type="file"
		accept="image/*"
		hidden
		on:change={handleRepairPicked}
	/>
	<div
		class="file-reader__toolbar qy-reader-toolbar flex min-h-8 shrink-0 flex-wrap items-center gap-x-1 gap-y-0.5 px-2.5 py-1 text-xs"
	>
		{#if mobile}<button
				type="button"
				aria-label={$i18n.t('Back to files')}
				class="file-reader__back flex min-h-8 shrink-0 items-center gap-1 whitespace-nowrap pr-1 text-gray-500"
				on:click={onClose}><ChevronLeft className="size-3.5" />{$i18n.t('Back')}</button
			>{/if}
		<span class="file-reader__name min-w-0 flex-1 text-gray-500" title={name}>{name}</span>
		<div class="file-reader__actions flex flex-wrap items-center gap-0.5">
			<button
				type="button"
				class="file-reader__action shrink-0 rounded px-2 py-1"
				aria-label={$i18n.t(expanded ? 'Exit full screen' : 'Full screen')}
				aria-pressed={expanded}
				on:click={toggleExpanded}>{$i18n.t(expanded ? 'Exit full screen' : 'Full screen')}</button
			>
			<MaterialNotes
				{knowledgeId}
				fileId={file.id ?? ''}
				fileName={displayName}
				fileMeta={file.meta ?? null}
				{mobile}
				unsavedDraft={docEditing && hasDocChanges}
			/>
			{#if $qyShellState.ready && (expanded || !$qyShellState.visible)}
				<span class="qy-reader-appearance qy-file-reader__appearance">
					<Appearance />
				</span>
			{/if}
			{#if isMarkdownDoc && docService === 'available' && docData}
				<button
					type="button"
					class="file-reader__action file-reader__action--muted hidden shrink-0 rounded px-1 py-0.5 sm:inline-flex"
					aria-pressed={activePanel === 'attachments'}
					on:click={() => togglePanel('attachments')}
					>{copy('附件', 'Attachments')}{#if docAttachments.length}<span class="file-reader__count">
							{docAttachments.length}</span
						>{/if}{#if unresolvedAttachmentCount > 0}<span
							class="file-reader__badge"
							title={copy('待处理图片', 'Images needing attention')}
						>
							{unresolvedAttachmentCount}</span
						>{/if}</button
				>
				<button
					type="button"
					class="file-reader__action file-reader__action--muted hidden shrink-0 rounded px-1 py-0.5 sm:inline-flex"
					aria-pressed={activePanel === 'history'}
					on:click={() => togglePanel('history')}>{copy('历史', 'History')}</button
				>
				{#if writeAccess}
					{#if docEditing}
						<button
							type="button"
							class="file-reader__action file-reader__action--muted flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-normal transition disabled:opacity-60"
							disabled={documentBusy()}
							on:click={cancelEditing}>{copy('取消', 'Cancel')}</button
						>
						<button
							type="button"
							class="file-reader__action file-reader__action--primary flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-normal transition disabled:opacity-60"
							disabled={documentBusy() || !!docConflict}
							on:click={saveDocument}
							>{copy('保存', 'Save')}{#if docSaving}<Spinner className="size-3" />{/if}</button
						>
					{:else}
						<button
							type="button"
							class="file-reader__action file-reader__action--muted flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-normal transition disabled:opacity-60"
							disabled={documentBusy()}
							on:click={startEditing}>{copy('编辑原文', 'Edit source')}</button
						>
					{/if}
				{/if}
			{:else}
				{#if !noOriginal && (originalLoaded || previewError)}<button
						type="button"
						class="file-reader__action file-reader__action--muted shrink-0 rounded px-1 py-0.5 {state.mode ===
						'preview'
							? ''
							: 'text-gray-400'}"
						aria-pressed={state.mode === 'preview'}
						on:click={() => (state.mode = 'preview')}>{$i18n.t('Preview')}</button
					>{/if}
				<button
					type="button"
					class="file-reader__action file-reader__action--muted shrink-0 rounded px-1 py-0.5 {state.mode ===
					'indexed'
						? ''
						: 'text-gray-400'}"
					aria-pressed={state.mode === 'indexed'}
					on:click={() => (state.mode = 'indexed')}>{$i18n.t('Indexed text')}</button
				>
				{#if writeAccess && !isMarkdownDoc}
					{#if state.editing}
						<button
							type="button"
							class="file-reader__action file-reader__action--muted flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-normal transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-60 dark:text-gray-400 dark:hover:bg-gray-850 dark:hover:text-white"
							disabled={saving}
							on:click={() => (state = { ...state, draft: state.indexed ?? '', editing: false })}
							>{$i18n.t('Cancel')}</button
						>
						<button
							type="button"
							class="file-reader__action flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-gray-900 px-2.5 text-xs font-normal text-white transition hover:bg-black disabled:opacity-60 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white"
							disabled={saving || state.indexed === null}
							on:click={save}
						>
							{$i18n.t('Save')}{#if saving}<Spinner className="size-3" />{/if}
						</button>
					{:else}
						<button
							type="button"
							class="file-reader__action file-reader__action--muted flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-normal transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-60 dark:text-gray-400 dark:hover:bg-gray-850 dark:hover:text-white"
							on:click={() => {
								state = { ...state, mode: 'indexed', editing: true, draft: state.indexed ?? '' };
							}}>{$i18n.t('Edit')}</button
						>
					{/if}
				{/if}
			{/if}
			<Dropdown bind:show={actionsOpen} closeOnSelect align="end"
				><button
					type="button"
					data-viewer-actions-trigger
					aria-label={$i18n.t('File actions')}
					class="shrink-0 p-1 text-gray-500"><EllipsisHorizontal className="size-3.5" /></button
				>
				<div slot="content">
					<DropdownMenu className="reader-menu min-w-[10.625rem]"
						>{#if isMarkdownDoc && docService === 'available' && docData}
							<div class="sm:hidden" data-mobile-doc-panels>
								<button
									type="button"
									data-mobile-attachments
									aria-pressed={activePanel === 'attachments'}
									on:click={() => {
										togglePanel('attachments');
										actionsOpen = false;
									}}>{copy('附件', 'Attachments')}{#if docAttachments.length}<span
											class="file-reader__count">{docAttachments.length}</span
										>{/if}</button
									>
								<button
									type="button"
									data-mobile-history
									aria-pressed={activePanel === 'history'}
									on:click={() => {
										togglePanel('history');
										actionsOpen = false;
									}}>{copy('历史', 'History')}</button
									>
								<hr class="border-base-100 dark:border-base-800" />
							</div>
						{/if}
						{#if canAskMaterial}
							<button
								type="button"
								class="min-h-9"
								data-viewer-ask-material
								data-testid="file-ask-material"
								on:click={askMaterial}>{copy('就此提问', 'Ask about this material')}</button
							>
						{/if}
						<button type="button" on:click={download}>{$i18n.t('Download')}</button
						>{#if isMarkdownDoc && docService === 'available' && docData}
							<button type="button" disabled={docDownloadingZip} on:click={downloadOfflineZip}
								>{copy('下载离线包 (ZIP)', 'Download offline zip')}{#if docDownloadingZip}
									<Spinner className="size-3" />{/if}</button
							>
							<button
								type="button"
								disabled={docReloading}
								on:click={() => reloadLatestDocument(docEditing && hasDocChanges)}
								>{docEditing && hasDocChanges
									? copy('保留草稿并载入最新', 'Keep draft & load latest')
									: copy('重新载入最新', 'Reload latest')}</button
							>
							<hr class="border-base-100 dark:border-base-800" />
						{/if}
						{#if legacyPreviewNeeded && state.mode === 'preview' && !noOriginal}<button
								type="button"
								on:click={loadOriginal}>{$i18n.t('Reload preview')}</button
							>{/if}
						{#if state.mode === 'preview' && sourceToggle}<button
								type="button"
								on:click={() => (showRaw = !showRaw)}
								>{showRaw ? $i18n.t('Rendered preview') : $i18n.t('View source')}</button
							>{/if}
						<hr class="border-base-100 dark:border-base-800" />
						<DropdownSub closeOnSelect contentClass="reader-menu select-none z-50">
							<button
								type="button"
								slot="trigger"
								class="flex h-[1.6875rem] min-h-9 w-full cursor-pointer items-center gap-2 rounded-xl bg-transparent px-2 text-[0.8125rem] hover:text-base-900 dark:hover:text-base-100"
							>
								<AdjustmentsHorizontal className="size-3.5" strokeWidth="2" />
								<div class="flex items-center">{$i18n.t('Page layout')}</div>
							</button>
							<button
								type="button"
								class="min-h-9"
								aria-pressed={$pageChromeState.topHidden}
								on:click={() => {
									togglePageTopbar();
									actionsOpen = false;
								}}
								>{$i18n.t(
									$pageChromeState.topHidden ? 'Show page toolbar' : 'Hide page toolbar'
								)}</button
							>
							<button
								type="button"
								class="min-h-9"
								aria-pressed={$pageChromeState.sideHidden}
								on:click={() => {
									togglePageNavigation();
									actionsOpen = false;
								}}
								>{$i18n.t(
									$pageChromeState.sideHidden ? 'Show navigation' : 'Hide navigation'
								)}</button
							>
							<button
								type="button"
								class="min-h-9"
								on:click={() => {
									restorePageChrome();
									actionsOpen = false;
								}}>{$i18n.t('Restore page layout')}</button
							>
						</DropdownSub></DropdownMenu
					>
				</div></Dropdown
			>
		</div>
	</div>
	<div class="file-reader__workspace">
		<div class="file-reader__content">
			{#if isMarkdownDoc && docService !== 'fallback'}
				{#if docService === 'error'}
					<div class="p-4 text-sm" role="alert">
						<p>{docFallbackReason}</p>
						<button class="min-h-10 underline" type="button" on:click={loadDocumentLibrary}
							>{$i18n.t('Retry')}</button
						>
					</div>
				{:else if docService === 'available' && docData}
					{#if docConflict}
						<div class="file-reader__banner" role="alert">
							<p class="file-reader__banner-text">{docConflict}</p>
							<div class="file-reader__banner-actions">
								{#if docEditing}
									<button
										type="button"
										class="file-reader__action file-reader__action--muted"
										disabled={documentBusy()}
										on:click={() => reloadLatestDocument(true)}
										>{copy('保留草稿并载入最新', 'Keep draft & load latest')}</button
									>
									<button
										type="button"
										class="file-reader__action file-reader__action--muted"
										disabled={documentBusy()}
										on:click={() => reloadLatestDocument(false)}
										>{copy('放弃草稿并载入最新', 'Discard draft & load latest')}</button
									>
								{:else}
									<button
										type="button"
										class="file-reader__action file-reader__action--muted"
										disabled={documentBusy()}
										on:click={() => reloadLatestDocument(false)}
										>{copy('载入最新版本', 'Load latest version')}</button
									>
								{/if}
							</div>
						</div>
					{/if}
					{#if docEditing}
						<KnowledgeDocumentEditor
							value={docDraft}
							readOnly={!writeAccess || docSaving || docRestoring || !!docConflict}
							saving={docSaving}
							uploading={docUploading}
							onInput={handleDocInput}
							onFiles={uploadEditorFiles}
							onSave={saveDocument}
						/>
					{:else}
						<MarkdownDocument
							content={resolvedDocContent}
							id={docData.file_id || file.id || 'knowledge-document'}
							path={displayName}
							readingKey={`knowledge:${$user?.id ?? 'anon'}:${file.id ?? name}`}
							skipStoredRestore={!!searchQuery.trim()}
						/>
					{/if}
				{:else}
					<div class="file-reader__doc-loading p-4" role="status" aria-live="polite">
						<Spinner className="size-4" />
						<span>{copy('正在加载文档…', 'Loading document…')}</span>
					</div>
				{/if}
			{:else}
				{#if isMarkdownDoc && docService === 'fallback'}
					<div class="file-reader__notice" role="status" title={docFallbackReason}>
						{copy(
							'文档编辑服务不可用，正在以只读旧版预览打开；Markdown 保存已停用。',
							'Document editing service unavailable; showing the read-only legacy preview. Markdown saving is disabled.'
						)}
					</div>
				{/if}
				{#if state.mode === 'preview'}
					{#if previewError}<div class="p-4 text-xs text-gray-500">
							<p role="alert">{previewError}</p>
							<button class="mt-2" type="button" on:click={loadOriginal}>{$i18n.t('Retry')}</button>
						</div>
					{:else}<FilePreview
							selectedFile={previewName}
							readingKey={`knowledge:${$user?.id ?? 'anon'}:${file.id ?? name}`}
							skipStoredRestore={!!searchQuery.trim()}
							fileLoading={loading || !originalLoaded}
							{...previewData}
							{...showRaw && rawImportedMarkdown !== null
								? { fileContent: rawImportedMarkdown }
								: {}}
							readOnly
							allowScripts={false}
							bind:showRaw
							{selectedExcelSheet}
						/>{/if}
				{:else if indexedLoading}<div class="p-4"><Spinner className="size-4" /></div>
				{:else if indexedError}<div class="p-4 text-xs">
						<p role="alert">{indexedError}</p>
						<button type="button" on:click={loadIndexed}>{$i18n.t('Retry')}</button>
					</div>
				{:else if state.indexed !== null}
					<div class="min-h-0 flex-1">
						<FileCodeEditor
							bind:this={indexedEditor}
							bind:value={state.draft}
							filePath="indexed.txt"
							ariaLabel={$i18n.t('File content')}
							placeholder={state.editing ? $i18n.t('Add content here') : ''}
							readOnly={!writeAccess || !state.editing || saving}
							onSave={save}
						/>
					</div>
					{#if !state.indexed && !state.editing}<p class="px-3 py-2 text-xs text-gray-500">
							{$i18n.t('No content found')}
						</p>{/if}
				{/if}
			{/if}
		</div>
		{#if isMarkdownDoc && docService === 'available' && docData && activePanel}
			<aside class="file-reader__panel">
				{#if activePanel === 'attachments'}
					<DocumentAttachmentsPanel
						attachments={docAttachments}
						attachmentUrls={docAttachmentUrls}
						failedRefs={docFailedRefs}
						readOnly={!writeAccess}
						busy={documentBusy()}
						onRepair={requestRepair}
						onClose={() => (activePanel = null)}
					/>
				{:else if activePanel === 'history'}
					<DocumentVersionHistoryPanel
						{versions}
						loading={versionsLoading}
						error={versionsError}
						{selectedVersion}
						selectedDocument={selectedVersionDoc}
						loadingVersion={selectedVersionLoading}
						restoring={docRestoring}
						currentVersion={docData.version}
						readOnly={!writeAccess || !!docConflict}
						onSelect={selectDocumentVersion}
						onRestore={restoreSelectedVersion}
						onClose={() => (activePanel = null)}
					/>
				{/if}
			</aside>
		{/if}
	</div>
</div>

<style>
	.file-reader {
		--mist-ink: var(--owui-paper-ink);
		--mist-muted: var(--owui-paper-muted);
		--mist-accent: var(--owui-paper-link);
		--mist-accent-text: var(--owui-paper-link);
		--mist-border: var(--owui-paper-border);
		--mist-document-ink: var(--owui-paper-ink);
		--mist-document-muted: var(--owui-paper-muted);
		--mist-document-shadow: none;
		background-color: var(--owui-paper-bg, #f8f1e6) !important;
		background-image: none !important;
		color: var(--owui-paper-ink, #0b1118);
	}
	.file-reader__workspace {
		display: flex;
		flex: 1;
		min-height: 0;
		min-width: 0;
	}
	.file-reader__content {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
		overflow: hidden;
	}
	.file-reader__content :global(.document-reader),
	.file-reader__content :global(.knowledge-doc-editor) {
		flex: 1;
		min-height: 0;
		min-width: 0;
	}
	.file-reader__panel {
		display: flex;
		flex: 0 0 20rem;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
		max-width: 34%;
		overflow: hidden;
		border-left: 1px solid var(--owui-paper-border, rgb(85 65 40 / 0.16));
		background-color: var(--owui-paper-bg-soft, #fcf7ef);
	}
	.file-reader__banner,
	.file-reader__notice {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem 0.65rem;
		margin: 0.55rem 0.75rem 0;
		padding: 0.5rem 0.65rem;
		border: 1px solid color-mix(in srgb, #b45309 40%, transparent);
		border-radius: 0.65rem;
		background: color-mix(in srgb, #fef3c7 78%, transparent);
		color: #5b3a06;
		font-size: 0.76rem;
		line-height: 1.45;
		overflow-wrap: anywhere;
	}
	.file-reader__banner-text {
		flex: 1 1 12rem;
		margin: 0;
	}
	.file-reader__banner-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}
	.file-reader__banner .file-reader__action {
		border-color: color-mix(in srgb, #b45309 35%, transparent);
		color: #5b3a06;
	}
	.file-reader__doc-loading {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		font-size: 0.78rem;
		color: var(--owui-paper-muted, #4d5d6e);
	}
	.file-reader__notice {
		border-color: var(--owui-paper-border, rgb(85 65 40 / 0.16));
		background: var(--owui-paper-bg-soft, #fcf7ef);
		color: var(--owui-paper-muted, #4d5d6e);
	}
	.file-reader__count {
		opacity: 0.8;
		font-variant-numeric: tabular-nums;
	}
	.file-reader__badge {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1.05rem;
		border-radius: 999px;
		background: color-mix(in srgb, #b45309 18%, transparent);
		color: #7c2d12;
		font-size: 0.65rem;
		font-weight: 700;
	}
	.file-reader__action--primary {
		background: var(--owui-paper-toolbar-ink, #0b1118);
		color: var(--owui-paper-toolbar-bg, #f1e9db);
	}
	.file-reader__toolbar {
		--mist-ink: var(--owui-paper-toolbar-ink);
		--mist-muted: var(--owui-paper-toolbar-muted);
		--mist-accent: var(--owui-paper-toolbar-link);
		--mist-accent-text: var(--owui-paper-toolbar-link);
		--mist-border: var(--owui-paper-toolbar-border);
		--mist-document-ink: var(--owui-paper-toolbar-ink);
		--mist-document-muted: var(--owui-paper-toolbar-muted);
		background-color: var(--owui-paper-toolbar, #f1e9db) !important;
		border-bottom: 1px solid var(--owui-paper-toolbar-border, rgb(85 65 40 / 0.16));
		color: var(--owui-paper-toolbar-muted, #4d5d6e);
	}
	.file-reader__name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--owui-paper-toolbar-muted, #4d5d6e);
		font-size: 0.8125rem;
		line-height: 1.35;
	}
	.file-reader__back {
		color: var(--owui-paper-toolbar-ink, #0b1118) !important;
		border-radius: 0.5rem;
		transition: background-color 120ms ease;
	}
	.file-reader__back:hover {
		background: color-mix(in srgb, var(--owui-paper-toolbar-link, #1d4ed8) 9%, transparent);
	}
	.file-reader__action {
		min-height: 2rem;
		border: 1px solid transparent;
		border-radius: 0.55rem;
		line-height: 1.2;
		transition:
			background-color 120ms ease,
			border-color 120ms ease,
			color 120ms ease;
	}
	.file-reader__action--muted {
		color: var(--owui-paper-toolbar-muted, #4d5d6e);
	}
	.file-reader__action[aria-pressed] {
		color: var(--owui-paper-toolbar-muted, #4d5d6e);
	}
	.file-reader__action[aria-pressed]:hover {
		background: color-mix(in srgb, var(--owui-paper-toolbar-link, #1d4ed8) 9%, transparent);
		color: var(--owui-paper-toolbar-ink, #0b1118);
	}
	.file-reader__action[aria-pressed='true'] {
		border-color: color-mix(
			in srgb,
			var(--owui-paper-toolbar-link, #1d4ed8) 38%,
			var(--owui-paper-toolbar-border, rgb(85 65 40 / 0.16))
		);
		background: color-mix(in srgb, var(--owui-paper-toolbar-link, #1d4ed8) 11%, transparent);
		color: var(--owui-paper-toolbar-ink, #0b1118);
		font-weight: 600;
	}
	.file-reader__action:focus-visible,
	.file-reader__back:focus-visible {
		outline: 2px solid var(--owui-paper-toolbar-link, #1d4ed8);
		outline-offset: 2px;
	}
	@media (max-width: 760px) {
		.file-reader__workspace {
			position: relative;
		}
		.file-reader__panel {
			position: absolute;
			inset: 0;
			z-index: 20;
			flex: 1 1 auto;
			width: 100%;
			max-width: none;
			border-left: 0;
		}
	}
	@media (max-width: 640px) {
		.file-reader__toolbar {
			padding-block: 0.35rem;
		}
		.file-reader__name {
			flex: 1 1 6rem;
			white-space: normal;
			display: -webkit-box;
			-webkit-line-clamp: 2;
			line-clamp: 2;
			-webkit-box-orient: vertical;
			overflow-wrap: anywhere;
			line-height: 1.45;
			padding-inline: 0.25rem;
			font-size: 0.8125rem;
			color: var(--owui-paper-toolbar-ink, #0b1118);
		}
		.file-reader__actions {
			width: 100%;
			gap: 0.25rem;
		}
		.file-reader__action {
			min-height: 36px !important;
			padding-inline: 0.55rem;
		}
		.file-reader__back {
			min-height: 36px !important;
			min-width: 36px !important;
		}
		.file-reader__toolbar button[aria-label] {
			min-height: 36px !important;
			min-width: 36px !important;
		}
	}
	.reader-expanded {
		position: fixed;
		inset: 0;
		box-sizing: border-box;
		width: 100vw;
		height: 100dvh !important;
		padding-top: env(safe-area-inset-top);
		padding-bottom: env(safe-area-inset-bottom);
		z-index: 999;
		background-color: var(--owui-paper-bg, #f8f1e6) !important;
		background-image: none !important;
		color: var(--owui-paper-ink, #0b1118);
	}
	:global(::highlight(workspace-search-match)) {
		background-color: color-mix(in srgb, #f59e0b 38%, transparent);
		color: inherit;
	}
</style>
