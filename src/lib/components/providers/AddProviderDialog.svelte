<script lang="ts">
	import { getContext, onDestroy } from 'svelte';
	import { toast } from 'svelte-sonner';
	import Modal from '$lib/components/common/Modal.svelte';
	import AccessControl from '$lib/components/workspace/common/AccessControl.svelte';
	import {
		cancelChatGPTLogin,
		cancelKimiLogin,
		completeChatGPTLogin,
		createProviderConnection,
		getChatGPTLoginStatus,
		getKimiLoginStatus,
		verifyProviderDraft,
		startChatGPTLogin,
		startKimiLogin
	} from '$lib/apis/providers';
	import type { ProviderTemplate } from '$lib/apis/providers';
	import type { ProviderError } from '$lib/utils/provider-errors';
	import {
		providerErrorActionLabelKey,
		providerErrorHint,
		providerErrorSummary
	} from '$lib/utils/provider-errors';
	import { PURPOSE_LABEL_KEYS, purposesOfCandidate } from '$lib/utils/provider-models';
	import {
		buildModelSelections,
		buildServiceConfig,
		defaultServiceEndpoint,
		discoveryLabelKey,
		endpointKindLabelKey,
		initialVoiceServices,
		serviceAdapters,
		serviceDeclaration,
		servicePresetModels,
		supportedServicePurposes,
		type ProviderServiceTemplate,
		type ServicePurpose
	} from '$lib/utils/provider-services';

	import { checkDraftResult, isMissingCatalog, shouldSkipMediaCatalog, type DraftIssue } from './provider-draft-check';

	const i18n: any = getContext('i18n');

	export let show = false;
	export let templates: ProviderTemplate[] = [];
	export let groups: { id: string; label: string; order: number }[] = [];
	export let isAdmin = false;
	export let onCreated: (() => Promise<void>) | undefined = undefined;
	export let initialVoicePurpose: 'transcription' | 'speech' | null = null;
	export let initialTemplateId = '';

	let step: 'template' | 'setup' | 'models' | 'oauth' = 'template';
	let templateId = '';
	let name = '';
	let apiKey = '';
	let baseUrl = '';
	let region = '';
	let workspaceId = '';
	let apiType = 'openai';
	let customHeaders = '';
	let manualChatModel = '';
	let manualChatName = '';
	let visibility: 'private' | 'shared' = 'private';
	let accessGrants: any[] = [];
	let candidates: any[] = [];
	let picked: string[] = [];
	let saving = false;
	let error = '';
	let errorDetail: ProviderError | null = null;
	let draftIssues: DraftIssue[] = [];
	let catalogUnavailable = false;
	let manualCatalogKey: string | null = null;
	let draftGeneration = 0;
	$: draftKey = JSON.stringify([templateId, apiKey, baseUrl, region, workspaceId, apiType,
		customHeaders, serviceEnabled, serviceKind, serviceUrl]);
	$: hasDraftFailure = !!error || draftIssues.length > 0 || manualCatalogKey !== null;
	let revealApiKey = false;
	let oauthAttempt: any = null;
	let callbackUrl = '';
	let submittingCallback = false;
	let pollTimer: ReturnType<typeof setInterval> | undefined;
	let pollGeneration = 0;
	let serviceEnabled: Record<string, boolean> = {};
	let serviceKind: Record<string, 'base_url' | 'endpoint_url'> = {};
	let serviceUrl: Record<string, string> = {};
	let serviceModels: Record<string, string[]> = {};
	let manualModel: Record<string, string> = {};
	let voiceInitialized = false;
	$: if (!show) voiceInitialized = false;
	$: if (show && initialVoicePurpose && initialTemplateId && !voiceInitialized && templates.length) {
		const initial = templates.find((item) => item.id === initialTemplateId);
		if (initial) {
			voiceInitialized = true;
			selectTemplate(initial);
			serviceEnabled = initialVoiceServices(initial, initialVoicePurpose);
			name = `${initial.name} · ${initialVoicePurpose}`;
		}
	}

	$: template = templates.find((item) => item.id === templateId) as ProviderTemplate | undefined;
	$: servicePurposes = supportedServicePurposes(template) as ServicePurpose[];
	$: enabledPurposes = servicePurposes.filter((purpose) => serviceEnabled[purpose]);
	$: mediaOnly = enabledPurposes.length > 0 && !enabledPurposes.includes('chat');
	$: skipMediaCatalog = shouldSkipMediaCatalog(template, enabledPurposes);
	$: isOAuth = template?.auth_types?.includes('oauth') ?? false;
	$: isCustom = templateId === 'custom';
	$: isBailian = templateId === 'bailian';
	$: supportedGroups = groups.filter((group) =>
		templates.some((item) => item.group === group.id && item.supported)
	);

	function readableError(err: unknown) {
		return String(err).replace(/^Error:\s*/, '');
	}

	/**
	 * Show a failure with its taxonomy when the backend sent one.
	 *
	 * A rejected sign-in and an unreachable provider need different actions, so
	 * the stage and the reason travel with the message.
	 */
	const showError = (err: unknown) => {
		errorDetail = (err as { providerError?: ProviderError | null })?.providerError ?? null;
		error = errorDetail ? providerErrorSummary(errorDetail) : readableError(err);
	};

	const bailianNeedsWorkspace = (value: string) =>
		['eu-central-1', 'us-east-1', 'ap-northeast-1'].includes(value);

	function addManualChatModel() {
		const id = manualChatModel.trim();
		if (!id) return;
		const displayName = manualChatName.trim() || id;
		if (!candidates.some((c) => (c.upstream_id ?? c.id) === id)) {
			candidates = [{ upstream_id: id, name: displayName, source: 'manual', uses: { chat: 'openai-chat' } }, ...candidates];
		}
		if (!picked.includes(id)) {
			picked = [...picked, id];
		}
		manualChatModel = '';
		manualChatName = '';
	}

	function selectTemplate(item: ProviderTemplate) {
		if (!item.supported) {
			error = item.unsupported_reason ?? $i18n.t('This provider type is not available yet.');
			errorDetail = null;
			return;
		}
		templateId = item.id;
		name = item.name;
		apiKey = '';
		baseUrl = item.default_base_url ?? '';
		region = isBailian ? 'cn-beijing' : '';
		workspaceId = '';
		apiType = 'openai';
		candidates = [];
		picked = [];
		error = '';
		errorDetail = null;
		draftIssues = [];
		manualCatalogKey = null;
		catalogUnavailable = false;
		initServices(item);
		step = 'setup';
	}

	/**
	 * Start from the services the template declares.
	 *
	 * The chat service is on by default; a media service is on when the
	 * template declares it and the operator keeps it. Every service starts
	 * with the address the template documents.
	 */
	function initServices(item: ProviderServiceTemplate) {
		const enabled: Record<string, boolean> = {};
		const kinds: Record<string, 'base_url' | 'endpoint_url'> = {};
		const urls: Record<string, string> = {};
		const models: Record<string, string[]> = {};
		const manual: Record<string, string> = {};
		for (const purpose of supportedServicePurposes(item)) {
			enabled[purpose] = purpose === 'chat';
			const fallback = defaultServiceEndpoint(item, purpose);
			kinds[purpose] = fallback.kind;
			urls[purpose] = fallback.url;
			models[purpose] = [];
			manual[purpose] = '';
		}
		serviceEnabled = enabled;
		serviceKind = kinds;
		serviceUrl = urls;
		serviceModels = models;
		manualModel = manual;
	}

	/** The service configuration the backend receives. */
	function servicesPayload() {
		const services: Record<string, unknown> = {};
		for (const purpose of servicePurposes) {
			if (!serviceEnabled[purpose]) {
				services[purpose] = { enabled: false };
				continue;
			}
			services[purpose] = buildServiceConfig(template, purpose, {
				enabled: true,
				...(purpose === 'chat'
					? {}
					: { endpoint: { kind: serviceKind[purpose], url: (serviceUrl[purpose] ?? '').trim() } })
			});
		}
		return services;
	}

	function close() {
		draftGeneration += 1;
		draftIssues = [];
		manualCatalogKey = null;
		catalogUnavailable = false;
		if (step === 'setup' && !isOAuth) saving = false;
		stopPolling();
		if (oauthAttempt?.attempt_id) {
			(oauthAttempt.provider_id === 'chatgpt'
				? cancelChatGPTLogin(oauthAttempt.attempt_id)
				: cancelKimiLogin(oauthAttempt.attempt_id)
			).catch(() => {});
		}
		oauthAttempt = null;
		callbackUrl = '';
		show = false;
		step = 'template';
		templateId = '';
		name = '';
		apiKey = '';
		baseUrl = '';
		region = '';
		workspaceId = '';
		apiType = 'openai';
		visibility = 'private';
		accessGrants = [];
		candidates = [];
		picked = [];
		error = '';
		errorDetail = null;
		serviceEnabled = {};
		serviceKind = {};
		serviceUrl = {};
		serviceModels = {};
		manualModel = {};
	}

	function stopPolling() {
		pollGeneration += 1;
		if (pollTimer) clearInterval(pollTimer);
		pollTimer = undefined;
	}

	async function created() {
		if (onCreated) await onCreated();
	}

	function openModels(models: any[], manual = false) {
		catalogUnavailable = manual;
		candidates = models;
		picked = candidates.map((model) => model.upstream_id ?? model.id);
		manualChatModel = '';
		manualChatName = '';
		for (const purpose of servicePurposes) {
			if (!serviceEnabled[purpose] || serviceDeclaration(template, purpose).discovery !== 'preset') continue;
			serviceModels = {
				...serviceModels,
				[purpose]: initialVoicePurpose && !serviceEnabled.chat
					? []
					: servicePresetModels(template, purpose).map((model) => model.upstream_id)
			};
		}
		draftIssues = [];
		manualCatalogKey = null;
		error = '';
		errorDetail = null;
		step = 'models';
	}

	async function checkConnection() {
		if (saving) return;
		const generation = ++draftGeneration;
		const key = draftKey;
		const isCurrent = () => show && step === 'setup' && generation === draftGeneration && key === draftKey;
		const enabled = enabledPurposes;
		const services = servicesPayload();
		error = '';
		errorDetail = null;
		draftIssues = [];
		manualCatalogKey = null;
		saving = true;
		try {
			let parsedHeaders: Record<string, string> | undefined = undefined;
			if (customHeaders.trim()) {
				try {
					parsedHeaders = JSON.parse(customHeaders.trim());
				} catch {
					error = $i18n.t('Invalid JSON format for custom headers');
					errorDetail = null;
					return;
				}
			}
			const result = await verifyProviderDraft({
				provider_template: templateId,
				name: name.trim() || template?.name || templateId,
				auth_type: isOAuth ? 'oauth' : 'api_key',
				config: {
					...(baseUrl.trim() ? { base_url: baseUrl.trim() } : {}),
					...(region.trim() ? { region: region.trim() } : {}),
					...(workspaceId.trim() ? { workspace_id: workspaceId.trim() } : {}),
					...(isCustom ? { api_type: apiType } : {}),
					...(parsedHeaders ? { custom_headers: parsedHeaders } : {}),
					...(Object.keys(services).length ? { services } : {})
				},
				...(apiKey ? { api_key: apiKey } : {})
			});
			if (!isCurrent()) return;
			const outcome = checkDraftResult(result, enabled);
			draftIssues = outcome.issues;
			if (outcome.kind === 'ready') openModels(enabled.includes('chat') ? result.models ?? [] : []);
			if (outcome.kind === 'manual') manualCatalogKey = key;
		} catch (err) {
			if (!isCurrent()) return;
			showError(err);
			const detail = (err as { providerError?: ProviderError | null })?.providerError;
			if (enabled.includes('chat') && isMissingCatalog(detail) &&
				(!detail?.purpose || detail.purpose === 'chat')) {
				manualCatalogKey = key;
			}
		} finally {
			if (generation === draftGeneration) saving = false;
		}
	}

	function togglePick(upstreamId: string) {
		picked = picked.includes(upstreamId)
			? picked.filter((item) => item !== upstreamId)
			: [...picked, upstreamId];
	}

	function toggleServiceModel(purpose: string, upstreamId: string) {
		const current = serviceModels[purpose] ?? [];
		serviceModels = {
			...serviceModels,
			[purpose]: current.includes(upstreamId)
				? current.filter((item) => item !== upstreamId)
				: [...current, upstreamId]
		};
	}

	/**
	 * The models the operator picked, with the purpose each one serves.
	 *
	 * A selection is a traceable declaration, not a claim that the model
	 * works: it stays untested until an explicit test says otherwise.
	 */
	function modelSelections() {
		const entries: {
			upstream_id: string;
			display_name?: string;
			purpose: ServicePurpose;
			adapter: string;
			source: 'preset' | 'manual' | 'provider';
		}[] = [];
		for (const purpose of servicePurposes) {
			if (!serviceEnabled[purpose]) continue;
			const adapter = serviceAdapters(template, purpose)[0];
			if (!adapter) continue;
			if (purpose === 'chat') {
				for (const upstreamId of picked) {
					const candidate = candidates.find(
						(item: any) => (item.upstream_id ?? item.id) === upstreamId
					);
					entries.push({
						upstream_id: upstreamId,
						display_name: candidate?.name ?? candidate?.display_name ?? upstreamId,
						purpose,
						adapter,
						source: candidate?.source === 'manual' ? 'manual' : 'provider'
					});
				}
				continue;
			}
			const discovery = serviceDeclaration(template, purpose).discovery;
			if (discovery === 'manual' || ((skipMediaCatalog || catalogUnavailable) && discovery === 'remote')) {
				const upstreamId = (manualModel[purpose] ?? '').trim();
				if (upstreamId) {
					entries.push({ upstream_id: upstreamId, purpose, adapter, source: 'manual' });
				}
				continue;
			}
			for (const upstreamId of serviceModels[purpose] ?? []) {
				const preset = servicePresetModels(template, purpose).find(
					(model) => model.upstream_id === upstreamId
				);
				entries.push({
					upstream_id: upstreamId,
					display_name: preset?.display_name ?? upstreamId,
					purpose,
					adapter,
					source: discovery === 'preset' ? 'preset' : 'provider'
				});
			}
		}
		return buildModelSelections(entries);
	}

	async function saveConnection() {
		error = '';
		errorDetail = null;
		saving = true;
		try {
			const selections = modelSelections();
			if (initialVoicePurpose && !selections.some((item) => item.uses?.[initialVoicePurpose])) {
				error = '请选择要启用的语音模型 / Select a voice model to enable.';
				return;
			}
			// The backend refuses a request whose model_ids and model_selections
			// state different model sets, so both carry the same models: the
			// curated whitelist of this connection, across every purpose.
			const modelIds = selections.length
				? [...new Set(selections.map((selection) => selection.upstream_id))]
				: picked;
			let parsedHeaders: Record<string, string> | undefined = undefined;
			if (customHeaders.trim()) {
				try {
					parsedHeaders = JSON.parse(customHeaders.trim());
				} catch {
					error = $i18n.t('Invalid JSON format for custom headers');
					errorDetail = null;
					return;
				}
			}
			await createProviderConnection({
				provider_template: templateId,
				name: name.trim() || template?.name || templateId,
				auth_type: isOAuth ? 'oauth' : 'api_key',
				visibility: isAdmin && !initialVoicePurpose ? visibility : 'private',
				config: {
					...(baseUrl.trim() ? { base_url: baseUrl.trim() } : {}),
					...(region.trim() ? { region: region.trim() } : {}),
					...(workspaceId.trim() ? { workspace_id: workspaceId.trim() } : {}),
					...(isCustom ? { api_type: apiType } : {}),
					...(parsedHeaders ? { custom_headers: parsedHeaders } : {}),
					...(Object.keys(servicesPayload()).length ? { services: servicesPayload() } : {}),
					model_ids: modelIds
				},
				...(selections.length ? { model_selections: selections } : {}),
				...(apiKey ? { api_key: apiKey } : {}),
				...(isAdmin && !initialVoicePurpose && visibility === 'shared' ? { access_control: accessGrants } : {})
			});
			await created();
			toast.success($i18n.t('Provider connection saved'));
			close();
		} catch (err) {
			showError(err);
		} finally {
			saving = false;
		}
	}

	async function beginOAuth() {
		if (saving) return;
		saving = true;
		error = '';
		errorDetail = null;
		stopPolling();
		const generation = pollGeneration;
		const signingProvider = templateId;
		try {
			const attempt =
				signingProvider === 'kimi' ? await startKimiLogin() : await startChatGPTLogin();
			if (generation !== pollGeneration) {
				(signingProvider === 'kimi'
					? cancelKimiLogin(attempt.attempt_id)
					: cancelChatGPTLogin(attempt.attempt_id)
				).catch(() => {});
				return;
			}
			if (signingProvider === 'chatgpt' && !attempt.authorization_url) {
				await cancelChatGPTLogin(attempt.attempt_id).catch(() => {});
				throw new Error($i18n.t('Update the backend to use browser-based ChatGPT sign-in.'));
			}
			callbackUrl = '';
			oauthAttempt = { ...attempt, provider_id: signingProvider };
			step = 'oauth';
			let polling = false;
			pollTimer = setInterval(
				async () => {
					if (polling || (signingProvider === 'chatgpt' && submittingCallback)) return;
					polling = true;
					try {
						const state =
							signingProvider === 'kimi'
								? await getKimiLoginStatus(attempt.attempt_id)
								: await getChatGPTLoginStatus(attempt.attempt_id);
						if (generation !== pollGeneration) return;
						if (state.status === 'complete') {
							stopPolling();
							oauthAttempt = null;
							await created();
							toast.success(
								$i18n.t('{{provider}} account connected', { provider: template?.name })
							);
							close();
						} else if (['failed', 'expired', 'error'].includes(state.status)) {
							stopPolling();
							error =
								state.message ||
								$i18n.t('{{provider}} sign-in {{status}}', {
									provider: template?.name,
									status: state.status
								});
						} else if (state.status === 'denied') {
							stopPolling();
							error = $i18n.t('{{provider}} authorization was denied.', {
								provider: template?.name ?? signingProvider
							});
						}
					} catch (err) {
						if (generation === pollGeneration) {
							stopPolling();
							showError(err);
						}
					} finally {
						polling = false;
					}
				},
				Math.max(2, attempt.interval ?? 2) * 1000
			);
		} catch (err) {
			if (generation === pollGeneration) showError(err);
		} finally {
			saving = false;
		}
	}

	async function submitCallback() {
		if (!oauthAttempt || submittingCallback || !callbackUrl.trim()) return;
		submittingCallback = true;
		error = '';
		errorDetail = null;
		const attemptId = oauthAttempt.attempt_id;
		try {
			await completeChatGPTLogin(attemptId, callbackUrl.trim());
			if (oauthAttempt?.attempt_id !== attemptId) return;
			stopPolling();
			oauthAttempt = null;
			callbackUrl = '';
			await created();
			toast.success($i18n.t('{{provider}} account connected', { provider: template?.name }));
			close();
		} catch (err) {
			if (oauthAttempt?.attempt_id === attemptId) showError(err);
		} finally {
			if (oauthAttempt?.attempt_id === attemptId) callbackUrl = '';
			submittingCallback = false;
		}
	}

	onDestroy(stopPolling);
