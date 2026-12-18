<script lang="ts">
	import { getContext } from 'svelte';
	import { toast } from 'svelte-sonner';

	import {
		getNoteKnowledgeLinks,
		linkNoteKnowledge,
		unlinkNoteKnowledge
	} from '$lib/apis/notes';
	import { describeApiError } from '$lib/utils/api-error';
	import { linkViewState } from '../note-knowledge';

	import Spinner from '$lib/components/common/Spinner.svelte';
	import GarbageBin from '$lib/components/icons/GarbageBin.svelte';
	import LinkIcon from '$lib/components/icons/Link.svelte';

	const i18n = getContext<typeof import('$lib/i18n').default>('i18n');

	export let noteId = '';
	export let links: any[] = [];
	export let knowledgeBases: any[] = [];
	export let canWrite = true;
	export let onChanged: () => void = () => {};

	let zh = false;
	$: zh = String($i18n.language ?? '').toLowerCase().startsWith('zh');
	const copy = (chinese: string, english: string) => (zh ? chinese : english);

	let localLinks: any[] | null = null;
	let loading = false;
	let linking = false;
	let unlinkingId: string | null = null;
	let error = '';
	let selectedKnowledgeId = '';
	let loadedNoteKey = '';

	$: visibleLinks = localLinks ?? links ?? [];
	$: linkedIds = new Set(
		(Array.isArray(links) ? links : []).concat(localLinks ?? []).map((entry) => entry?.knowledge_id)
	);
	$: availableBases = (Array.isArray(knowledgeBases) ? knowledgeBases : []).filter(
		(base) => base?.id && !linkedIds.has(base.id)
	);
	$: if (!availableBases.some((base) => base.id === selectedKnowledgeId)) {
		selectedKnowledgeId = availableBases[0]?.id ?? '';
	}
	$: if (noteId && noteId !== loadedNoteKey) {
		loadedNoteKey = noteId;
		localLinks = null;
		error = '';
		void loadLinks();
	}

	const currentToken = () =>
		typeof localStorage !== 'undefined' ? (localStorage.token ?? '') : '';

	async function loadLinks() {
		if (!noteId) return;
		loading = true;
		try {
			const response = await getNoteKnowledgeLinks(currentToken(), noteId);
			if (noteId !== loadedNoteKey) return;
			localLinks = Array.isArray(response?.links) ? response.links : [];
		} catch (e) {
			if (noteId !== loadedNoteKey) return;
			error = describeApiError(e);
		} finally {
			loading = false;
		}
	}

	const stateLabel = (state: string) => {
		switch (state) {
			case 'linked':
				return copy('已关联（在原笔记中更新）', 'Linked (edits stay in the note)');
			case 'permission-mismatch':
				return copy('权限范围不同，已阻止', 'Different permissions; blocked');
			default:
				return copy('知识库不可用或无权限', 'Knowledge base unavailable');
		}
	};

	const stateClass = (state: string) => {
		switch (state) {
			case 'linked':
				return 'bg-green-500/10 text-green-600 dark:text-green-400';
			default:
				return 'bg-red-500/10 text-red-600 dark:text-red-400';
		}
	};

	async function createLink() {
		if (!noteId || !selectedKnowledgeId || linking || !canWrite) return;
		linking = true;
		error = '';
		try {
			await linkNoteKnowledge(currentToken(), noteId, selectedKnowledgeId);
			toast.success(copy('已关联原笔记，后续在原笔记中更新', 'Linked the original note'));
			await loadLinks();
			onChanged();
		} catch (e) {
			error = describeApiError(e);
			toast.error(error);
		} finally {
			linking = false;
		}
	}

	async function removeLink(knowledgeId: string) {
		if (!noteId || !knowledgeId || unlinkingId || !canWrite) return;
		unlinkingId = knowledgeId;
		error = '';
		try {
			await unlinkNoteKnowledge(currentToken(), noteId, knowledgeId);
			toast.success(copy('已取消关联，独立快照不受影响', 'Unlinked; snapshots are unchanged'));
			await loadLinks();
			onChanged();
		} catch (e) {
			error = describeApiError(e);
			toast.error(error);
		} finally {
			unlinkingId = null;
		}
	}
