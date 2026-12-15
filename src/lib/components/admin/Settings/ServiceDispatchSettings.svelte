<script lang="ts">
	import { getContext, onMount } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import { toast } from 'svelte-sonner';
	import {
		ServicesRequestError,
		type ServiceAction,
		type ServiceConfig,
		type ServiceStatusEntry
	} from '$lib/apis/services';
	import {
		buildServiceUpdate,
		createServiceDispatchMonitor,
		formatIdle,
		initialServiceDispatchView,
		servicePhase,
		toServiceDraft,
		type ServiceDispatchView,
		type ServiceDraft,
		type ServicePhase
	} from './serviceDispatch';

	const i18n = getContext<Writable<I18n>>('i18n');

	const monitor = createServiceDispatchMonitor();
	let view = $state<ServiceDispatchView>(initialServiceDispatchView);
	let session: ReturnType<typeof monitor.activate> | undefined;

	let mcpUrl = $state('');
	let mcpToken = $state('');
	let mcpTouched = $state(false);
	let drafts = $state<Record<string, ServiceDraft>>({});

	const inputClass =
		'w-full h-7 rounded-lg border border-base-100/50 bg-base-50/40 px-2 text-xs text-base-700 outline-hidden transition-colors placeholder:text-base-300 focus:border-blue-400 dark:border-base-0/[0.04] dark:bg-base-0/[0.03] dark:text-base-300 dark:placeholder:text-base-700 dark:focus:border-blue-500';
	const buttonClass =
		'h-7 shrink-0 rounded-lg border border-base-100/60 px-2.5 text-xs text-base-600 transition hover:text-base-900 disabled:cursor-not-allowed disabled:opacity-50 dark:border-base-0/10 dark:text-base-400 dark:hover:text-base-0';

	$effect(() => {
		const config = view.config;
		if (!config) return;
		if (!mcpTouched) {
			mcpUrl = config.mcp.url;
		}
		for (const service of config.services) {
			if (!drafts[service.id]) {
				drafts[service.id] = toServiceDraft(service);
			}
		}
	});

	onMount(() => {
		function updateVisibility() {
			session?.deactivate();
			session = undefined;
			if (!document.hidden) {
				session = monitor.activate(localStorage.token, (next) => {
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

	let mcp = $derived(view.status?.mcp ?? null);
	let mcpConfigured = $derived(Boolean(mcp?.configured ?? view.config?.mcp.token_configured));

	function errorDetail(error: unknown) {
		return error instanceof ServicesRequestError && error.detail ? error.detail : null;
	}

	function statusEntry(serviceId: string): ServiceStatusEntry | null {
		return view.status?.services.find((item) => item.id === serviceId) ?? null;
	}

	function phaseLabel(phase: ServicePhase) {
		if (phase === 'online') return $i18n.t('settings.admin.services.status.online');
		if (phase === 'starting') return $i18n.t('settings.admin.services.status.starting');
		if (phase === 'offline') return $i18n.t('settings.admin.services.status.offline');
		return $i18n.t('settings.admin.services.status.unknown');
	}

	function kindLabel(service: ServiceConfig) {
		return service.kind === 'asr'
			? $i18n.t('settings.admin.services.kind.asr')
			: $i18n.t('settings.admin.services.kind.embedding');
	}

	function phaseClass(phase: ServicePhase) {
		if (phase === 'online') return 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300';
		if (phase === 'starting') return 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300';
		if (phase === 'offline') return 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300';
		return 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300';
	}

	function idleLabel(entry: ServiceStatusEntry | null) {
		const idle = formatIdle(entry?.status?.idle_remaining_seconds);
		return idle ? $i18n.t('settings.admin.services.status.idleRemaining', { time: idle }) : null;
	}

	function pendingAction(serviceId: string, action: ServiceAction) {
		return view.pendingAction === `${serviceId}:${action}`;
	}

	function controlDisabled(serviceId: string) {
		return Boolean(view.pendingAction) || view.saving || !mcpConfigured;
	}

	async function runAction(serviceId: string, action: ServiceAction) {
		if (!session) return;
		try {
			await session.act(serviceId, action);
		} catch (error) {
			toast.error(errorDetail(error) ?? $i18n.t('settings.admin.services.service.actionFailed'));
		}
	}

	async function saveService(service: ServiceConfig) {
		if (!session) return;
		const draft = drafts[service.id];
		if (!draft) return;
		try {
			const result = await session.saveService(service.id, buildServiceUpdate(draft));
			if (result?.service) drafts[service.id] = toServiceDraft(result.service);
			toast.success($i18n.t('settings.admin.services.service.saved'));
		} catch (error) {
			toast.error(errorDetail(error) ?? $i18n.t('settings.admin.services.service.saveFailed'));
		}
	}

	async function saveMcp() {
		if (!session) return;
		const token = mcpToken.trim();
		try {
			await session.saveMcp(token ? { url: mcpUrl.trim(), token } : { url: mcpUrl.trim() });
			mcpToken = '';
			mcpTouched = false;
			toast.success($i18n.t('settings.admin.services.saved'));
		} catch (error) {
			toast.error(errorDetail(error) ?? $i18n.t('settings.admin.services.service.saveFailed'));
		}
	}
</script>

<div class="flex flex-col gap-3" data-testid="service-dispatch-settings">
	<section
		class="rounded-xl border border-gray-200 p-3 dark:border-gray-800"
		aria-label={$i18n.t('settings.admin.services.mcp.title')}
	>
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div>
				<h3 class="font-medium">{$i18n.t('settings.admin.services.mcp.title')}</h3>
				<p class="text-xs text-base-500 dark:text-base-400">
					{$i18n.t('settings.admin.services.mcp.description')}
				</p>
			</div>
			<button
				type="button"
				class={buttonClass}
				disabled={view.saving || !mcpUrl.trim()}
				onclick={saveMcp}
			>
				{$i18n.t('settings.admin.services.mcp.save')}
			</button>
		</div>
		<div class="mt-2 grid gap-2 sm:grid-cols-2">
			<label class="flex flex-col gap-1 text-xs text-base-600 dark:text-base-400">
				<span>{$i18n.t('settings.admin.services.mcp.url')}</span>
				<input
					class={inputClass}
					type="url"
					placeholder="http://192.168.31.60:3425/mcp/magpie/hub"
					bind:value={mcpUrl}
					oninput={() => (mcpTouched = true)}
				/>
			</label>
			<label class="flex flex-col gap-1 text-xs text-base-600 dark:text-base-400">
				<span>{$i18n.t('settings.admin.services.mcp.token')}</span>
				<input
					class={inputClass}
					type="password"
					autocomplete="off"
					placeholder={view.config?.mcp.token_configured
						? $i18n.t('settings.admin.services.mcp.tokenPlaceholder')
						: $i18n.t('settings.admin.services.mcp.tokenNotConfigured')}
					bind:value={mcpToken}
				/>
			</label>
		</div>
		<div class="mt-2 space-y-1 text-xs text-base-600 dark:text-base-400" aria-live="polite">
			{#if mcp && !mcpConfigured}
				<p>{$i18n.t('settings.admin.services.mcp.unconfigured')}</p>
			{:else if mcp && !mcp.reachable}
				<p class="text-red-700 dark:text-red-400">
					{$i18n.t('settings.admin.services.mcp.unreachable', { error: mcp.error ?? '' })}
				</p>
			{/if}
		</div>
	</section>

	{#if view.statusError && !view.status}
		<p class="text-xs text-red-700 dark:text-red-400">
			{errorDetail(view.statusError) ?? $i18n.t('settings.admin.services.status.statusError')}
		</p>
	{:else if !view.config}
		<p class="text-xs text-base-500 dark:text-base-400">
			{$i18n.t('settings.admin.services.status.loading')}
		</p>
	{/if}

	{#each view.config?.services ?? [] as service (service.id)}
		{@const entry = statusEntry(service.id)}
		{@const phase = servicePhase(entry)}
		{@const draft = drafts[service.id]}
		<section
			class="rounded-xl border border-gray-200 p-3 dark:border-gray-800"
			aria-label={service.name}
			data-testid={`service-card-${service.id}`}
		>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div class="flex flex-wrap items-center gap-2">
					<h3 class="font-medium">{service.name}</h3>
					<span class="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800 dark:bg-blue-950 dark:text-blue-300">
						{kindLabel(service)}
					</span>
					<span
						class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium {phaseClass(phase)}"
						role="status"
					>
						{#if phase === 'starting'}
							<span class="h-3 w-3 animate-spin rounded-full border border-current border-t-transparent" aria-hidden="true"></span>
						{/if}
						{phaseLabel(phase)}
					</span>
				</div>
				<div class="flex flex-wrap items-center gap-1.5">
					<button
						type="button"
						class={buttonClass}
						disabled={controlDisabled(service.id) || phase === 'online'}
						onclick={() => runAction(service.id, 'start')}
					>
						{pendingAction(service.id, 'start')
							? $i18n.t('settings.admin.services.status.starting')
							: $i18n.t('settings.admin.services.service.start')}
					</button>
					<button
						type="button"
						class={buttonClass}
						disabled={controlDisabled(service.id) || phase !== 'online'}
						onclick={() => runAction(service.id, 'stop')}
					>
						{$i18n.t('settings.admin.services.service.stop')}
					</button>
					<button
						type="button"
						class={buttonClass}
						disabled={controlDisabled(service.id) || phase !== 'online'}
						onclick={() => runAction(service.id, 'restart')}
					>
						{$i18n.t('settings.admin.services.service.restart')}
					</button>
				</div>
			</div>

			<div class="mt-1 space-y-1 text-xs text-base-600 dark:text-base-400" aria-live="polite">
				{#if !entry}
					<p>{$i18n.t('settings.admin.services.status.loading')}</p>
				{:else}
					<p>
						{entry.endpoint.reachable
							? $i18n.t('settings.admin.services.status.endpointReachable')
							: $i18n.t('settings.admin.services.status.endpointUnreachable')}
						{#if entry.endpoint.status_code}
							· HTTP {entry.endpoint.status_code}
						{/if}
					</p>
					{#if entry.status}
						{#if entry.status.model}
							<p>{$i18n.t('settings.admin.services.status.model', { model: entry.status.model })}</p>
						{/if}
						<p>
							{$i18n.t('settings.admin.services.status.active', { active: entry.status.active })}
							{#if entry.status.ram_mib !== null}
								· {$i18n.t('settings.admin.services.status.memory', { memory: Math.round(entry.status.ram_mib) })}
							{/if}
						</p>
						{#if idleLabel(entry)}
							<p>{idleLabel(entry)}</p>
						{/if}
					{/if}
				{/if}
				{#if view.actionError}
					<p class="text-red-700 dark:text-red-400">
						{errorDetail(view.actionError) ?? $i18n.t('settings.admin.services.status.actionError')}
					</p>
				{/if}
			</div>

			{#if draft}
				<div class="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
					<label class="flex flex-col gap-1 text-xs text-base-600 dark:text-base-400">
						<span>{$i18n.t('settings.admin.services.service.url')}</span>
						<input class={inputClass} type="url" placeholder="http://192.168.31.200:18082/v1" bind:value={draft.base_url} />
					</label>
					<label class="flex flex-col gap-1 text-xs text-base-600 dark:text-base-400">
						<span>{$i18n.t('settings.admin.services.service.apiKey')}</span>
						<input
							class={inputClass}
							type="password"
							autocomplete="off"
							placeholder={service.api_key_configured
								? $i18n.t('settings.admin.services.service.apiKeyPlaceholder')
								: $i18n.t('settings.admin.services.service.notConfigured')}
							bind:value={draft.api_key}
						/>
					</label>
					<label class="flex flex-col gap-1 text-xs text-base-600 dark:text-base-400">
						<span>{$i18n.t('settings.admin.services.service.model')}</span>
						<input class={inputClass} type="text" placeholder="qwen3-embedding-0.6b" bind:value={draft.model} />
					</label>
					<label class="flex flex-col gap-1 text-xs text-base-600 dark:text-base-400">
						<span>{$i18n.t('settings.admin.services.service.idleSeconds')}</span>
						<input class={inputClass} type="text" inputmode="numeric" bind:value={draft.idle_seconds} />
					</label>
				</div>
				<div class="mt-2 flex items-center justify-between gap-2">
					<span class="text-xs text-base-500 dark:text-base-400">
						{service.auto_start
							? $i18n.t('settings.admin.services.service.autoStartOn')
							: $i18n.t('settings.admin.services.service.autoStartOff')}
					</span>
					<button
						type="button"
						class="h-7 shrink-0 rounded-lg bg-base-900 px-2.5 text-xs text-base-0 transition hover:bg-base-1000 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-base-100 dark:text-base-900 dark:hover:bg-base-0"
						disabled={view.saving}
						onclick={() => saveService(service)}
					>
						{$i18n.t('settings.admin.services.service.save')}
					</button>
				</div>
			{/if}
		</section>
	{/each}
</div>
