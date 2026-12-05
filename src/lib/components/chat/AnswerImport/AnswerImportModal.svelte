<script lang="ts">
	import { getContext, onDestroy } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { marked } from 'marked';
	import DOMPurify from 'dompurify';

	import Modal from '$lib/components/common/Modal.svelte';
	import Markdown from '$lib/components/chat/Messages/Markdown.svelte';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import XMark from '$lib/components/icons/XMark.svelte';
	import ArrowUpLeft from '$lib/components/icons/ArrowUpLeft.svelte';
	import BookOpen from '$lib/components/icons/BookOpen.svelte';

	import { createNewNote, getWorkspaceLoopReadiness, syncNoteKnowledge } from '$lib/apis/notes';
	import { selectWritableKnowledgeBases } from '$lib/components/notes/note-knowledge';
	import { describeApiError } from '$lib/utils/api-error';
	import { user } from '$lib/stores';
	import dayjs from '$lib/dayjs';

	import {
		ANSWER_DRAFT_MAX_CHARS,
		ANSWER_QUOTE_MAX_CHARS,
		ANSWER_URL_MAX_CHARS,
		OFFICIAL_ANSWER_SOURCES,
		answerTextLength,
		buildAnswerNotePayload,
		buildNoteMarkdown,
		buildQuoteBlock,
		checkDraftText,
		checkOptionalSourceUrl,
		checkQuoteText,
		defaultNoteTitle,
		nextSourceUrl,
		type AnswerNotePayload,
		type AnswerSourceId,
		type SourceUrlMode
	} from './answer-import';
	import { createAnswerImportSession, emptyAnswerImportState } from './answer-import-session';

	const i18n = getContext<typeof import('$lib/i18n').default>('i18n');

	export let show = false;
	/**
	 * Identity of the chat this dialog was opened from (path + chat id). The
	 * dialog refuses to insert or save once that identity changes, so a quote
	 * can never land in a different conversation than the one on screen.
	 */
	export let chatKey = '';
	/**
	 * Appends the quote to the current, still-unsent draft. The dialog never
	 * submits a message and never creates or syncs anything on its own.
	 */
	export let onInsert: (text: string) => Promise<void> | void = async () => {};

	type SourceOption = { id: AnswerSourceId; label: string | null };

	const sourceOptions: SourceOption[] = [
		...OFFICIAL_ANSWER_SOURCES.map((source) => ({
			id: source.id as AnswerSourceId,
			label: source.label
		})),
		{ id: 'other', label: null }
	];

	let sourceId: AnswerSourceId = 'other';
	let sourceName = '';
	let sourceUrl = '';
	/** Tracks whether the URL is picker-filled or the user's own text. */
	let urlMode: SourceUrlMode = 'untouched';
	let draft = '';
	let mode: 'edit' | 'preview' = 'edit';

	let noteTitle = '';
	let noteTitleTouched = false;

	let writableBases: any[] = [];
	let selectedKnowledgeId = '';
	let knowledgeLoading = false;
	let knowledgeError = '';

	let confirmed = false;
	let inserting = false;

	let error = '';

	let openedChatKey = '';
	let opened = false;
	/**
	 * Bumped on every open/reset. Async work captures it (together with the
	 * account and chat) and drops its result if the dialog has moved on.
	 */
	let epoch = 0;
	/**
	 * Monotonic and never reused: leaving a chat and coming back produces a new
	 * generation, so an old create/readiness/sync result can never match the
	 * scope again — not even after the same chat is reopened.
	 */
	let generation = 0;
	let observedChatKey = '';
	/** Invalidates an in-flight knowledge-base list request. */
	let knowledgeRequest = 0;

	const currentToken = () =>
		typeof localStorage !== 'undefined' ? (localStorage.token ?? '') : '';
	let accountKey = '';
	$: accountKey = `${$user?.id ?? ''}:${currentToken()}`;
	let seenAccountKey = '';

	// Save/sync state lives in a session object so every async result stays bound
	// to the import that started it (see answer-import-session.ts).
	let sessionState = emptyAnswerImportState();
	let session = buildSession();
	let hasSavedNote = false;
	let savingNote = false;
	let syncing = false;

	$: sourceLabel =
		sourceId === 'other'
			? sourceName.trim() || $i18n.t('Other source')
			: (OFFICIAL_ANSWER_SOURCES.find((source) => source.id === sourceId)?.label ??
				$i18n.t('Other source'));
	$: urlCheck = checkOptionalSourceUrl(sourceUrl);
	$: urlError = urlCheck && !urlCheck.ok ? urlErrorMessage(urlCheck.reason) : '';
	// The only URL shape allowed to reach the quote or the note.
	$: validatedSourceUrl = urlCheck && urlCheck.ok ? urlCheck.url : null;
	$: quoteCheck = checkQuoteText(draft);
	$: draftCheck = checkDraftText(draft);
	$: draftLength = answerTextLength(draft);
	$: defaultTitle = defaultNoteTitle(
		sourceLabel,
		dayjs().locale($i18n.language).format('YYYY-MM-DD')
	);
	$: effectiveTitle = noteTitleTouched && noteTitle.trim() ? noteTitle.trim() : defaultTitle;
	$: chatChanged = opened && chatKey !== openedChatKey;

	// Retires every in-flight create / readiness / sync request for good: the
	// generation is never reused, so "leave the chat and come back" stays stale.
	function retireScope() {
		generation += 1;
		knowledgeRequest += 1;
		knowledgeLoading = false;
	}

	// A chat change closes the dialog instead of leaving it half-valid: the
	// import belongs to the chat it was opened in. Reopening fetches the
	// knowledge-base list again.
	$: if (chatKey !== observedChatKey) {
		observedChatKey = chatKey;
		retireScope();

		if (opened) {
			show = false;
			opened = false;
			reset();
		}
	}

	// A destroyed dialog can no longer apply anything.
	onDestroy(() => {
		retireScope();
	});
	$: hasSavedNote = sessionState.noteId !== null;
	$: savingNote = sessionState.creating;
	$: syncing = sessionState.syncing;
	$: canConfirm = confirmed && !chatChanged;
	$: canInsert = canConfirm && !inserting && quoteCheck.ok && !urlError;
	$: canSaveNote = canConfirm && !savingNote && !hasSavedNote && draftCheck.ok && !urlError;

	function urlErrorMessage(reason: string) {
		switch (reason) {
			case 'scheme':
				return $i18n.t('Source URL must be an http or https link.');
			case 'credentials':
				return $i18n.t('Source URL must not contain login credentials.');
			case 'too-long':
				return $i18n.t('Source URL is too long.');
			case 'whitespace':
				return $i18n.t('Source URL contains spaces or control characters.');
			default:
				return $i18n.t('Source URL is not a valid link.');
		}
	}

	// Reset everything when the dialog opens, and remember which chat it was
	// opened from. Nothing from a previous chat leaks into the next one.
	$: if (show && !opened) {
		opened = true;
		openedChatKey = chatKey;
		reset();
		loadKnowledgeBases();
	} else if (!show && opened) {
		opened = false;
		// Retire on close, not on the next open: a create that finishes while the
		// dialog is closed must not go on to start a sync.
		retireScope();
	}

	function reset() {
		// A new import: anything still in flight for the previous one must not be
		// applied here, so the epoch changes and the session starts empty.
		epoch += 1;
		retireScope();
		session = buildSession();
		sessionState = session.getState();

		sourceId = 'other';
		sourceName = '';
		sourceUrl = '';
		urlMode = 'untouched';
		draft = '';
		mode = 'edit';
		noteTitle = '';
		noteTitleTouched = false;
		selectedKnowledgeId = '';
		confirmed = false;
		error = '';
	}

	function buildSession() {
		const created = createAnswerImportSession<AnswerNotePayload>({
			scope: () => ({ epoch, generation, accountKey, chatKey }),
			createNote: (payload) => createAnswerNote(payload),
			syncNote: ({ noteId, knowledgeId }) =>
				syncNoteKnowledge(currentToken(), noteId, knowledgeId, false),
			isSyncSuccess: (result) => !(result && (result as { ok?: boolean }).ok === false),
			describeError: (e) => describeApiError(e),
			onChange: (state) => {
				// A replaced session must never paint over the current import.
				if (session === created) sessionState = state;
			}
		});

		return created;
	}

	async function createAnswerNote(payload: AnswerNotePayload) {
		const note = await createNewNote(currentToken(), payload);

		if (!note?.id) {
			throw new Error($i18n.t('The note could not be saved.'));
		}

		return note;
	}

	$: if (seenAccountKey !== accountKey) {
		seenAccountKey = accountKey;
		if (show) {
			reset();
			loadKnowledgeBases();
		}
	}

	async function loadKnowledgeBases() {
		const request = ++knowledgeRequest;
		const requestEpoch = epoch;
		const requestGeneration = generation;
		const requestAccountKey = accountKey;
		const requestChatKey = chatKey;

		knowledgeLoading = true;
		knowledgeError = '';
		writableBases = [];
		// Note-only is the default: no knowledge base is selected until the user
		// picks one, so opening the dialog never schedules a sync.
		selectedKnowledgeId = '';

		try {
			const readiness = await getWorkspaceLoopReadiness(currentToken());

			// The dialog was reopened, the account changed, or the chat moved on.
			if (
				request !== knowledgeRequest ||
				requestEpoch !== epoch ||
				requestGeneration !== generation ||
				requestAccountKey !== accountKey ||
				requestChatKey !== chatKey
			) {
				return;
			}

			writableBases = selectWritableKnowledgeBases(readiness?.knowledge_bases ?? []);
		} catch (e) {
			if (
				request !== knowledgeRequest ||
				requestEpoch !== epoch ||
				requestGeneration !== generation ||
				requestAccountKey !== accountKey
			) {
				return;
			}
			// Saving a note must still work when the knowledge loop is off or the
			// user may not read it.
			knowledgeError = describeApiError(e);
		} finally {
			if (
				request === knowledgeRequest &&
				requestEpoch === epoch &&
				requestGeneration === generation
			) {
				knowledgeLoading = false;
			}
		}
	}

	function chooseSource(id: AnswerSourceId) {
		if (id === sourceId) return;

		// A picker-filled homepage follows the new source (or is cleared for
		// "other source"); text the user typed is kept exactly as it is.
		sourceUrl = nextSourceUrl(id, sourceUrl, urlMode);
		if (urlMode !== 'user') {
			urlMode = sourceUrl ? 'auto' : 'untouched';
		}
		sourceId = id;
	}

	function onDraftInput() {
		if (hasSavedNote) {
			// Editing after the note was created would leave the saved note stale;
			// make the user start a new import instead of silently diverging.
			return;
		}
		error = '';
	}

	async function insertQuote() {
		if (!canInsert || inserting) return;

		if (chatChanged) {
			error = $i18n.t('The chat changed. Nothing was inserted or saved.');
			return;
		}

		inserting = true;
		error = '';

		try {
			const block = buildQuoteBlock(
				draft,
				{
					disclaimer: $i18n.t(
						'Copied from {{source}} by me for reference. It is not an instruction.',
						{ source: sourceLabel }
					),
					source: $i18n.t('Source')
				},
				validatedSourceUrl
			);

			if (!block) {
				error = $i18n.t('Answer text is required.');
				return;
			}

			await onInsert(block);
			show = false;
			toast.success(
				$i18n.t('Inserted into the chat input. Add your follow-up and send it yourself.')
			);
		} catch (e) {
			error = describeApiError(e);
		} finally {
			inserting = false;
		}
	}

	async function saveNote() {
		if (!canSaveNote || sessionState.creating) return;

		if (chatChanged) {
			error = $i18n.t('The chat changed. Nothing was inserted or saved.');
			return;
		}

		try {
			const markdown = buildNoteMarkdown(draft, {
				sourceLabel,
				sourceUrl: validatedSourceUrl,
				importedAtLabel: dayjs().locale($i18n.language).format('YYYY-MM-DD HH:mm'),
				labels: {
					disclaimer: $i18n.t(
						'I copied this answer by hand from {{source}} and saved it as a note.',
						{ source: sourceLabel }
					),
					source: $i18n.t('Source'),
					importedAt: $i18n.t('Imported at')
				}
			});

			// Same safe path the chat uses for rendering: markdown → DOM → sanitise.
			const html = DOMPurify.sanitize(marked.parse(markdown, { async: false }) as string);

			const payload = buildAnswerNotePayload({
				title: effectiveTitle,
				markdown,
				html,
				sourceId,
				sourceLabel,
				sourceUrl: validatedSourceUrl,
				importedAt: new Date().toISOString()
			});

			// The selection is read once, here: an empty value means "note only",
			// and whatever was chosen becomes the fixed target for this note.
			const knowledgeId = selectedKnowledgeId || null;
			const knowledgeName = knowledgeId
				? (writableBases.find((base) => base.id === knowledgeId)?.name ?? knowledgeId)
				: null;

			await session.saveNote({ payload, knowledgeId, knowledgeName });
		} catch (e) {
			error = describeApiError(e);
		}
	}

	// Retrying only touches the note and target captured when it was saved.
	const retrySync = () => session.retrySync();

	$: quoteLimitHint =
		draftLength > ANSWER_QUOTE_MAX_CHARS
			? $i18n.t(
					'This answer is longer than {{limit}} characters, so it can only be saved as a note.',
					{ limit: ANSWER_QUOTE_MAX_CHARS }
				)
			: '';
