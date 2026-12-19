<script lang="ts">
	/**
	 * 栖页 · 资料笔记联动（无参外露，放在知识库文件阅读工具栏）
	 *
	 * - 将文件 SWC/元数据里的真实来源笔记（`source: 'note_knowledge'`）一键打开；
	 * - 没有来源笔记时，明确新建空白来源笔记（默认中性标题，不复制正文/文件名）或搜索并关联已有可写笔记；
	 * - 复用已有 `linkNoteKnowledge` / `getKnowledgeLinkedNotes` / `getNoteKnowledgeLinks` / `searchNotes` API，
	 *   不调用快照同步，不改知识库文件，不写笔记正文或元数据；
	 * - 打开笔记的链接只带知识库/文件 id，返回位置按当前账号本地保存；当前文件关联先用
	 *   服务端关联接口核对，与“全知识库关联笔记”分开显示。
	 */
	import '$lib/styles/qiyue-studio.css';
	import { getContext, onDestroy, tick } from 'svelte';
	import { toast } from 'svelte-sonner';

	import { config, user } from '$lib/stores';
	import { getPageContext } from '$lib/utils/page';
	import { createBilingual } from '$lib/utils/bilingual';
	import { describeApiError } from '$lib/utils/api-error';
	import Spinner from '$lib/components/common/Spinner.svelte';

	import { canUseNotes, type HomeStorage } from './homeData';
	import {
		normalizeMaterialRef,
		noteHrefWithReturn,
		rememberMaterialReturn,
		sourceNoteOfFile,
		type MaterialLinkedNote,
		type WritableNoteOption
	} from './materialNotes';
	import {
		createSourceNoteForMaterial,
		linkExistingNoteToMaterial,
		loadMaterialLinkedNotes,
		loadVerifiedFileNote,
		probeMaterialFileMeta,
		searchWritableNotes
	} from './materialNotesService';

	type MaterialNotesProps = {
		knowledgeId?: string;
		fileId?: string;
		fileName?: string;
		fileMeta?: Record<string, any> | null;
		external?: boolean;
		mobile?: boolean;
		unsavedDraft?: boolean;
		confirmDiscard?: (message: string) => boolean;
	};

	let {
		knowledgeId = '',
		fileId = '',
		fileName = '',
		fileMeta = null,
		external = false,
		mobile = false,
		unsavedDraft = false,
		confirmDiscard
	}: MaterialNotesProps = $props();

	const i18n = getContext<any>('i18n');
	const { goto } = getPageContext();
	const language = $derived(String($i18n?.language ?? 'zh-CN'));
	const copy = $derived(createBilingual(language));
	const uid = $props.id();
	const triggerId = `qy-mn-trigger-${uid}`;
	const dialogId = `qy-mn-dialog-${uid}`;
	const titleId = `qy-mn-title-${uid}`;
	const descId = `qy-mn-desc-${uid}`;

	let triggerEl: HTMLButtonElement | undefined = $state();
	let panelEl: HTMLElement | undefined = $state();

	const currentToken = () =>
		typeof localStorage !== 'undefined' ? String(localStorage.token ?? '') : '';
	const browserStorage = (): HomeStorage | null =>
		typeof localStorage !== 'undefined' ? localStorage : null;

	const notesAllowed = $derived(canUseNotes($config, $user));
	const material = $derived(normalizeMaterialRef({ knowledgeId, fileId, fileName }));
	const materialKey = $derived(material ? `${material.knowledgeId}\n${material.fileId}` : '');
	const accountId = $derived(String($user?.id ?? ''));
	const triggerAvailable = $derived(!!material && notesAllowed);

	let open = $state(false);
	let tab = $state<'create' | 'existing'>('create');
	let probedMeta = $state<Record<string, any> | null>(null);
	let metaProbing = $state(false);
	let probedKey = '';
	let metaProbeGen = 0;

	const effectiveMeta = $derived(fileMeta ?? probedMeta);
	const snapshotSource = $derived(sourceNoteOfFile(effectiveMeta ? { meta: effectiveMeta } : null));

	let linkedNotes = $state<MaterialLinkedNote[]>([]);
	let linkedTotal = $state(0);
	let linkedHasMore = $state(false);
	let linkedLoading = $state(false);
	let linkedLoadingMore = $state(false);
	let linkedLoaded = $state(false);
	let linkedError = $state('');
	let linkedGen = 0;

	let fileNote = $state<{ noteId: string } | null>(null);
	let fileNoteGen = 0;

	let pickerQuery = $state('');
	let pickerNotes = $state<WritableNoteOption[]>([]);
	let pickerLoading = $state(false);
	let pickerLoaded = $state(false);
	let pickerError = $state('');
	let pickerSelected = $state('');
	let pickerGen = 0;
	let pickerController: AbortController | null = null;
	let pickerTimer: ReturnType<typeof setTimeout> | undefined;

	let creatingTitle = $state('');
	let creating = $state(false);
	let createError = $state('');
	let createdUnlinked = $state<{ noteId: string; title: string; linkError: string } | null>(null);
	let linkingNoteId = $state('');
	let linkError = $state('');

	const linkedIds = $derived(new Set(linkedNotes.map((note) => note.noteId)));
	const defaultTitle = $derived(copy('新笔记', 'New Note'));
	const fileNoteTitle = $derived.by(() => {
		const currentNote = fileNote;
		if (!currentNote) return '';
		const match = linkedNotes.find((note) => note.noteId === currentNote.noteId);
		return match?.title || copy('当前文件的笔记', 'Note for this file');
	});

	function portal(node: HTMLElement) {
		if (typeof document === 'undefined') return;
		document.body.appendChild(node);
		return {
			destroy() {
				node.remove();
			}
		};
	}

	function resetData() {
		linkedGen += 1;
		fileNoteGen += 1;
		pickerGen += 1;
		metaProbeGen += 1;
		pickerController?.abort();
		pickerController = null;
		clearTimeout(pickerTimer);
		pickerTimer = undefined;

		linkedNotes = [];
		linkedTotal = 0;
		linkedHasMore = false;
		linkedLoading = false;
		linkedLoadingMore = false;
		linkedLoaded = false;
		linkedError = '';
		fileNote = null;

		pickerQuery = '';
		pickerNotes = [];
		pickerLoading = false;
		pickerLoaded = false;
		pickerError = '';
		pickerSelected = '';

		creatingTitle = defaultTitle;
		creating = false;
		createError = '';
		createdUnlinked = null;
		linkingNoteId = '';
		linkError = '';

		probedMeta = null;
		metaProbing = false;
		probedKey = '';
	}

	let seenSyncKey = '';
	$effect(() => {
		const key = `${accountId}\n${materialKey}`;
		if (key === seenSyncKey) return;
		seenSyncKey = key;
		resetData();
		if (open) {
			if (material && notesAllowed) startPanelLoads();
			else open = false;
		}
	});

	$effect(() => {
		if (!open) return;
		const task = tick().then(() => {
			if (!panelEl) return;
			const active = document.activeElement;
			if (active && panelEl.contains(active)) return;
			const target =
				panelEl.querySelector<HTMLElement>(
					'input:not([disabled]), button:not([disabled]), a[href]'
				) ?? panelEl;
			target.focus({ preventScroll: true });
		});
		return () => {
			void task;
		};
	});

	function dismissForNavigation() {
		open = false;
		linkedGen += 1;
		fileNoteGen += 1;
		pickerGen += 1;
		metaProbeGen += 1;
		pickerController?.abort();
		pickerController = null;
		clearTimeout(pickerTimer);
		pickerTimer = undefined;
	}

	function closePanel(restoreFocus = true) {
		if (!open) return;
		dismissForNavigation();
		if (restoreFocus) {
			void tick().then(() => triggerEl?.focus({ preventScroll: true }));
		}
	}

	function openPanel() {
		if (!material || !notesAllowed) return;
		open = true;
		tab = 'create';
		resetData();
		startPanelLoads();
	}

	function startPanelLoads() {
		void ensureFileMeta();
		void loadLinked(true);
		void loadFileNote();
		if (tab === 'existing') void runPickerSearch();
	}

	async function ensureFileMeta() {
		if (fileMeta != null || !material || external) return;
		const key = `${accountId}:${material.knowledgeId}:${material.fileId}`;
		if (probedKey === key) return;
		probedKey = key;
		const gen = ++metaProbeGen;
		const requestAccount = accountId;
		metaProbing = true;
		try {
			const meta = await probeMaterialFileMeta(currentToken(), material.fileId);
			if (gen !== metaProbeGen || requestAccount !== accountId) return;
			probedMeta = meta;
		} finally {
			if (gen === metaProbeGen) metaProbing = false;
		}
	}

	async function loadLinked(reset: boolean) {
		const ref = material;
		if (!ref || !notesAllowed || external) {
			linkedLoaded = true;
			return;
		}
		const token = currentToken();
		if (!token) {
			linkedLoaded = true;
			return;
		}
		const gen = reset ? ++linkedGen : linkedGen;
		const requestAccount = accountId;
		if (reset) {
			linkedLoading = true;
			linkedLoadingMore = false;
			linkedError = '';
		} else {
			linkedLoadingMore = true;
			linkedError = '';
		}
		try {
			const page = await loadMaterialLinkedNotes(token, ref.knowledgeId, {
				limit: 20,
				offset: reset ? 0 : linkedNotes.length
			});
			if (gen !== linkedGen || requestAccount !== accountId) return;
			if (reset) {
				linkedNotes = page.notes;
			} else {
				const seen = new Set(linkedNotes.map((note) => note.noteId));
				linkedNotes = [...linkedNotes, ...page.notes.filter((note) => !seen.has(note.noteId))];
			}
			linkedTotal = Math.max(page.total, linkedNotes.length);
			linkedHasMore = page.hasMore;
			linkedLoaded = true;
		} catch (error) {
			if (gen !== linkedGen || requestAccount !== accountId) return;
			linkedError = describeApiError(error);
			if (reset) {
				linkedNotes = [];
				linkedTotal = 0;
				linkedHasMore = false;
			}
			linkedLoaded = true;
		} finally {
			if (gen === linkedGen) {
				linkedLoading = false;
				linkedLoadingMore = false;
			}
		}
	}

	function loadMoreLinked() {
		if (linkedLoadingMore || !linkedHasMore) return;
		void loadLinked(false);
	}

	async function loadFileNote() {
		const ref = material;
		if (!ref || !notesAllowed || external) {
			fileNote = null;
			return;
		}
		const token = currentToken();
		if (!token) {
			fileNote = null;
			return;
		}
		const gen = ++fileNoteGen;
		const requestAccount = accountId;
		try {
			const verified = await loadVerifiedFileNote({
				token,
				userId: requestAccount,
				ref,
				storage: browserStorage()
			});
			if (gen !== fileNoteGen || requestAccount !== accountId) return;
			fileNote = verified;
		} catch {
			if (gen === fileNoteGen) fileNote = null;
		}
	}

	function selectTab(next: 'create' | 'existing') {
		tab = next;
		if (next === 'existing' && !pickerLoaded && !pickerLoading) void runPickerSearch();
	}

	function onPickerQueryInput() {
		clearTimeout(pickerTimer);
		pickerTimer = setTimeout(() => {
			void runPickerSearch();
		}, 250);
	}

	async function runPickerSearch() {
		if (!notesAllowed || external) return;
		pickerController?.abort();
		const controller = new AbortController();
		pickerController = controller;
		const gen = ++pickerGen;
		const requestAccount = accountId;
		pickerLoading = true;
		pickerError = '';
		pickerLoaded = false;
		try {
			const items = await searchWritableNotes(currentToken(), pickerQuery, controller.signal);
			if (gen !== pickerGen || controller.signal.aborted || requestAccount !== accountId) {
				return;
			}
			pickerNotes = items;
			pickerLoaded = true;
			if (!items.some((note) => note.noteId === pickerSelected)) {
				pickerSelected = items[0]?.noteId ?? '';
			}
		} catch (error) {
			if (gen !== pickerGen || controller.signal.aborted) return;
			pickerError = describeApiError(error);
			pickerNotes = [];
			pickerSelected = '';
			pickerLoaded = true;
		} finally {
			if (gen === pickerGen) pickerLoading = false;
		}
	}

	function allowLeave(): boolean {
		if (!unsavedDraft) return true;
		const message = copy(
			'当前资料有未保存的修改，离开会丢失草稿。仍要打开笔记吗？',
			'This material has unsaved changes; leaving discards your draft. Continue?'
		);
		if (confirmDiscard) return confirmDiscard(message);
		if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
			return window.confirm(message);
		}
		return false;
	}

	function onNoteAnchorClick(event: MouseEvent, noteId: string) {
		if (
			event.defaultPrevented ||
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey
		) {
			return;
		}
		if (!allowLeave()) {
			event.preventDefault();
			return;
		}
		if (material) rememberMaterialReturn(browserStorage(), accountId, noteId, material);
		dismissForNavigation();
	}

	// Attach directly to the anchor (target phase) instead of relying on Svelte's
	// delegated `onclick`: SvelteKit's router click listener runs before the delegated
	// one and would start navigating past the unsaved-draft confirmation.
	function noteLinkAction(node: HTMLAnchorElement, noteId: string) {
		let currentNoteId = noteId;
		const handleClick = (event: MouseEvent) => onNoteAnchorClick(event, currentNoteId);
		node.addEventListener('click', handleClick);
		return {
			update(nextNoteId: string) {
				currentNoteId = nextNoteId;
			},
			destroy() {
				node.removeEventListener('click', handleClick);
			}
		};
	}

	async function handleCreate() {
		const ref = material;
		if (!ref || creating || linkingNoteId || external || createdUnlinked) return;
		const title = (creatingTitle.trim() || defaultTitle).trim();
		if (!title) {
			createError = copy('请先填写笔记标题', 'Enter a note title first');
			return;
		}
		if (!allowLeave()) return;
		creating = true;
		createError = '';
		const requestAccount = accountId;
		const result = await createSourceNoteForMaterial({
			token: currentToken(),
			userId: requestAccount,
			ref,
			title,
			now: Date.now(),
			storage: browserStorage()
		});
		if (
			requestAccount !== accountId ||
			ref.knowledgeId !== material?.knowledgeId ||
			ref.fileId !== material?.fileId
		) {
			creating = false;
			return;
		}
		creating = false;
		if (result.status === 'error') {
			createError = result.error;
			return;
		}
		if (result.status === 'created-unlinked') {
			createdUnlinked = {
				noteId: result.noteId,
				title: result.title,
				linkError: result.linkError
			};
			return;
		}
		toast.success(copy('已创建来源笔记并关联到当前知识库', 'Created and linked the source note'));
		dismissForNavigation();
		void goto(noteHrefWithReturn(result.noteId, ref));
	}

	async function retryCreatedUnlinked() {
		const ref = material;
		const pending = createdUnlinked;
		if (!ref || !pending || linkingNoteId || creating || external) return;
		if (!allowLeave()) return;
		linkingNoteId = pending.noteId;
		const requestAccount = accountId;
		const result = await linkExistingNoteToMaterial({
			token: currentToken(),
			userId: requestAccount,
			noteId: pending.noteId,
			ref,
			noteTitle: pending.title,
			now: Date.now(),
			storage: browserStorage()
		});
		if (
			requestAccount !== accountId ||
			ref.knowledgeId !== material?.knowledgeId ||
			ref.fileId !== material?.fileId
		) {
			linkingNoteId = '';
			return;
		}
		linkingNoteId = '';
		if (!result.ok) {
			createdUnlinked = { ...pending, linkError: result.error };
			return;
		}
		toast.success(copy('已关联并打开来源笔记', 'Linked and opened the source note'));
		dismissForNavigation();
		void goto(noteHrefWithReturn(pending.noteId, ref));
	}

	async function handleLinkExisting() {
		const ref = material;
		const selected = pickerNotes.find((note) => note.noteId === pickerSelected);
		if (!ref || !selected || linkingNoteId || creating || external) return;
		if (!allowLeave()) return;
		linkingNoteId = selected.noteId;
		linkError = '';
		const requestAccount = accountId;
		const result = await linkExistingNoteToMaterial({
			token: currentToken(),
			userId: requestAccount,
			noteId: selected.noteId,
			ref,
			noteTitle: selected.title,
			now: Date.now(),
			storage: browserStorage()
		});
		if (
			requestAccount !== accountId ||
			ref.knowledgeId !== material?.knowledgeId ||
			ref.fileId !== material?.fileId
		) {
			linkingNoteId = '';
			return;
		}
		linkingNoteId = '';
		if (!result.ok) {
			linkError = result.error;
			return;
		}
		toast.success(copy('已关联来源笔记', 'Linked the source note'));
		dismissForNavigation();
		void goto(noteHrefWithReturn(selected.noteId, ref));
	}

	function focusableInPanel(): HTMLElement[] {
		if (!panelEl) return [];
		return Array.from(
			panelEl.querySelectorAll<HTMLElement>(
				'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
			)
		).filter((el) => el.getClientRects().length > 0 || el === document.activeElement);
	}

	function onPanelKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			closePanel(true);
			return;
		}
		if (event.key !== 'Tab' || !panelEl) return;
		const focusables = focusableInPanel();
		if (focusables.length === 0) {
			event.preventDefault();
			panelEl.focus({ preventScroll: true });
			return;
		}
		const first = focusables[0];
		const last = focusables[focusables.length - 1];
		const active = document.activeElement as HTMLElement | null;
		if (event.shiftKey) {
			if (!active || active === first || active === panelEl || !panelEl.contains(active)) {
				event.preventDefault();
				last.focus();
			}
		} else if (active === last) {
			event.preventDefault();
			first.focus();
		}
	}

	onDestroy(() => {
		linkedGen += 1;
		fileNoteGen += 1;
		pickerGen += 1;
		metaProbeGen += 1;
		pickerController?.abort();
		clearTimeout(pickerTimer);
	});
