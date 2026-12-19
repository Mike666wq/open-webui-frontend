<script lang="ts">
	import { getContext } from 'svelte';
	import { config, showSearch, user } from '$lib/stores';
	import { createBilingual } from '$lib/utils/bilingual';
	import SearchIcon from '$lib/components/icons/Search.svelte';
	import Appearance from '$lib/components/qiyue/Appearance.svelte';

	export let active: 'knowledge' | 'notes' | 'recordings' = 'knowledge';
	export let compact = false;

	const i18n = getContext<typeof import('$lib/i18n').default>('i18n');
	$: copy = createBilingual($i18n.language);
	$: canKnowledge = $user?.role === 'admin' || !!$user?.permissions?.workspace?.knowledge;
	$: canNotes =
		($config?.features?.enable_notes ?? false) &&
		($user?.role === 'admin' || ($user?.permissions?.features?.notes ?? true));
	$: canRecordings =
		canNotes && ($config?.features?.enable_recording_documents ?? false);

	const itemClass = (isActive: boolean) =>
		`inline-flex min-h-10 sm:min-h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs transition ${
			isActive
				? 'bg-base-100 text-base-900 dark:bg-base-850 dark:text-base-50'
				: 'text-base-500 hover:bg-base-100/70 hover:text-base-800 dark:text-base-400 dark:hover:bg-base-850/70 dark:hover:text-base-100'
		}`;
	const iconButtonClass =
		'inline-flex size-10 sm:size-8 shrink-0 items-center justify-center rounded-lg text-base-500 transition hover:bg-base-100/70 hover:text-base-800 dark:text-base-400 dark:hover:bg-base-850/70 dark:hover:text-base-100 focus-visible:outline-2 focus-visible:outline-offset-2';
</script>

{#if canKnowledge || canNotes || canRecordings}
	<div class="flex min-w-0 items-center gap-1">
		<nav
			aria-label={copy('文档工作区', 'Document workspace')}
			class="flex min-w-0 items-center gap-1 overflow-x-auto scrollbar-none {compact ? '' : 'pb-1.5'}"
		>
			{#if canKnowledge}
				<a
					href="/workspace/knowledge"
					aria-current={active === 'knowledge' ? 'page' : undefined}
					class={itemClass(active === 'knowledge')}
				>
					{copy('知识库', 'Knowledge')}
				</a>
			{/if}
			{#if canNotes}
				<a
					href="/notes"
					aria-current={active === 'notes' ? 'page' : undefined}
					class={itemClass(active === 'notes')}
				>
					{copy('笔记', 'Notes')}
				</a>
			{/if}
			{#if canRecordings}
				<a
					href="/notes/recordings"
					aria-current={active === 'recordings' ? 'page' : undefined}
					class={itemClass(active === 'recordings')}
				>
					{copy('录音转文档', 'Recordings')}
				</a>
			{/if}
		</nav>
		<div class="flex shrink-0 items-center gap-0.5 {compact ? '' : 'pb-1.5'}">
			<button
				type="button"
				class={iconButtonClass}
				data-testid="document-workspace-search-trigger"
				aria-label={copy('搜索工作区', 'Search workspace')}
				title={copy('搜索工作区', 'Search workspace')}
				on:click={() => showSearch.set(true)}
			>
				<SearchIcon className="size-4" strokeWidth="1.5" />
			</button>
			<Appearance />
		</div>
	</div>
{/if}
