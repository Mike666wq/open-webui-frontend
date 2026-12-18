<script lang="ts">
	import { getContext, onDestroy, onMount } from 'svelte';
	import { getKnowledgeLinkedNotes } from '$lib/apis/notes';
	import Document from '$lib/components/icons/Document.svelte';
	import LinkIcon from '$lib/components/icons/Link.svelte';

	const i18n = getContext<typeof import('$lib/i18n').default>('i18n');

	export let knowledgeId: string = '';

	let zh = false;
	$: zh = String($i18n.language ?? '').toLowerCase().startsWith('zh');
	const copy = (chinese: string, english: string) => (zh ? chinese : english);

	const PAGE_SIZE = 20;
	let items: any[] = [];
	let total = 0;
	let hasMore = false;
	let expanded = false;
	let loading = false;
	let loadingMore = false;
	let loadedKey = '';
	let mounted = false;
	let generation = 0;

	const currentToken = () =>
		typeof localStorage !== 'undefined' ? (localStorage.token ?? '') : '';

	const noteIdOf = (item: any) =>
		typeof item?.note_id === 'string' && item.note_id
			? item.note_id
			: typeof item?.id === 'string' && item.id
				? item.id
				: '';

	const noteHref = (item: any) => {
		const href = typeof item?.href === 'string' ? item.href : '';
		if (href.startsWith('/notes/')) return href;
		const id = noteIdOf(item);
		return id ? `/notes/${encodeURIComponent(id)}` : '#';
	};

	const normalizeItems = (value: any) => {
		if (!Array.isArray(value)) return [];
		return value.filter((item) => item && typeof item === 'object' && noteIdOf(item));
	};

	function resetState() {
		generation += 1;
		items = [];
		total = 0;
		hasMore = false;
		expanded = false;
		loading = false;
		loadingMore = false;
	}

	async function loadPage(offset: number, reset: boolean) {
		const requestKnowledgeId = knowledgeId;
		if (!requestKnowledgeId) {
			resetState();
			loadedKey = '';
			return;
		}
		const requestGeneration = reset ? ++generation : generation;
		if (reset) {
			loading = true;
			loadingMore = false;
		} else {
			loadingMore = true;
		}
		try {
			const response = await getKnowledgeLinkedNotes(currentToken(), requestKnowledgeId, {
				limit: PAGE_SIZE,
				offset
			});
			if (requestGeneration !== generation || requestKnowledgeId !== loadedKey) return;
			const list = normalizeItems(response?.items);
			if (!response || !Array.isArray(response.items)) {
				// Older servers may answer with an unexpected shape; stay hidden.
				items = [];
				total = 0;
				hasMore = false;
				return;
			}
			if (reset) {
				items = list;
			} else {
				const seen = new Set(items.map(noteIdOf));
				items = [...items, ...list.filter((item) => !seen.has(noteIdOf(item)))];
			}
			const reportedTotal = typeof response.total === 'number' ? response.total : items.length;
			total = Math.max(reportedTotal, items.length);
			hasMore =
				typeof response.has_more === 'boolean' ? response.has_more : items.length < total;
		} catch {
			// Old servers without this endpoint (404/405) or other failures must
			// not take visual space or surface errors on the knowledge page.
			if (requestGeneration === generation) {
				items = [];
				total = 0;
				hasMore = false;
			}
		} finally {
			if (requestGeneration === generation) {
				loading = false;
				loadingMore = false;
			}
		}
	}

	onMount(() => {
		mounted = true;
		if (knowledgeId) {
			loadedKey = knowledgeId;
			void loadPage(0, true);
		}
		return () => {
			generation += 1;
		};
	});

	onDestroy(() => {
		generation += 1;
	});

	$: if (mounted && knowledgeId !== loadedKey) {
		resetState();
		loadedKey = knowledgeId;
		if (knowledgeId) void loadPage(0, true);
	}
</script>

{#if items.length > 0 && !loading}
	<section class="flex flex-col gap-2" data-testid="linked-knowledge-notes">
		<button
			type="button"
			class="flex w-fit items-center gap-2 rounded-lg bg-gray-50 px-2 py-1 text-sm font-medium text-gray-700 transition hover:bg-gray-100 dark:bg-gray-850 dark:text-gray-200 dark:hover:bg-gray-800"
			aria-expanded={expanded}
			on:click={() => (expanded = !expanded)}
			data-testid="linked-knowledge-notes-toggle"
		>
			<LinkIcon className="size-4 shrink-0" />
			<span>
				{copy(`关联笔记 (${total > items.length ? `${items.length}+` : items.length})`, `Linked notes (${total > items.length ? `${items.length}+` : items.length})`)}
			</span>
			<span aria-hidden="true">{expanded ? '▾' : '▸'}</span>
		</button>

		{#if expanded}
			<p class="text-xs text-gray-500 dark:text-gray-400">
				{copy(
					'直接打开原笔记；内容与后续修改仍保存在原笔记中。',
					'Opens the original note; its content and later edits stay in that note.'
				)}
			</p>
			<ul class="flex flex-col gap-1">
				{#each items as item (noteIdOf(item))}
					<li class="flex items-center gap-2 rounded-lg bg-gray-50 px-2 py-1.5 text-sm dark:bg-gray-850">
						<Document className="size-4 shrink-0" />
						<a
							class="min-w-0 flex-1 truncate hover:underline"
							href={noteHref(item)}
							data-testid="linked-knowledge-note-link"
						>
							{item.title?.trim() ? item.title : copy('未命名笔记', 'Untitled note')}
						</a>
					</li>
				{/each}
			</ul>
			{#if hasMore}
				<button
					type="button"
					class="w-fit rounded-lg bg-gray-100 px-2 py-1 text-xs text-gray-700 transition hover:bg-gray-200/70 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700/70"
					disabled={loadingMore}
					on:click={() => loadPage(items.length, false)}
					data-testid="linked-knowledge-notes-more"
				>
					{loadingMore ? copy('加载中…', 'Loading…') : copy('加载更多', 'Load more')}
				</button>
			{/if}
		{/if}
	</section>
{/if}
