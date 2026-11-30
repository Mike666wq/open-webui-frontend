<script module lang="ts">
	import { createAsrMonitor } from './asrStatus';

	const monitor = createAsrMonitor();
</script>

<script lang="ts">
	import { getContext, onMount } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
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
				session = monitor.activate(localStorage.token, (next) => (view = next));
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

	let since = $derived(
		view.status?.since == null ? null : formatSince(view.status.since, $i18n.language)
	);
</script>

<section
	class="mb-4 rounded-xl border border-gray-200 p-3 dark:border-gray-800"
	aria-label={$i18n.t('settings.admin.audio.asr.title')}
>
	<h3 class="font-medium">{$i18n.t('settings.admin.audio.asr.title')}</h3>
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
				{#if view.status.state === 'running'}
					{$i18n.t('settings.admin.audio.asr.running')}
				{:else if view.status.state === 'starting'}
					{$i18n.t('settings.admin.audio.asr.starting')}
				{:else if view.status.state === 'stopping'}
					{$i18n.t('settings.admin.audio.asr.stopping')}
				{:else if view.status.state === 'stopped'}
					{$i18n.t('settings.admin.audio.asr.stopped')}
				{:else}
					{$i18n.t('settings.admin.audio.asr.unknown')}
				{/if}
				<span aria-hidden="true"> · </span>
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
	{#if view.status?.configured}
		<div class="mt-3 flex gap-2">
			<button
				type="button"
				class="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium enabled:hover:bg-gray-100 disabled:opacity-50 dark:border-gray-700 dark:enabled:hover:bg-gray-800"
				disabled={!canControlAsr(view, 'start')}
				onclick={() => session?.act('start')}
			>
				{$i18n.t('settings.admin.audio.asr.start')}
			</button>
			<button
				type="button"
				class="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium enabled:hover:bg-gray-100 disabled:opacity-50 dark:border-gray-700 dark:enabled:hover:bg-gray-800"
				disabled={!canControlAsr(view, 'stop')}
				onclick={() => session?.act('stop')}
			>
				{$i18n.t('settings.admin.audio.asr.stop')}
			</button>
		</div>
	{/if}
</section>