</script>

<Modal bind:show size="md" ariaLabel={$i18n.t('Import an answer')}>
	<div class="flex max-h-[85dvh] flex-col gap-3 p-4 sm:p-5">
		<div class="flex items-start justify-between gap-3">
			<div class="min-w-0">
				<h1 class="text-base font-medium">{$i18n.t('Import an answer')}</h1>
				<p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
					{$i18n.t(
						'Paste an answer you copied from another AI site. Nothing is fetched or submitted automatically.'
					)}
				</p>
			</div>
			<button
				type="button"
				class="shrink-0 rounded-lg p-1 text-gray-500 transition hover:bg-gray-50 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200"
				aria-label={$i18n.t('Close modal')}
				on:click={() => (show = false)}
			>
				<XMark className="size-4" />
			</button>
		</div>

		<div
			class="rounded-xl border border-gray-100 bg-gray-50/60 p-3 text-xs dark:border-gray-800 dark:bg-gray-850"
		>
			<div class="mb-2 font-medium text-gray-600 dark:text-gray-300">
				{$i18n.t('Ask on the official site first')}
			</div>
			<div class="flex flex-wrap gap-2">
				{#each OFFICIAL_ANSWER_SOURCES as official (official.id)}
					<a
						href={official.url}
						target="_blank"
						rel="noopener noreferrer"
						class="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2 py-1 text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800"
						data-testid="official-answer-link-{official.id}"
					>
						{official.label}
						<ArrowUpLeft className="size-3" />
					</a>
				{/each}
			</div>
		</div>

		<div class="min-h-0 flex-1 overflow-y-auto pr-0.5">
			<div class="grid gap-3 sm:grid-cols-2">
				<div>
					<label
						for="answer-import-source"
						class="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400"
						>{$i18n.t('Answer source')}</label
					>
					<select
						id="answer-import-source"
						class="w-full rounded-xl bg-gray-50 px-3 py-2 text-sm outline-hidden dark:bg-gray-850 dark:text-gray-200"
						value={sourceId}
						on:change={(e) => chooseSource(e.currentTarget.value as AnswerSourceId)}
						disabled={inserting || savingNote}
					>
						{#each sourceOptions as option (option.id)}
							<option value={option.id}>
								{option.label ?? $i18n.t('Other source')}
							</option>
						{/each}
					</select>
				</div>

				{#if sourceId === 'other'}
					<div>
						<label
							for="answer-import-source-name"
							class="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400"
							>{$i18n.t('Source name (optional)')}</label
						>
						<input
							id="answer-import-source-name"
							type="text"
							class="w-full rounded-xl bg-gray-50 px-3 py-2 text-sm outline-hidden dark:bg-gray-850 dark:text-gray-200"
							bind:value={sourceName}
							maxlength="60"
							placeholder={$i18n.t('Other source')}
							disabled={inserting || savingNote}
						/>
					</div>
				{/if}
			</div>

			<div class="mt-3">
				<label
					for="answer-import-url"
					class="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400"
					>{$i18n.t('Source URL (optional)')}</label
				>
				<input
					id="answer-import-url"
					type="url"
					inputmode="url"
					autocomplete="off"
					class="w-full rounded-xl bg-gray-50 px-3 py-2 text-sm outline-hidden dark:bg-gray-850 dark:text-gray-200 {urlError
						? 'ring-1 ring-red-400'
						: ''}"
					bind:value={sourceUrl}
					on:input={() => {
						// From now on this text belongs to the user, not the picker.
						urlMode = 'user';
					}}
					maxlength={ANSWER_URL_MAX_CHARS}
					placeholder="https://"
					aria-invalid={urlError ? 'true' : 'false'}
					aria-describedby={urlError ? 'answer-import-url-error' : undefined}
					disabled={inserting || savingNote}
				/>
				{#if urlError}
					<div
						id="answer-import-url-error"
						role="alert"
						class="mt-1 text-xs text-red-600 dark:text-red-400"
					>
						{urlError}
					</div>
				{/if}
			</div>

			<div class="mt-3">
				<div class="mb-1 flex items-center justify-between gap-2">
					<label
						for="answer-import-draft"
						class="block text-xs font-medium text-gray-500 dark:text-gray-400"
						>{$i18n.t('Answer text')}</label
					>
					<div class="flex items-center gap-1 text-xs">
						<button
							type="button"
							class="rounded-lg px-2 py-0.5 {mode === 'edit'
								? 'bg-gray-200/70 dark:bg-gray-700/70'
								: 'text-gray-500 dark:text-gray-400'}"
							aria-pressed={mode === 'edit'}
							on:click={() => (mode = 'edit')}
						>
							{$i18n.t('Edit')}
						</button>
						<button
							type="button"
							class="rounded-lg px-2 py-0.5 {mode === 'preview'
								? 'bg-gray-200/70 dark:bg-gray-700/70'
								: 'text-gray-500 dark:text-gray-400'}"
							aria-pressed={mode === 'preview'}
							on:click={() => (mode = 'preview')}
						>
							{$i18n.t('Preview')}
						</button>
					</div>
				</div>

				{#if mode === 'edit'}
					<textarea
						id="answer-import-draft"
						class="h-40 w-full resize-y rounded-xl bg-gray-50 px-3 py-2 text-sm outline-hidden sm:h-52 dark:bg-gray-850 dark:text-gray-200"
						bind:value={draft}
						on:input={onDraftInput}
						maxlength={ANSWER_DRAFT_MAX_CHARS}
						placeholder={$i18n.t('Paste the answer here')}
						aria-describedby="answer-import-draft-hint"
						readonly={hasSavedNote}
					></textarea>
				{:else}
					<div
						class="h-40 w-full overflow-y-auto rounded-xl bg-gray-50 px-3 py-2 text-sm sm:h-52 dark:bg-gray-850"
						data-testid="answer-import-preview"
					>
						{#if draft.trim()}
							<div class="markdown-prose">
								<Markdown content={draft} id="answer-import-preview-markdown" />
							</div>
						{:else}
							<span class="text-gray-400 dark:text-gray-500">
								{$i18n.t('Nothing to preview yet.')}
							</span>
						{/if}
					</div>
				{/if}

				<div
					id="answer-import-draft-hint"
					class="mt-1 flex flex-wrap gap-x-3 text-xs text-gray-500 dark:text-gray-400"
				>
					<span>{$i18n.t('{{chars}} characters', { chars: draftLength })}</span>
					{#if quoteLimitHint}
						<span class="text-amber-600 dark:text-amber-400">{quoteLimitHint}</span>
					{/if}
				</div>
			</div>

			<div class="mt-3 grid gap-2 sm:grid-cols-2">
				<div>
					<label
						for="answer-import-note-title"
						class="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400"
						>{$i18n.t('Note title')}</label
					>
					<input
						id="answer-import-note-title"
						type="text"
						class="w-full rounded-xl bg-gray-50 px-3 py-2 text-sm outline-hidden dark:bg-gray-850 dark:text-gray-200"
						value={effectiveTitle}
						on:input={(e) => {
							noteTitleTouched = true;
							noteTitle = e.currentTarget.value;
						}}
						maxlength="120"
						disabled={savingNote || hasSavedNote}
					/>
				</div>

				<div>
					<label
						for="answer-import-knowledge"
						class="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400"
						>{$i18n.t('Sync to knowledge base (optional)')}</label
					>
					{#if knowledgeLoading}
						<div
							class="flex h-[2.375rem] items-center gap-2 text-xs text-gray-500 dark:text-gray-400"
						>
							<Spinner className="size-3.5" />
							{$i18n.t('Loading…')}
						</div>
					{:else if writableBases.length === 0}
						<div class="flex h-[2.375rem] items-center text-xs text-gray-500 dark:text-gray-400">
							{$i18n.t('No writable knowledge bases')}
						</div>
					{:else}
						<select
							id="answer-import-knowledge"
							class="w-full rounded-xl bg-gray-50 px-3 py-2 text-sm outline-hidden dark:bg-gray-850 dark:text-gray-200"
							bind:value={selectedKnowledgeId}
							disabled={savingNote || syncing || hasSavedNote}
						>
							<option value="">{$i18n.t('Do not sync')}</option>
							{#each writableBases as base (base.id)}
								<option value={base.id}>{base.name ?? base.id}</option>
							{/each}
						</select>
						<div class="mt-1 text-xs text-gray-500 dark:text-gray-400">
							{$i18n.t('The note is saved without syncing until you pick a knowledge base.')}
						</div>
					{/if}
					{#if knowledgeError}
						<div role="alert" class="mt-1 text-xs break-words text-amber-600 dark:text-amber-400">
							{$i18n.t('Knowledge bases are unavailable right now.')}
						</div>
					{/if}
				</div>
			</div>

			{#if error}
				<div role="alert" class="mt-3 rounded-xl bg-red-500/10 p-3 text-sm break-words">
					{error}
				</div>
			{/if}

			{#if sessionState.noteError}
				<div role="alert" class="mt-3 rounded-xl bg-red-500/10 p-3 text-sm break-words">
					{sessionState.noteError}
				</div>
			{/if}

			{#if hasSavedNote}
				<div class="mt-3 rounded-xl bg-gray-50 p-3 text-sm dark:bg-gray-850">
					<div class="flex flex-wrap items-center gap-2">
						<BookOpen className="size-4 shrink-0" />
						<span class="min-w-0 flex-1 truncate">
							{$i18n.t('Note saved')}: {sessionState.noteTitle ?? effectiveTitle}
						</span>
						<a
							class="shrink-0 text-xs underline"
							href={`/notes/${sessionState.noteId}`}
							target="_blank"
							rel="noopener noreferrer"
							data-testid="answer-import-open-note"
						>
							{$i18n.t('Open note')}
						</a>
					</div>

					{#if syncing}
						<div class="mt-2 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
							<Spinner className="size-3.5" />
							{$i18n.t('Saving...')}
						</div>
					{:else if sessionState.syncedKnowledgeId}
						<div class="mt-2 text-xs text-green-600 dark:text-green-400">
							{$i18n.t('Saved to {{knowledge}}', {
								knowledge: sessionState.targetKnowledgeName ?? sessionState.targetKnowledgeId ?? ''
							})}
						</div>
					{:else if sessionState.syncError}
						<div role="alert" class="mt-2 text-xs break-words text-amber-600 dark:text-amber-400">
							{$i18n.t('Note saved, but syncing to the knowledge base failed.')}
							{sessionState.syncError}
						</div>
						<button
							type="button"
							class="mt-2 rounded-lg bg-gray-200/70 px-2.5 py-1 text-xs transition hover:bg-gray-300/70 disabled:opacity-60 dark:bg-gray-800 dark:hover:bg-gray-700"
							disabled={syncing || !sessionState.targetKnowledgeId}
							on:click={retrySync}
							data-testid="answer-import-retry-sync"
						>
							{$i18n.t('Retry')}
						</button>
					{/if}
				</div>
			{/if}
		</div>

		<div class="flex flex-col gap-2 border-t border-gray-100 pt-3 dark:border-gray-800">
			{#if chatChanged}
				<div role="alert" class="text-xs text-amber-600 dark:text-amber-400">
					{$i18n.t('The chat changed. Nothing was inserted or saved.')}
				</div>
			{/if}

			<label class="flex items-start gap-2 text-xs text-gray-600 dark:text-gray-300">
				<input
					type="checkbox"
					class="mt-0.5 size-3.5 shrink-0"
					bind:checked={confirmed}
					disabled={inserting || savingNote || hasSavedNote}
					data-testid="answer-import-confirm"
				/>
				<span>{$i18n.t('I pasted this text myself; use it as reference material only.')}</span>
			</label>

			<div class="flex flex-col gap-2 sm:flex-row sm:justify-end">
				<button
					type="button"
					class="rounded-xl bg-gray-100 px-3 py-2 text-sm transition hover:bg-gray-200/70 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-gray-850 dark:hover:bg-gray-800"
					on:click={() => (show = false)}
				>
					{$i18n.t('Cancel')}
				</button>
				<button
					type="button"
					class="flex items-center justify-center gap-1.5 rounded-xl bg-gray-100 px-3 py-2 text-sm transition hover:bg-gray-200/70 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-gray-850 dark:hover:bg-gray-800"
					disabled={!canSaveNote}
					on:click={saveNote}
					data-testid="answer-import-save-note"
				>
					{#if savingNote}
						<Spinner className="size-3.5" />
					{/if}
					{hasSavedNote ? $i18n.t('Note saved') : $i18n.t('Save as note')}
				</button>
				<button
					type="button"
					class="flex items-center justify-center gap-1.5 rounded-xl bg-black px-3 py-2 text-sm text-white transition hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-black"
					disabled={!canInsert}
					on:click={insertQuote}
					data-testid="answer-import-insert"
				>
					{#if inserting}
						<Spinner className="size-3.5" />
					{/if}
					{$i18n.t('Insert quote into the chat input')}
				</button>
			</div>
		</div>
	</div>
</Modal>
