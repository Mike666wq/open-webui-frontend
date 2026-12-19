<script lang="ts">
	import '$lib/styles/qiyue-studio.css';
	import { withListFocus } from '$lib/utils/listFocus';
	import type { WorkspaceContext } from '$lib/types';
	import { getPageContext } from '$lib/utils/page';
	const { goto } = getPageContext();

	import CommentsDropdown from '$lib/components/comments/CommentsDropdown.svelte';
	import type { CommentsRequest } from '$lib/components/comments/CommentsPanel.svelte';
	let listElement: HTMLElement;
	let comments: CommentsRequest | null = null;
	import WorkspaceAccessModal from './common/WorkspaceAccessModal.svelte';
	let accessModal: WorkspaceAccessModal;
	import dayjs from 'dayjs';
	import relativeTime from 'dayjs/plugin/relativeTime';
	dayjs.extend(relativeTime);

	import { toast } from 'svelte-sonner';
	import { onMount, getContext, tick, onDestroy } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';

	const i18n = getContext<Writable<i18nType>>('i18n');
	const { workspaceCounts } = getContext<WorkspaceContext>('workspace');
	$: copy = createBilingual($i18n.language);

	import { WEBUI_NAME, user } from '$lib/stores';
	import { searchKnowledgeBases, deleteKnowledgeById } from '$lib/apis/knowledge';
	import { createBilingual } from '$lib/utils/bilingual';
	import { describeApiError } from '$lib/utils/api-error';
	import {
		fetchPortableKnowledgeArchive,
		triggerBlobDownload
	} from '$lib/documents/portable-export';
	import DocumentWorkspaceNav from './Knowledge/DocumentWorkspaceNav.svelte';
	import KnowledgeArchiveRestore from './Knowledge/KnowledgeArchiveRestore.svelte';
	import { mergeKnowledgePage } from './Knowledge/knowledge-pagination';

	import { capitalizeFirstLetter } from '$lib/utils';

	import DeleteConfirmDialog from '../common/ConfirmDialog.svelte';
	import ItemMenu from './Knowledge/ItemMenu.svelte';
	import KnowledgeEditor from './Knowledge/KnowledgeEditor.svelte';
	import Badge from '../common/Badge.svelte';
	import ChevronDown from '../icons/ChevronDown.svelte';
	import ChevronUp from '../icons/ChevronUp.svelte';
	import Modal from '../common/Modal.svelte';
	import Search from '../icons/Search.svelte';
	import Spinner from '../common/Spinner.svelte';
	import Tooltip from '../common/Tooltip.svelte';
	import ProfilePreview from '$lib/components/channel/Messages/Message/ProfilePreview.svelte';
	import ProfileImage from '$lib/components/chat/Messages/ProfileImage.svelte';
	import XMark from '../icons/XMark.svelte';
	import ViewSelector from './common/ViewSelector.svelte';
	import TagSelector from './common/TagSelector.svelte';
	import Loader from '../common/Loader.svelte';

	type KnowledgeListItem = {
		id: string;
		name: string;
		description?: string;
		updated_at: number;
		file_count?: number;
		write_access?: boolean;
		access_grants?: { id: string }[];
		meta?: any;
		user?: {
			name?: string;
			email?: string;
		};
	};

	export let showCreateOnMount = false;
	export let createModalCloseHref = '';

	let loaded = false;
	let showDeleteConfirm = false;
	let showCreateModal = false;
	let exportingIds = new Set<string>();
	let exportProgressById: Record<string, string> = {};
	const exportControllers = new Map<string, AbortController>();
	onDestroy(() => {
		for (const controller of exportControllers.values()) controller.abort();
		exportControllers.clear();
	});
	// A shared knowledge base is recycled only after its members are warned.
	let confirmSharedDelete = false;
	let deleteFailure = '';
	let tagsContainerElement: HTMLDivElement;

	let selectedItem: KnowledgeListItem | null = null;

	let page = 1;
	let query = '';
	let searchDebounceTimer: ReturnType<typeof setTimeout>;
	let searchController: AbortController;
	let viewOption = '';
	let sourceOption = '';
	$: hasFilters = Boolean(query || viewOption || sourceOption);

	let sortKey = 'updated_at';
	let sortDirection = 'desc';

	let items: KnowledgeListItem[] | null = null;
	let total: number | null = null;

	let allItemsLoaded = false;
	let itemsLoading = false;
	let itemsError = '';

	$: canCreate = $user?.role === 'admin' || !!$user?.permissions?.workspace?.knowledge;

	const handleSearchInput = () => {
		searchController?.abort();
		itemsLoading = true;
		clearTimeout(searchDebounceTimer);
		searchDebounceTimer = setTimeout(() => {
			init();
		}, 300);
	};

	onDestroy(() => {
		searchController?.abort();
		clearTimeout(searchDebounceTimer);
	});

	$: if (
		loaded &&
		viewOption !== undefined &&
		sourceOption !== undefined &&
		sortKey !== undefined &&
		sortDirection !== undefined
	) {
		init();
	}

	const setSortKey = (key: string) => {
		if (sortKey === key) {
			sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
		} else {
			sortKey = key;
			sortDirection = key === 'updated_at' ? 'desc' : 'asc';
		}
	};

	const reset = () => {
		page = 1;
		allItemsLoaded = false;
		itemsLoading = false;
		itemsError = '';
	};

	const loadMoreItems = async () => {
		if (allItemsLoaded || itemsLoading) return;
		page += 1;
		await getItemsPage();
	};

	const retryKnowledgeLoad = () => {
		if (Array.isArray(items) && items.length > 0) {
			void getItemsPage();
		} else {
			void init();
		}
	};

	const init = async () => {
		if (!loaded) return;

		reset();
		await getItemsPage();
	};

	const getItemsPage = async () => {
		clearTimeout(searchDebounceTimer);
		searchController?.abort();
		searchController = new AbortController();
		const { signal } = searchController;

		itemsLoading = true;
		itemsError = '';
		let res: Awaited<ReturnType<typeof searchKnowledgeBases>> = null;
		try {
			res = await searchKnowledgeBases(
				localStorage.token,
				query,
				viewOption,
				page,
				sourceOption,
				sortKey,
				sortDirection,
				signal
			);
		} catch (error) {
			if (!signal.aborted) {
				itemsError = describeApiError(
					error,
					copy('加载知识库失败，请重试。', 'Could not load knowledge bases. Please try again.')
				);
			}
		}

		if (signal.aborted) return null;

		if (itemsError) {
			itemsLoading = false;
			return null;
		}

		if (res) {
			total = res.total;
			workspaceCounts.update((counts) => ({ ...counts, knowledge: total }));
			const pageItems: KnowledgeListItem[] = res.items ?? [];
			const merged = mergeKnowledgePage(items, pageItems, res.total, page);
			items = merged.items;
			allItemsLoaded = merged.allItemsLoaded;
		}

		itemsLoading = false;
		return res;
	};

	const deleteHandler = async (item: KnowledgeListItem | null) => {
		if (!item) return;
		deleteFailure = '';

		const res = await deleteKnowledgeById(
			localStorage.token,
			item.id,
			confirmSharedDelete
		).catch((e) => {
			const detail = e as { reason?: string; items?: { reasons?: string[] }[] };
			const shared = detail?.items?.some((entry) =>
				entry.reasons?.includes('shared_confirmation_required')
			);
			deleteFailure = shared
				? $i18n.t(
						'This knowledge base is shared. Confirm that deleting it affects all members before continuing.'
					)
				: (detail?.reason ?? `${e}`);
			showDeleteConfirm = true;
			return null;
		});

		if (res) {
			toast.success($i18n.t('Knowledge deleted successfully.'));
			await init();
		}
	};

	const closeCreateModal = async () => {
		showCreateModal = false;

		if (createModalCloseHref) {
			await goto(createModalCloseHref);
		}
	};

	const exportHandler = async (item: KnowledgeListItem) => {
		if (exportingIds.has(item.id) || item.meta?.source === 'external') return;
		const controller = new AbortController();
		exportControllers.set(item.id, controller);
		exportingIds = new Set(exportingIds).add(item.id);
		exportProgressById = { ...exportProgressById, [item.id]: copy('准备中…', 'Preparing…') };
		try {
			const result = await fetchPortableKnowledgeArchive({
				token: localStorage.token,
				knowledgeId: item.id,
				knowledgeName: item.name || item.id,
				signal: controller.signal,
				onProgress: (progress) => {
					exportProgressById = {
						...exportProgressById,
						[item.id]:
							progress.phase === 'packaging'
								? copy('打包中…', 'Packaging…')
								: `${progress.completed}/${progress.total}`
					};
				}
			});
			triggerBlobDownload(result.blob, result.filename);
			const totals = result.manifest.totals;
			toast.success(
				copy(
					`已导出 ${totals.documents} 篇文档、${totals.attachments + totals.files} 个附件/文件${totals.issues ? `，${totals.issues} 项提示见 manifest.json` : ''}`,
					`Exported ${totals.documents} documents and ${totals.attachments + totals.files} attachments/files${totals.issues ? `; ${totals.issues} notes in manifest.json` : ''}`
				)
			);
		} catch (e) {
			if ((e as Error)?.name === 'AbortError') {
				toast.info(copy('已取消导出', 'Export cancelled'));
			} else {
				toast.error(
					describeApiError(e, copy('导出失败，请稍后重试', 'Export failed, please try again'))
				);
			}
		} finally {
			exportControllers.delete(item.id);
			const remaining = new Set(exportingIds);
			remaining.delete(item.id);
			exportingIds = remaining;
			const nextProgress = { ...exportProgressById };
			delete nextProgress[item.id];
			exportProgressById = nextProgress;
		}
	};

	const healthHandler = (item: KnowledgeListItem) => {
		if (item.meta?.source === 'external') return;
		goto(`/workspace/knowledge/${item.id}?health=1`);
	};

	const openKnowledge = (item: KnowledgeListItem) => {
		if (item?.meta?.document) {
			toast.error(
				$i18n.t(
					'Only collections can be edited, create a new knowledge base to edit/add documents.'
				)
			);
			return;
		}

		goto(`/workspace/knowledge/${item.id}`);
	};

	const shouldIgnoreRowClick = (target: EventTarget | null) => {
		return target instanceof Element && !!target.closest('button, a, input, [role="menu"]');
	};

	const getKnowledgeMetaPreview = (item: KnowledgeListItem) => {
		const fileCount =
			item.file_count !== undefined
				? item.file_count === 1
					? $i18n.t('1 file')
					: $i18n.t('{{count}} files', { count: item.file_count })
				: null;

		if (item?.meta?.source === 'external') {
			return [fileCount, item.meta.external?.provider, item.meta.external?.source?.name, item.description]
				.filter(Boolean)
				.join(' · ');
		}

		return [fileCount, item.description].filter(Boolean).join(' · ');
	};

	onMount(async () => {
		viewOption = localStorage?.workspaceViewOption || '';
		sourceOption = localStorage?.workspaceKnowledgeSourceOption || '';
		loaded = true;
		await tick();

		if (items === null && !itemsLoading) {
			await init();
		}

		if (showCreateOnMount) {
			showCreateModal = true;
		}
	});
	import PageTitle from '$lib/components/common/PageTitle.svelte';
