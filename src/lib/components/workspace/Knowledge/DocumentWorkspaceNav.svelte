<script lang="ts">
	import { getContext } from 'svelte';
	import { config, user } from '$lib/stores';
	import { createBilingual } from '$lib/utils/bilingual';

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
		`inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs transition sm:min-h-7 ${
			isActive
				? 'bg-base-100 text-base-900 dark:bg-base-850 dark:text-base-50'
				: 'text-base-500 hover:bg-base-100/70 hover:text-base-800 dark:text-base-400 dark:hover:bg-base-850/70 dark:hover:text-base-100'
		}`;
</script>

{#if canKnowledge || canNotes || canRecordings}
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
{/if}
