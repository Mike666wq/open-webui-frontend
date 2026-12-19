<script lang="ts">
	import ProviderModelSelect from '$lib/components/common/ProviderModelSelect.svelte';
	import { getProviderModels } from '$lib/apis/providers';
	import { authorizedRecordingModel } from '$lib/utils/provider-services';
	import { onMount, getContext, tick } from 'svelte';
	import { v4 as uuidv4 } from 'uuid';
	import { toast } from 'svelte-sonner';
	import { beforeNavigate, afterNavigate } from '$app/navigation';
	import { models, user, config as backendConfig, WEBUI_NAME } from '$lib/stores';
	import PageTitle from '$lib/components/common/PageTitle.svelte';
	import DocumentWorkspaceNav from '$lib/components/workspace/Knowledge/DocumentWorkspaceNav.svelte';
	import { getNoteById, updateNoteById } from '$lib/apis/notes';
	import {
		getKnowledgeBases,
		addFileToKnowledgeById,
		updateFileFromKnowledgeById
	} from '$lib/apis/knowledge';
	import { uploadFile, updateFileDataContentById, renameFileById } from '$lib/apis/files';
	import {
		recordingRequest,
		getRecordingNote,
		RecordingNoteError,
		RecordingRequestError,
		uploadRecording,
		recordingsUrl,
		type RecordingJob,
		type RecordingConfig
	} from '$lib/apis/recordings';
	import {
		transcriptText,
		timeLabel,
		hasCompleteSegments,
		snapshotFingerprint,
		knowledgeSnapshotState,
		summaryRequestKey,
		formatSyncTime,
		mapWithConcurrency,
		transcriptNoteUpdate,
		recordingErrorView
	} from './Recordings/utils';
	const i18n = getContext<typeof import('$lib/i18n').default>('i18n');
	let selectedModelRef = '';
	let retryModelRef = '';
	let jobs: RecordingJob[] = [];
	let selected: RecordingJob | null = null;
	let configuration: RecordingConfig | null = null;
	let selectedFile: File | null = null;
	let fileInput: HTMLInputElement;
	let uploadKey = '';
	let progress = 0;
	let uploading = false;
	let busy = false;
	let error = '';
	let pollingError = '';
	let audioError = false;
	let audioReload = 0;
	let note: any = null;
	let documentTitle = '';
	let savedTitle = '';
	let working = '';
	let actionErrors: Record<string, string> = {};
	let knowledgeNotice = '';
	let content = '';
	let savedContent = '';
	let documentId = '';
	let audio: HTMLAudioElement;
	let model = '';
	let template = 'class';
	let summaryDetails: Record<string, { title?: string; createdAt?: number }> = {};
	let summarySlow = false;
	let summaryAnchor: HTMLElement;
	let timestamps = true;
	let speakers = true;
	let speakerNames: Record<string, string> = {};
	let knowledge: any[] = [];
	let knowledgeId = '';
	let more = true;
	let deleteConfirm = false;
	let deleteTaskConfirm = false;
	let missingNotes = new Set<string>();
	let removedTaskNotice = '';
	let taskFilter = 'all';
	let removedTaskIds = new Set<string>();
	let compactLayout = false;
	let compactListVisible = true;
	let recordingsPageEl: HTMLDivElement;
	let savedListScroll = 0;
	let detailBackButton: HTMLButtonElement;
	let initialDeepLinkReady = false;
	let activeDeepLinkId = '';
	let uploadPanelOpen = false;
	let uploadPanelTouched = false;
	let uploadPanelEl: HTMLElement;
	$: compactReading = compactLayout && !!selected && !compactListVisible;
	$: visibleJobs = jobs.filter(
		(job) =>
			taskFilter === 'all' || (taskFilter === 'audio' ? job.source_present : !job.source_present)
	);
	$: dirty = content !== savedContent || documentTitle !== savedTitle;
	$: snapshotState = knowledgeSnapshotState(note?.meta, knowledgeId, documentTitle, content);
	$: savedKnowledgeEntries = note
		? Object.entries(note.meta?.recording_knowledge ?? {}).map(([id]) => {
				const base = knowledge.find((k: any) => k.id === id);
				return {
					id,
					name: base?.name ?? $i18n.t('Knowledge base unavailable'),
					state: knowledgeSnapshotState(note.meta, id, documentTitle, content),
					syncedAt: note.meta?.recording_knowledge_sync?.[id]?.updated_at as number | undefined
				};
			})
		: [];
	$: speakerIds = [
		...new Set((selected?.segments ?? []).map((s) => s.speaker).filter((s): s is string => !!s))
	];
	$: selectedErrorView =
		selected && (selected.error || selected.state === 'interrupted')
			? recordingErrorView(
					selected.error,
					{
						state: selected.state,
						completedChunks: selected.completed_chunks,
						totalChunks: selected.total_chunks
					},
					(key, options) => $i18n.t(key, options)
				)
			: null;
	$: documents = selected ? [selected.note_id, ...selected.summary_note_ids] : [];
	const stateNames: Record<string, string> = {
		queued: 'Queued',
		preparing: 'Preparing audio',
		transcribing: 'Transcribing',
		saving: 'Saving document',
		completed: 'Completed',
		failed: 'Failed',
		interrupted: 'Interrupted',
		cancelled: 'Cancelled'
	};
	const active = (job: RecordingJob) =>
		['queued', 'preparing', 'transcribing', 'saving'].includes(job.state);
	beforeNavigate(({ cancel }) => {
		if (
			(dirty || uploading) &&
			!window.confirm(
				$i18n.t('Leave this page? Unsaved changes or the current upload may be lost.')
			)
		)
			cancel();
	});
	async function execute(action: () => Promise<void>, operation = '') {
		if (busy) return;
		busy = true;
		working = operation;
		if (operation) actionErrors = { ...actionErrors, [operation]: '' };
		error = '';
		try {
			await action();
		} catch (e) {
			const message = String(e instanceof Error ? e.message : e);
			if (operation) actionErrors = { ...actionErrors, [operation]: message };
			else error = message;
			toast.error(message);
		} finally {
			busy = false;
			working = '';
		}
	}
	async function loadDocument(id: string) {
		if (dirty && !window.confirm($i18n.t('Discard unsaved changes?'))) {
			documentId = note?.id ?? '';
			return;
		}
		if (!id) return;
		let loaded;
		try {
			loaded = await getRecordingNote(localStorage.token, id);
		} catch (e) {
			if (!(e instanceof RecordingNoteError) || ![403, 404].includes(e.status)) throw e;
			missingNotes = new Set([...missingNotes, id]);
			note = null;
			documentId = id;
			content = savedContent = documentTitle = savedTitle = '';
			return;
		}
		missingNotes.delete(id);
		missingNotes = new Set(missingNotes);
		note = loaded;
		documentId = id;
		content = savedContent = loaded?.data?.content?.md ?? '';
		documentTitle = savedTitle = loaded.title;
		knowledgeNotice = '';
		actionErrors = { knowledgeList: actionErrors.knowledgeList ?? '' };
	}
	async function selectJob(job: RecordingJob) {
		if (dirty && !window.confirm($i18n.t('Discard unsaved changes?'))) return;
		content = savedContent;
		documentTitle = savedTitle;
		try {
			selected = await recordingRequest<RecordingJob>(localStorage.token, `/${job.id}`);
			removedTaskNotice = '';
		} catch (e) {
			if (!(e instanceof RecordingRequestError) || e.status !== 404) throw e;
			removedTaskIds = new Set([...removedTaskIds, job.id]);
			jobs = jobs.filter((item) => item.id !== job.id);
			selected = null;
			note = null;
			content = savedContent = documentTitle = savedTitle = '';
			removedTaskNotice = $i18n.t(
				'This task record was removed or is unavailable. Existing notes and knowledge documents are managed separately.'
			);
			return;
		}
		retryModelRef = selected.config?.model_ref ?? '';
		actionErrors = { knowledgeList: actionErrors.knowledgeList ?? '' };
		knowledgeNotice = '';
		speakerNames = { ...selected.speaker_names };
		deleteConfirm = false;
		deleteTaskConfirm = false;
		audioError = false;
		note = null;
		documentId = '';
		content = savedContent = '';
		documentTitle = savedTitle = '';
		if (selected.state === 'completed') {
			await loadDocument(selected.note_id);
			void loadSummaryDetails(selected.summary_note_ids);
		}
	}
	async function refresh() {
		const rows = await recordingRequest<RecordingJob[]>(localStorage.token);
		jobs = [...rows, ...jobs.slice(50)].filter((job) => !removedTaskIds.has(job.id));
		more = rows.length === 50;
		if (selected) {
			const id = selected.id;
			let result: RecordingJob;
			try {
				result = await recordingRequest<RecordingJob>(localStorage.token, `/${id}`);
			} catch (e) {
				if (!(e instanceof RecordingRequestError) || e.status !== 404) throw e;
				removedTaskIds = new Set([...removedTaskIds, id]);
				jobs = jobs.filter((job) => job.id !== id);
				if (selected?.id === id) {
					selected = null;
					// Keep an unsaved document in memory; task deletion does not delete notes.
					removedTaskNotice = $i18n.t(
						'This task record was removed or is unavailable. Existing notes and knowledge documents are managed separately.'
					);
				}
				pollingError = '';
				return;
			}
			if (selected?.id !== id) return;
			selected = result;
			if (!note && result.state === 'completed' && !missingNotes.has(documentId || result.note_id))
				await loadDocument(documentId || result.note_id);
			if (result.state === 'completed') void loadSummaryDetails(result.summary_note_ids);
		}
		pollingError = '';
	}
	async function loadKnowledge() {
		const bases = await getKnowledgeBases(localStorage.token);
		knowledge = (Array.isArray(bases) ? bases : (bases.items ?? [])).filter(
			(k: any) => k.write_access !== false && k.type !== 'external'
		);
		actionErrors = { ...actionErrors, knowledgeList: '' };
	}
	onMount(() => {
		let disposed = false;
		let timer: ReturnType<typeof setTimeout>;
		const poll = async () => {
			try {
				await refresh();
			} catch (e) {
				pollingError = String(e instanceof Error ? e.message : e);
			}
			if (!disposed) timer = setTimeout(poll, 4000);
		};
		execute(async () => {
			configuration = await recordingRequest<RecordingConfig>(localStorage.token, '/config');
			selectedModelRef = configuration.default_model_ref ?? '';
			const requestedModelRef = new URLSearchParams(location.search).get('model_ref');
			if (requestedModelRef) {
				try {
					const available = await getProviderModels('transcription');
					const authorized = authorizedRecordingModel(requestedModelRef, available?.data ?? []);
					if (authorized) {
						selectedModelRef = authorized;
					} else {
						toast.error(
							'该转写模型不可用或无权使用 / This transcription model is unavailable or not permitted.'
						);
					}
				} catch {
					toast.error('无法验证转写模型权限 / Could not verify access to the transcription model.');
				}
			}
			await loadKnowledge().catch((e) => {
				actionErrors = {
					...actionErrors,
					knowledgeList: String(e instanceof Error ? e.message : e)
				};
			});
			try {
				await refresh();
			} catch (e) {
				pollingError = String(e instanceof Error ? e.message : e);
			}
			const id = new URLSearchParams(location.search).get('id');
			activeDeepLinkId = id ?? '';
			if (id) {
				await selectJob({ id } as RecordingJob);
				compactListVisible = false;
				if (selected) uploadPanelOpen = false;
			} else if (!uploadPanelTouched) {
				uploadPanelOpen = jobs.length === 0;
			}
			initialDeepLinkReady = true;
		}).finally(() => {
			if (!disposed) timer = setTimeout(poll, 4000);
		});
		const unload = (e: BeforeUnloadEvent) => {
			if (dirty || uploading) {
				e.preventDefault();
				e.returnValue = '';
			}
		};
		window.addEventListener('beforeunload', unload);
		return () => {
			disposed = true;
			clearTimeout(timer);
			window.removeEventListener('beforeunload', unload);
		};
	});
	onMount(() => {
		const media = window.matchMedia('(max-width: 1023px)');
		const update = () => {
			compactLayout = media.matches;
			if (!compactLayout) compactListVisible = true;
		};
		update();
		media.addEventListener('change', update);
		return () => media.removeEventListener('change', update);
	});
	afterNavigate(({ to }) => {
		if (!initialDeepLinkReady) return;
		const id = to?.url.searchParams.get('id') ?? '';
		if (id === activeDeepLinkId) return;
		activeDeepLinkId = id;
		if (!id) {
			if (compactLayout) compactListVisible = true;
			return;
		}
		void execute(async () => {
			await selectJob({ id } as RecordingJob);
			if (selected && !uploading) uploadPanelOpen = false;
			if (compactLayout) {
				compactListVisible = false;
				await tick();
				recordingsPageEl?.scrollTo({ top: 0 });
			}
		});
	});

	const openTask = async (job: RecordingJob) => {
		if (compactLayout) {
			if (recordingsPageEl) savedListScroll = recordingsPageEl.scrollTop;
			compactListVisible = false;
			await tick();
			recordingsPageEl?.scrollTo({ top: 0 });
		}
		if (!uploading) uploadPanelOpen = false;
		if (selected?.id === job.id) return;
		await execute(() => selectJob(job));
		if (compactLayout) {
			await tick();
			detailBackButton?.focus({ preventScroll: true });
		}
	};

	async function toggleUploadPanel(force?: boolean) {
		if (uploading) return;
		uploadPanelTouched = true;
		uploadPanelOpen = typeof force === 'boolean' ? force : !uploadPanelOpen;
		if (uploadPanelOpen) {
			await tick();
			recordingsPageEl?.scrollTo({ top: 0 });
		}
	}

	const showTaskList = async () => {
		compactListVisible = true;
		await tick();
		if (recordingsPageEl) recordingsPageEl.scrollTop = savedListScroll;
		document
			.querySelector<HTMLButtonElement>('.recordings-page .task[aria-pressed="true"]')
			?.focus({ preventScroll: true });
	};

	async function upload() {
		if (!selectedFile || uploading) return;
		uploading = true;
		progress = 0;
		error = '';
		try {
			const job = await uploadRecording(
				localStorage.token,
				selectedFile,
				uploadKey,
				(value) => (progress = value),
				selectedModelRef
			);
			selectedFile = null;
			if (fileInput) fileInput.value = '';
			jobs = [job, ...jobs.filter((item) => item.id !== job.id)];
			uploadPanelOpen = false;
			uploadPanelTouched = true;
			try {
				await selectJob(job);
				if (compactLayout) {
					compactListVisible = false;
					await tick();
					recordingsPageEl?.scrollTo({ top: 0 });
				}
				await refresh();
			} catch (e) {
				// Upload acceptance is independent from subsequent status reads.
				pollingError = String(e instanceof Error ? e.message : e);
			}
		} catch (e) {
			error = String(e instanceof Error ? e.message : e);
		} finally {
			uploading = false;
		}
	}
	async function save() {
		if (!note) return;
		if (!documentTitle.trim()) throw new Error($i18n.t('Document title is required'));
		note = await updateNoteById(
			localStorage.token,
			note.id,
			transcriptNoteUpdate(documentTitle.trim(), content, note.meta)
		);
		savedContent = content;
		documentTitle = savedTitle = note.title;
		toast.success($i18n.t('Saved'));
	}
	async function removeTask() {
		if (!selected) return;
		if (dirty) await save();
		const id = selected.id;
		await recordingRequest(localStorage.token, `/${id}`, 'DELETE');
		removedTaskIds = new Set([...removedTaskIds, id]);
		selected = null;
		note = null;
		content = savedContent = documentTitle = savedTitle = documentId = '';
		deleteTaskConfirm = false;
		jobs = jobs.filter((job) => job.id !== id);
		toast.success($i18n.t('Task record deleted. Notes and knowledge documents were kept.'));
		await refresh();
	}
	function download(text: string, name: string, extension: string) {
		const url = URL.createObjectURL(
			new Blob([text], {
				type: extension === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8'
			})
		);
		const a = document.createElement('a');
		a.href = url;
		a.download = `${name.replace(/[\\/:*?"<>|]/g, '_')}.${extension}`;
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
	async function loadSummaryDetails(ids: string[]) {
		const pending = ids.filter((id) => !summaryDetails[id]);
		if (!pending.length) return;
		await mapWithConcurrency(pending, 3, async (id) => {
			try {
				const loaded = await getRecordingNote(localStorage.token, id);
				summaryDetails = {
					...summaryDetails,
					[id]: { title: loaded?.title ?? '', createdAt: loaded?.created_at }
				};
			} catch {
				// Titles are informational; keep the index fallback when a read fails.
				summaryDetails = { ...summaryDetails, [id]: {} };
			}
		});
	}
	async function generateSummary(requestKey = '') {
		if (!selected) return;
		if (dirty) await save();
		let sourceTitle = '';
		let sourceContent = '';
		if (documentId === selected.note_id && note?.id === selected.note_id) {
			// The loaded transcript was just saved above; its saved state is the server state.
			sourceTitle = savedTitle;
			sourceContent = savedContent;
		} else {
			const source = await getRecordingNote(localStorage.token, selected.note_id);
			sourceTitle = source?.title ?? '';
			sourceContent = source?.data?.content?.md ?? '';
		}
		const key =
			requestKey ||
			summaryRequestKey(
				selected.id,
				template,
				model,
				snapshotFingerprint(sourceTitle, sourceContent)
			);
		summarySlow = false;
		const slowTimer = setTimeout(() => (summarySlow = true), 30000);
		try {
			const result = await recordingRequest<{ note_id: string }>(
				localStorage.token,
				`/${selected.id}/summary`,
				'POST',
				{ model, template, request_key: key }
			);
			toast.success($i18n.t('Organized note generated'));
			await refresh();
			await loadDocument(result.note_id);
			summaryAnchor?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
		} finally {
			clearTimeout(slowTimer);
			summarySlow = false;
		}
	}
	async function syncKnowledge() {
		if (!note || !knowledgeId) return;
		knowledgeNotice = '';
		if (dirty) await save();
		const fresh = await getNoteById(localStorage.token, note.id);
		const mappings = fresh.meta?.recording_knowledge ?? {};
		let fileId = mappings[knowledgeId];
		if (fileId) {
			await renameFileById(localStorage.token, fileId, `${fresh.title}.md`);
			await updateFileDataContentById(localStorage.token, fileId, content);
			await updateFileFromKnowledgeById(localStorage.token, knowledgeId, fileId);
		} else {
			const file = await uploadFile(
				localStorage.token,
				new File([content], `${fresh.title}.md`, { type: 'text/markdown' }),
				null,
				true,
				true
			);
			if (file.error) throw new Error(file.error);
			await addFileToKnowledgeById(localStorage.token, knowledgeId, file.id);
			fileId = file.id;
		}
		note = await updateNoteById(
			localStorage.token,
			fresh.id,
			transcriptNoteUpdate(fresh.title, content, {
				...fresh.meta,
				recording_knowledge: { ...mappings, [knowledgeId]: fileId },
				recording_knowledge_sync: {
					...fresh.meta?.recording_knowledge_sync,
					[knowledgeId]: {
						fingerprint: snapshotFingerprint(fresh.title, content),
						updated_at: Date.now()
					}
				}
			})
		);
		knowledgeNotice = $i18n.t('Saved {{document}} to {{knowledge}}', {
			document: fresh.title,
			knowledge: knowledge.find((base) => base.id === knowledgeId)?.name ?? knowledgeId
		});
		toast.success($i18n.t('Knowledge snapshot updated'));
	}
</script>

<!-- LICENSE covers this Open WebUI browser-title identifier.
	Do not alter, remove, obscure, or replace it except as LICENSE permits:
	https://docs.openwebui.com/license. -->
<PageTitle title={$i18n.t('Recording to document') + ' / ' + $WEBUI_NAME} />
<div
	bind:this={recordingsPageEl}
	data-qy-paper="material"
	class="recordings-page w-full min-w-0 h-full overflow-y-auto"
>
	<div
		class="recordings-surface min-h-full {compactReading
			? 'recordings-detail-mode'
			: 'space-y-6'}"
	>
		<header
			class="recording-header {compactReading ? 'hidden' : ''}"
			data-testid="recording-header"
		>
			<div class="recording-header__row">
				<div class="recording-heading">
					<div class="recording-heading__title">
						<a class="recording-back" href="/notes">← {$i18n.t('Notes')}</a>
						<h1>{$i18n.t('Recording to document')}</h1>
					</div>
					<p class="recording-intro">
						{$i18n.t(
							'Upload a recording, keep the transcript, then optionally create class notes or meeting minutes.'
						)}
					</p>
				</div>
				<div class="recording-header__actions flex items-center gap-2">
					<DocumentWorkspaceNav active="recordings" />
					<button
						type="button"
						class="upload-trigger"
						aria-expanded={uploadPanelOpen}
						aria-controls="recording-upload-panel"
						data-testid="toggle-upload-panel"
						disabled={uploading}
						on:click={() => toggleUploadPanel()}
					>
						<span class="upload-trigger__mark" aria-hidden="true"
							>{uploadPanelOpen ? '×' : '+'}</span
						>
						<span>{uploadPanelOpen ? $i18n.t('Hide') : $i18n.t('Upload recording')}</span>
					</button>
				</div>
			</div>
		</header>
		{#if error}<div role="alert" class="recordings-alert recordings-alert--error break-words">
				{error}
				<button class="ml-3 underline" on:click={() => (error = '')}>{$i18n.t('Dismiss')}</button>
			</div>{/if}
		{#if removedTaskNotice}<p role="status" class="recordings-alert recordings-alert--warn">
				{removedTaskNotice}
			</p>{/if}
		{#if pollingError}<div
				data-testid="recording-poll-warning"
				role="status"
				class="recordings-alert recordings-alert--warn break-words"
			>
				{$i18n.t(
					'Task status could not be refreshed. Background transcription may still be running; this page will retry automatically.'
				)}
				<details><summary>{$i18n.t('Details')}</summary>{pollingError}</details>
			</div>{/if}
		{#if configuration && !configuration.configured}<div
				role="status"
				class="recordings-alert recordings-alert--warn"
			>
				{$i18n.t('Configure cloud speech-to-text in Admin Settings → Audio before uploading.')}
				<p class="mt-1">{configuration.reason}</p>
			</div>{/if}
		{#if uploadPanelOpen}
			<section
				id="recording-upload-panel"
				bind:this={uploadPanelEl}
				class="upload-panel"
				aria-label={$i18n.t('Upload recording')}
				data-testid="upload-panel"
			>
				<div class="upload-panel__head">
					<div class="section-heading">
						<span class="step-number">01</span>
						<div>
							<h2>{$i18n.t('Upload recording')}</h2>
							<p class="section-caption">
								{$i18n.t('Choose an audio file and transcription model to create a document.')}
							</p>
						</div>
					</div>
					<button
						type="button"
						class="upload-panel__close"
						aria-label={$i18n.t('Close')}
						disabled={uploading}
						on:click={() => toggleUploadPanel(false)}>×</button
					>
				</div>
				{#if $backendConfig?.features?.enable_provider_model_capabilities}<p
						id="recording-model-label"
						class="upload-label text-sm"
					>
						{$i18n.t('Transcription model')}
					</p>
					<ProviderModelSelect
						purpose="transcription"
						labelledBy="recording-model-label"
						bind:value={selectedModelRef}
						disabled={uploading}
						on:change={() => (uploadKey = uuidv4())}
					/>{/if}
				<label for="recording-file" class="upload-drop">
					<span class="upload-drop__button">
						{$i18n.t(selectedFile ? 'Change recording file' : 'Choose recording file')}
					</span>
					<span class="upload-drop__file min-w-0 flex-1">
						<span class="upload-drop__name block break-all"
							>{selectedFile?.name ?? $i18n.t('No recording selected')}</span
						>
						{#if selectedFile}<span class="upload-drop__hint text-xs"
								>{(selectedFile.size / 1024 / 1024).toFixed(1)} MB</span
							>{:else}<span class="upload-drop__hint text-xs"
								>M4A · MP3 · WAV · WebM · OGG · FLAC</span
							>{/if}
					</span>
					<input
						id="recording-file"
						bind:this={fileInput}
						aria-label={$i18n.t('Choose recording file')}
						type="file"
						accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg,.flac,.aac,.amr"
						disabled={uploading}
						on:change={(e) => {
							selectedFile = e.currentTarget.files?.[0] ?? null;
							uploadKey = uuidv4();
						}}
						class="sr-only"
					/>
				</label>
				{#if selectedFile}<button
						type="button"
						class="upload-clear text-xs underline"
						disabled={uploading}
						on:click={() => {
							selectedFile = null;
							fileInput.value = '';
							uploadKey = uuidv4();
						}}>{$i18n.t('Clear selected recording')}</button
					>{/if}
				<p class="upload-note text-xs">
					{$i18n.t('Ordinary Mandarin · original audio is retained until you delete it.')}
					{#if configuration}{configuration.effective_max_size_mb ?? configuration.max_size_mb} MB · {Math.floor(
							configuration.max_duration_seconds / 60
						)}
						{$i18n.t('minutes')} · {$i18n.t('Existing upload limits also apply.')}{/if}
				</p>
				<button
					class="primary upload-submit"
					disabled={!selectedFile ||
						uploading ||
						busy ||
						(!configuration?.configured && !selectedModelRef)}
					on:click={upload}
					>{uploading
						? `${progress}% · ${$i18n.t('Uploading')}`
						: $i18n.t('Start transcription')}</button
				>
				{#if uploading}<progress class="upload-progress w-full" max="100" value={progress}
					></progress>{/if}
				<p class="upload-note text-xs">
					{$i18n.t(
						'After submission, transcription continues when you leave this page. Uploading requires keeping this page open.'
					)}
				</p>
			</section>
		{/if}
		<div
			class="recording-workspace grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]"
			data-testid="recording-workspace"
		>
			<section
				aria-label={$i18n.t('Transcription tasks')}
				data-testid="recording-tasks"
				class="tasks-panel min-w-0 {compactLayout && selected && !compactListVisible
					? 'hidden'
					: ''}"
			>
				<div class="tasks-panel__head">
					<div class="tasks-panel__title">
						<h2>{$i18n.t('Transcription tasks')}</h2>
						<span class="task-count">{jobs.length}{more ? '+' : ''}</span>
					</div>
					<label class="tasks-filter">
						<span class="sr-only">{$i18n.t('Filter recording tasks')}</span>
						<select
							class="field"
							aria-label={$i18n.t('Filter recording tasks')}
							bind:value={taskFilter}
							><option value="all">{$i18n.t('All tasks')}</option><option value="audio"
								>{$i18n.t('Audio available')}</option
							><option value="removed">{$i18n.t('Audio deleted')}</option></select
						>
					</label>
				</div>
				<p class="section-caption tasks-panel__caption">
					{$i18n.t(
						'Deleting audio keeps its task and documents. Delete the task separately to remove it from this list.'
					)}
				</p>
				<div class="tasks-list" role="list">
					{#each visibleJobs as job (job.id)}<button
							type="button"
							class="task material-row w-full text-left"
							data-task-id={job.id}
							aria-pressed={selected?.id === job.id}
							class:chosen={selected?.id === job.id}
							class:audio-removed={!job.source_present}
							disabled={busy}
							on:click={() => openTask(job)}
							><span class="task-status-dot" class:is-active={active(job)} aria-hidden="true"
							></span><span class="task-copy min-w-0 flex-1">
								<span class="task-title">{job.title}</span>
								<span class="task-meta">
									{$i18n.t(stateNames[job.state] ?? job.state)} · {timeLabel(job.duration)} · {job.completed_chunks}/{job.total_chunks}
								</span>
							</span><span class="audio-badge" class:audio-removed={!job.source_present}
								>{$i18n.t(job.source_present ? 'Audio available' : 'Audio deleted')}</span
							>
						</button>{/each}
				</div>
				{#if !visibleJobs.length}<div class="empty-tasks">
						<p>{$i18n.t(jobs.length ? 'No tasks match this filter.' : 'No recordings yet.')}</p>
						{#if !jobs.length && !uploadPanelOpen}<button
								type="button"
								class="primary empty-tasks__action"
								data-testid="empty-upload-recording"
								on:click={() => toggleUploadPanel(true)}>{$i18n.t('Upload recording')}</button
							>{/if}
					</div>{/if}
				{#if more && jobs.length}<button
						class="secondary tasks-panel__more"
						disabled={busy}
						on:click={() =>
							execute(async () => {
								const rows = await recordingRequest<RecordingJob[]>(
									localStorage.token,
									`?offset=${jobs.length}`
								);
								jobs = [...jobs, ...rows];
								more = rows.length === 50;
							})}>{$i18n.t('Load more')}</button
					>{/if}
			</section>
			{#if selected && (!compactLayout || !compactListVisible)}
				<section class="document-panel min-w-0" aria-label={$i18n.t('Recording details')}>
					{#if compactLayout}
						<div class="detail-mobile-bar">
							<button
								bind:this={detailBackButton}
								type="button"
								class="secondary back-to-tasks inline-flex items-center gap-1"
								on:click={showTaskList}>← {$i18n.t('Back to tasks')}</button
							>
							<button
								type="button"
								class="upload-trigger upload-trigger--compact"
								aria-expanded={uploadPanelOpen}
								aria-controls="recording-upload-panel"
								data-testid="detail-toggle-upload"
								disabled={uploading}
								on:click={() => toggleUploadPanel()}
							>
								<span class="upload-trigger__mark" aria-hidden="true"
									>{uploadPanelOpen ? '×' : '+'}</span
								>
								<span>{uploadPanelOpen ? $i18n.t('Hide') : $i18n.t('Upload recording')}</span>
							</button>
							<DocumentWorkspaceNav active="recordings" />
						</div>
					{/if}
					<div class="document-heading">
						<h2 class="break-words">{selected.title}</h2>
						<p role="status" class="document-status">
							<span class="status-pill" class:is-active={active(selected)}>
								{$i18n.t(stateNames[selected.state] ?? selected.state)}
							</span>
							<span>
								{$i18n.t('Completed segments')}: {selected.completed_chunks}/{selected.total_chunks}
							</span>
						</p>
					</div>
					{#if selected.state === 'completed' || selected.source_present || note}
						<nav class="recording-path" aria-label={$i18n.t('Recording details')}>
							{#if selected.state === 'completed'}
								<a href="#recording-transcript">{$i18n.t('Edit and save notes')}</a>
							{/if}
							{#if selected.source_present}
								<a href="#recording-source">{$i18n.t('Original recording')}</a>
							{/if}
							{#if selected.state === 'completed'}
								<a href="#recording-organize">{$i18n.t('Create organized notes')}</a>
								{#if (selected.summary_note_ids ?? []).length}
									<a href="#recording-summary-documents"
										>{$i18n.t('Generated organized notes')}</a
									>
								{/if}
							{/if}
							{#if selected.state === 'completed' && note}
								<a href="#recording-knowledge"
									>{$i18n.t('Add or update knowledge snapshot')}</a
								>
							{/if}
						</nav>
					{/if}
					{#if selectedErrorView}<div
							role="alert"
							data-testid="recording-error"
							class="recordings-alert recordings-alert--warn space-y-1"
						>
							<p class="font-medium">{selectedErrorView.title}</p>
							<p class="break-words">{selectedErrorView.summary}</p>
							<p>{selectedErrorView.retained}</p>
							<p>{selectedErrorView.suggestion}</p>
							{#if selectedErrorView.chargeNotice}<p>{selectedErrorView.chargeNotice}</p>{/if}
							<details
								class="text-xs text-gray-600 dark:text-gray-300"
								data-testid="recording-error-technical"
							>
								<summary>{$i18n.t('Technical details')}</summary>
								<p class="break-words">{selectedErrorView.technical}</p>
								{#if selectedErrorView.raw}<p class="break-words">
										{$i18n.t('Original service message')}:
									</p>
									<pre
										class="whitespace-pre-wrap break-words font-mono">{selectedErrorView.raw}</pre>{/if}
							</details>
						</div>{/if}
					<div class="document-actions flex flex-wrap gap-2">
						{#if active(selected)}<button
								class="secondary"
								disabled={busy}
								on:click={() =>
									execute(async () => {
										selected = await recordingRequest(
											localStorage.token,
											`/${selected!.id}/cancel`,
											'POST'
										);
										await refresh();
									})}>{$i18n.t('Cancel')}</button
							>{/if}
						{#if ['failed', 'interrupted', 'cancelled'].includes(selected.state) && selected.source_present}<button
								class="secondary"
								disabled={busy}
								on:click={() =>
									execute(async () => {
										if (
											!window.confirm(
												$i18n.t(
													'Retry unfinished segments? Completed segments are kept. Only if you use a paid transcription service, the previous request may already have been charged. A changed ASR configuration restarts the transcript.'
												)
											)
										)
											return;
										selected = await recordingRequest(
											localStorage.token,
											`/${selected!.id}/retry`,
											'POST'
										);
										await refresh();
									})}>{$i18n.t('Retry unfinished segments')}</button
							>{/if}
					</div>
					{#if ['failed', 'interrupted', 'cancelled'].includes(selected.state) && selected.source_present}
						<details class="document-inline-details">
							<summary>{$i18n.t('Restart with a selected model')}</summary>
							<ProviderModelSelect
								purpose="transcription"
								bind:value={retryModelRef}
								disabled={busy}
							/>
							<button
								class="secondary mt-2"
								disabled={busy || !retryModelRef}
								on:click={() =>
									execute(async () => {
										if (
											!confirm(
												$i18n.t(
													'Restart the entire recording with this model? Saved segments will be replaced. Only if you use a paid transcription service, new charges may apply.'
												)
											)
										)
											return;
										selected = await recordingRequest(
											localStorage.token,
											`/${selected!.id}/retry`,
											'POST',
											{ model_ref: retryModelRef, restart: true }
										);
										await refresh();
									})}>{$i18n.t('Restart full transcription')}</button
							>
						</details>
					{/if}
					{#if selected.state === 'completed'}
						{#if missingNotes.has(documentId || selected.note_id)}
							<div
								role="status"
								class="recordings-alert recordings-alert--warn"
								data-testid="recording-note-missing"
							>
								{$i18n.t(
									'The linked note was deleted or is unavailable. Transcription is complete and its original snapshot is still available below. Restore the note from Resources & Storage if needed.'
								)}
								<button
									class="underline ml-2"
									disabled={busy}
									on:click={() => execute(() => loadDocument(documentId || selected!.note_id))}
									>{$i18n.t('Check note again')}</button
								>
							</div>
						{:else}<div class="recordings-alert recordings-alert--ok" role="status">
								{$i18n.t(
									'Transcription is complete. The transcript was saved automatically as a private note.'
								)}
								<a class="ml-2 underline" href={`/notes/${selected.note_id}`}
									>{$i18n.t('Open transcript note')}</a
								>
							</div>{/if}
						<div class="transcript-card" id="recording-transcript">
							<div class="transcript-card__head">
								<h3>1 · {$i18n.t('Edit and save notes')}</h3>
								<span class="status-pill" class:is-dirty={dirty}
									>{$i18n.t(dirty ? 'Unsaved changes' : 'Saved to notes')}</span
								>
							</div>
							<div class="transcript-card__body">
								<label class="block text-sm"
									>{$i18n.t('Document')}<select
										class="field w-full"
										disabled={busy}
										bind:value={documentId}
										on:change={() => execute(() => loadDocument(documentId))}
										>{#each documents as id, index}<option value={id}
												>{index === 0
													? $i18n.t('Transcript')
													: `${$i18n.t('Organized notes')} ${index}`}</option
											>{/each}</select
									></label
								>
								{#if note}
									<label class="block text-sm"
										>{$i18n.t('Document title')}<input
											class="field w-full"
											bind:value={documentTitle}
											disabled={busy}
											maxlength="255"
										/></label
									>
									{#if actionErrors.save}<p role="alert" class="text-sm text-red-600">
											{actionErrors.save}
										</p>{/if}
									<textarea
										aria-label={$i18n.t('Document content')}
										class="field w-full min-h-80 text-sm"
										bind:value={content}
										disabled={busy}
									></textarea>
									<div class="flex flex-wrap items-center gap-2">
										<button
											class="primary"
											disabled={busy || !dirty}
											on:click={() => execute(save, 'save')}
											>{$i18n.t(working === 'save' ? 'Saving document' : 'Save')}</button
										><a class="secondary" href={`/notes/${note.id}`}>{$i18n.t('Open in notes')}</a
										>{#each ['txt', 'md'] as ext}<button
												class="secondary"
												on:click={() => download(content, note.title, ext)}
												>{$i18n.t('Export document')} {ext.toUpperCase()}</button
											>{/each}
									</div>{/if}
							</div>
						</div>
					{/if}

					{#if selected.source_present}
						<p class="audio-caption" id="recording-source">
							{$i18n.t('Original recording')} · {timeLabel(selected.duration)}
						</p>
						{#key `${selected.id}:${audioReload}`}
							<audio
								class="audio-player w-full"
								bind:this={audio}
								src={`${recordingsUrl}/${selected.id}/audio`}
								controls
								preload="metadata"
								aria-label={$i18n.t('Original recording')}
								on:error={() => (audioError = true)}
								on:loadedmetadata={() => (audioError = false)}
							></audio>
						{/key}
						{#if audioError}<p class="text-xs text-amber-700 dark:text-amber-300">
								{$i18n.t(
									'Audio playback failed. This does not affect transcription or saved documents.'
								)}
								<button
									class="underline ml-2"
									on:click={() => {
										audioError = false;
										audioReload += 1;
									}}>{$i18n.t('Reload audio')}</button
								>
							</p>{/if}
						{#if !active(selected)}<button
								class="text-xs underline"
								disabled={busy}
								on:click={() => (deleteConfirm = !deleteConfirm)}
								>{$i18n.t('Delete original audio')}</button
							>{/if}
						{#if deleteConfirm}<div class="rounded-xl border border-red-400 p-3 text-sm">
								<p>
									{$i18n.t(
										'Delete the audio permanently? Documents remain, but playback and audio retries will be unavailable.'
									)}
								</p>
								<button
									class="secondary mt-2"
									disabled={busy}
									on:click={() =>
										execute(async () => {
											await recordingRequest(
												localStorage.token,
												`/${selected!.id}/audio`,
												'DELETE'
											);
											await refresh();
											deleteConfirm = false;
										})}>{$i18n.t('Confirm deletion')}</button
								>
							</div>{/if}
					{:else}<p class="audio-deletion-notice text-sm">
							{$i18n.t('Original audio deleted. Text documents remain available.')}
						</p>{/if}
					{#if !selected.source_present && !active(selected) && configuration?.can_delete_tasks}
						<button
							class="secondary text-red-600 dark:text-red-400"
							disabled={busy}
							data-testid="remove-recording-task"
							on:click={() => (deleteTaskConfirm = !deleteTaskConfirm)}
							>{$i18n.t('Delete task record')}</button
						>
						{#if deleteTaskConfirm}<div class="rounded-xl border border-red-400 p-3 text-sm">
								<p>
									{$i18n.t(
										'Permanently delete this task and its ASR snapshot? Existing notes and knowledge documents will be kept. This cannot be undone.'
									)}
								</p>
								<button
									class="secondary mt-2"
									disabled={busy}
									data-testid="confirm-remove-recording-task"
									on:click={() => execute(removeTask, 'removeTask')}
									>{$i18n.t('Confirm deletion')}</button
								>
								<button
									class="secondary ml-2"
									disabled={busy}
									on:click={() => (deleteTaskConfirm = false)}>{$i18n.t('Cancel')}</button
								>
							</div>{/if}
						{#if actionErrors.removeTask}<p role="alert" class="text-sm text-red-600">
								{actionErrors.removeTask}
							</p>{/if}
					{/if}
					{#if selected.state === 'completed'}
						{#if !selected.capabilities?.timestamps || !selected.capabilities?.speakers}<p
								class="text-xs text-gray-500"
							>
								{$i18n.t(
									'Missing timestamps or speaker labels were not returned by this ASR. The full text is still available.'
								)}
							</p>{/if}
						{#if speakerIds.length}<details>
								<summary class="text-sm">{$i18n.t('Speaker names')}</summary>
								<p class="text-xs text-gray-500 my-2">
									{$i18n.t(
										'Speaker labels belong to individual segments; identities are not automatically matched across segments.'
									)}
								</p>
								<div class="space-y-2">
									{#each speakerIds as speaker}<label class="block text-xs"
											>{speaker}<input
												class="field"
												maxlength="100"
												bind:value={speakerNames[speaker]}
												placeholder={speaker}
											/></label
										>{/each}<button
										class="secondary"
										disabled={busy}
										on:click={() =>
											execute(async () => {
												selected = await recordingRequest(
													localStorage.token,
													`/${selected!.id}/speakers`,
													'PATCH',
													{ names: speakerNames }
												);
											})}>{$i18n.t('Save speaker names')}</button
									>
								</div>
							</details>{/if}
						<details>
							<summary class="text-sm">{$i18n.t('Original transcript and timestamps')}</summary>
							<div class="mt-2 max-h-72 overflow-y-auto space-y-2 text-sm">
								{#each selected.segments ?? [] as segment}<div class="flex gap-2 items-start">
										{#if segment.start !== undefined}<button
												class="shrink-0 underline text-xs"
												disabled={!selected.source_present}
												on:click={() => {
													if (audio) {
														audio.currentTime = segment.start!;
														audio.play().catch(() => {});
													}
												}}>{timeLabel(segment.start)}</button
											>{/if}
										<p class="whitespace-pre-wrap break-words min-w-0">
											{segment.speaker
												? `${selected.speaker_names[segment.speaker] || segment.speaker}: `
												: ''}{segment.text}
										</p>
									</div>{/each}
								{#if !hasCompleteSegments(selected)}<p class="whitespace-pre-wrap">
										{selected.text}
									</p>{/if}
							</div>
							<div class="flex flex-wrap gap-3 my-3 text-xs">
								<label
									><input type="checkbox" bind:checked={timestamps} />
									{$i18n.t('Timestamps')}</label
								><label
									><input type="checkbox" bind:checked={speakers} /> {$i18n.t('Speakers')}</label
								>{#each ['txt', 'md'] as ext}<button
										class="secondary"
										on:click={() =>
											download(
												transcriptText(selected!, timestamps, speakers),
												`${selected!.title}-transcript`,
												ext
											)}>{$i18n.t('Export original')} {ext.toUpperCase()}</button
									>{/each}
							</div>
						</details>
						<div class="document-section-card space-y-2" id="recording-organize">
							<h3 class="font-medium text-sm">2 · {$i18n.t('Create organized notes')}</h3>
							<p class="text-xs text-gray-500">
								{$i18n.t(
									'Uses the transcript note as source and saves a separate new note. The original stays available.'
								)}
							</p>
							{#if actionErrors.summary}<p role="alert" class="text-sm text-red-600">
									{actionErrors.summary}
								</p>{/if}
							<div class="flex flex-wrap gap-2">
								<select
									class="field min-w-0 max-w-full"
									aria-label={$i18n.t('Text model')}
									bind:value={model}
									disabled={busy}
									><option value="">{$i18n.t('Select a model')}</option
									>{#each $models.filter((m) => !m.info?.meta?.hidden) as m}<option value={m.id}
											>{m.name || m.id}</option
										>{/each}</select
								><select
									class="field"
									aria-label={$i18n.t('Template')}
									bind:value={template}
									disabled={busy}
									><option value="class">{$i18n.t('Class notes')}</option><option value="meeting"
										>{$i18n.t('Meeting minutes')}</option
									></select
								><button
									class="secondary"
									disabled={busy || !model || missingNotes.has(selected.note_id)}
									on:click={() => execute(() => generateSummary(), 'summary')}
									>{working === 'summary'
										? $i18n.t('Generating and saving note')
										: $i18n.t('Generate')}</button
								>{#if (selected.summary_note_ids ?? []).length}<button
										class="secondary"
										disabled={busy || !model || working === 'summary'}
										data-testid="summary-regenerate"
										on:click={() => execute(() => generateSummary(uuidv4()), 'summary')}
										>{$i18n.t('Regenerate')}</button
									>{/if}
							</div>
							{#if working === 'summary'}<p
									role="status"
									class="text-xs text-gray-500"
									data-testid="summary-progress-hint"
								>
									{summarySlow
										? $i18n.t(
												'Still generating. The organized note will appear in the list below when it is ready; you can leave this page and come back later.'
											)
										: $i18n.t(
												'Generating… This may take a while; you can leave this page and come back later.'
											)}
								</p>{/if}
							<p class="text-xs text-gray-500">
								{$i18n.t(
									'Uses the saved transcript note. Only if the selected text model is a paid service may it charge separately. Original transcription is never overwritten.'
								)}
							</p>
						</div>
						{#if (selected.summary_note_ids ?? []).length}<div
								class="border-t dark:border-gray-800 pt-3 space-y-2"
								id="recording-summary-documents"
								data-testid="summary-documents-list"
								bind:this={summaryAnchor}
							>
								<h3 class="font-medium text-sm">{$i18n.t('Generated organized notes')}</h3>
								<ul class="space-y-1">
									{#each selected.summary_note_ids as id, index (id)}<li
											class="flex flex-wrap items-center gap-2 text-sm"
										>
											<span class="min-w-0 break-words font-medium"
												>{summaryDetails[id]?.title ||
													`${$i18n.t('Organized notes')} ${index + 1}`}</span
											>
											{#if summaryDetails[id]?.createdAt}<span class="text-xs text-gray-500"
													>{formatSyncTime(summaryDetails[id].createdAt)}</span
												>{/if}
											<a class="underline text-xs shrink-0" href={`/notes/${id}`}
												>{$i18n.t('Open')}</a
											>
										</li>{/each}
								</ul>
							</div>{/if}
						{#if note}<div class="document-section-card space-y-2" id="recording-knowledge">
								<h3 class="font-medium text-sm">
									3 · {$i18n.t('Add or update knowledge snapshot')}
								</h3>
								<p class="text-sm">
									{$i18n.t('Selected document')}: <strong>{documentTitle}</strong>
								</p>
								{#if savedKnowledgeEntries.length}<ul
										class="space-y-1"
										data-testid="knowledge-snapshot-list"
									>
										{#each savedKnowledgeEntries as entry (entry.id)}<li
												class="flex flex-wrap items-center gap-2 text-sm"
											>
												<span class="min-w-0 break-words font-medium">{entry.name}</span>
												<span class="text-xs text-gray-500"
													>{entry.state === 'synced'
														? $i18n.t('Up to date')
														: $i18n.t('Has changes')}{entry.syncedAt
														? ` · ${formatSyncTime(entry.syncedAt)}`
														: ''}</span
												>
												<a
													class="underline text-xs shrink-0"
													href={`/workspace/knowledge/${entry.id}`}>{$i18n.t('Open')}</a
												>
											</li>{/each}
									</ul>{/if}
								{#if actionErrors.knowledge}<p role="alert" class="text-sm text-red-600">
										{actionErrors.knowledge}<br />{$i18n.t(
											'Your note is preserved. Check the target knowledge base before retrying an uncertain request.'
										)}
									</p>{/if}
								{#if knowledgeNotice}<p
										role="status"
										class="text-sm text-green-700 dark:text-green-300"
									>
										{knowledgeNotice}
									</p>{/if}
								{#if actionErrors.knowledgeList}<p role="alert" class="text-sm text-red-600">
										{$i18n.t('Could not load knowledge bases')}: {actionErrors.knowledgeList}
									</p>
									<button
										class="secondary"
										disabled={busy}
										on:click={() => execute(loadKnowledge, 'knowledgeList')}
										>{$i18n.t('Retry')}</button
									>
								{:else if !knowledge.length}<p class="text-xs">
										{$i18n.t(
											'No writable knowledge bases are available. Create one in Workspace → Knowledge, then reload this page.'
										)}
									</p>{/if}
								<div class="flex flex-wrap gap-2">
									<select
										class="field max-w-full"
										aria-label={$i18n.t('Knowledge base')}
										bind:value={knowledgeId}
										disabled={busy}
										on:change={() => (knowledgeNotice = '')}
										><option value="">{$i18n.t('Select a knowledge base')}</option
										>{#each knowledge as base}<option value={base.id}>{base.name}</option
											>{/each}</select
									><button
										class="secondary"
										disabled={busy || !knowledgeId || snapshotState === 'synced'}
										on:click={() => execute(syncKnowledge, 'knowledge')}
										data-testid="knowledge-sync"
										>{$i18n.t(
											working === 'knowledge'
												? 'Saving knowledge snapshot'
												: snapshotState === 'synced'
													? 'Knowledge snapshot is current'
													: snapshotState === 'changed'
														? 'Update knowledge snapshot'
														: 'Save current document to knowledge'
										)}</button
									>
								</div>
								{#if knowledgeId && snapshotState === 'changed'}<p
										class="text-xs text-amber-700 dark:text-amber-300"
									>
										{$i18n.t(
											'The knowledge copy differs from this document. Update it manually to publish your edits.'
										)}
									</p>{/if}
								{#if knowledgeNotice}<a
										class="text-sm underline"
										href={`/workspace/knowledge/${knowledgeId}`}>{$i18n.t('Open knowledge base')}</a
									>{/if}
								<p class="text-xs text-gray-500">
									{$i18n.t(
										'Saves the selected document as a snapshot. Click again to update it after editing; audio is not shared.'
									)}
								</p>
							</div>{/if}
					{/if}
				</section>
			{:else}<p class="text-sm text-gray-500">
					{$i18n.t('Select a recording to see its progress and documents.')}
				</p>{/if}
		</div>
		{#if configuration && $user?.role === 'admin'}
			<details class="recording-settings text-sm">
				<summary
					><span
						><span class="block font-medium">{$i18n.t('Recording settings')}</span><span
							class="section-caption"
							>{$i18n.t(
								'Upload limits and transcription output format · administrators only'
							)}</span
						></span
					><span class="settings-chevron" aria-hidden="true">⌄</span></summary
				>
				<div class="flex flex-wrap items-end gap-3 p-3">
					<label
						>{$i18n.t('Maximum size (MB)')}<input
							class="field w-28"
							type="number"
							min="1"
							max="2048"
							bind:value={configuration.max_size_mb}
						/></label
					>
					<label
						>{$i18n.t('Maximum duration (seconds)')}<input
							class="field w-32"
							type="number"
							min="60"
							max="43200"
							bind:value={configuration.max_duration_seconds}
						/></label
					>
					<label
						>{$i18n.t('ASR response format')}<select
							class="field"
							bind:value={configuration.response_format}
							><option value="json">JSON</option><option value="verbose_json">Verbose JSON</option
							><option value="diarized_json">Diarized JSON</option></select
						></label
					>
					<button
						class="secondary"
						disabled={busy}
						on:click={() =>
							execute(async () => {
								await recordingRequest(localStorage.token, '/config', 'POST', {
									max_size_mb: configuration!.max_size_mb,
									max_duration_seconds: configuration!.max_duration_seconds,
									response_format: configuration!.response_format
								});
								configuration = await recordingRequest(localStorage.token, '/config');
								toast.success($i18n.t('Saved'));
							})}>{$i18n.t('Save')}</button
					>
					<p class="w-full text-xs text-gray-500">
						{$i18n.t(
							'Keep JSON unless your ASR documents support for another format. A model name alone does not provide timestamps or speakers.'
						)}
					</p>
				</div>
			</details>
		{/if}
	</div>
</div>

<style>
	.recordings-page[data-qy-paper='material'] {
		--rec-paper: var(--qy-paper, #f7f0e2);
		--rec-ink: var(--qy-ink, #1d2b25);
		--rec-muted: var(--qy-muted, #657168);
		--rec-line: var(--qy-line, rgb(32 52 43 / 0.15));
		--rec-accent: var(--qy-accent, #b75734);
		--rec-panel: var(--qy-panel, #fffaf0);
		--rec-panel-soft: color-mix(in srgb, var(--rec-panel) 74%, var(--rec-paper));
		--rec-accent-soft: color-mix(in srgb, var(--rec-accent) 12%, transparent);
		--rec-ok: #4f7a62;
		--rec-warn: #a35e29;
		--rec-serif: 'Songti SC', 'STSong', 'Noto Serif SC', 'Source Han Serif SC', 'SimSun', serif;
		color-scheme: light;
		color: var(--rec-ink);
		background-color: var(--rec-paper);
		background-image: linear-gradient(
			180deg,
			color-mix(in srgb, var(--rec-paper) 84%, #fffdf7) 0,
			transparent 17rem
		);
		scrollbar-color: color-mix(in srgb, var(--rec-ink) 22%, transparent) transparent;
	}
	:global(.dark) .recordings-page[data-qy-paper='material'] {
		--rec-paper: var(--qy-paper, #0f1b1a);
		--rec-ink: var(--qy-ink, #eef3e8);
		--rec-muted: var(--qy-muted, #a4b2a7);
		--rec-line: var(--qy-line, rgb(220 235 222 / 0.15));
		--rec-accent: var(--qy-accent, #e59467);
		--rec-panel: var(--qy-panel, #172725);
		--rec-ok: #8bb79e;
		--rec-warn: #e2ad78;
		color-scheme: dark;
		background-image: linear-gradient(
			180deg,
			color-mix(in srgb, var(--rec-paper) 82%, #223532) 0,
			transparent 17rem
		);
	}
	.recordings-surface {
		padding: 14px 16px 32px;
	}
	.recordings-page :global(.text-gray-500),
	.recordings-page :global(.text-gray-600),
	.recordings-page :global(.text-gray-400) {
		color: var(--rec-muted) !important;
	}
	.recordings-page :global(.text-red-600) {
		color: var(--rec-accent) !important;
	}
	.recording-header {
		position: sticky;
		top: 0;
		z-index: 30;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin: 0 0 12px;
		padding: 0 0 10px;
		border-bottom: 1px solid var(--rec-line);
		background: var(--rec-paper);
		background: color-mix(in srgb, var(--rec-paper) 92%, transparent);
		backdrop-filter: blur(16px) saturate(1.08);
		-webkit-backdrop-filter: blur(16px) saturate(1.08);
	}
	.recording-header.hidden {
		display: none;
	}
	.recording-header__row {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: 0.5rem 1rem;
	}
	.recording-header__actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 0.4rem;
		min-width: 0;
		max-width: 100%;
	}
	.recording-header__actions :global(.qy-workspace-nav) {
		flex: none;
		max-width: 100%;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.recording-back {
		display: inline-flex;
		align-items: center;
		min-height: 28px;
		padding: 0 8px;
		border: 1px solid var(--rec-line);
		border-radius: 8px;
		background: var(--rec-panel);
		color: var(--rec-muted);
		font-size: 0.72rem;
		text-decoration: none;
		white-space: nowrap;
		transition:
			color 0.15s,
			border-color 0.15s,
			background 0.15s;
	}
	.recording-back:hover {
		border-color: var(--rec-accent);
		background: var(--rec-accent-soft);
		color: var(--rec-accent);
	}
	.recording-heading {
		display: flex;
		flex: 1 1 16rem;
		flex-direction: column;
		gap: 0.15rem;
		min-width: 0;
	}
	.recording-heading__title {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.65rem;
		min-width: 0;
	}
	.recording-heading h1 {
		margin: 0;
		color: var(--rec-ink);
		font-family: var(--rec-serif);
		font-size: clamp(1.35rem, 2.6vw, 1.7rem);
		font-weight: 700;
		letter-spacing: 0.06em;
		line-height: 1.25;
		overflow-wrap: anywhere;
	}
	.recording-intro {
		max-width: 44rem;
		margin: 0;
		color: var(--rec-muted);
		font-size: 0.78rem;
		line-height: 1.55;
	}
	.upload-trigger {
		display: inline-flex;
		flex: 0 0 auto;
		align-items: center;
		justify-content: center;
		gap: 0.4rem;
		min-height: 2.2rem;
		padding: 0.35rem 0.75rem 0.35rem 0.45rem;
		border: 1px solid color-mix(in srgb, var(--rec-accent) 42%, var(--rec-line));
		border-radius: 999px;
		background: var(--rec-panel);
		color: var(--rec-ink);
		font-size: 0.78rem;
		font-weight: 600;
		line-height: 1.2;
		box-shadow: 0 1px 0 color-mix(in srgb, var(--rec-ink) 7%, transparent);
		transition:
			background 0.16s,
			border-color 0.16s,
			transform 0.16s;
	}
	.upload-trigger:hover:not(:disabled) {
		border-color: var(--rec-accent);
		background: var(--rec-accent-soft);
	}
	.upload-trigger:active:not(:disabled) {
		transform: translateY(1px);
	}
	.upload-trigger__mark {
		display: grid;
		place-items: center;
		width: 1.15rem;
		height: 1.15rem;
		border-radius: 50%;
		background: var(--rec-accent);
		color: var(--rec-paper);
		font-size: 0.82rem;
		font-weight: 700;
		line-height: 1;
	}
	.recordings-alert {
		margin: 0 0 0.85rem;
		padding: 0.75rem 0.9rem;
		border: 1px solid var(--rec-line);
		border-radius: 0.85rem;
		font-size: 0.78rem;
		line-height: 1.65;
	}
	.recordings-alert--error {
		border-color: color-mix(in srgb, var(--rec-accent) 34%, transparent);
		background: var(--rec-accent-soft);
		color: var(--rec-accent);
	}
	.recordings-alert--warn {
		border-color: color-mix(in srgb, var(--rec-warn) 34%, transparent);
		background: color-mix(in srgb, var(--rec-warn) 10%, transparent);
		color: var(--rec-warn);
	}
	.recordings-alert--ok {
		border-color: color-mix(in srgb, var(--rec-ok) 34%, transparent);
		background: color-mix(in srgb, var(--rec-ok) 10%, transparent);
		color: var(--rec-ok);
	}
	.recordings-alert details {
		margin-top: 0.35rem;
		border: 0;
		background: transparent;
		padding: 0;
	}
	.recordings-alert details > summary {
		display: inline-flex;
		min-height: 0;
		padding: 0.2rem 0;
		color: inherit;
		font-size: 0.72rem;
		font-weight: 600;
	}
	.recordings-alert details > summary::after {
		display: none;
	}
	.upload-panel {
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
		margin: 0 0 1rem;
		padding: 1rem;
		border: 1px solid var(--rec-line);
		border-radius: 12px;
		background: var(--rec-panel);
		box-shadow: none;
	}
	.upload-panel__head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem;
	}
	.section-heading {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-width: 0;
	}
	.section-heading h2 {
		margin: 0;
		color: var(--rec-ink);
		font-family: var(--rec-serif);
		font-size: 1.08rem;
		font-weight: 700;
		line-height: 1.35;
	}
	.section-caption {
		display: block;
		margin: 0.2rem 0 0;
		color: var(--rec-muted);
		font-size: 0.75rem;
		line-height: 1.6;
	}
	.step-number {
		display: grid;
		flex: 0 0 auto;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border: 1px solid color-mix(in srgb, var(--rec-accent) 34%, transparent);
		border-radius: 50%;
		background: var(--rec-accent-soft);
		color: var(--rec-accent);
		font-size: 0.68rem;
		font-weight: 700;
		letter-spacing: 0.04em;
	}
	.upload-panel__close {
		display: grid;
		flex: 0 0 auto;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border: 1px solid var(--rec-line);
		border-radius: 50%;
		background: var(--rec-panel-soft);
		color: var(--rec-muted);
		font-size: 1rem;
		line-height: 1;
		transition:
			color 0.15s,
			border-color 0.15s,
			background 0.15s;
	}
	.upload-panel__close:hover:not(:disabled) {
		border-color: var(--rec-accent);
		background: var(--rec-accent-soft);
		color: var(--rec-accent);
	}
	.upload-label {
		margin: 0;
		color: var(--rec-ink);
		font-size: 0.78rem;
		font-weight: 600;
	}
	.upload-drop {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		min-width: 0;
		min-height: 3.8rem;
		padding: 0.85rem;
		border: 1px dashed color-mix(in srgb, var(--rec-accent) 42%, var(--rec-line));
		border-radius: 0.95rem;
		background: var(--rec-panel-soft);
		cursor: pointer;
		transition:
			border-color 0.16s,
			background 0.16s;
	}
	.upload-drop:hover {
		border-color: var(--rec-accent);
		background: color-mix(in srgb, var(--rec-accent-soft) 55%, var(--rec-panel-soft));
	}
	.upload-drop:focus-within {
		outline: 2px solid var(--rec-accent);
		outline-offset: 2px;
	}
	.upload-drop__button {
		display: inline-flex;
		flex: 0 0 auto;
		align-items: center;
		justify-content: center;
		min-height: 2.35rem;
		padding: 0.45rem 0.8rem;
		border-radius: 0.7rem;
		background: var(--rec-accent);
		color: var(--rec-paper);
		font-size: 0.78rem;
		font-weight: 600;
		line-height: 1.25;
	}
	.upload-drop__file {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		min-width: 0;
		color: var(--rec-ink);
		font-size: 0.8rem;
	}
	.upload-drop__name {
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.upload-drop__hint {
		color: var(--rec-muted);
		font-size: 0.7rem;
	}
	.upload-clear {
		align-self: flex-start;
		color: var(--rec-muted);
		font-size: 0.72rem;
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	.upload-clear:hover:not(:disabled) {
		color: var(--rec-accent);
	}
	.upload-note {
		margin: 0;
		color: var(--rec-muted);
		font-size: 0.72rem;
		line-height: 1.65;
	}
	.upload-submit {
		align-self: flex-start;
		min-width: 9rem;
	}
	.upload-progress {
		height: 0.4rem;
		border: 0;
		border-radius: 999px;
		overflow: hidden;
		accent-color: var(--rec-accent);
	}
	.recording-workspace {
		display: grid;
		align-items: start;
		gap: 1.25rem;
		margin-top: 1rem;
		min-width: 0;
	}
	.tasks-panel {
		display: flex;
		flex-direction: column;
		gap: 0.65rem;
		min-width: 0;
		padding: 0 0 1rem;
		border: 0;
		border-bottom: 1px solid var(--rec-line);
		border-radius: 0;
		background: transparent;
		box-shadow: none;
	}
	.tasks-panel.hidden {
		display: none;
	}
	.tasks-panel__head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}
	.tasks-panel__title {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		min-width: 0;
	}
	.tasks-panel__title h2 {
		margin: 0;
		color: var(--rec-ink);
		font-family: var(--rec-serif);
		font-size: 1.02rem;
		font-weight: 700;
		line-height: 1.35;
	}
	.task-count {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1.45rem;
		padding: 0.08rem 0.42rem;
		border: 1px solid var(--rec-line);
		border-radius: 999px;
		background: var(--rec-panel-soft);
		color: var(--rec-muted);
		font-size: 0.68rem;
		font-variant-numeric: tabular-nums;
	}
	.tasks-filter {
		flex: 0 1 auto;
		min-width: 0;
	}
	.tasks-filter .field {
		width: auto;
		max-width: 10.5rem;
		min-height: 2rem;
		margin-top: 0;
		padding: 0.3rem 0.55rem;
		font-size: 0.72rem;
	}
	.tasks-panel__caption {
		margin: 0;
		font-size: 0.7rem;
		line-height: 1.55;
	}
	.tasks-list {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.task {
		position: relative;
		display: flex;
		align-items: center;
		gap: 0.65rem;
		width: 100%;
		min-width: 0;
		min-height: 3.3rem;
		padding: 0.65rem 0.2rem 0.65rem 0.45rem;
		border: 0;
		border-bottom: 1px solid var(--rec-line);
		border-radius: 0;
		background: transparent;
		color: var(--rec-ink);
		font: inherit;
		line-height: 1.5;
		text-align: left;
		transition:
			background 0.16s,
			padding-left 0.16s,
			border-color 0.16s;
	}
	.tasks-list .task:last-child {
		border-bottom: 0;
	}
	.task::before {
		content: '';
		position: absolute;
		top: 0.55rem;
		bottom: 0.55rem;
		left: 0;
		width: 3px;
		border-radius: 3px;
		background: var(--rec-accent);
		transform: scaleY(0);
		transition: transform 0.16s;
	}
	.task:hover:not(:disabled) {
		padding-left: 0.65rem;
		background: color-mix(in srgb, var(--rec-accent) 5%, transparent);
	}
	.task:hover::before,
	.task.chosen::before {
		transform: scaleY(1);
	}
	.task.chosen {
		padding-left: 0.65rem;
		border-radius: 0.75rem;
		border-bottom-color: transparent;
		background: var(--rec-accent-soft);
	}
	.task.chosen + .task {
		border-top-left-radius: 0;
	}
	.task-status-dot {
		flex: 0 0 auto;
		width: 0.5rem;
		height: 0.5rem;
		border: 1.5px solid var(--rec-muted);
		border-radius: 50%;
		opacity: 0.75;
	}
	.task-status-dot.is-active {
		border-color: var(--rec-accent);
		background: var(--rec-accent);
		opacity: 1;
	}
	.task-copy {
		display: flex;
		flex-direction: column;
		gap: 0.12rem;
		min-width: 0;
	}
	.task-title {
		display: block;
		overflow: hidden;
		color: var(--rec-ink);
		font-size: 0.84rem;
		font-weight: 600;
		line-height: 1.4;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.task-meta {
		display: block;
		overflow: hidden;
		color: var(--rec-muted);
		font-size: 0.68rem;
		font-variant-numeric: tabular-nums;
		line-height: 1.45;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.audio-badge {
		display: inline-flex;
		flex: 0 0 auto;
		align-items: center;
		padding: 0.12rem 0.42rem;
		border: 1px solid var(--rec-line);
		border-radius: 999px;
		background: var(--rec-panel-soft);
		color: var(--rec-muted);
		font-size: 0.62rem;
		line-height: 1.45;
		white-space: nowrap;
	}
	.audio-badge.audio-removed {
		border-style: dashed;
		background: transparent;
		opacity: 0.85;
	}
	.empty-tasks {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.65rem;
		margin-top: 0.15rem;
		padding: 1rem;
		border: 1px dashed var(--rec-line);
		border-radius: 0.9rem;
		background: var(--rec-panel-soft);
		color: var(--rec-muted);
		font-size: 0.78rem;
		line-height: 1.6;
	}
	.empty-tasks p {
		margin: 0;
	}
	.tasks-panel__more {
		width: 100%;
		margin-top: 0.35rem;
	}
	.document-panel {
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
		min-width: 0;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: transparent;
		box-shadow: none;
	}
	.document-panel [id] {
		scroll-margin-top: 5.5rem;
	}
	.detail-mobile-bar {
		position: sticky;
		top: 0;
		z-index: 15;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		margin: 0 0 0.15rem;
		padding: 0.55rem 0;
		border-bottom: 1px solid var(--rec-line);
		border-radius: 0;
		background: var(--rec-paper);
		background: color-mix(in srgb, var(--rec-paper) 90%, transparent);
		backdrop-filter: blur(14px);
		-webkit-backdrop-filter: blur(14px);
	}
	.detail-mobile-bar :global(.qy-workspace-nav) {
		flex: none;
		max-width: 100%;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.back-to-tasks {
		min-height: 2.2rem;
		padding: 0.35rem 0.65rem;
		font-size: 0.75rem;
	}
	.document-heading {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		min-width: 0;
	}
	.document-heading h2 {
		margin: 0;
		color: var(--rec-ink);
		font-family: var(--rec-serif);
		font-size: 1.32rem;
		font-weight: 700;
		letter-spacing: 0.015em;
		line-height: 1.38;
		overflow-wrap: anywhere;
	}
	.recording-path {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		margin: 0;
		padding: 0;
	}
	.recording-path a {
		display: inline-flex;
		align-items: center;
		min-height: 30px;
		padding: 0 0.65rem;
		border: 1px solid var(--rec-line);
		border-radius: 999px;
		background: var(--rec-panel);
		color: var(--rec-ink);
		font-size: 0.72rem;
		font-weight: 600;
		line-height: 1;
		text-decoration: none;
		white-space: nowrap;
		transition:
			background 0.15s,
			border-color 0.15s,
			color 0.15s;
	}
	.recording-path a:hover {
		border-color: var(--rec-accent);
		background: var(--rec-accent-soft);
		color: var(--rec-accent);
	}
	.document-status {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 0.7rem;
		margin: 0;
		color: var(--rec-muted);
		font-size: 0.74rem;
		line-height: 1.55;
	}
	.status-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.12rem 0.52rem;
		border: 1px solid var(--rec-line);
		border-radius: 999px;
		background: var(--rec-panel-soft);
		color: var(--rec-muted);
		font-size: 0.66rem;
		letter-spacing: 0.02em;
		line-height: 1.5;
		white-space: nowrap;
	}
	.status-pill::before {
		content: '';
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: currentColor;
		opacity: 0.8;
	}
	.status-pill.is-active {
		border-color: color-mix(in srgb, var(--rec-accent) 44%, transparent);
		background: var(--rec-accent-soft);
		color: var(--rec-accent);
	}
	.status-pill.is-dirty {
		border-color: color-mix(in srgb, var(--rec-warn) 44%, transparent);
		background: color-mix(in srgb, var(--rec-warn) 10%, transparent);
		color: var(--rec-warn);
	}
	.document-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.transcript-card {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding: 0.95rem;
		border: 1px solid color-mix(in srgb, var(--rec-accent) 26%, var(--rec-line));
		border-left: 3px solid var(--rec-accent);
		border-radius: 10px;
		background: var(--rec-panel);
	}
	.transcript-card__head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}
	.transcript-card__head h3 {
		margin: 0;
		color: var(--rec-ink);
		font-family: var(--rec-serif);
		font-size: 1rem;
		font-weight: 700;
		line-height: 1.4;
	}
	.transcript-card__body {
		display: flex;
		flex-direction: column;
		gap: 0.62rem;
		min-width: 0;
		color: var(--rec-ink);
	}
	.transcript-card__body label {
		display: flex;
		flex-direction: column;
		gap: 0.28rem;
		margin: 0;
		color: var(--rec-muted);
		font-size: 0.72rem;
		line-height: 1.45;
	}
	.transcript-card__body .field {
		width: 100%;
		margin-top: 0;
		padding: 0.55rem 0.7rem;
		border: 1px solid var(--rec-line);
		border-radius: 0.72rem;
		background: var(--rec-paper);
		color: var(--rec-ink);
		font-size: 0.8rem;
		line-height: 1.6;
	}
	.transcript-card__body textarea.field {
		min-height: 21rem;
		padding: 0.9rem 1rem;
		font-family: var(--rec-serif);
		font-size: 0.95rem;
		line-height: 1.88;
		resize: vertical;
	}
	.transcript-card__body > .flex {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}
	.audio-caption {
		margin: 0.25rem 0 0;
		color: var(--rec-muted);
		font-size: 0.72rem;
		font-weight: 600;
		letter-spacing: 0.02em;
		line-height: 1.5;
	}
	.audio-player {
		display: block;
		width: 100%;
		accent-color: var(--rec-accent);
		border-radius: 0.75rem;
	}
	.audio-deletion-notice {
		margin: 0;
		padding: 0.75rem 0.9rem;
		border: 1px dashed var(--rec-line);
		border-radius: 0.85rem;
		background: var(--rec-panel-soft);
		color: var(--rec-muted);
		font-size: 0.76rem;
		line-height: 1.65;
	}
	.document-panel details {
		border: 1px solid var(--rec-line);
		border-radius: 0.85rem;
		background: color-mix(in srgb, var(--rec-panel) 68%, transparent);
		padding: 0 0.85rem;
	}
	.document-panel details > summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.68rem 0;
		color: var(--rec-ink);
		font-size: 0.78rem;
		font-weight: 600;
		cursor: pointer;
		list-style: none;
	}
	.document-panel details > summary::-webkit-details-marker {
		display: none;
	}
	.document-panel details > summary::after {
		content: '⌄';
		color: var(--rec-muted);
		font-size: 0.9rem;
		line-height: 1;
		transition: transform 0.15s;
	}
	.document-panel details[open] > summary::after {
		transform: rotate(180deg);
	}
	.document-panel details[open] > summary {
		border-bottom: 1px solid var(--rec-line);
	}
	.document-panel details > :not(summary) {
		margin-top: 0.7rem;
		margin-bottom: 0.7rem;
	}
	.document-section-card {
		padding: 0.95rem;
		border: 1px solid var(--rec-line);
		border-radius: 10px;
		background: var(--rec-panel);
	}
	.document-section-card h3 {
		margin: 0;
		color: var(--rec-ink);
		font-family: var(--rec-serif);
		font-size: 0.96rem;
		font-weight: 700;
		line-height: 1.4;
	}
	.document-section-card p {
		color: var(--rec-muted);
		font-size: 0.74rem;
		line-height: 1.65;
	}
	.recording-workspace > p {
		margin: 0;
		padding: 1.5rem 1rem;
		border: 1px dashed var(--rec-line);
		border-radius: 1.1rem;
		background: color-mix(in srgb, var(--rec-panel) 55%, transparent);
		color: var(--rec-muted);
		font-size: 0.8rem;
		line-height: 1.65;
		text-align: center;
	}
	.recording-settings {
		margin-top: 1.25rem;
		border: 1px solid var(--rec-line);
		border-radius: 1rem;
		background: var(--rec-panel);
	}
	.recording-settings > summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.85rem 1rem;
		color: var(--rec-ink);
		cursor: pointer;
		list-style: none;
	}
	.recording-settings > summary::-webkit-details-marker {
		display: none;
	}
	.recording-settings[open] > summary {
		border-bottom: 1px solid var(--rec-line);
	}
	.recording-settings > div {
		padding: 1rem;
	}
	.recording-settings label {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		color: var(--rec-muted);
		font-size: 0.72rem;
	}
	.settings-chevron {
		font-size: 1.2rem;
		line-height: 1;
		transition: transform 0.15s;
	}
	.recording-settings[open] .settings-chevron {
		transform: rotate(180deg);
	}
	.recordings-detail-mode {
		display: block;
	}
	.recordings-detail-mode .recording-workspace {
		margin-top: 0.85rem;
	}
	.field {
		display: block;
		min-height: 2.35rem;
		margin-top: 0.25rem;
		padding: 0.5rem 0.7rem;
		border: 1px solid var(--rec-line);
		border-radius: 0.7rem;
		background: var(--rec-panel);
		color: var(--rec-ink);
		font-size: 0.82rem;
		line-height: 1.5;
	}
	.field :global(option) {
		background: var(--rec-panel);
		color: var(--rec-ink);
	}
	.primary,
	.secondary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		min-height: 2.35rem;
		padding: 0.45rem 0.85rem;
		border: 1px solid transparent;
		border-radius: 0.7rem;
		font-size: 0.8rem;
		font-weight: 600;
		line-height: 1.35;
		text-decoration: none;
		transition:
			background 0.15s,
			border-color 0.15s,
			color 0.15s,
			transform 0.15s;
	}
	.primary {
		background: var(--rec-accent);
		color: var(--rec-paper);
	}
	.primary:hover:not(:disabled) {
		background: color-mix(in srgb, var(--rec-accent) 86%, var(--rec-ink));
	}
	.secondary {
		border-color: var(--rec-line);
		background: var(--rec-panel);
		color: var(--rec-ink);
	}
	.secondary:hover:not(:disabled) {
		border-color: color-mix(in srgb, var(--rec-accent) 45%, var(--rec-line));
		background: var(--rec-accent-soft);
		color: var(--rec-accent);
	}
	.document-section-card .secondary:hover {
		color: var(--rec-accent);
	}
	.primary:active:not(:disabled),
	.secondary:active:not(:disabled) {
		transform: translateY(1px);
	}
	button:disabled {
		cursor: not-allowed;
		opacity: 0.48;
	}
	.recordings-page :global(button:focus-visible),
	.recordings-page :global(a:focus-visible),
	.recordings-page :global(summary:focus-visible),
	.recordings-page :global(select:focus-visible),
	.recordings-page :global(textarea:focus-visible),
	.recordings-page :global(input:focus-visible) {
		outline: 2px solid var(--rec-accent);
		outline-offset: 2px;
	}
	.recordings-page :global(input[type='checkbox']) {
		accent-color: var(--rec-accent);
	}
	.recordings-page :global(input),
	.recordings-page :global(select),
	.recordings-page :global(textarea) {
		color-scheme: inherit;
	}
	@media (max-width: 639px) {
		.recordings-surface {
			padding: 10px 10px 30px;
		}
		.recording-header {
			margin: 0 0 10px;
			padding: 0 0 8px;
		}
		.recording-header__actions {
			width: 100%;
			justify-content: flex-start;
		}
		.recording-heading h1 {
			font-size: 1.5rem;
		}
		.recording-intro {
			font-size: 0.74rem;
		}
		.upload-trigger {
			min-height: 40px;
			padding-right: 0.65rem;
			font-size: 0.74rem;
		}
		.upload-panel {
			padding: 0.85rem;
			border-radius: 10px;
		}
		.upload-submit,
		.empty-tasks__action {
			width: 100%;
		}
		.detail-mobile-bar {
			margin: 0 0 0.15rem;
			padding: 0.55rem 0;
			border-radius: 0;
		}
		.document-heading h2 {
			font-size: 1.18rem;
		}
		.transcript-card {
			padding: 0.8rem;
		}
		.transcript-card__body textarea.field {
			min-height: 18rem;
			padding: 0.8rem;
		}
		.task {
			padding: 0.62rem 0.1rem 0.62rem 0.4rem;
		}
		.audio-badge {
			font-size: 0.58rem;
			padding: 0.1rem 0.35rem;
		}
		.document-section-card {
			padding: 0.85rem;
		}
		.recording-path a {
			min-height: 36px;
		}
	}
	@media (min-width: 768px) {
		.recordings-surface {
			padding: 18px 24px 40px;
		}
		.recording-header {
			margin: 0 0 12px;
			padding: 0 0 10px;
		}
		.upload-panel {
			padding: 1rem 1.1rem;
		}
	}
	@media (min-width: 1024px) {
		.recording-workspace {
			grid-template-columns: minmax(15.5rem, 17.5rem) minmax(0, 1fr);
			gap: 1.75rem;
			margin-top: 1rem;
		}
		.tasks-panel {
			position: sticky;
			top: 5.5rem;
			max-height: calc(100dvh - 7rem);
			overflow-y: auto;
			scrollbar-width: thin;
			padding: 0 1.25rem 0 0;
			border-bottom: 0;
			border-right: 1px solid var(--rec-line);
		}
		.document-heading h2 {
			font-size: 1.45rem;
		}
	}
</style>
