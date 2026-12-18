<script lang="ts">
	import { getContext, onDestroy, onMount, tick } from 'svelte';
	import { getPageContext } from '$lib/utils/page';
	const { goto, url: pageUrl } = getPageContext();
	import { beforeNavigate } from '$app/navigation';
	import { mobile } from '$lib/stores';
	import { getKnowledgeDocument } from '$lib/apis/knowledge/documents';
	import { previewErrorKind } from '$lib/components/layout/Search/search-utils';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import Files from './Files.svelte';
	import FileViewer from './FileViewer.svelte';
	import AddContentMenu from './AddContentMenu.svelte';
	import DocumentsHealthPanel from './DocumentsHealthPanel.svelte';
	import { createBilingual } from '$lib/utils/bilingual';
	import ResizableSidePanel from '$lib/components/common/ResizableSidePanel.svelte';
	import Dropdown from '$lib/components/common/Dropdown.svelte';
	import DropdownMenu from '$lib/components/common/DropdownMenu.svelte';
	import ConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import Search from '$lib/components/icons/Search.svelte';
	import AdjustmentsHorizontal from '$lib/components/icons/AdjustmentsHorizontal.svelte';
	import ArrowUpCircle from '$lib/components/icons/ArrowUpCircle.svelte';
	import { newViewerState, type KnowledgeFile, type KnowledgeDirectory } from './types';

	export let knowledge: { id: string; name: string; write_access?: boolean };
	export let transfers: KnowledgeFile[] = [];
	export let syncing: string | null = null;
	export let onUpload: (
		type: string,
		parent: string | null,
		breadcrumbs: KnowledgeDirectory[]
	) => void = () => {};
	export let onSync = () => {};
	export let onReset = () => {};
	export let onViewerChange: (open: boolean) => void = () => {};
	const i18n = getContext<any>('i18n');
	$: copy = createBilingual($i18n.language);
	let tree: Files;
	let selected: KnowledgeFile | null = null;
	let state = newViewerState();
	let saving = false;
	let width = 280;
	let query = '';
	let inputQuery = '';
	let includeContent = false;
	let viewOption: string | null = null;
	let sortKey = 'updated_at';
	let direction = 'desc';
	let debounce: ReturnType<typeof setTimeout>;
	let showDiscard = false;
	let pendingAction: (() => void | Promise<void>) | null = null;
	let allowNavigation = false;
	let mobileListEl: HTMLDivElement | null = null;
	let listScrollTop = 0;
	let viewerOpen = false;
	let showHealth = false;
	let mounted = false;
	let deepLinkKey: string | null = null;
	let deepLinkQuery = '';
	let deepLinkTargetFileId = '';
	let deepLinkLoading = false;
	let deepLinkError = '';
	let deepLinkToken = 0;

	export const openHealth = () => {
		showHealth = true;
	};
	const clearQueryParams = (keys: string[]) => {
		const current = $pageUrl;
		if (!keys.some((key) => current.searchParams.has(key))) return;
		const next = new URL(current);
		for (const key of keys) next.searchParams.delete(key);
		void goto(`${next.pathname}${next.search}${next.hash}`, {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
	};
	const openDeepLink = async () => {
		const fileId = ($pageUrl.searchParams.get('file') ?? '').trim();
		const search = ($pageUrl.searchParams.get('search') ?? '').trim();
		const token = ++deepLinkToken;
		deepLinkQuery = search;
		deepLinkTargetFileId = '';
		deepLinkError = '';
		deepLinkLoading = false;
		if (!fileId) return;

		const known = tree?.findFileById?.(fileId);
		if (known) {
			deepLinkTargetFileId = known.id ?? fileId;
			selected = known;
			state = newViewerState();
			return;
		}

		deepLinkLoading = true;
		try {
			const document = await getKnowledgeDocument(localStorage.token, knowledge.id, fileId);
			if (token !== deepLinkToken) return;
			const filename = document.filename || fileId;
			deepLinkTargetFileId = fileId;
			selected = { id: fileId, filename, name: filename };
			state = newViewerState();
		} catch (error) {
			if (token !== deepLinkToken) return;
			deepLinkError =
				previewErrorKind(error) === 'revoked'
					? copy(
							'该文档不存在或访问权限已撤销。',
							'This document is no longer available or access was revoked.'
						)
					: copy('暂时无法加载该文档，请重试。', 'Could not load this document. Please try again.');
		} finally {
			if (token === deepLinkToken) deepLinkLoading = false;
		}
	};
	const retryDeepLink = () => void openDeepLink();
	const backToFiles = () => {
		deepLinkToken += 1;
		deepLinkLoading = false;
		deepLinkError = '';
		deepLinkQuery = '';
		deepLinkTargetFileId = '';
		clearQueryParams(['file', 'search']);
	};
	$: if (mounted) {
		const nextKey = `${$pageUrl.searchParams.get('file') ?? ''}\n${$pageUrl.searchParams.get('search') ?? ''}`;
		if (nextKey !== deepLinkKey) {
			deepLinkKey = nextKey;
			void openDeepLink();
		}
	}
	onMount(() => {
		mounted = true;
	});

	const openFromHealth = (fileId: string, filename: string) => {
		showHealth = false;
		const known = tree?.findFileById?.(fileId);
		const file = known ?? ({ id: fileId, filename, name: filename } as KnowledgeFile);
		guard(() => {
			captureListScroll();
			selected = file;
			state = newViewerState();
		});
	};
	$: if (viewerOpen !== ($mobile && !!selected)) {
		viewerOpen = $mobile && !!selected;
		onViewerChange(viewerOpen);
	}
	$: dirty = state.editing && state.indexed !== null && state.draft !== state.indexed;
	$: if (!query) inputQuery = '';

	export const refresh = async () => {
		await tree?.refresh();
	};
	export const clearRemovedSelection = (ids?: string[]) => {
		if (selected && (!ids || ids.includes(selected.id!))) {
			selected = null;
			state = newViewerState();
		}
	};
	export const guard = (action: () => void | Promise<void>) => {
		if (saving) return;
		if (dirty) {
			pendingAction = action;
			showDiscard = true;
		} else action();
	};
	const captureListScroll = () => {
		const list = mobileListEl?.querySelector<HTMLElement>('[data-files-scroll]');
		if (list) listScrollTop = list.scrollTop;
	};
	const restoreListScroll = async () => {
		await tick();
		const list = mobileListEl?.querySelector<HTMLElement>('[data-files-scroll]');
		if (list) list.scrollTop = listScrollTop;
	};
	const select = (file: KnowledgeFile) => {
		if (file.id === selected?.id) return;
		guard(() => {
			captureListScroll();
			selected = file;
			state = newViewerState();
			deepLinkQuery = '';
			deepLinkTargetFileId = '';
			clearQueryParams(['file', 'search']);
		});
	};
	const close = () =>
		guard(() => {
			selected = null;
			state = newViewerState();
			deepLinkQuery = '';
			deepLinkTargetFileId = '';
			clearQueryParams(['file', 'search']);
			void restoreListScroll();
		});
	const changed = (file?: KnowledgeFile, removed?: string[]) => {
		if (file && file.id === selected?.id) selected = file;
		else if (removed?.includes(selected?.id || '')) {
			selected = null;
			state = newViewerState();
		}
	};
	beforeNavigate((navigation) => {
		if (allowNavigation || (!dirty && !saving)) return;
		navigation.cancel();
		if (!navigation.willUnload && navigation.to && !saving)
			guard(() => {
				allowNavigation = true;
				goto(navigation.to!.url.href).finally(() => (allowNavigation = false));
			});
	});
	onDestroy(() => {
		mounted = false;
		deepLinkToken += 1;
		clearTimeout(debounce);
		onViewerChange(false);
	});
</script>

<ConfirmDialog
	bind:show={showDiscard}
	title={$i18n.t('Discard unsaved changes?')}
	on:confirm={() => {
		const action = pendingAction;
		pendingAction = null;
		state = { ...state, editing: false, draft: state.indexed || '' };
		action?.();
	}}
	on:cancel={() => (pendingAction = null)}
/>
{#snippet deepLinkStatus()}
	<div
		class="flex h-full min-h-0 w-full flex-col items-center justify-center gap-2 p-4 text-center text-xs mist-text-muted"
	>
		{#if deepLinkLoading}
			<Spinner className="size-4" />
			<span role="status">{$i18n.t('Loading document…')}</span>
		{:else}
			<p role="alert">{deepLinkError}</p>
			<div class="flex flex-wrap justify-center gap-3">
				<button type="button" class="underline" on:click={retryDeepLink}>{$i18n.t('Retry')}</button>
				<button type="button" class="underline" on:click={backToFiles}
					>{$i18n.t('Back to files')}</button
				>
			</div>
		{/if}
	</div>
{/snippet}

{#if $mobile}
	<div
		data-knowledge-browser-shell
		class="flex h-full min-h-0 w-full flex-col overflow-hidden rounded-2xl border border-gray-100/80 bg-gray-50/60 dark:border-white/[0.04] dark:bg-white/[0.03]"
	>
		{#if selected && !deepLinkLoading && !deepLinkError}
			<div class="flex h-full min-h-0 w-full">{@render viewer()}</div>
		{:else if deepLinkLoading || deepLinkError}
			{@render deepLinkStatus()}
		{:else}
			<div class="h-full min-h-0 w-full" bind:this={mobileListEl}>{@render sidebar()}</div>
		{/if}
	</div>
{:else}
	<div
		data-knowledge-browser-shell
		class="flex h-full min-h-0 overflow-hidden rounded-2xl border border-gray-100/80 bg-gray-50/60 dark:border-white/[0.04] dark:bg-white/[0.03]"
	>
		<ResizableSidePanel
			open
			side="left"
			bind:width
			minWidth={220}
			maxWidth={480}
			minSiblingWidth={320}
			className="min-h-0"
			resizerId="knowledge-files-resizer">{@render sidebar()}</ResizableSidePanel
		>{@render viewer()}
	</div>
{/if}

{#snippet sidebar()}
	<div data-knowledge-browser class="flex h-full min-h-0 w-full flex-col">
		<div class="flex shrink-0 items-center p-1.5">
			<Search className="mx-1 size-3.5 shrink-0 text-gray-400" /><input
				aria-label={$i18n.t('Search Collection')}
				placeholder={$i18n.t('Search Collection')}
				bind:value={inputQuery}
				class="h-7 min-w-0 flex-1 bg-transparent px-1 text-xs outline-none"
				on:input={() => {
					clearTimeout(debounce);
					debounce = setTimeout(() => (query = inputQuery.trim()), 300);
				}}
			/>
			<Dropdown align="end"
				><button
					type="button"
					aria-label={$i18n.t('Filter and sort')}
					class="flex h-7 w-6 shrink-0 items-center justify-center px-1 text-gray-500"
					><AdjustmentsHorizontal className="size-3.5" /></button
				>
				<div slot="content">
					<DropdownMenu className="min-w-44">
						<!-- Previous label: {$i18n.t('File content')} -->
						<button
							type="button"
							role="menuitemcheckbox"
							aria-checked={includeContent}
							on:click={() => (includeContent = !includeContent)}
							>{includeContent ? '✓ ' : ''}{$i18n.t('Search file content')}</button
						>
						<hr class="border-gray-100 dark:border-gray-800" />
						{#each [{ value: null, label: $i18n.t('All') }, { value: 'created', label: $i18n.t('Created by you') }, { value: 'shared', label: $i18n.t('Shared with you') }] as option}<button
								type="button"
								role="menuitemradio"
								aria-checked={viewOption === option.value}
								on:click={() => (viewOption = option.value)}
								>{viewOption === option.value ? '✓ ' : ''}{option.label}</button
							>{/each}
						<hr class="border-gray-100 dark:border-gray-800" />
						{#each [{ value: 'name', label: $i18n.t('Name') }, { value: 'created_at', label: $i18n.t('Created') }, { value: 'updated_at', label: $i18n.t('Updated') }] as option}<button
								type="button"
								role="menuitemradio"
								aria-checked={sortKey === option.value}
								on:click={() => (sortKey = option.value)}
								>{sortKey === option.value ? '✓ ' : ''}{option.label}</button
							>{/each}
						<button
							type="button"
							on:click={() => (direction = direction === 'asc' ? 'desc' : 'asc')}
							>{direction === 'asc' ? $i18n.t('Ascending') : $i18n.t('Descending')}</button
						>
						<!-- Previous labels: {$i18n.t('Asc')} {$i18n.t('Desc')} -->
					</DropdownMenu>
				</div></Dropdown
			>
			<button
				type="button"
				title={copy('文档健康检查', 'Document health check')}
				aria-label={copy('文档健康检查', 'Document health check')}
				class="flex h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-gray-200 px-1.5 text-xs text-gray-600 transition hover:bg-gray-100/60 hover:text-gray-900 sm:h-7 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800/60 dark:hover:text-gray-100"
				on:click={() => (showHealth = true)}
			>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.6"
					class="size-3.5 shrink-0"
				>
					<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />
					<path d="M9 12l2 2 4-4" />
				</svg>
				<span class="hidden sm:inline">{copy('健康', 'Health')}</span>
			</button>
			{#if knowledge.write_access}<button
					type="button"
					class="flex h-7 shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-1.5 text-xs text-gray-600 transition hover:bg-gray-100/60 hover:text-gray-900 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800/60 dark:hover:text-gray-100"
					title={$i18n.t('Upload files to this knowledge base')}
					on:click={() => onUpload('files', null, [])}
				>
					<ArrowUpCircle className="size-3.5" strokeWidth="1.8" />
					<span class="hidden sm:inline">{$i18n.t('Upload')}</span>
				</button>

				<AddContentMenu
					onUpload={(data: { type: string }) => {
						if (data.type === 'new_directory') {
							query = '';
							tree.createDirectory();
						} else onUpload(data.type, null, []);
					}}
					onSync={() => guard(onSync)}
					onReset={() => guard(onReset)}
				/>{/if}
		</div>
		{#if knowledge.write_access && !syncing}
			<p class="mist-text-muted truncate px-3 pb-1 text-[0.6875rem]">
				{$i18n.t('Drop files here, or use Upload')}
			</p>
		{/if}
		{#if syncing}<p class="px-3 py-1 text-xs mist-text-muted">{syncing}</p>{/if}
		<Files
			bind:this={tree}
			{knowledge}
			{transfers}
			bind:query
			{includeContent}
			{viewOption}
			{sortKey}
			{direction}
			selectedFileId={selected?.id || null}
			onSelect={select}
			{onUpload}
			onChanged={changed}
			{guard}
		/>
	</div>
{/snippet}
{#snippet viewer()}
	{#if deepLinkLoading || deepLinkError}
		{@render deepLinkStatus()}
	{:else if selected}{#key selected.id}<FileViewer
				file={selected}
				knowledgeId={knowledge.id}
				writeAccess={!!knowledge.write_access && !syncing}
				mobile={$mobile}
				searchQuery={selected.id === deepLinkTargetFileId ? deepLinkQuery : ''}
				bind:state
				bind:saving
				onClose={close}
				onSaved={refresh}
			/>{/key}
	{:else}<div
			class="flex min-w-0 flex-1 items-center justify-center bg-[var(--mist-canvas)] text-xs mist-text-muted"
		>
			{$i18n.t('Select a file to preview')}
		</div>{/if}
{/snippet}

{#if showHealth}
	<DocumentsHealthPanel
		knowledgeId={knowledge.id}
		knowledgeName={knowledge.name}
		onClose={() => (showHealth = false)}
		onOpenDocument={openFromHealth}
	/>
{/if}