</script>

<WorkspaceAccessModal bind:this={accessModal} resourceType="knowledge" onUpdated={init} />

<!-- LICENSE covers this Open WebUI browser-title identifier.
	Do not alter, remove, obscure, or replace it except as LICENSE permits:
	https://docs.openwebui.com/license. -->
<PageTitle title={$i18n.t('Knowledge') + ' / ' + $WEBUI_NAME} />

<h1 class="sr-only">{$i18n.t('Knowledge')}</h1>

{#if itemsError && !itemsLoading && (!items || items.length === 0)}
	<div
		role="alert"
		data-knowledge-load-error
		class="mx-1 my-2 flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300 sm:mx-2"
	>
		<p class="min-w-0 flex-1 break-words">{itemsError}</p>
		<button
			type="button"
			class="shrink-0 rounded-lg border border-current/30 px-2 py-1 font-medium transition hover:bg-red-100 dark:hover:bg-red-900/40"
			on:click={retryKnowledgeLoad}
		>
			{copy('重试', 'Retry')}
		</button>
	</div>
{/if}

{#if loaded && items !== null && total !== null}
	<DeleteConfirmDialog
		bind:show={showDeleteConfirm}
		on:confirm={() => selectedItem && withListFocus(listElement, selectedItem, deleteHandler)}
	>
		{#if deleteFailure}
			<p role="alert" class="mb-3 text-sm text-red-600">{deleteFailure}</p>
		{/if}
		{#if selectedItem?.access_grants?.length}
			<label class="flex items-start gap-2 text-sm"
				><input type="checkbox" bind:checked={confirmSharedDelete} class="mt-1" />{$i18n.t(
					'If this knowledge base is shared, I confirm that deleting it affects all members.'
				)}</label
			>
		{/if}
	</DeleteConfirmDialog>

	<Modal bind:show={showCreateModal} size="md" ariaLabel={$i18n.t('Create a knowledge base')}>
		<KnowledgeEditor
			modal={true}
			onBack={() => {
				closeCreateModal();
			}}
		/>
	</Modal>

	<div data-qy-paper="material" class="qy-knowledge-page">
		<div
			bind:this={listElement}
			class="qy-knowledge-sheet qy-knowledge-list space-y-0"
		>
			<div class="qy-knowledge-heading">
				<div class="qy-knowledge-heading__text min-w-0">
					<h2>{$i18n.t('Knowledge')}</h2>
					<p>{copy('按主题整理的资料与文档', 'Reference libraries, organized by topic')}</p>
				</div>
				<div class="qy-knowledge-heading__actions flex min-w-0 flex-wrap items-center justify-end gap-1.5">
					{#if canCreate}
						<button
							type="button"
							class="qy-knowledge-create inline-flex h-8 shrink-0 items-center justify-center rounded-lg px-3 text-xs font-medium transition"
							data-testid="knowledge-create-button"
							on:click={() => {
								showCreateModal = true;
							}}
						>
							{$i18n.t('Create')}
						</button>
					{/if}
					<KnowledgeArchiveRestore items={items} onRestored={init} />
					<DocumentWorkspaceNav active="knowledge" />
				</div>
			</div>
			<div class="qy-knowledge-tools flex w-full flex-wrap items-center gap-2">
				<div class="qy-knowledge-search flex min-w-0 flex-1 items-center gap-1.5">
					<div class="qy-knowledge-search__icon flex shrink-0 items-center">
						<Search className="size-3.5" />
					</div>
					<input
						class="qy-knowledge-search__input w-full min-w-0 bg-transparent text-sm outline-hidden"
						data-focus-fallback
						bind:value={query}
						on:input={handleSearchInput}
						aria-label={$i18n.t('Search Knowledge')}
						placeholder={$i18n.t('Search Knowledge')}
					/>
					{#if query}
						<button
							type="button"
							class="qy-knowledge-search__clear inline-flex shrink-0 items-center justify-center rounded-lg"
							aria-label={$i18n.t('Clear search')}
							on:click={() => {
								query = '';
								handleSearchInput();
							}}
						>
							<XMark className="size-3" strokeWidth="2" />
						</button>
					{/if}
				</div>

				<div
					class="qy-knowledge-filters flex min-w-0 max-w-full shrink-0 items-center overflow-x-auto scrollbar-none"
					bind:this={tagsContainerElement}
					on:wheel={(e) => {
						if (e.deltaY !== 0) {
							e.preventDefault();
							e.currentTarget.scrollLeft += e.deltaY;
						}
					}}
				>
					<div class="flex w-fit gap-0.5 whitespace-nowrap text-center text-sm">
						<ViewSelector
							bind:value={viewOption}
							align="end"
							onChange={async (value) => {
								localStorage.workspaceViewOption = value;

								await tick();
							}}
						/>

						<TagSelector
							bind:value={sourceOption}
							align="end"
							placeholder={$i18n.t('All Sources')}
							items={[
								{ value: 'local', label: $i18n.t('Local') },
								{ value: 'external', label: $i18n.t('Connected') }
							]}
							onChange={async () => {
								localStorage.workspaceKnowledgeSourceOption = sourceOption;
								await tick();
							}}
						/>
					</div>
				</div>
			</div>

		{#if items !== null && total !== null}
			{#if (items ?? []).length !== 0}
				<div class="@container">
					<div
						class="qy-knowledge-columns grid grid-cols-[minmax(0,1fr)_9rem_8rem_9.5rem] items-center gap-x-4 px-2 @max-[48rem]:grid-cols-[minmax(0,1fr)_7rem_9.5rem] @max-[48rem]:gap-x-3 @max-[36rem]:grid-cols-[minmax(0,1fr)_auto] @max-[36rem]:gap-x-2 min-h-6 text-xs text-base-500 dark:text-base-400"
					>
						<button
							class="flex min-w-0 flex-1 items-center gap-1 py-0.5 text-left"
							type="button"
							on:click={() => setSortKey('name')}
						>
							{$i18n.t('Name')}
							{#if sortKey === 'name'}
								{#if sortDirection === 'asc'}
									<ChevronUp className="size-2" />
								{:else}
									<ChevronDown className="size-2" />
								{/if}
							{/if}
						</button>

						<div class="@max-[48rem]:hidden">{$i18n.t('Owner')}</div>

						<button
							class="@max-[36rem]:hidden flex min-w-0 items-center gap-1 py-0.5 text-left"
							type="button"
							on:click={() => setSortKey('updated_at')}
						>
							{$i18n.t('Updated at')}
							{#if sortKey === 'updated_at'}
								{#if sortDirection === 'asc'}
									<ChevronUp className="size-2" />
								{:else}
									<ChevronDown className="size-2" />
								{/if}
							{/if}
						</button>
						<span class="sr-only">{$i18n.t('Actions')}</span>
					</div>

					<div class="qy-knowledge-rows grid gap-y-0.5">
						{#each items as item}
							{@const metaPreview = getKnowledgeMetaPreview(item)}
							<div
								class="qy-knowledge-row grid grid-cols-[minmax(0,1fr)_9rem_8rem_9.5rem] items-center gap-x-4 px-2 @max-[48rem]:grid-cols-[minmax(0,1fr)_7rem_9.5rem] @max-[48rem]:gap-x-3 @max-[36rem]:grid-cols-[minmax(0,1fr)_auto] @max-[36rem]:gap-x-2 min-h-12 rounded-lg py-1.5 group cursor-pointer text-left"
								role="presentation"
								on:click={(e) => {
									if (shouldIgnoreRowClick(e.target)) return;
									openKnowledge(item);
								}}
							>
								<div class="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
									<div class="flex min-w-0 flex-1 flex-col overflow-hidden">
										<div class="flex min-w-0 items-center gap-2 overflow-hidden">
											<div class="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
												<Tooltip
													content={item?.description ?? item.name}
													className="qy-knowledge-title-wrap min-w-0"
													placement="top-start"
												>
													{#if !item?.meta?.document}
														<a
															href={`/workspace/knowledge/${item.id}`}
															class="qy-knowledge-title focus-ring flex min-w-0 items-center rounded text-[0.8125rem] leading-5 text-base-800 group-hover:underline focus-visible:underline dark:text-base-200"
															><span class="qy-knowledge-title__text block min-w-0 truncate"
																>{item.name}</span
															></a
														>
													{:else}
														<span
															class="qy-knowledge-title flex min-w-0 items-center text-[0.8125rem] leading-5 text-base-800 group-hover:underline dark:text-base-200"
															><span class="qy-knowledge-title__text block min-w-0 truncate"
																>{item.name}</span
															></span
														>
													{/if}
												</Tooltip>
												{#if !item?.write_access || item?.meta?.source === 'external'}
													<span class="qy-knowledge-badges inline-flex shrink-0 items-center gap-1">
														<Badge type="subtle" content={$i18n.t('Read Only')} />

														{#if item?.meta?.source === 'external'}
															<Badge
																type="muted"
																content={item?.meta?.external?.provider ?? $i18n.t('Connected')}
															/>
														{/if}
													</span>
												{/if}
											</div>
										</div>

										<div class="qy-knowledge-meta mt-0.5 min-w-0">
											{#if metaPreview}
												<Tooltip content={metaPreview} className="min-w-0" placement="top-start">
													<div class="qy-knowledge-meta-line truncate text-xs leading-4 text-base-500 dark:text-base-400">
														{metaPreview}
													</div>
												</Tooltip>
											{/if}
											{#if exportingIds.has(item.id)}
												<div class="qy-knowledge-export truncate text-[0.6875rem] leading-4 text-amber-700 dark:text-amber-300">
													{copy('正在导出', 'Exporting')} {exportProgressById[item.id] || ''}
												</div>
											{/if}
										</div>
									</div>
								</div>

								<div class="qy-knowledge-owner @max-[48rem]:hidden min-w-0 text-xs text-base-600 dark:text-base-400">
									<ProfilePreview
										user={item?.user ?? null}
										side="bottom"
										className="w-full min-w-0"
									>
										<span class="flex w-full min-w-0 items-center gap-2">
											<ProfileImage
												src={item?.user?.id
													? `/api/v1/users/${item.user.id}/profile/image`
													: '/user.png'}
												className="size-5 shrink-0 rounded-full!"
											/>
											<span class="min-w-0 truncate">
												{capitalizeFirstLetter(
													item?.user?.name ?? item?.user?.email ?? $i18n.t('Deleted User')
												)}
											</span>
										</span>
									</ProfilePreview>
								</div>
								<Tooltip
									content={dayjs(item.updated_at * 1000)
										.locale($i18n.language)
										.format('LLLL')}
									className="qy-knowledge-time @max-[36rem]:hidden min-w-0"
								>
									<div class="qy-knowledge-time-text shrink-0 truncate text-xs leading-5 text-base-500 dark:text-base-400">
										{dayjs(item.updated_at * 1000)
											.locale($i18n.language)
											.fromNow()}
									</div>
								</Tooltip>
								<div class="flex min-w-0 items-center justify-end gap-1.5">
									<CommentsDropdown
										bind:view={comments}
										showResource
										className="flex size-6 shrink-0 items-center justify-center rounded-lg text-base-400 transition dark:text-base-500"
										resource={{ resource_type: 'knowledge', resource_id: item.id }}
									/>
									<div
										class="flex shrink-0 flex-row items-center self-center gap-1.5"
										data-knowledge-row-actions
									>
										{#if item?.write_access || $user?.role === 'admin' || item?.meta?.source !== 'external'}
											<ItemMenu
												onComment={(request) => (comments = request)}
												resourceId={item.id}
												accessHandler={$user?.permissions?.sharing?.knowledge ||
												$user?.role === 'admin'
													? () => accessModal.open(item.id)
													: null}
												canDelete={!!item?.write_access || $user?.role === 'admin'}
												onHealth={item?.meta?.source === 'external'
													? null
													: () => healthHandler(item)}
												onExport={item?.meta?.source === 'external'
													? null
													: () => {
															exportHandler(item);
														}}
												exportDisabled={exportingIds.has(item.id)}
												exportLabel={exportingIds.has(item.id)
													? `${copy('导出中', 'Exporting')} ${exportProgressById[item.id] || ''}`
													: copy('导出 ZIP', 'Export ZIP')}
												on:delete={() => {
													if (!(item?.write_access || $user?.role === 'admin')) return;
													selectedItem = item;
													confirmSharedDelete = false;
													deleteFailure = '';
													showDeleteConfirm = true;
												}}
											/>
										{/if}
									</div>
								</div>
							</div>
						{/each}
					</div>
				</div>

				{#if itemsError && !itemsLoading}
					<div
						role="alert"
						data-knowledge-load-error
						class="mx-2 my-2 flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
					>
						<p class="min-w-0 flex-1 break-words">{itemsError}</p>
						<button
							type="button"
							class="shrink-0 rounded-lg border border-current/30 px-2 py-1 font-medium transition hover:bg-red-100 dark:hover:bg-red-900/40"
							on:click={retryKnowledgeLoad}
						>
							{copy('重试', 'Retry')}
						</button>
					</div>
				{:else if !allItemsLoaded}
					<Loader
						on:visible={(e) => {
							if (!itemsLoading) {
								loadMoreItems();
							}
						}}
					>
						<div class="w-full flex justify-center py-4 text-xs animate-pulse items-center gap-2">
							<Spinner className=" size-4" />
							<div class=" ">{$i18n.t('Loading...')}</div>
						</div>
					</Loader>
				{/if}
			{:else}
				<div class="flex w-full flex-col items-center justify-center py-16 pb-24">
					<div class="max-w-sm text-center text-base-900 dark:text-base-100">
						<div class="mb-1.5 text-sm">
							{hasFilters ? $i18n.t('No knowledge found') : $i18n.t('No knowledge yet')}
						</div>
						<div class="text-center text-xs leading-5 text-base-500">
							{hasFilters
								? $i18n.t('Try adjusting your search or filter to find what you are looking for.')
								: $i18n.t('Items you create or that are shared with you will appear here.')}
						</div>
					</div>
				</div>
			{/if}
		{:else if !itemsError || itemsLoading}
			<div class="w-full h-full flex justify-center items-center py-10">
				<Spinner className="size-4" />
			</div>
		{/if}
		</div>
	</div>
{:else}
	<div class="w-full h-full flex justify-center items-center">
		<Spinner className="size-5" />
	</div>
{/if}