</script>

{#if triggerAvailable}
	<button
		bind:this={triggerEl}
		id={triggerId}
		type="button"
		class="qy-mn-trigger"
		class:is-open={open}
		aria-haspopup="dialog"
		aria-expanded={open}
		aria-controls={dialogId}
		aria-label={copy(
			'资料笔记：新建、关联或打开来源笔记',
			'Material notes: create, link or open the source note'
		)}
		title={copy('笔记 · 新建 / 关联 / 返回原资料', 'Notes · create / link / return')}
		data-qy-material-notes-trigger
		data-testid="material-notes-trigger"
		onclick={openPanel}
	>
		<svg class="qy-mn-trigger-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
			<path
				d="M6 4.5h8.5L18 8v11.5H6zM14.3 4.5V8H18M9 12h6M9 15.5h4"
				stroke="currentColor"
				stroke-width="1.6"
				stroke-linecap="round"
				stroke-linejoin="round"
			/>
		</svg>
		<span class="qy-mn-trigger-label">{copy('笔记', 'Notes')}</span>
	</button>
{/if}

{#if open && triggerAvailable && material}
	<div
		class="qy-mn-layer"
		data-qy-paper="material"
		data-mobile={mobile ? 'true' : undefined}
		data-testid="material-notes-layer"
		use:portal
	>
		<button
			type="button"
			class="qy-mn-scrim"
			tabindex="-1"
			aria-label={copy('关闭资料笔记', 'Close material notes')}
			onclick={() => closePanel(true)}
		></button>
		<div
			bind:this={panelEl}
			id={dialogId}
			class="qy-mn-panel"
			role="dialog"
			aria-modal="true"
			aria-labelledby={titleId}
			aria-describedby={descId}
			tabindex="-1"
			onkeydown={onPanelKeydown}
			data-qy-material-notes-dialog
			data-testid="material-notes-dialog"
		>
			<header class="qy-mn-head">
				<div class="qy-mn-head-copy">
					<p class="qy-mn-kicker">{copy('资料笔记', 'Material notes')}</p>
					<h2 id={titleId} class="qy-mn-title">
						{copy('读资料 · 关联笔记 · 回到原处', 'Read · link a note · return here')}
					</h2>
					<p id={descId} class="qy-mn-sub">
						{copy(
							`当前资料：${material.fileName || copy('未命名资料', 'Untitled material')}。关联指向原笔记，不复制正文或文件名；返回时重新检查权限并回到这份资料，沿用已有阅读进度。`,
							`Current material: ${material.fileName || 'Untitled material'}. Links point to the original note without copying text or the filename; returning re-checks access and opens this exact file with your existing reading progress.`
						)}
					</p>
				</div>
				<button
					type="button"
					class="qy-mn-close"
					aria-label={copy('关闭', 'Close')}
					data-testid="material-notes-close"
					onclick={() => closePanel(true)}
				>
					<svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path
							d="M3.6 3.6 12.4 12.4M12.4 3.6 3.6 12.4"
							stroke="currentColor"
							stroke-width="1.4"
							stroke-linecap="round"
						/>
					</svg>
				</button>
			</header>

			<div class="qy-mn-body">
				{#if external}
					<p class="qy-mn-notice" role="status">
						{copy(
							'外部知识库为只读，不支持新建或关联笔记。',
							'External knowledge bases are read-only; notes cannot be created or linked here.'
						)}
					</p>
				{:else}
					{#if metaProbing}
						<div class="qy-mn-state" role="status">
							<Spinner className="size-3.5" />
							<span>{copy('正在确认来源笔记…', 'Checking the source note…')}</span>
						</div>
					{:else}
						{#if snapshotSource}
							<section class="qy-mn-source" aria-label={copy('来源笔记', 'Source note')}>
								<div class="qy-mn-source-copy">
									<span class="qy-mn-badge">{copy('来源笔记', 'Source note')}</span>
									<p>
										{copy(
											'这份资料由笔记同步而来。打开原笔记后，可随时返回这份资料。',
											'This material was synced from a note. Open the original note and return to this exact file at any time.'
										)}
									</p>
								</div>
								<a
									class="qy-mn-btn qy-mn-btn--primary"
									href={noteHrefWithReturn(snapshotSource.noteId, material)}
									use:noteLinkAction={snapshotSource.noteId}
									data-testid="material-open-source-note"
								>
									{copy('打开来源笔记', 'Open source note')}
								</a>
							</section>
						{/if}
						{#if fileNote && fileNote.noteId !== snapshotSource?.noteId}
							<section
								class="qy-mn-source qy-mn-file-note"
								aria-label={copy('当前文件的关联笔记', 'Note linked to this file')}
								data-testid="material-file-note"
							>
								<div class="qy-mn-source-copy">
									<span class="qy-mn-badge">{copy('当前文件关联', 'This file')}</span>
									<p>
										{copy(
											`${fileNoteTitle} · 已通过服务端关联核对的本文件关联（仅在本账号记录）。`,
											`${fileNoteTitle} · File association verified against the server (kept for this account only).`
										)}
									</p>
								</div>
								<a
									class="qy-mn-btn qy-mn-btn--primary"
									href={noteHrefWithReturn(fileNote.noteId, material)}
									use:noteLinkAction={fileNote.noteId}
									data-testid="material-open-file-note"
								>
									{copy('打开笔记', 'Open note')}
								</a>
							</section>
						{/if}
					{/if}

					<div
						class="qy-mn-tabs"
						role="tablist"
						aria-label={copy('为这份资料创建或关联笔记', 'Create or link a note for this material')}
					>
						<button
							type="button"
							role="tab"
							id={`${dialogId}-tab-create`}
							aria-selected={tab === 'create'}
							aria-controls={`${dialogId}-panel-create`}
							class="qy-mn-tab"
							class:is-active={tab === 'create'}
							onclick={() => selectTab('create')}
							data-testid="material-notes-tab-create"
						>
							{copy('新建来源笔记', 'New source note')}
						</button>
						<button
							type="button"
							role="tab"
							id={`${dialogId}-tab-existing`}
							aria-selected={tab === 'existing'}
							aria-controls={`${dialogId}-panel-existing`}
							class="qy-mn-tab"
							class:is-active={tab === 'existing'}
							onclick={() => selectTab('existing')}
							data-testid="material-notes-tab-existing"
						>
							{copy('关联已有笔记', 'Link existing note')}
						</button>
					</div>

					{#if tab === 'create'}
						<div
							class="qy-mn-pane"
							role="tabpanel"
							id={`${dialogId}-panel-create`}
							aria-labelledby={`${dialogId}-tab-create`}
						>
							<label class="qy-mn-label" for={`${dialogId}-title`}>
								{copy('笔记标题', 'Note title')}
							</label>
							<input
								id={`${dialogId}-title`}
								class="qy-mn-input"
								type="text"
								bind:value={creatingTitle}
								placeholder={copy('输入笔记标题', 'Enter a note title')}
								disabled={creating}
								data-testid="material-note-title-input"
							/>
							<p class="qy-mn-hint">
								{copy(
									'只创建空白笔记并关联到当前知识库，不复制或发送资料正文，也不会自动使用文件名作为标题或写入共享元数据。保存到知识库仍在笔记页中完成。',
									'Creates a blank note and links it to this knowledge base — no material text is copied or sent, and the filename is not used as the title or stored in shared metadata. Saving to the knowledge base stays in the note page.'
								)}
							</p>
							{#if createError}
								<p class="qy-mn-error" role="alert">{createError}</p>
							{/if}
							{#if createdUnlinked}
								<div class="qy-mn-warning" role="alert">
									<p>
										{copy(
											`笔记「${createdUnlinked.title}」已创建，但未能关联到当前知识库：${createdUnlinked.linkError}`,
											`Note “${createdUnlinked.title}” was created, but could not be linked to this knowledge base: ${createdUnlinked.linkError}`
										)}
									</p>
									<div class="qy-mn-warning-actions">
										<a
											class="qy-mn-btn"
											href={noteHrefWithReturn(createdUnlinked.noteId, material)}
											use:noteLinkAction={createdUnlinked.noteId}
											data-testid="material-open-created-note"
										>
											{copy('打开已创建的笔记', 'Open created note')}
										</a>
										<button
											type="button"
											class="qy-mn-btn"
											disabled={!!linkingNoteId || creating}
											onclick={retryCreatedUnlinked}
											data-testid="material-retry-created-note"
										>
											{linkingNoteId === createdUnlinked.noteId
												? copy('关联中…', 'Linking…')
												: copy('重试关联', 'Retry link')}
										</button>
									</div>
								</div>
							{/if}
							<div class="qy-mn-actions">
								<button
									type="button"
									class="qy-mn-btn qy-mn-btn--primary"
									disabled={creating ||
										!creatingTitle.trim() ||
										!!linkingNoteId ||
										!!createdUnlinked}
									onclick={handleCreate}
									data-testid="material-create-note"
								>
									{#if creating}<Spinner className="size-3.5" />{/if}
									{creating
										? copy('创建中…', 'Creating…')
										: copy('创建并关联，打开笔记', 'Create, link & open note')}
								</button>
							</div>
						</div>
					{:else}
						<div
							class="qy-mn-pane"
							role="tabpanel"
							id={`${dialogId}-panel-existing`}
							aria-labelledby={`${dialogId}-tab-existing`}
						>
							<label class="qy-mn-label" for={`${dialogId}-search`}>
								{copy('搜索可写的笔记', 'Search writable notes')}
							</label>
							<input
								id={`${dialogId}-search`}
								class="qy-mn-input"
								type="search"
								bind:value={pickerQuery}
								oninput={onPickerQueryInput}
								placeholder={copy('按标题搜索…', 'Search by title…')}
								data-testid="material-note-picker-search"
							/>
							{#if pickerLoading}
								<div class="qy-mn-state" role="status">
									<Spinner className="size-3.5" />
									<span>{copy('正在搜索笔记…', 'Searching notes…')}</span>
								</div>
							{:else if pickerError}
								<div class="qy-mn-error-row" role="alert">
									<span>{pickerError}</span>
									<button type="button" class="qy-mn-link" onclick={() => runPickerSearch()}>
										{copy('重试', 'Retry')}
									</button>
								</div>
							{:else if pickerLoaded && pickerNotes.length === 0}
								<p class="qy-mn-empty">
									{copy(
										'没有找到可写的笔记。换个关键词，或直接新建来源笔记。',
										'No writable notes found. Try another search, or create a new source note.'
									)}
								</p>
							{:else if pickerNotes.length > 0}
								<ul
									class="qy-mn-note-list"
									role="radiogroup"
									aria-label={copy('选择要关联的笔记', 'Select a note to link')}
								>
									{#each pickerNotes as note (note.noteId)}
										<li class="qy-mn-note-item">
											<label
												class="qy-mn-note-choice"
												class:is-selected={pickerSelected === note.noteId}
											>
												<input
													type="radio"
													name={`${dialogId}-note`}
													value={note.noteId}
													bind:group={pickerSelected}
													data-testid={`material-note-option-${note.noteId}`}
												/>
												<span class="qy-mn-note-title">
													{note.title || copy('未命名笔记', 'Untitled note')}
												</span>
												{#if linkedIds.has(note.noteId)}
													<span class="qy-mn-badge qy-mn-badge--muted">
														{copy('已关联知识库', 'Linked to KB')}
													</span>
												{/if}
											</label>
										</li>
									{/each}
								</ul>
							{/if}
							{#if linkError}
								<p class="qy-mn-error" role="alert">{linkError}</p>
							{/if}
							<div class="qy-mn-actions">
								<button
									type="button"
									class="qy-mn-btn qy-mn-btn--primary"
									disabled={!pickerSelected || !!linkingNoteId || pickerLoading || creating}
									onclick={handleLinkExisting}
									data-testid="material-link-note"
								>
									{#if linkingNoteId}<Spinner className="size-3.5" />{/if}
									{linkingNoteId
										? copy('关联中…', 'Linking…')
										: copy('关联并打开笔记', 'Link & open note')}
								</button>
							</div>
						</div>
					{/if}

					<section
						class="qy-mn-linked"
						aria-label={copy('全知识库关联笔记', 'Notes linked to the whole knowledge base')}
					>
						<div class="qy-mn-linked-head">
							<h3 class="qy-mn-h3">
								{copy('全知识库关联笔记', 'Linked to the whole knowledge base')}
								{#if linkedTotal > 0}<span class="qy-mn-count">{linkedTotal}</span>{/if}
							</h3>
							{#if linkedLoading}<Spinner className="size-3" />{/if}
						</div>
						<p class="qy-mn-hint">
							{copy(
								'这些笔记关联到整个知识库，未必对应这份文件。',
								'These notes are linked to the whole knowledge base, not necessarily to this file.'
							)}
						</p>
						{#if linkedError}
							<div class="qy-mn-error-row" role="alert">
								<span>{linkedError}</span>
								<button type="button" class="qy-mn-link" onclick={() => loadLinked(true)}>
									{copy('重试', 'Retry')}
								</button>
							</div>
						{:else if linkedLoaded && linkedNotes.length === 0}
							<p class="qy-mn-empty">
								{copy(
									'还没有笔记关联到这个知识库。',
									'No notes are linked to this knowledge base yet.'
								)}
							</p>
						{:else if linkedNotes.length > 0}
							<ul class="qy-mn-note-list">
								{#each linkedNotes as note (note.noteId)}
									<li class="qy-mn-note-item qy-mn-note-item--row">
										<span class="qy-mn-note-title">
											{note.title || copy('未命名笔记', 'Untitled note')}
										</span>
										{#if snapshotSource?.noteId === note.noteId}
											<span class="qy-mn-badge">{copy('来源笔记', 'Source')}</span>
										{:else if fileNote?.noteId === note.noteId}
											<span class="qy-mn-badge">{copy('当前文件', 'This file')}</span>
										{/if}
										{#if note.canOpen}
											<a
												class="qy-mn-link"
												href={noteHrefWithReturn(note.noteId, material)}
												use:noteLinkAction={note.noteId}
												data-testid={`material-linked-note-${note.noteId}`}
											>
												{copy('打开', 'Open')}
											</a>
										{:else}
											<span class="qy-mn-muted">{copy('不可打开', 'Unavailable')}</span>
										{/if}
									</li>
								{/each}
							</ul>
							{#if linkedHasMore}
								<button
									type="button"
									class="qy-mn-link"
									disabled={linkedLoadingMore}
									onclick={loadMoreLinked}
									data-testid="material-linked-notes-more"
								>
									{linkedLoadingMore ? copy('加载中…', 'Loading…') : copy('加载更多', 'Load more')}
								</button>
							{/if}
						{/if}
					</section>
				{/if}
			</div>

			<footer class="qy-mn-foot">
				<p>
					{copy(
						'打开笔记时只带精确的资料 id；在笔记页点「返回原资料」会重新检查权限回到这里，并沿用已有阅读进度。',
						'Opening a note carries only exact material ids; “Back to material” re-checks access and returns here with your existing reading progress.'
					)}
				</p>
			</footer>
		</div>
	</div>
{/if}

<style>
	.qy-mn-trigger {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		flex: none;
		min-height: 32px;
		padding: 0 10px;
		border: 1px solid var(--qy-line, rgba(128, 128, 128, 0.32));
		border-radius: 999px;
		background: transparent;
		color: inherit;
		font-family: var(--qy-sans, inherit);
		font-size: 12.5px;
		font-weight: 500;
		line-height: 1;
		letter-spacing: 0.04em;
		white-space: nowrap;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		transition:
			background 0.16s ease,
			border-color 0.16s ease,
			color 0.16s ease;
	}

	.qy-mn-trigger:hover {
		background: color-mix(in srgb, var(--qy-ink, #1c2a35) 7%, transparent);
		border-color: var(--qy-line, rgba(128, 128, 128, 0.48));
	}

	.qy-mn-trigger.is-open,
	.qy-mn-trigger.is-open:hover {
		background: var(--qy-accent, #24465e);
		border-color: var(--qy-accent, #24465e);
		color: var(--qy-paper, #f7f1e6);
	}

	.qy-mn-trigger-icon {
		display: block;
		flex: none;
		width: 15px;
		height: 15px;
	}

	.qy-mn-trigger-label {
		display: inline-block;
		white-space: nowrap;
	}

	.qy-mn-layer {
		position: fixed;
		inset: 0;
		z-index: 10000;
		display: flex;
		align-items: flex-start;
		justify-content: center;
		padding: max(4rem, calc(env(safe-area-inset-top, 0px) + 2.5rem)) 16px 24px;
		background: color-mix(in srgb, var(--qy-ink, #1c2a35) 30%, transparent);
		backdrop-filter: blur(2px);
	}

	.qy-mn-scrim {
		position: absolute;
		inset: 0;
		border: 0;
		padding: 0;
		background: transparent;
		cursor: default;
	}

	.qy-mn-panel {
		position: relative;
		display: flex;
		flex-direction: column;
		width: min(32rem, 100%);
		max-height: min(78vh, 46rem);
		overflow: hidden;
		background: var(--qy-paper, #f7f1e6);
		color: var(--qy-ink, #1c2a35);
		border: 1px solid var(--qy-line, rgba(31, 49, 66, 0.16));
		border-radius: 16px;
		box-shadow: var(
			--qy-shadow,
			0 16px 42px rgba(27, 35, 40, 0.17),
			0 2px 8px rgba(27, 35, 40, 0.08)
		);
		font-family: var(--qy-sans, 'PingFang SC', system-ui, sans-serif);
		outline: none;
	}

	.qy-mn-panel:focus-visible {
		outline: 2px solid var(--qy-accent, #24465e);
		outline-offset: 2px;
	}

	.qy-mn-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
		padding: 16px 18px 12px;
		border-bottom: 1px solid var(--qy-line, rgba(31, 49, 66, 0.16));
	}

	.qy-mn-head-copy {
		min-width: 0;
	}

	.qy-mn-kicker {
		margin: 0 0 4px;
		font-family: var(--qy-mono, Menlo, monospace);
		font-size: 10.5px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--qy-muted, #605d55);
	}

	.qy-mn-title {
		margin: 0;
		font-family: var(--qy-serif, 'Songti SC', serif);
		font-size: 19px;
		font-weight: 700;
		line-height: 1.35;
		letter-spacing: 0.01em;
	}

	.qy-mn-sub {
		margin: 6px 0 0;
		font-size: 12px;
		line-height: 1.65;
		color: var(--qy-muted, #605d55);
	}

	.qy-mn-close {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		width: 32px;
		height: 32px;
		border: 1px solid var(--qy-line, rgba(31, 49, 66, 0.16));
		border-radius: 999px;
		background: transparent;
		color: inherit;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.qy-mn-close svg {
		width: 14px;
		height: 14px;
	}

	.qy-mn-close:hover {
		background: color-mix(in srgb, var(--qy-ink, #1c2a35) 7%, transparent);
	}

	.qy-mn-body {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 14px 18px 16px;
		overflow: auto;
		min-height: 0;
	}

	.qy-mn-source {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 12px;
		border: 1px solid var(--qy-line, rgba(31, 49, 66, 0.16));
		border-left: 2px solid var(--qy-accent, #24465e);
		border-radius: 12px;
		background: color-mix(in srgb, var(--qy-accent, #24465e) 6%, var(--qy-paper, #f7f1e6));
	}

	.qy-mn-source-copy {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
		flex: 1 1 14rem;
	}

	.qy-mn-source-copy p {
		margin: 0;
		font-size: 12px;
		line-height: 1.65;
		color: var(--qy-muted, #605d55);
	}

	.qy-mn-badge {
		display: inline-flex;
		align-items: center;
		align-self: flex-start;
		padding: 2px 8px;
		border: 1px solid var(--qy-line, rgba(31, 49, 66, 0.16));
		border-radius: 999px;
		background: var(--qy-panel, color-mix(in srgb, var(--qy-paper, #f7f1e6) 88%, #fff));
		font-size: 10.5px;
		line-height: 1.5;
		white-space: nowrap;
		color: var(--qy-ink, #1c2a35);
	}

	.qy-mn-badge--muted {
		color: var(--qy-muted, #605d55);
	}

	.qy-mn-tabs {
		display: flex;
		gap: 4px;
		padding: 3px;
		border: 1px solid var(--qy-line, rgba(31, 49, 66, 0.16));
		border-radius: 10px;
		background: color-mix(in srgb, var(--qy-ink, #1c2a35) 4%, transparent);
	}

	.qy-mn-tab {
		flex: 1;
		min-height: 34px;
		padding: 0 10px;
		border: 0;
		border-radius: 8px;
		background: transparent;
		color: var(--qy-muted, #605d55);
		font-size: 12.5px;
		font-weight: 600;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.qy-mn-tab:hover {
		color: var(--qy-ink, #1c2a35);
	}

	.qy-mn-tab.is-active {
		background: var(--qy-panel, #efe7d9);
		color: var(--qy-ink, #1c2a35);
		box-shadow: 0 1px 2px color-mix(in srgb, var(--qy-ink, #1c2a35) 10%, transparent);
	}

	.qy-mn-pane {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.qy-mn-label {
		font-size: 12px;
		font-weight: 600;
		color: var(--qy-ink, #1c2a35);
	}

	.qy-mn-input {
		width: 100%;
		min-height: 38px;
		padding: 8px 10px;
		border: 1px solid var(--qy-line, rgba(31, 49, 66, 0.16));
		border-radius: 10px;
		background: color-mix(in srgb, var(--qy-paper, #f7f1e6) 72%, #fff);
		color: var(--qy-ink, #1c2a35);
		font: inherit;
		font-size: 13px;
		outline: none;
	}

	.qy-mn-input::placeholder {
		color: var(--qy-muted, #605d55);
		opacity: 0.72;
	}

	.qy-mn-input:focus-visible {
		border-color: var(--qy-accent, #24465e);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--qy-accent, #24465e) 20%, transparent);
	}

	.qy-mn-hint {
		margin: 0;
		font-size: 11.5px;
		line-height: 1.65;
		color: var(--qy-muted, #605d55);
	}

	.qy-mn-actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 8px;
		padding-top: 2px;
	}

	.qy-mn-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 36px;
		padding: 0 14px;
		border: 1px solid var(--qy-line, rgba(31, 49, 66, 0.16));
		border-radius: 10px;
		background: var(--qy-panel, #efe7d9);
		color: var(--qy-ink, #1c2a35);
		font-family: inherit;
		font-size: 12.5px;
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.qy-mn-btn:hover {
		background: color-mix(in srgb, var(--qy-ink, #1c2a35) 8%, var(--qy-panel, #efe7d9));
	}

	.qy-mn-btn--primary {
		border-color: var(--qy-accent, #24465e);
		background: var(--qy-accent, #24465e);
		color: var(--qy-paper, #f7f1e6);
	}

	.qy-mn-btn--primary:hover {
		background: color-mix(in srgb, var(--qy-accent, #24465e) 86%, var(--qy-ink, #1c2a35));
	}

	.qy-mn-btn:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.qy-mn-state {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 36px;
		font-size: 12px;
		color: var(--qy-muted, #605d55);
	}

	.qy-mn-error,
	.qy-mn-warning,
	.qy-mn-notice {
		margin: 0;
		padding: 8px 10px;
		border-radius: 10px;
		font-size: 12px;
		line-height: 1.65;
	}

	.qy-mn-error {
		border: 1px solid color-mix(in srgb, var(--qy-red-c, #a94a36) 35%, transparent);
		background: var(--qy-red-soft, rgba(169, 74, 54, 0.1));
		color: var(--qy-red-c, #8e3c2b);
	}

	.qy-mn-warning {
		display: flex;
		flex-direction: column;
		gap: 8px;
		border: 1px solid color-mix(in srgb, var(--qy-red-c, #a94a36) 35%, transparent);
		background: var(--qy-red-soft, rgba(169, 74, 54, 0.1));
		color: var(--qy-ink, #1c2a35);
	}

	.qy-mn-warning p {
		margin: 0;
	}

	.qy-mn-warning .qy-mn-btn {
		align-self: flex-start;
	}

	.qy-mn-warning-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.qy-mn-notice {
		border: 1px solid var(--qy-line, rgba(31, 49, 66, 0.16));
		background: var(--qy-panel, #efe7d9);
		color: var(--qy-muted, #605d55);
	}

	.qy-mn-error-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 8px 10px;
		border: 1px solid color-mix(in srgb, var(--qy-red-c, #a94a36) 35%, transparent);
		border-radius: 10px;
		background: var(--qy-red-soft, rgba(169, 74, 54, 0.1));
		color: var(--qy-red-c, #8e3c2b);
		font-size: 12px;
		line-height: 1.6;
	}

	.qy-mn-empty,
	.qy-mn-muted {
		margin: 0;
		font-size: 12px;
		line-height: 1.65;
		color: var(--qy-muted, #605d55);
	}

	.qy-mn-link {
		display: inline-flex;
		align-items: center;
		min-height: 30px;
		padding: 0 6px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: var(--qy-accent, #24465e);
		font-family: inherit;
		font-size: 12px;
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.qy-mn-link:hover {
		text-decoration: underline;
	}

	.qy-mn-link:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.qy-mn-linked {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding-top: 12px;
		border-top: 1px solid var(--qy-line, rgba(31, 49, 66, 0.16));
	}

	.qy-mn-linked-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.qy-mn-h3 {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0;
		font-size: 12.5px;
		font-weight: 700;
		color: var(--qy-ink, #1c2a35);
	}

	.qy-mn-count {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 18px;
		height: 18px;
		padding: 0 5px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--qy-accent, #24465e) 12%, transparent);
		font-family: var(--qy-mono, Menlo, monospace);
		font-size: 10px;
		color: var(--qy-accent, #24465e);
	}

	.qy-mn-note-list {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.qy-mn-note-item {
		min-width: 0;
	}

	.qy-mn-note-item--row {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 34px;
		padding: 0 8px;
		border-radius: 8px;
		background: color-mix(in srgb, var(--qy-ink, #1c2a35) 3%, transparent);
	}

	.qy-mn-note-item--row .qy-mn-note-title {
		flex: 1;
		min-width: 0;
	}

	.qy-mn-note-choice {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 36px;
		padding: 4px 8px;
		border: 1px solid transparent;
		border-radius: 9px;
		font-size: 12.5px;
		cursor: pointer;
	}

	.qy-mn-note-choice:hover {
		background: color-mix(in srgb, var(--qy-ink, #1c2a35) 5%, transparent);
	}

	.qy-mn-note-choice.is-selected {
		border-color: var(
			--qy-accent-line,
			color-mix(in srgb, var(--qy-accent, #24465e) 34%, transparent)
		);
		background: color-mix(in srgb, var(--qy-accent, #24465e) 8%, transparent);
	}

	.qy-mn-note-choice input {
		accent-color: var(--qy-accent, #24465e);
	}

	.qy-mn-note-title {
		min-width: 0;
		flex: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.qy-mn-foot {
		padding: 10px 18px calc(12px + env(safe-area-inset-bottom, 0px));
		border-top: 1px solid var(--qy-line, rgba(31, 49, 66, 0.16));
		background: color-mix(in srgb, var(--qy-ink, #1c2a35) 2%, var(--qy-paper, #f7f1e6));
	}

	.qy-mn-foot p {
		margin: 0;
		font-size: 11px;
		line-height: 1.65;
		color: var(--qy-muted, #605d55);
	}

	@media (max-width: 640px) {
		.qy-mn-trigger {
			min-height: 36px;
			min-width: 36px;
			padding: 0 9px;
		}

		.qy-mn-layer {
			align-items: flex-end;
			padding: 0;
		}

		.qy-mn-panel {
			width: 100%;
			max-height: min(88vh, 46rem);
			border-radius: 18px 18px 0 0;
			border-bottom: 0;
		}

		.qy-mn-head {
			padding: 14px 16px 10px;
		}

		.qy-mn-body {
			padding: 12px 16px 14px;
		}

		.qy-mn-tab,
		.qy-mn-btn,
		.qy-mn-input,
		.qy-mn-link,
		.qy-mn-close {
			min-height: 44px;
		}

		.qy-mn-actions .qy-mn-btn {
			width: 100%;
		}

		.qy-mn-source .qy-mn-btn {
			width: 100%;
		}
	}
</style>