</script>

<Modal bind:show size="md" onRequestClose={close}>
	<div class="flex flex-col gap-4" aria-labelledby="provider-wizard-title">
		<h3 id="provider-wizard-title" class="text-lg font-semibold">{$i18n.t('Add a provider')}</h3>

		{#if step === 'template'}
			<div class="max-h-[60vh] space-y-4 overflow-y-auto">
				{#each supportedGroups as group}
					<div>
						<p class="mb-2 text-xs font-medium uppercase text-gray-500 dark:text-gray-400">
							{group.label}
						</p>
						<div class="grid gap-2 sm:grid-cols-2">
							{#each templates.filter((item) => item.group === group.id) as item}
								<button
									type="button"
									class="rounded-xl border p-3 text-left disabled:opacity-60 {item.supported
										? 'border-gray-200 hover:border-blue-400 dark:border-gray-700'
										: 'border-dashed'}"
									disabled={!item.supported}
									data-testid={`provider-template-${item.id}`}
									on:click={() => selectTemplate(item)}
								>
									<span class="block font-medium">{item.name}</span>
									<span class="block text-xs text-gray-500 dark:text-gray-400">
										{item.protocol_label ?? item.protocol}
									</span>
									{#if !item.supported}
										<span class="mt-1 block text-xs text-amber-600 dark:text-amber-400">
											{item.unsupported_reason}
										</span>
									{/if}
								</button>
							{/each}
						</div>
					</div>
				{/each}
			</div>
		{:else if step === 'setup'}
			<div class="space-y-3">
				<label class="block text-xs">
					{$i18n.t('Account name')}
					<input
						class="mt-1 w-full rounded-lg border bg-transparent p-2 dark:border-gray-700"
						bind:value={name}
						maxlength="100"
					/>
				</label>

				{#if !isOAuth}
					<label class="block text-xs">
						{$i18n.t('API key')}
						<div class="mt-1 flex gap-2">
							<input
								class="w-full rounded-lg border bg-transparent p-2 dark:border-gray-700"
								type={revealApiKey ? 'text' : 'password'}
								bind:value={apiKey}
								autocomplete="new-password"
								placeholder={$i18n.t('Leave blank to keep the current key')}
							/>
							<button
								type="button"
								class="rounded-lg border px-3 text-xs dark:border-gray-700"
								on:click={() => (revealApiKey = !revealApiKey)}
							>
								{revealApiKey ? $i18n.t('Hide') : $i18n.t('Show')}
							</button>
						</div>
					</label>
				{/if}

				<label class="block text-xs">
					{$i18n.t('API address')}
					<input
						class="mt-1 w-full rounded-lg border bg-transparent p-2 dark:border-gray-700"
						bind:value={baseUrl}
						placeholder={template?.default_base_url ?? 'https://api.example.com/v1'}
					/>
				</label>

				{#if isBailian}
					<div class="grid gap-2 sm:grid-cols-2">
						<label class="block text-xs">
							{$i18n.t('Region')}
							<select
								class="mt-1 w-full rounded-lg bg-gray-100 p-2 dark:bg-gray-800"
								bind:value={region}
							>
								<option value="cn-beijing">cn-beijing</option>
								<option value="ap-southeast-1">ap-southeast-1</option>
								<option value="cn-hongkong">cn-hongkong</option>
								<option value="eu-central-1">eu-central-1</option>
								<option value="us-east-1">us-east-1</option>
								<option value="ap-northeast-1">ap-northeast-1</option>
							</select>
						</label>
						<label class="block text-xs">
							{$i18n.t('Workspace ID')}
							<input
								class="mt-1 w-full rounded-lg border bg-transparent p-2 dark:border-gray-700"
								bind:value={workspaceId}
							/>
						</label>
					</div>
				{/if}

				{#if isCustom}
					<label class="block text-xs">
						{$i18n.t('API type')}
						<select
							class="mt-1 w-full rounded-lg bg-gray-100 p-2 dark:bg-gray-800"
							bind:value={apiType}
						>
							<option value="openai">openai</option>
							<option value="responses">responses</option>
						</select>
					</label>
				{/if}

				{#if !isOAuth}
					<label class="block text-xs">
						{$i18n.t('Custom headers (optional JSON)')}
						<textarea
							class="mt-1 w-full rounded-lg border bg-transparent p-2 font-mono text-xs dark:border-gray-700"
							rows="2"
							bind:value={customHeaders}
							data-testid="provider-custom-headers"
							placeholder={'{"HTTP-Referer": "https://myapp.com", "X-Title": "MyApp"}'}
						/>
					</label>
				{/if}

				{#if !isOAuth && servicePurposes.length > 0}
					<div class="space-y-2 rounded-xl border p-3 dark:border-gray-700" data-testid="provider-services">
						<p class="text-xs font-medium">{$i18n.t('Services')}</p>
						<p class="text-xs text-gray-600 dark:text-gray-300">
							{$i18n.t(
								'Each service has its own address and model list. A service you switch off is not offered.'
							)}
						</p>
						{#each servicePurposes as purpose (purpose)}
							{@const declaration = serviceDeclaration(template, purpose)}
							<div
								class="rounded-lg border p-2 dark:border-gray-700"
								data-testid={`provider-service-${purpose}`}
							>
								<label class="flex items-center gap-2 text-xs">
									<input
										type="checkbox"
										checked={serviceEnabled[purpose] !== false}
										disabled={!!initialVoicePurpose}
										on:change={(event) =>
											(serviceEnabled = {
												...serviceEnabled,
												[purpose]: (event.currentTarget as HTMLInputElement).checked
											})}
									/>
									{$i18n.t(PURPOSE_LABEL_KEYS[purpose])}
									<span class="text-gray-500 dark:text-gray-400">
										· {$i18n.t(discoveryLabelKey(declaration.discovery ?? 'none'))}
									</span>
								</label>
								{#if purpose !== 'chat' && serviceEnabled[purpose] !== false}
									<div class="mt-2 space-y-2">
										<label class="block text-xs">
											{$i18n.t('Address mode')}
											<select
												class="mt-1 w-full rounded-lg bg-gray-100 p-2 dark:bg-gray-800"
												data-testid={`provider-service-kind-${purpose}`}
												bind:value={serviceKind[purpose]}
											>
												<option value="base_url">{$i18n.t(endpointKindLabelKey('base_url'))}</option>
												<option value="endpoint_url">
													{$i18n.t(endpointKindLabelKey('endpoint_url'))}
												</option>
											</select>
										</label>
										<label class="block text-xs">
											{$i18n.t('Service address')}
											<input
												class="mt-1 w-full rounded-lg border bg-transparent p-2 dark:border-gray-700"
												data-testid={`provider-service-url-${purpose}`}
												bind:value={serviceUrl[purpose]}
											/>
										</label>
									</div>
								{/if}
							</div>
						{/each}
					</div>
				{/if}

				{#if isAdmin && !initialVoicePurpose}
					<label class="block text-xs">
						{$i18n.t('Visibility')}
						<select
							class="mt-1 w-full rounded-lg bg-gray-100 p-2 dark:bg-gray-800"
							bind:value={visibility}
						>
							<option value="private">{$i18n.t('Private')}</option>
							<option value="shared">{$i18n.t('Shared')}</option>
						</select>
					</label>
					{#if visibility === 'shared'}
						<AccessControl bind:accessGrants accessRoles={['read']} />
					{/if}
				{/if}

				{#if mediaOnly && !isOAuth}
					<p class="text-xs text-gray-600 dark:text-gray-300">
						{$i18n.t('This check only confirms that the media endpoints can be reached. Run a model test after saving.')}
					</p>
				{/if}
				{#if draftIssues.length}
					<div role="status" class="space-y-2 rounded-lg bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300" data-testid="provider-draft-issues">
						{#each draftIssues as issue}
							<div class="break-words">
								<p>
									{issue.purpose ? `${$i18n.t(PURPOSE_LABEL_KEYS[issue.purpose])} · ` : ''}
									{issue.error ? providerErrorSummary(issue.error) : $i18n.t('The connection check failed.')}
								</p>
								{#if issue.error}
									<p>{providerErrorHint(issue.error)}</p>
									<p>{$i18n.t('Suggested action: {{action}}', {
										action: $i18n.t(providerErrorActionLabelKey(issue.error, { authType: 'api_key' }))
									})}</p>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
				{#if manualCatalogKey === draftKey}
					<p role="status" class="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
						{$i18n.t('The provider did not return a model list. Use the exact model ID from the provider’s documentation.')}
					</p>
				{/if}

				<div class="flex flex-wrap justify-between gap-2">
					<button
						type="button"
						class="rounded-lg border px-3 py-2 text-sm dark:border-gray-700"
						disabled={saving}
						data-testid="provider-back"
						on:click={() => (step = 'template')}
					>
						{$i18n.t('Back')}
					</button>
					{#if isOAuth}
						<button
							type="button"
							class="rounded-lg bg-black px-4 py-2 text-sm text-white disabled:opacity-50 dark:bg-white dark:text-black"
							disabled={saving}
							data-testid="provider-verify"
							on:click={beginOAuth}
						>
							{$i18n.t('Sign in with {{provider}}', { provider: template?.name ?? '' })}
						</button>
					{:else}
						<button
							type="button"
							class="rounded-lg bg-black px-4 py-2 text-sm text-white disabled:opacity-50 dark:bg-white dark:text-black"
							disabled={saving ||
								!apiKey.trim() ||
								(isCustom && !baseUrl.trim()) ||
								(isBailian && bailianNeedsWorkspace(region) && !workspaceId.trim())}
							data-testid="provider-verify"
							on:click={checkConnection}
						>
							{saving ? $i18n.t('Checking…') : hasDraftFailure ? $i18n.t('Retry') : $i18n.t('Check connection')}
						</button>
						{#if manualCatalogKey === draftKey}
							<button
								type="button"
								class="rounded-lg border px-3 py-2 text-sm dark:border-gray-700"
								disabled={saving}
								data-testid="provider-continue-manual"
								on:click={() => openModels([], true)}
							>
								{$i18n.t('Continue with manual model entry')}
							</button>
						{/if}
					{/if}
				</div>
			</div>
		{:else if step === 'models'}
			<div class="space-y-3">
				<p class="text-xs text-gray-600 dark:text-gray-300">
					{$i18n.t('Pick the models you want to use. You can change this later.')}
				</p>
				{#each servicePurposes as purpose (purpose)}
					{#if !serviceEnabled[purpose]}
						<div class="rounded-lg border border-dashed p-3 text-xs" data-testid={`provider-models-${purpose}`}>
							{$i18n.t('{{purpose}} is switched off.', {
								purpose: $i18n.t(PURPOSE_LABEL_KEYS[purpose])
							})}
						</div>
					{:else}
						{@const discovery = serviceDeclaration(template, purpose).discovery ?? 'none'}
						<div class="space-y-2" data-testid={`provider-models-${purpose}`}>
							<p class="text-xs font-medium">{$i18n.t(PURPOSE_LABEL_KEYS[purpose])}</p>
							{#if discovery === 'preset'}
								<p class="text-xs text-gray-600 dark:text-gray-300">
									{$i18n.t('These are official presets. Run a model test after saving to verify that they work.')}
								</p>
								{#each servicePresetModels(template, purpose) as model (model.upstream_id)}
									<label
										class="flex items-start gap-2 rounded-lg px-2 py-1 hover:bg-gray-50 dark:hover:bg-gray-800"
									>
										<input
											type="checkbox"
											checked={(serviceModels[purpose] ?? []).includes(model.upstream_id)}
											on:change={() => toggleServiceModel(purpose, model.upstream_id)}
										/>
										<span class="min-w-0">
											<span class="block break-all">{model.display_name ?? model.upstream_id}</span>
											<span class="block break-all text-xs text-gray-500 dark:text-gray-400">
												{model.upstream_id}
											</span>
										</span>
									</label>
								{/each}
							{:else if purpose !== 'chat' && (discovery === 'manual' || ((skipMediaCatalog || catalogUnavailable) && discovery === 'remote'))}
								<p class="text-xs text-gray-600 dark:text-gray-300">
									{$i18n.t('Enter the exact model ID from the provider’s documentation. Run a model test after saving.')}
								</p>
								<input
									class="w-full rounded-lg border bg-transparent p-2 text-xs dark:border-gray-700"
									data-testid={`provider-manual-model-${purpose}`}
									bind:value={manualModel[purpose]}
									placeholder={$i18n.t('Model id')}
								/>
							{:else if purpose === 'chat'}
								{#if catalogUnavailable}
									<p class="rounded-lg border border-dashed p-3 text-xs">
										{$i18n.t('The provider did not return a model list. Use the exact model ID from the provider’s documentation.')}
									</p>
								{/if}
								{#if candidates.length > 0}
									<div class="max-h-[45vh] space-y-1 overflow-y-auto">
										{#each candidates as candidate (candidate.upstream_id ?? candidate.id)}
											<label
												class="flex items-start gap-2 rounded-lg px-2 py-1 hover:bg-gray-50 dark:hover:bg-gray-800"
											>
												<input
													type="checkbox"
													checked={picked.includes(candidate.upstream_id ?? candidate.id)}
													on:change={() => togglePick(candidate.upstream_id ?? candidate.id)}
												/>
												<span class="min-w-0">
													<span class="block break-all">{candidate.name ?? candidate.upstream_id}</span>
													<span class="block break-all text-xs text-gray-500 dark:text-gray-400">
														{candidate.upstream_id}
														{purposesOfCandidate(candidate).length > 0
															? `· ${purposesOfCandidate(candidate)
																	.map((purpose) => $i18n.t(PURPOSE_LABEL_KEYS[purpose]))
																	.join(' / ')}`
															: ''}
													</span>
												</span>
											</label>
										{/each}
									</div>
								{/if}
								<div class="rounded-xl border p-2.5 bg-gray-50/60 dark:bg-gray-800/40 space-y-2 mt-2" data-testid="provider-manual-chat-box">
									<p class="font-medium text-xs">{$i18n.t('Add custom model')}</p>
									<p class="text-xs text-gray-600 dark:text-gray-300">
										{$i18n.t('Enter the exact model ID from the provider’s documentation. Run a model test after saving.')}
									</p>
									<div class="flex gap-2">
										<input
											class="flex-1 rounded-lg border bg-transparent p-1.5 text-xs dark:border-gray-700"
											bind:value={manualChatModel}
											data-testid="provider-manual-chat-model-input"
											placeholder={$i18n.t('Model ID, e.g. gpt-4o')}
										/>
										<input
											class="w-1/3 rounded-lg border bg-transparent p-1.5 text-xs dark:border-gray-700"
											bind:value={manualChatName}
											placeholder={$i18n.t('Name (optional)')}
										/>
										<button
											type="button"
											class="rounded-lg bg-black px-3 py-1.5 text-xs text-white disabled:opacity-50 dark:bg-white dark:text-black"
											disabled={!manualChatModel.trim()}
											data-testid="provider-manual-chat-model-add"
											on:click={addManualChatModel}
										>
											{$i18n.t('Add')}
										</button>
									</div>
								</div>
							{/if}
						</div>
					{/if}
				{/each}
				<div class="flex flex-wrap justify-between gap-2">
					<button
						type="button"
						class="rounded-lg border px-3 py-2 text-sm dark:border-gray-700"
						data-testid="provider-back"
						on:click={() => (step = 'setup')}
					>
						{$i18n.t('Back')}
					</button>
					<button
						type="button"
						class="rounded-lg bg-black px-4 py-2 text-sm text-white disabled:opacity-50 dark:bg-white dark:text-black"
						disabled={saving || (candidates.length > 0 && picked.length === 0)}
						data-testid="provider-save"
						on:click={saveConnection}
					>
						{$i18n.t('Save provider')}
					</button>
				</div>
			</div>
		{:else if step === 'oauth'}
			<div class="space-y-3">
				{#if templateId === 'chatgpt'}
					<p class="text-xs">
						{$i18n.t('Open the authorization page, then paste the final URL back here.')}
					</p>
					<a
						class="break-all text-sm text-blue-600 underline dark:text-blue-300"
						href={oauthAttempt?.authorization_url ?? '#'}
						target="_blank"
						rel="noreferrer"
					>
						{oauthAttempt?.authorization_url ?? ''}
					</a>
					<label class="block text-xs">
						{$i18n.t('Callback URL')}
						<div class="mt-1 flex gap-2">
							<input
								id="chatgpt-callback-url"
								class="w-full rounded-lg border bg-transparent p-2 dark:border-gray-700"
								bind:value={callbackUrl}
							/>
							<button
								type="button"
								class="rounded-lg border px-3 text-xs disabled:opacity-50 dark:border-gray-700"
								disabled={submittingCallback || !callbackUrl.trim()}
								on:click={submitCallback}
							>
								{$i18n.t('Submit')}
							</button>
						</div>
					</label>
				{:else}
					<p class="text-xs">
						{$i18n.t('Open the verification page and enter the code below.')}
					</p>
					<a
						class="break-all text-sm text-blue-600 underline dark:text-blue-300"
						href={oauthAttempt?.verification_uri_complete ?? oauthAttempt?.verification_uri ?? '#'}
						target="_blank"
						rel="noreferrer"
					>
						{oauthAttempt?.verification_uri_complete ?? oauthAttempt?.verification_uri ?? ''}
					</a>
					<p class="rounded-lg bg-gray-100 p-3 font-mono text-sm dark:bg-gray-800">
						{oauthAttempt?.user_code ?? ''}
					</p>
				{/if}
				<p class="text-xs text-gray-500 dark:text-gray-400">
					{$i18n.t('Waiting for the provider to confirm the sign-in…')}
				</p>
			</div>
		{/if}

		{#if error}
			<div
				role="status"
				class="rounded-lg bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300"
				data-testid="provider-dialog-error"
			>
				<p class="break-words">{error}</p>
				{#if errorDetail}
					<p class="mt-1">
						{$i18n.t('Suggested action: {{action}}', {
							action: $i18n.t(
								providerErrorActionLabelKey(errorDetail, {
									authType: isOAuth ? 'oauth' : 'api_key'
								})
							)
						})}
					</p>
					<p class="mt-1 leading-relaxed">{providerErrorHint(errorDetail)}</p>
				{/if}
			</div>
		{/if}

		{#if step !== 'template'}
			<button
				type="button"
				class="self-end rounded-lg border px-3 py-2 text-sm dark:border-gray-700"
				aria-label={$i18n.t('Cancel')}
				on:click={close}
			>
				{$i18n.t('Cancel')}
			</button>
		{/if}
	</div>
</Modal>
