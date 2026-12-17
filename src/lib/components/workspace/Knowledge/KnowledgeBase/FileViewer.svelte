<script lang="ts">
	import { focusLayer } from '$lib/components/common/focusLayer';
	import { prepareReadingLayerChange } from '$lib/reading/anchor';
	import {
		blobToImageDataUrl,
		renderAuthenticatedImportImages
	} from '$lib/components/notes/markdown-import';
	import { getContext, onDestroy, onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import DOMPurify from 'dompurify';
	import { isCodeFile } from '$lib/utils/codeHighlight';
	import {
		FileContentError,
		getFileBlobById,
		getFileIndexedText,
		getFilePreviewBlobById,
		updateFileDataContentById
	} from '$lib/apis/files';
	import FilePreview from '$lib/components/chat/FileNav/FilePreview.svelte';
	import FileCodeEditor from '$lib/components/chat/FileNav/FileCodeEditor.svelte';
	import Dropdown from '$lib/components/common/Dropdown.svelte';
	import DropdownMenu from '$lib/components/common/DropdownMenu.svelte';
	import DropdownSub from '$lib/components/common/DropdownSub.svelte';
	import AdjustmentsHorizontal from '$lib/components/icons/AdjustmentsHorizontal.svelte';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import ChevronLeft from '$lib/components/icons/ChevronLeft.svelte';
	import EllipsisHorizontal from '$lib/components/icons/EllipsisHorizontal.svelte';
	import { user, WEBUI_NAME } from '$lib/stores';
	import {
		pageChromeState,
		restorePageChrome,
		togglePageNavigation,
		togglePageTopbar
	} from '$lib/utils/page-chrome';
	import PageTitle from '$lib/components/common/PageTitle.svelte';
	import { fileName, type KnowledgeFile, type ViewerState, newViewerState } from './types';

	export let file: KnowledgeFile;
	export let writeAccess = false;
	export let mobile = false;
	export let state: ViewerState = newViewerState();
	export let onClose = () => {};
	export let onSaved = async () => {};
	export let saving = false;
	const i18n = getContext<any>('i18n');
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
	$: name = fileName(file);
	$: noOriginal = file.has_original === false || !!state.originalUnavailable;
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
		!originalLoaded &&
		!loading &&
		!previewError
	)
		loadOriginal();
	$: if (noOriginal) state.mode = 'indexed';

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
	onMount(() => {
		mounted = true;
	});
	onDestroy(() => {
		++request;
		controller?.abort();
		indexedController?.abort();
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
	use:focusLayer={expanded}
	class:reader-expanded={expanded}
	role={expanded ? 'dialog' : undefined}
	aria-modal={expanded ? true : undefined}
	aria-label={expanded ? name : undefined}
	class="file-reader flex h-full min-h-0 min-w-0 flex-1 flex-col"
>
	<div
		class="file-reader__toolbar flex min-h-8 shrink-0 flex-wrap items-center gap-x-1 gap-y-0.5 px-2.5 py-1 text-xs"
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
				on:click={toggleExpanded}
				>{$i18n.t(expanded ? 'Exit full screen' : 'Full screen')}</button
			>
			{#if !noOriginal && (originalLoaded || previewError)}<button
					type="button"
					class="file-reader__action file-reader__action--muted shrink-0 rounded px-1 py-0.5 {state.mode === 'preview'
						? ''
						: 'text-gray-400'}"
					aria-pressed={state.mode === 'preview'}
					on:click={() => (state.mode = 'preview')}>{$i18n.t('Preview')}</button
				>{/if}
			<button
				type="button"
				class="file-reader__action file-reader__action--muted shrink-0 rounded px-1 py-0.5 {state.mode === 'indexed'
					? ''
					: 'text-gray-400'}"
				aria-pressed={state.mode === 'indexed'}
				on:click={() => (state.mode = 'indexed')}>{$i18n.t('Indexed text')}</button
			>
			{#if writeAccess}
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
			<Dropdown bind:show={actionsOpen} closeOnSelect align="end"
				><button type="button" aria-label={$i18n.t('File actions')} class="shrink-0 p-1 text-gray-500"
					><EllipsisHorizontal className="size-3.5" /></button
				>
				<div slot="content">
					<DropdownMenu
						className="reader-menu min-w-[10.625rem]"
						><button type="button" on:click={download}>{$i18n.t('Download')}</button
						>{#if state.mode === 'preview' && !noOriginal}<button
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
								>{$i18n.t($pageChromeState.topHidden ? 'Show page toolbar' : 'Hide page toolbar')}</button
							>
							<button
								type="button"
								class="min-h-9"
								aria-pressed={$pageChromeState.sideHidden}
								on:click={() => {
									togglePageNavigation();
									actionsOpen = false;
								}}
								>{$i18n.t($pageChromeState.sideHidden ? 'Show navigation' : 'Hide navigation')}</button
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
	{#if state.mode === 'preview'}
		{#if previewError}<div class="p-4 text-xs text-gray-500">
				<p role="alert">{previewError}</p>
				<button class="mt-2" type="button" on:click={loadOriginal}>{$i18n.t('Retry')}</button>
			</div>
		{:else}<FilePreview
				selectedFile={previewName}
				readingKey={`knowledge:${$user?.id ?? 'anon'}:${file.id ?? name}`}
				fileLoading={loading || !originalLoaded}
				{...previewData}
				{...showRaw && rawImportedMarkdown !== null ? { fileContent: rawImportedMarkdown } : {}}
				readOnly
				allowScripts={false}
				bind:showRaw
				{excelSheetNames}
				{selectedExcelSheet}
				onSheetChange={selectSheet}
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
	@media (max-width: 640px) {
		.file-reader__toolbar {
			padding-block: 0.35rem;
		}
		.file-reader__name {
			flex: 1 1 6rem;
			white-space: normal;
			display: -webkit-box;
			-webkit-line-clamp: 2;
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
</style>
