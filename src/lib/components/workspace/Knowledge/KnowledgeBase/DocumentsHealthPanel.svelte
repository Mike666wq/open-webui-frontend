<script lang="ts">
	import { getContext, onDestroy, onMount, tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import { describeApiError } from '$lib/utils/api-error';
	import { createBilingual } from '$lib/utils/bilingual';
	import {
		getKnowledgeDocument,
		getKnowledgeDocumentsHealth,
		type DocumentHealthItem,
		type DocumentHealthIssue
	} from '$lib/apis/knowledge/documents';
	import {
		attachmentStatusLabel,
		indexStateLabel,
		issueLabel,
		splitHighlightedContent,
		type HighlightSegment
	} from '$lib/documents/health';

	export let knowledgeId: string;
	export let knowledgeName = '';
	export let onClose: () => void = () => {};
	export let onOpenDocument:
		| ((fileId: string, filename: string, ref?: string) => void)
		| undefined = undefined;

	const PAGE_SIZE = 50;
	const i18n = getContext<any>('i18n');
	$: copy = createBilingual($i18n.language);

	let items: DocumentHealthItem[] = [];
	let total = 0;
	let offset = 0;
	let loading = true;
	let loadingMore = false;
	let error = '';
	let filter = '';
	let controller: AbortController | null = null;

	let selectedFile: { file_id: string; filename: string } | null = null;
	let selectedIssue: DocumentHealthIssue | null = null;
	let detail: {
		file_id: string;
		filename: string;
		content: string;
		version?: string | number | null;
		attachments?: Array<{ ref: string; file_id: string | null; alt?: string; status: string }>;
		index_state?: string | null;
	} | null = null;
	let detailLoading = false;
	let detailError = '';
	let detailController: AbortController | null = null;
	let segments: HighlightSegment[] = [];
	let anchorLine: number | null = null;
	let markEl: HTMLElement | null = null;
	let detailBodyEl: HTMLElement | null = null;

	let previousBodyOverflow = '';

	const abort = () => {
		controller?.abort();
		controller = null;
	};

	const mergeItems = (existing: DocumentHealthItem[], incoming: DocumentHealthItem[]) => {
		const map = new Map<string, DocumentHealthItem>();
		for (const item of existing) map.set(item.file_id, item);
		for (const item of incoming) {
			const previous = map.get(item.file_id);
			if (!previous) {
				map.set(item.file_id, item);
				continue;
			}
			const seen = new Set(previous.issues.map((issue) => `${issue.code}\u0000${issue.ref}`));
			const merged = [...previous.issues];
			for (const issue of item.issues ?? []) {
				const key = `${issue.code}\u0000${issue.ref}`;
				if (!seen.has(key)) {
					seen.add(key);
					merged.push(issue);
				}
			}
			map.set(item.file_id, { ...previous, issues: merged });
		}
		return [...map.values()];
	};

	const load = async (append = false) => {
		if (!knowledgeId) return;
		if (!append) {
			abort();
			loading = true;
			error = '';
		} else {
			loadingMore = true;
		}
		const activeController = new AbortController();
		controller = activeController;
		const requestOffset = append ? offset : 0;
		try {
			const response = await getKnowledgeDocumentsHealth(localStorage.token, knowledgeId, {
				limit: PAGE_SIZE,
				offset: requestOffset,
				signal: activeController.signal
			});
			if (activeController.signal.aborted) return;
			const incoming = Array.isArray(response?.items) ? response.items : [];
			items = append ? mergeItems(items, incoming) : mergeItems([], incoming);
			offset = requestOffset + incoming.length;
			total = Number.isFinite(response?.total) ? response.total : items.length;
		} catch (err) {
			if (activeController.signal.aborted) return;
			const message = describeApiError(err, copy('无法读取文档健康状态', 'Unable to load document health'));
			if (append) toast.error(message);
			else error = message;
		} finally {
			if (controller === activeController) {
				loading = false;
				loadingMore = false;
			}
		}
	};

	const openIssue = async (file: DocumentHealthItem, issue: DocumentHealthIssue | null) => {
		detailController?.abort();
		const activeDetailController = new AbortController();
		detailController = activeDetailController;
		selectedFile = { file_id: file.file_id, filename: file.filename };
		selectedIssue = issue;
		detail = null;
		detailError = '';
		detailLoading = true;
		segments = [];
		anchorLine = null;
		markEl = null;
		try {
			const response = await getKnowledgeDocument(
				localStorage.token,
				knowledgeId,
				file.file_id,
				{ signal: activeDetailController.signal }
			);
			if (activeDetailController.signal.aborted) return;
			detail = response;
			if (issue?.ref) {
				const split = splitHighlightedContent(response.content ?? '', issue.ref);
				segments = split.segments;
				anchorLine = split.anchor?.line ?? null;
			} else {
				segments = [{ text: response.content ?? '', highlight: false }];
			}
			await tick();
			const highlight = markEl as unknown as HTMLElement | null;
			if (highlight) highlight.scrollIntoView({ block: 'center', inline: 'nearest' });
			else if (detailBodyEl) detailBodyEl.scrollTop = 0;
		} catch (err) {
			if (activeDetailController.signal.aborted) return;
			detailError = describeApiError(
				err,
				copy('无法读取原文，请稍后重试', 'Unable to load the source document')
			);
		} finally {
			if (detailController === activeDetailController) detailLoading = false;
		}
	};

	const openViewer = () => {
		if (!detail) return;
		onOpenDocument?.(detail.file_id, detail.filename, selectedIssue?.ref);
		onClose();
	};

	const locateAttachment = (status: string, ref: string) => {
		if (!detail) return;
		void openIssue(
			{ file_id: detail.file_id, filename: detail.filename, issues: [] },
			{ code: status, ref }
		);
	};

	const closeDetail = () => {
		detailController?.abort();
		detailController = null;
		selectedFile = null;
		selectedIssue = null;
		detail = null;
		detailError = '';
		detailLoading = false;
		segments = [];
		anchorLine = null;
	};

	const handleKeydown = (event: KeyboardEvent) => {
		if (event.key !== 'Escape') return;
		if (selectedFile) closeDetail();
		else onClose();
	};

	$: filteredItems = !filter.trim()
		? items
		: items.filter((item) => {
				const needle = filter.trim().toLowerCase();
				if (String(item.filename ?? '').toLowerCase().includes(needle)) return true;
				return (item.issues ?? []).some(
					(issue) =>
						String(issue.ref ?? '').toLowerCase().includes(needle) ||
						issueLabel(issue.code, copy).toLowerCase().includes(needle)
				);
			});
	$: canLoadMore = offset < total;

	onMount(() => {
		previousBodyOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		void load(false);
	});

	onDestroy(() => {
		abort();
		detailController?.abort();
		document.body.style.overflow = previousBodyOverflow;
	});
</script>

<svelte:window on:keydown={handleKeydown} />

<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
<div
	class="fixed inset-0 z-[120] flex justify-end bg-black/30 backdrop-blur-[1px]"
	role="presentation"
	on:click={(event) => {
		if (event.target === event.currentTarget) onClose();
	}}
>
	<div
		role="dialog"
		aria-modal="true"
		aria-label={copy('文档健康检查', 'Document health check')}
		class="flex h-full w-full max-w-[36rem] flex-col border-l border-base-100/80 bg-base-50 shadow-2xl dark:border-base-800 dark:bg-base-950"
	>
		<header class="flex shrink-0 items-center gap-2 border-b border-base-100/80 px-3 py-2.5 dark:border-base-800">
			{#if selectedFile}
				<button
					type="button"
					class="flex min-h-9 items-center rounded-lg px-2 text-xs text-base-600 transition hover:bg-base-100 dark:text-base-300 dark:hover:bg-base-850"
					on:click={closeDetail}
				>
					← {copy('返回问题列表', 'Back to issues')}
				</button>
			{:else}
				<div class="min-w-0 flex-1">
					<div class="truncate text-sm font-medium text-base-900 dark:text-base-50">
						{copy('文档健康检查', 'Document health check')}
					</div>
					<div class="truncate text-[0.6875rem] text-base-500 dark:text-base-400">
						{knowledgeName || copy('只读检查附件引用与索引状态', 'Read-only attachment and index check')}
					</div>
				</div>
			{/if}
			<div class="ml-auto flex items-center gap-1">
				{#if !selectedFile}
					<button
						type="button"
						class="flex min-h-9 items-center rounded-lg px-2 text-xs text-base-600 transition hover:bg-base-100 disabled:opacity-50 dark:text-base-300 dark:hover:bg-base-850"
						disabled={loading}
						on:click={() => load(false)}
					>
						{copy('刷新', 'Refresh')}
					</button>
				{/if}
				<button
					type="button"
					aria-label={copy('关闭', 'Close')}
					class="flex min-h-9 min-w-9 items-center justify-center rounded-lg text-base-500 transition hover:bg-base-100 hover:text-base-900 dark:text-base-400 dark:hover:bg-base-850 dark:hover:text-base-100"
					on:click={onClose}
				>
					✕
				</button>
			</div>
		</header>

		{#if selectedFile}
			<div
				bind:this={detailBodyEl}
				class="min-h-0 flex-1 overflow-y-auto px-3 py-3"
				data-health-source
			>
				<div class="mb-2 flex flex-wrap items-center gap-2">
					<div class="min-w-0 flex-1 truncate text-xs font-medium text-base-800 dark:text-base-200">
						{detail?.filename || selectedFile.filename || selectedFile.file_id}
					</div>
					{#if onOpenDocument && detail}
						<button
							type="button"
							class="flex min-h-8 items-center rounded-lg border border-base-200 px-2 text-xs text-base-700 transition hover:bg-base-100 dark:border-base-700 dark:text-base-200 dark:hover:bg-base-850"
							on:click={openViewer}
						>
							{copy('在文档查看器打开', 'Open in viewer')}
						</button>
					{/if}
				</div>

				{#if selectedIssue}
					<div class="mb-2 flex flex-wrap items-center gap-1.5 rounded-lg bg-base-100/70 px-2 py-1.5 text-xs dark:bg-base-850/70">
						<span class="font-medium text-base-800 dark:text-base-200">
							{issueLabel(selectedIssue.code, copy)}
						</span>
						<code class="min-w-0 break-all text-[0.6875rem] text-base-600 dark:text-base-400">
							{selectedIssue.ref}
						</code>
						{#if anchorLine}
							<span class="ml-auto shrink-0 text-[0.6875rem] text-base-500 dark:text-base-400">
								{copy(`第 ${anchorLine} 行`, `Line ${anchorLine}`)}
							</span>
						{/if}
					</div>
				{/if}

				{#if detailLoading}
					<div class="flex items-center justify-center py-10">
						<Spinner className="size-4" />
					</div>
				{:else if detailError}
					<div class="space-y-2 rounded-lg border border-red-200/70 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:text-red-300">
						<p role="alert">{detailError}</p>
						<button
							type="button"
							class="min-h-8 rounded-lg border border-current/30 px-2"
							on:click={() =>
								selectedFile &&
								openIssue(
									{ file_id: selectedFile.file_id, filename: selectedFile.filename, issues: [] },
									selectedIssue
								)}
						>
							{copy('重试', 'Retry')}
						</button>
					</div>
				{:else if detail}
					<div class="mb-2 flex flex-wrap items-center gap-1.5 text-[0.6875rem] text-base-500 dark:text-base-400">
						<span>{indexStateLabel(detail.index_state, copy)}</span>
						{#if detail.version !== null && detail.version !== undefined && detail.version !== ''}
							<span>· v{detail.version}</span>
						{/if}
					</div>

					{#if detail.attachments?.length}
						<div class="mb-3">
							<div class="mb-1 text-[0.6875rem] font-medium text-base-500 dark:text-base-400">
								{copy('附件引用', 'Attachments')} ({detail.attachments.length})
							</div>
							<ul class="space-y-1">
								{#each detail.attachments as attachment}
									<li
										class="flex min-w-0 items-center gap-2 rounded-lg border border-base-100/70 px-2 py-1 text-[0.6875rem] dark:border-base-800/70"
									>
										<span
											class="shrink-0 rounded px-1 py-0.5 {attachment.status === 'ready'
												? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
												: attachment.status === 'external'
													? 'bg-base-200/70 text-base-600 dark:bg-base-800 dark:text-base-300'
													: 'bg-amber-500/10 text-amber-700 dark:text-amber-300'}"
										>
											{attachmentStatusLabel(attachment.status, copy)}
										</span>
										<code class="min-w-0 flex-1 truncate text-base-700 dark:text-base-300">
											{attachment.ref}
										</code>
										<button
											type="button"
											class="shrink-0 rounded px-1 py-0.5 text-base-500 underline-offset-2 hover:underline dark:text-base-400"
											on:click={() => locateAttachment(attachment.status, attachment.ref)}
										>
											{copy('定位', 'Locate')}
										</button>
									</li>
								{/each}
							</ul>
						</div>
					{/if}

					<div class="rounded-lg border border-base-100/80 bg-base-0/60 dark:border-base-800/80 dark:bg-base-900/60">
						<pre
							class="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-xs leading-5 text-base-800 dark:text-base-200">{#each segments as segment}{#if segment.highlight}<mark bind:this={markEl} class="rounded bg-amber-300/70 px-0.5 text-inherit dark:bg-amber-500/40">{segment.text}</mark>{:else}{segment.text}{/if}{/each}</pre>
					</div>
				{/if}
			</div>
		{:else}
			<div class="shrink-0 px-3 pt-2.5">
				<input
					class="h-9 w-full rounded-lg border border-base-200/80 bg-base-0 px-2.5 text-xs outline-none placeholder:text-base-400 focus:border-base-400 dark:border-base-800 dark:bg-base-900 dark:focus:border-base-600"
					placeholder={copy('筛选文件名或问题引用…', 'Filter by filename or reference…')}
					bind:value={filter}
				/>
				{#if !loading && !error}
					<div class="mt-1.5 flex items-center justify-between text-[0.6875rem] text-base-500 dark:text-base-400">
						<span>
							{copy(`发现 ${items.length} / ${Math.max(total, items.length)} 篇文档存在问题`, `${items.length} of ${Math.max(total, items.length)} documents need attention`)}
						</span>
						{#if filter.trim()}
							<button type="button" class="underline-offset-2 hover:underline" on:click={() => (filter = '')}>
								{copy('清除筛选', 'Clear filter')}
							</button>
						{/if}
					</div>
				{/if}
			</div>

			<div class="min-h-0 flex-1 overflow-y-auto px-3 py-2.5">
				{#if loading}
					<div class="flex items-center justify-center py-10">
						<Spinner className="size-4" />
					</div>
				{:else if error}
					<div class="space-y-2 rounded-lg border border-red-200/70 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:text-red-300">
						<p role="alert">{error}</p>
						<button
							type="button"
							class="min-h-8 rounded-lg border border-current/30 px-2"
							on:click={() => load(false)}
						>
							{copy('重试', 'Retry')}
						</button>
					</div>
				{:else if filteredItems.length === 0}
					<div class="py-12 text-center text-xs text-base-500 dark:text-base-400">
						{filter.trim()
							? copy('没有匹配的问题文档', 'No matching documents')
							: copy('未发现文档问题', 'No document issues found')}
					</div>
				{:else}
					<ul class="space-y-1.5">
						{#each filteredItems as item (item.file_id)}
							<li class="rounded-xl border border-base-100/70 dark:border-base-800/70">
								<button
									type="button"
									class="flex min-h-10 w-full items-center gap-2 rounded-t-xl px-2.5 py-1.5 text-left text-xs transition hover:bg-base-100/60 dark:hover:bg-base-850/60"
									on:click={() => openIssue(item, item.issues?.[0] ?? null)}
								>
									<span class="min-w-0 flex-1 truncate font-medium text-base-800 dark:text-base-200">
										{item.filename || item.file_id}
									</span>
									<span class="shrink-0 rounded bg-amber-500/10 px-1.5 py-0.5 text-[0.6875rem] text-amber-700 dark:text-amber-300">
										{item.issues?.length ?? 0} {copy('项', 'issues')}
									</span>
								</button>
								{#if item.issues?.length}
									<ul class="border-t border-base-100/60 px-2 py-1 dark:border-base-800/60">
										{#each item.issues as issue, idx (`${issue.code}:${issue.ref}:${idx}`)}
											<li>
												<button
													type="button"
													class="flex min-h-9 w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-[0.6875rem] transition hover:bg-base-100/60 dark:hover:bg-base-850/60"
													on:click={() => openIssue(item, issue)}
												>
													<span class="shrink-0 text-amber-700 dark:text-amber-300">
														{issueLabel(issue.code, copy)}
													</span>
													<code class="min-w-0 flex-1 truncate text-base-600 dark:text-base-400">
														{issue.ref}
													</code>
													<span class="shrink-0 text-base-400">→</span>
												</button>
											</li>
										{/each}
									</ul>
								{/if}
							</li>
						{/each}
					</ul>
					{#if canLoadMore}
						<div class="flex justify-center py-3">
							<button
								type="button"
								class="flex min-h-9 items-center gap-1.5 rounded-lg border border-base-200 px-3 text-xs text-base-700 transition hover:bg-base-100 disabled:opacity-50 dark:border-base-700 dark:text-base-200 dark:hover:bg-base-850"
								disabled={loadingMore}
								on:click={() => load(true)}
							>
								{#if loadingMore}<Spinner className="size-3" />{/if}
								{copy('加载更多', 'Load more')}
							</button>
						</div>
					{/if}
				{/if}
			</div>
		{/if}
	</div>
</div>