</script>

<div class="flex flex-col gap-2" data-testid="knowledge-links-section">
	<div class="flex items-center gap-2">
		<LinkIcon className="size-4 shrink-0" />
		<div class="text-xs font-medium text-gray-600 dark:text-gray-300">
			{copy('关联笔记，后续更新', 'Linked note, follow-up in source')}
		</div>
		{#if loading}
			<Spinner className="size-3.5" />
		{/if}
	</div>
	<p class="text-xs text-gray-500 dark:text-gray-400">
		{copy(
			'关联指向原笔记，不复制内容，也不会自动共享原笔记后续修改；打开时仍按原笔记权限校验。',
			'Links point to the original note without copying or auto-sharing later edits; opening still checks the note permissions.'
		)}
	</p>

	{#if error}
		<div role="alert" class="rounded-xl bg-red-500/10 p-3 text-sm break-words">{error}</div>
	{/if}

	{#if visibleLinks.length > 0}
		<div class="flex flex-col gap-1.5">
			{#each visibleLinks as link (link.knowledge_id)}
				{@const state = linkViewState(link)}
				<div
					class="flex flex-col gap-1 rounded-xl bg-gray-50 dark:bg-gray-850 px-3 py-2 text-sm"
					data-testid={`knowledge-link-row-${link.knowledge_id}`}
				>
					<div class="flex items-center gap-2">
						<span class="min-w-0 flex-1 truncate font-medium">
							{link.name ?? link.knowledge_id}
						</span>
						<span
							class="shrink-0 rounded-full px-2 py-0.5 text-xs {stateClass(state)}"
						>
							{stateLabel(state)}
						</span>
					</div>
					<div class="flex items-center justify-end gap-2 pt-1">
						{#if link.can_open !== false}
							<a
								class="text-xs px-2 py-1 rounded-lg bg-gray-100 dark:bg-gray-800 hover:bg-gray-200/60 dark:hover:bg-gray-700/60 transition"
								href={link.href ?? `/notes/${noteId}`}
								data-testid="knowledge-open-source"
							>
								{copy('打开原笔记', 'Open original note')}
							</a>
						{/if}
						{#if canWrite}
							<button
								type="button"
								class="flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-gray-100 dark:bg-gray-800 hover:bg-gray-200/60 dark:hover:bg-gray-700/60 transition disabled:cursor-not-allowed disabled:opacity-50"
								disabled={unlinkingId !== null}
								on:click={() => removeLink(link.knowledge_id)}
								data-testid="knowledge-unlink"
							>
								{#if unlinkingId === link.knowledge_id}
									<Spinner className="size-3.5" />
								{:else}
									<GarbageBin className="size-3.5" strokeWidth="2" />
								{/if}
								{copy('取消关联', 'Unlink')}
							</button>
						{/if}
					</div>
				</div>
			{/each}
		</div>
	{/if}

	{#if canWrite && availableBases.length > 0}
		<div class="flex flex-wrap items-center gap-2">
			<select
				class="min-w-0 flex-1 rounded-xl text-sm py-2 px-3 dark:text-gray-300 bg-gray-50 dark:bg-gray-850 outline-hidden"
				aria-label={copy('选择要关联的知识库', 'Select a knowledge base to link')}
				bind:value={selectedKnowledgeId}
				disabled={linking}
				data-testid="knowledge-link-select"
			>
				{#each availableBases as base (base.id)}
					<option value={base.id}>{base.name ?? base.id}</option>
				{/each}
			</select>
			<button
				type="button"
				class="text-sm px-3 py-1.5 rounded-lg bg-black text-white dark:bg-white dark:text-black hover:opacity-80 transition disabled:cursor-not-allowed disabled:opacity-50 flex items-center gap-1.5"
				disabled={!selectedKnowledgeId || linking}
				on:click={createLink}
				data-testid="knowledge-link-confirm"
			>
				{#if linking}
					<Spinner className="size-3.5" />
				{/if}
				{copy('关联原笔记', 'Link original note')}
			</button>
		</div>
	{/if}
</div>
