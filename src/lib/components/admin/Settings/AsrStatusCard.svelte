<script module lang="ts">
	import { createAsrMonitor } from './asrStatus';

	const monitor = createAsrMonitor();
</script>

<script lang="ts">
	import { getContext, onMount } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import { toast } from 'svelte-sonner';
	import { AsrRequestError } from '$lib/apis/asr';
	import { canControlAsr, initialAsrView } from './asrStatus';

	const i18n = getContext<Writable<I18n>>('i18n');
	let view = $state(initialAsrView);
	let session: ReturnType<typeof monitor.activate> | undefined;

	onMount(() => {
		function updateVisibility() {
			session?.deactivate();
			session = undefined;
			if (!document.hidden) {
				session = monitor.activate(localStorage.token, (next) => {
					if (next.actionError && !view.actionError) {
						toast.error(next.actionError instanceof AsrRequestError && next.actionError.detail
							? next.actionError.detail
							: $i18n.t('settings.admin.audio.asr.actionError'));
					}
					view = next;
				});
			}
		}

		updateVisibility();
		document.addEventListener('visibilitychange', updateVisibility);
		return () => {
			document.removeEventListener('visibilitychange', updateVisibility);
			session?.deactivate();
		};
	});

	function formatSince(since: string | number, language: string) {
		const date = new Date(typeof since === 'number' && since < 1e12 ? since * 1000 : since);
		return Number.isNaN(date.getTime()) ? null : date.toLocaleString(language);
	}

	let action = $derived(view.status?.state === 'running' ? 'stop' as const : 'start' as const);
	let requestedAction = $state<'start' | 'stop'>('start');
	let checked = $derived(view.pending ? requestedAction === 'start' : view.status?.state === 'running');
	let badgeState = $derived(view.statusError ? 'unknown' : view.status?.configured ? view.status.state : null);
	let since = $derived(
		view.status?.since == null ? null : formatSince(view.status.since, $i18n.language)
	);
</script>

<section
	class="mb-4 rounded-xl border border-gray-200 p-3 dark:border-gray-800"
	aria-label={$i18n.t('settings.admin.audio.asr.title')}
>
	<div class="flex items-center justify-between gap-3">
		<h3 id="macmini-asr-title" class="font-medium">{$i18n.t('settings.admin.audio.asr.title')}</h3>
		<button
			type="button"
			role="switch"
			data-testid="macmini-asr-switch"
			aria-labelledby="macmini-asr-title"
			aria-checked={checked}
			disabled={!canControlAsr(view, action)}
			class="relative h-5 w-9 shrink-0 rounded-full bg-gray-300 aria-checked:bg-green-600 disabled:opacity-50 dark:bg-gray-700"
			onclick={() => {
				requestedAction = action;
				void session?.act(action);
			}}
		>
			<span class="absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all {checked ? 'left-[1.125rem]' : 'left-0.5'}"></span>
		</button>
	</div>
	{#if badgeState || view.pending}
		{@const state = view.pending ? (requestedAction === 'start' ? 'starting' : 'stopping') : badgeState}
		<span class="mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium {state === 'running' ? 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300' : state === 'starting' || state === 'stopping' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' : state === 'unknown' ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300'}" role="status">
			{#if state === 'starting' || state === 'stopping'}
				<span class="h-3 w-3 animate-spin rounded-full border border-current border-t-transparent" aria-hidden="true"></span>
			{/if}
			{$i18n.t(`settings.admin.audio.asr.${state}`)}
		</span>
	{/if}
	<div class="mt-1 space-y-1 text-xs text-gray-600 dark:text-gray-400" aria-live="polite">
		{#if view.statusError}
			<p>
				{view.statusError instanceof AsrRequestError && view.statusError.detail
					? view.statusError.detail
					: $i18n.t('settings.admin.audio.asr.statusError')}
			</p>
		{:else if !view.status}
			<p>{$i18n.t('settings.admin.audio.asr.loading')}</p>
		{:else if !view.status.configured}
			<p>{$i18n.t('settings.admin.audio.asr.unconfigured')}</p>
		{:else}
			<p>
				{view.status.healthy
					? $i18n.t('settings.admin.audio.asr.healthy')
					: $i18n.t('settings.admin.audio.asr.unhealthy')}
			</p>
			{#if since}
				<p>{$i18n.t('settings.admin.audio.asr.since', { since })}</p>
			{/if}
		{/if}
		{#if view.pending}
			<p>{$i18n.t('settings.admin.audio.asr.pending')}</p>
		{:else if view.checkingAfterTimeout}
			<p>{$i18n.t('settings.admin.audio.asr.checkingAfterTimeout')}</p>
		{/if}
		{#if view.actionError}
			<p class="text-red-700 dark:text-red-400">
				{view.actionError instanceof AsrRequestError && view.actionError.detail
					? view.actionError.detail
					: $i18n.t('settings.admin.audio.asr.actionError')}
			</p>
		{/if}
	</div>
</section>
