<script lang="ts">
	import '$lib/styles/qiyue-studio.css';
	import Appearance from '$lib/components/qiyue/Appearance.svelte';
	import MaterialReturnLink from '$lib/components/qiyue/MaterialReturnLink.svelte';
	import { qyShellState } from '$lib/components/workspace/Knowledge/DocumentWorkspaceNav.svelte';
	import NoteKnowledgeModal from './Notes/NoteKnowledgeModal.svelte';
	import NoteOutline from './NoteOutline.svelte';
	import { focusLayer } from '$lib/components/common/focusLayer';
	import { describeApiError } from '$lib/utils/api-error';
	import { createReadingKeeper, prepareReadingLayerChange } from '$lib/reading/anchor';
	import ReadingContinuityPrompt from '$lib/reading/ReadingContinuityPrompt.svelte';
	import {
		createReadingContinuity,
		noteReadingProgressTarget,
		type ReadingResumePrompt
	} from '$lib/reading/continuity';
	import {
		loadReadingAnchor,
		loadReadingPosition,
		saveReadingPosition
	} from '$lib/reading/position';
	import { microphoneAccessIssue, microphoneErrorKind, microphoneErrorKey } from '$lib/utils/media-access';
	import { canonicalNoteTitle } from './note-knowledge';
	import {
		findFirstContentBlockHeading,
		titleMatchesBodyHeading,
		type NoteBodyHeadingMatch
	} from './body-title-dedupe';
	import {
		buildNoteSaveOperation,
		classifySaveError,
		clearConfirmedNoteDraft,
		clearNoteDrafts,
		discardNoteDraft,
		draftDocumentText,
		draftNeedsRecovery,
		mergeRemotePages,
		noteDraftKey,
		readNoteDraft,
		reconcileRemotePage,
		writeNoteDraft,
		type NoteDraft
	} from './note-save';
	import { updateFolderChatLists } from '$lib/stores/folderStates';
	import { closeChatTabs } from '$lib/stores/chatViewStates';
	import { getPageContext, onTabLeave } from '$lib/utils/page';
	const { goto, url: pageUrl, tab: pageTab, active: pageActive } = getPageContext();

	import CommentButton from '$lib/components/comments/CommentButton.svelte';
	import {
		commentSelectionDraft,
		commentSurface,
		contentHash,
		noteCommentText,
		selectedComment
	} from '$lib/components/comments/anchors';
	import {
		baseModels,
		config,
		mobile,
		models,
		settings,
		showSidebar,
		socket,
		user,
		WEBUI_NAME,
		pinnedNotes
	} from '$lib/stores';
	import CommentsPanel, {
		type CommentsRequest
	} from '$lib/components/comments/CommentsPanel.svelte';
	import Dropdown from '$lib/components/common/Dropdown.svelte';
	import ChevronUp from '$lib/components/icons/ChevronUp.svelte';
	import { getContext, onDestroy, onMount, tick } from 'svelte';
	import { v4 as uuidv4 } from 'uuid';
	import fileSaver from 'file-saver';
	const { saveAs } = fileSaver;

	const i18n = getContext<typeof import('$lib/i18n').default>('i18n');

	import { markdownToHtml } from '$lib/utils/tiptap-markdown';
	import { toast } from 'svelte-sonner';
	import { equalEditorJSON } from '$lib/utils/editorJson';

	import { onNavigate } from '$app/navigation';

	import dayjs from '$lib/dayjs';
	import calendar from 'dayjs/plugin/calendar';
	import duration from 'dayjs/plugin/duration';
	import relativeTime from 'dayjs/plugin/relativeTime';

	dayjs.extend(calendar);
	dayjs.extend(duration);
	dayjs.extend(relativeTime);

	import {
		resolveDefaultModelIds,
		compressImage,
		copyToClipboard,
		convertHeicToJpeg,
		isHeicImage
	} from '$lib/utils';
	import { WEBUI_BASE_URL } from '$lib/constants';
	import { uploadFile } from '$lib/apis/files';
	import { generateOpenAIChatCompletion } from '$lib/apis/openai';

	import { contentFiles, downloadNote } from './utils';
	import NoteTabs from './NoteTabs.svelte';
	import ChevronDown from '../icons/ChevronDown.svelte';
	import ChevronLeft from '../icons/ChevronLeft.svelte';
	import type { NotePage, NotePageOperation } from '$lib/apis/notes';

	import Chat from '$lib/components/chat/Chat.svelte';

	import NotePanel from '$lib/components/notes/NotePanel.svelte';
	import AccessControlModal from '$lib/components/workspace/common/AccessControlModal.svelte';

	import {
		deleteNoteById,
		createNoteChatById,
		getNoteById,
		getNoteChatsById,
		updateNoteById,
		updateNoteFolderIdById,
		updateNotePages,
		updateNoteAccessGrants,
		toggleNotePinnedStatusById,
		getPinnedNoteList
	} from '$lib/apis/notes';
	import { deleteChatById } from '$lib/apis/chats';
	import { refreshFolderChatLists } from '$lib/stores/chatList';

	import RichTextInput from '../common/RichTextInput.svelte';
	import { fileUploadsKey } from '../common/RichTextInput/FileAttachment';
	import Spinner from '../common/Spinner.svelte';
	import DeleteConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';

	import AccessButton from '../common/AccessButton.svelte';
	import ChatParticipants from '../common/ChatParticipants.svelte';

	import FilesOverlay from '../chat/MessageInput/FilesOverlay.svelte';
	import NoteMenu from './Notes/NoteMenu.svelte';
	import RecordMenu from './RecordMenu.svelte';
	import VoiceRecording from '$lib/components/chat/MessageInput/VoiceRecording.svelte';
	import Mic from '../icons/Mic.svelte';
	import EllipsisHorizontal from '../icons/EllipsisHorizontal.svelte';
	import Sparkles from '../icons/Sparkles.svelte';
	import Tooltip from '../common/Tooltip.svelte';
	import ArrowUturnLeft from '../icons/ArrowUturnLeft.svelte';
	import ArrowUturnRight from '../icons/ArrowUturnRight.svelte';
	import Sidebar from '../icons/Sidebar.svelte';

	export let id: null | string = null;
	let noteRoot: HTMLDivElement;
	let noteContent: HTMLDivElement;

	let editor: any = null;
	let revealedSearch = '';
	let searchOwnedKey = '';
	$: if (editor && note?.id === id && $pageUrl.searchParams.get('search')) {
		const query = $pageUrl.searchParams.get('search')!.trim().toLowerCase();
		const key = `${id}:${activePageId}:${query}`;
		if (query && revealedSearch !== key) {
			revealedSearch = key;
			const pageId = activePageId;
			tick().then(() => {
				if (!editor || note?.id !== id || activePageId !== pageId) return;
				const matches: { from: number; to: number }[] = [];
				editor.state.doc.descendants((node: any, position: number) => {
					if (matches.length || !node.isText) return;
					const text = (node.text ?? '').toLowerCase();
					const term = [query, ...query.split(/\s+/)].find((term) => text.includes(term));
					if (term) {
						const from = position + text.indexOf(term);
						matches.push({ from, to: from + term.length });
					}
				});
				const match = matches[0];
				if (!match) return;
				// The search match owns the initial scroll; don't let a stored reading
				// anchor or pending restore pull the viewport back to the old progress.
				searchOwnedKey = key;
				readingKeeper.cancel();
				readingKeeper.setKey(readingPositionKey(pageId));
				readingKeeper.connect();
				editor.commands.setTextSelection(match);
				editor.commands.scrollIntoView();
				const container = noteContent;
				if (container) {
					try {
						const coords = editor.view.coordsAtPos(match.from);
						const containerRect = container.getBoundingClientRect();
						if (coords && Number.isFinite(coords.top) && containerRect.height > 0) {
							const targetTop = containerRect.top + Math.min(140, containerRect.height * 0.22);
							const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
							container.scrollTop = Math.max(
								0,
								Math.min(maxScrollTop, container.scrollTop + coords.top - targetTop)
							);
						}
					} catch {
						/* Keep the selection scroll if editor coordinates are unavailable. */
					}
				}
			});
		}
	}
	let autoFormat = true;
	let note: any = null;
	let activePageId = '';
	let activePage: NotePage;
	let savedCommentHashes: Record<string, string> = {};
	let pageBusy = false;
	let showNoteTabs = false;
	let noteTabsPreferenceReady = false;
	$: if (noteTabsPreferenceReady && !$mobile && $user?.id) {
		localStorage.setItem(`note-tabs-open:${$user.id}`, String(showNoteTabs));
	}
	const pendingFileUploads = new Set<Promise<any>>();
	let previousPage: NotePage | null = null;
	let loadGeneration = 0;
	let pageScroll: Record<string, number> = {};
	$: activePage = note?.data?.pages?.find((p) => p.id === activePageId);
	$: pageSelectorTitle =
		activePage?.id === 'main' && activePage.inherit_note_title !== false
			? note?.title || $i18n.t('Untitled')
			: activePage?.title || '';
	$: pageSelectorRepeatsTitle =
		pageSelectorTitle.trim().length > 0 &&
		pageSelectorTitle.trim() === (note?.title || '').trim();
	$: activeDocumentId = activePage
		? `note:${note.id}:page:${activePage.id}:${activePage.generation}`
		: '';
	let presenceNoteId = '';
	let cursorTarget = null;
	let liveParticipants: {
		id: string;
		name: string;
		page_id?: string;
		document_id?: string;
		cursor?: any;
		cursor_position?: number;
	}[] = [];
	const clearPresence = () => (liveParticipants = []);
	$: if (presenceNoteId !== note?.id) {
		presenceNoteId = note?.id;
		clearPresence();
	}
	const presenceEventHandler = (event: { note_id: string; users: typeof liveParticipants }) => {
		if (!$socket?.connected || event.note_id !== note?.id) return;
		liveParticipants = event.users.filter((person) => person.id !== $user?.id);
	};
	const joinNote = () => {
		if (note?.id)
			$socket?.emit('note:join', { note_id: note.id, auth: { token: localStorage.token } });
	};
	const goToParticipant = async (person) => {
		const target = liveParticipants.find((participant) => participant.id === person.id);
		if (!target?.page_id || pageBusy) return;
		await selectPage(target.page_id);
		await tick();
		if (activePageId === target.page_id) cursorTarget = { ...target };
	};
	$: if (
		note?.id === id &&
		$pageUrl.searchParams.get('page') &&
		$pageUrl.searchParams.get('page') !== activePageId
	) {
		activatePage($pageUrl.searchParams.get('page'));
	}

	function activatePage(requested: string) {
		const target = note?.data?.pages?.find((p) => p.id === requested);
		if (!target || target.id === activePageId) return;
		const body = noteContent;
		if (body && activePageId) {
			pageScroll[activePageId] = body.scrollTop;
			rememberScrollPosition(true);
		}
		readingKeeper.cancel();
		compactReadingHeader = false;
		compactHeaderBusy = false;
		cursorTarget = null;
		activePageId = target.id;
		selectedContent = null;
		versionIdx = null;
		revealedSearch = '';
		searchOwnedKey = '';
		localStorage.setItem(`note-page:${$user?.id}:${id}`, target.id);
		tick().then(() => {
			requestAnimationFrame(() => {
				const container = noteContent;
				if (!container || activePageId !== target.id) return;
				readingKeeper.setKey(readingPositionKey(target.id));
				readingKeeper.connect();
				const query = ($pageUrl.searchParams.get('search') ?? '').trim().toLowerCase();
				const searchKey = query ? `${id}:${target.id}:${query}` : '';
				if (searchKey && searchOwnedKey === searchKey) {
					readingKeeper.cancel();
				} else {
					const stored = loadReadingPosition(localStorage, readingPositionKey(target.id));
					const anchor = loadReadingAnchor(localStorage, readingPositionKey(target.id));
					if (anchor || stored !== null || pageScroll[target.id] !== undefined) {
						readingKeeper.restore(anchor, stored ?? pageScroll[target.id] ?? 0);
					} else {
						container.scrollTop = 0;
					}
				}
				resizeTitleInput();
				noteRoot
					?.querySelector(`[id="note-page-tab-${target.id}"]`)
					?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
			});
		});
	}

	async function flushActivePage() {
		while (pendingFileUploads.size) await Promise.all([...pendingFileUploads]);
		if (note?.write_access && versionIdx === null && editMode && inputElement)
			await inputElement.flush();
		// Reading mode never edits the persisted body: the read-only editor may
		// normalize Markdown on mount, which must not turn into a save (or block
		// navigation when the backend rejects an unchanged note).
		if (!editMode) return;
		if (savingPage || debounceTimeout || titleInputFocused || hasUnsavedChanges()) {
			if (debounceTimeout) clearTimeout(debounceTimeout);
			debounceTimeout = null;
			await saveHandler(true);
		}
	}

	async function selectPage(pageId: string) {
		if (pageBusy || pageId === activePageId) return;
		const url = new URL($pageUrl);
		url.searchParams.set('page', pageId);
		try {
			pageBusy = true;
			await flushActivePage();
			await goto(url.pathname + url.search, { noScroll: true, keepFocus: true });
		} catch (error) {
			toast.error(String(error));
		} finally {
			pageBusy = false;
		}
	}

	async function pageAction(
		operation: Omit<NotePageOperation, 'revision'>
	): Promise<string | null> {
		if (pageBusy) return null;
		pageBusy = true;
		try {
			if (
				['create', 'duplicate'].includes(operation.action) ||
				(operation.action === 'delete' && operation.page_id === activePageId)
			) {
				await flushActivePage();
			}
			const previous = note.data.pages;
			const activeIndex = previous.findIndex((p) => p.id === activePageId);
			const newId = ['create', 'duplicate'].includes(operation.action) ? uuidv4() : undefined;
			const saved = await updateNotePages(localStorage.token, id, {
				...operation,
				new_id: newId,
				revision: note.data.pages_revision
			});
			mergePages(saved.data.pages, saved.data.pages_revision);
			const target =
				newId ??
				(saved.data.pages.some((p) => p.id === activePageId)
					? activePageId
					: saved.data.pages[Math.min(activeIndex, saved.data.pages.length - 1)].id);
			activatePage(target);
			const url = new URL($pageUrl);
			url.searchParams.set('page', target);
			// The old page was flushed above; the new editor is still initializing.
			await goto(url.pathname + url.search, {
				replaceState: true,
				noScroll: true,
				keepFocus: true
			});
			return newId ?? target;
		} catch (error) {
			toast.error(String(error));
			const current = await getNoteById(localStorage.token, id).catch(() => null);
			if (current) mergePages(current.data.pages, current.data.pages_revision);
			return null;
		} finally {
			pageBusy = false;
		}
	}

	function mergePages(incoming: NotePage[], revision: number) {
		if (!incoming || revision < (note.data.pages_revision ?? 0)) return;
		const oldIndex = note.data.pages.findIndex((p) => p.id === activePageId);
		const result = mergeRemotePages(note.data.pages, incoming, {
			activePageId,
			editMode,
			writeAccess: !!note.write_access,
			saving: savingPage !== null,
			pageBusy,
			savedSnapshots: savedPageSnapshots
		});
		if (result.backupPage) previousPage = structuredClone(result.backupPage);
		note.data.pages = result.pages;
		note.data.pages_revision = revision;
		for (const remote of incoming) {
			savedCommentHashes[remote.id] = contentHash(noteCommentText(remote.content));
			if (result.acceptedRemoteIds.includes(remote.id)) {
				savedPageSnapshots[remote.id] = pageContentSnapshot(remote);
			}
		}
		for (const page of note.data.pages) {
			if (!(page.id in savedPageSnapshots))
				savedPageSnapshots[page.id] = pageContentSnapshot(page);
		}
		if (result.conflict) {
			saveConflict = true;
			conflictMessage = uiCopy(
				'服务器已有更新，你的草稿未被覆盖。',
				'This page changed elsewhere; your draft was not overwritten.'
			);
			if (editMode) saveState = 'conflict';
			snapshotDraftForActivePage();
		} else if (result.acceptedRemoteIds.includes(activePageId)) {
			const remote = incoming.find((page) => page.id === activePageId);
			if (remote) {
				clearConfirmedDraftForPage(activePageId, {
					title: canonicalNoteTitle(note.title),
					contentMd: pageContentSnapshot(remote)
				});
			}
		}
		if (!note.data.pages.some((p) => p.id === activePageId)) {
			activatePage(note.data.pages[Math.max(0, Math.min(oldIndex, note.data.pages.length - 1))].id);
			const url = new URL($pageUrl);
			url.searchParams.set('page', activePageId);
			void goto(url, { replaceState: true, noScroll: true, keepFocus: true });
		}
	}

	const hasPublicReadGrant = (grants) =>
		Array.isArray(grants) &&
		grants.some(
			(grant) =>
				grant?.principal_type === 'user' &&
				grant?.principal_id === '*' &&
				grant?.permission === 'read'
		);

	let wordCount = 0;
	let charCount = 0;

	$: if (editor) {
		wordCount = editor.storage.characterCount.words();
		charCount = editor.storage.characterCount.characters();
	}

	let versionIdx = null;
	let selectedModelId = null;

	$: commentsEnabled = !!($config?.features?.enable_comments && $user && note?.id);
	let currentNoteComments: CommentsRequest | null = null;
	let linkedComment = '';
	$: if (commentsEnabled && note?.id === id && $pageUrl.href !== linkedComment) {
		linkedComment = $pageUrl.href;
		const comment_id = $pageUrl.searchParams.get('comment');
		if (comment_id)
			currentNoteComments = { resource_type: 'note', resource_id: note.id, comment_id };
	}
	$: if (currentNoteComments && (!commentsEnabled || currentNoteComments.resource_id !== note?.id))
		currentNoteComments = null;
	// Editable notes comment from the formatting toolbar instead of the floating selection button.
	$: selectionCommentsEnabled = commentsEnabled && versionIdx === null && !!note?.write_access;
	const commentOnSelection = async () => {
		const selected = selectedComment();
		if (!selected) {
			currentNoteComments = { resource_type: 'note', resource_id: note.id };
			return;
		}
		try {
			await selected.options.prepare?.();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : String(e));
			return;
		}
		commentSelectionDraft.set(selected);
		window.getSelection()?.removeAllRanges();
	};
	let noteChatId = null;
	let noteChatExpanded = false;
	let noteChatMessageInput = null;
	let noteAssistantButtonElement: HTMLButtonElement;
	let noteAssistantCompactButtonElement: HTMLButtonElement;
	let compactReadingHeader = false;
	let compactHeaderBusy = false;
	// The chat composer records audio; in a note chat it lands in the note instead of the message.
	$: noteAudioHandler = note?.write_access ? (file: File) => inputFileHandler(file) : null;
	// The note toolbar records audio straight into the note (server-side transcription).
	let recording = false;
	let displayMediaRecord = false;
	// Opening a note lands in its body; the docked chat composer no longer takes focus.
	let focusedNoteId = '';
	const focusOpenedNote = (instance) => {
		if (!instance || instance.isDestroyed || !note?.id || note.id === focusedNoteId) return;
		focusedNoteId = note.id;
		if (note.write_access && editMode && !$mobile && document.activeElement === document.body)
			instance.commands.focus('start', { scrollIntoView: false });
	};
	let noteChatNoteId = '';
	let noteChatLoading = false;
	let noteChats = [];
	let noteChatDraftKey = '';
	let noteChatCreating = false;

	let selectedContent = null;
	let noteAttachmentFiles = [];
	let noteChatSuggestedPrompts = [];
	$: noteAttachmentFiles = contentFiles(activePage?.content);
	$: noteChatSuggestedPrompts = [
		$i18n.t('Enhance this note and update it.'),
		$i18n.t('Summarize this note.'),
		$i18n.t('Extract action items from this note.'),
		$i18n.t('Rewrite the selected text.')
	];

	let showDeleteConfirm = false;
	let showAccessControlModal = false;
	let savedAccessGrants = [];

	let ignoreBlur = false;
	let titleInputFocused = false;
	let titleGenerating = false;
	let titleInputElement: HTMLTextAreaElement;
	let pagesToggleElement: HTMLButtonElement;

	let dragged = false;
	let loading = false;

	let inputElement = null;
	let editMode = false;
	let saveState: 'saved' | 'saving' | 'dirty' | 'error' | 'conflict' = 'saved';
	let saveError = '';
	let saveConflict = false;
	let conflictMessage = '';
	let recoverableDraft: NoteDraft | null = null;
	let skipNextAutoSave = false;
	let draftCheckKey = '';
	let savedPageSnapshots: Record<string, string> = {};
	let noteScrollFrame = 0;
	let notePositionTimer: ReturnType<typeof setTimeout> | null = null;

	// Reading-mode de-duplication of a leading plain-text H1 that repeats the
	// note title. The document and persisted Markdown are never modified.
	let firstContentHeading: NoteBodyHeadingMatch | null = null;
	let headingEditor: any = null;
	let duplicateHeadingElement: HTMLElement | null = null;
	$: bodyHeadingRepeatsTitle = titleMatchesBodyHeading(firstContentHeading, note?.title);
	$: visuallyDedupeBodyHeading =
		bodyHeadingRepeatsTitle && !editMode && !compactReadingHeader && !loading;

	// Markdown is the persisted page body. HTML/JSON are derived editor
	// representations and normalize on first render, so comparing them would
	// schedule a save merely for opening a note.
	const pageContentSnapshot = (page: any) => String(page?.content?.md ?? '');
	const rememberPageSnapshots = (pages: any[] = note?.data?.pages ?? []) =>
		Object.fromEntries(pages.map((page: any) => [page.id, pageContentSnapshot(page)]));
	const hasUnsavedContent = () =>
		!!note &&
		note.data.pages.some((page: any) => savedPageSnapshots[page.id] !== pageContentSnapshot(page));
	const hasUnsavedChanges = () =>
		!!note && (hasUnsavedContent() || canonicalNoteTitle(note.title) !== savedTitle);
	const uiCopy = (zh: string, en: string) =>
		String($i18n.language ?? '')
			.toLowerCase()
			.startsWith('zh')
			? zh
			: en;
	const draftStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);
	const draftUserId = () => $user?.id ?? 'anon';

	function snapshotDraftForActivePage() {
		if (!note || !note.write_access || !editMode || !activePageId) return;
		const page = note.data?.pages?.find((item: NotePage) => item.id === activePageId);
		const storage = draftStorage();
		if (!page || !storage) return;
		writeNoteDraft(storage, {
			version: 1,
			userId: draftUserId(),
			noteId: note.id,
			pageId: activePageId,
			title: canonicalNoteTitle(note.title),
			content: { md: pageContentSnapshot(page) },
			baseRevision: Number(page.revision ?? 0),
			baseGeneration: Number(page.generation ?? 0),
			baseSavedSnapshot: savedPageSnapshots[activePageId] ?? '',
			updatedAt: Date.now()
		});
	}

	function clearConfirmedDraftForPage(
		pageId: string,
		confirmed: { title: string; contentMd: string }
	) {
		const storage = draftStorage();
		if (!storage || !note) return false;
		return clearConfirmedNoteDraft(storage, draftUserId(), note.id, pageId, confirmed);
	}

	function refreshRecoverableDraft(pageId = activePageId) {
		const storage = draftStorage();
		const page = note?.data?.pages?.find((item: NotePage) => item.id === pageId);
		if (!note || !page || !pageId || !storage) {
			recoverableDraft = null;
			return;
		}
		const draft = readNoteDraft(storage, draftUserId(), note.id, pageId);
		if (!draft) {
			recoverableDraft = null;
			return;
		}
		if (
			!draftNeedsRecovery(draft, {
				title: canonicalNoteTitle(note.title),
				contentMd: pageContentSnapshot(page)
			})
		) {
			discardNoteDraft(storage, draftUserId(), note.id, pageId);
			recoverableDraft = null;
			return;
		}
		recoverableDraft = draft;
	}

	$: {
		const key = `${$user?.id ?? 'anon'}:${note?.id ?? ''}:${activePageId}`;
		if (key !== draftCheckKey) {
			draftCheckKey = key;
			if (note?.id && activePageId) refreshRecoverableDraft(activePageId);
			else recoverableDraft = null;
		}
	}
	const readingPositionKey = (pageId: string) =>
		`note:${$user?.id ?? 'anon'}:${note?.id ?? id}:${pageId}`;
	const readingKeeper = createReadingKeeper({
		getContainer: () => noteContent,
		getContent: () =>
			noteContent?.querySelector<HTMLElement>('.ProseMirror') ?? noteContent,
		getKey: () => readingPositionKey(activePageId),
		onSettled: () => {
			rememberScrollPosition(false);
			// Restored deep positions should immediately regain the compact phone
			// header without shifting the restored sentence.
			updateCompactReadingHeader();
		}
	});
	let continuityPrompt: ReadingResumePrompt | null = null;
	const readingContinuity = createReadingContinuity({
		getContainer: () => noteContent,
		getKeeper: () => readingKeeper,
		getKey: () => readingPositionKey(activePageId),
		getTarget: () => (note?.id && activePageId ? noteReadingProgressTarget(note.id, activePageId) : null),
		getToken: () => (typeof localStorage !== 'undefined' ? localStorage.token : ''),
		getStorage: () => (typeof localStorage !== 'undefined' ? localStorage : null),
		isActive: () => $pageActive,
		onPrompt: (prompt) => {
			continuityPrompt = prompt;
		}
	});
	const rememberScrollPosition = (captureAnchor = false) => {
		if (!noteContent || !activePageId) return;
		const anchor = captureAnchor ? readingKeeper.capture() : readingKeeper.lastAnchor();
		saveReadingPosition(
			localStorage,
			readingPositionKey(activePageId),
			noteContent.scrollTop,
			anchor ?? undefined
		);
	};
	const updateCompactReadingHeader = () => {
		if (!$mobile || !noteContent || readingKeeper.isRestoring()) {
			if (!$mobile) {
				compactReadingHeader = false;
				compactHeaderBusy = false;
			}
			return;
		}
		// Keep the current compact/full header state while editing so the edit
		// switch never reflows the reading viewport.
		if (editMode) return;
		if (compactHeaderBusy) return;
		const top = noteContent.scrollTop;
		if (!compactReadingHeader) {
			const headerEl = noteRoot?.querySelector<HTMLElement>('.note-header');
			const barEl = headerEl?.querySelector<HTMLElement>('.note-header__bar');
			const collapsible =
				headerEl && barEl
					? Math.max(0, headerEl.getBoundingClientRect().height - barEl.getBoundingClientRect().height - 8)
					: 0;
			if (top > Math.max(160, collapsible + 24)) {
				compactHeaderBusy = true;
				const beforeTop = noteContent.getBoundingClientRect().top;
				const beforeScroll = noteContent.scrollTop;
				compactReadingHeader = true;
				void tick().then(() => {
					compactHeaderBusy = false;
					if (!compactReadingHeader || !noteContent) return;
					const afterTop = noteContent.getBoundingClientRect().top;
					const delta = afterTop - beforeTop;
					if (Math.abs(delta) > 0.5) {
						const max = Math.max(0, noteContent.scrollHeight - noteContent.clientHeight);
						noteContent.scrollTop = Math.max(0, Math.min(max, beforeScroll + delta));
					}
				});
			}
		} else if (top <= 4) {
			compactHeaderBusy = true;
			compactReadingHeader = false;
			void tick().then(() => {
				compactHeaderBusy = false;
			});
		}
	};
	const handleNoteScroll = () => {
		if (noteScrollFrame) return;
		noteScrollFrame = requestAnimationFrame(() => {
			noteScrollFrame = 0;
			updateCompactReadingHeader();
			if (readingKeeper.isRestoring()) return;
			if (notePositionTimer) clearTimeout(notePositionTimer);
			notePositionTimer = setTimeout(() => {
				notePositionTimer = null;
				rememberScrollPosition();
			}, 180);
		});
	};
	$: if (noteContent) readingKeeper.connect();
	$: if (noteContent) {
		note?.id;
		activePageId;
		$user?.id;
		$pageActive;
		readingContinuity.connect();
	}
	$: if (!$mobile) {
		if (compactReadingHeader) compactReadingHeader = false;
		compactHeaderBusy = false;
	}
	const resizeTitleInput = () => {
		if (!titleInputElement) return;
		titleInputElement.style.height = 'auto';
		titleInputElement.style.height = `${Math.min(Math.max(titleInputElement.scrollHeight, 44), 320)}px`;
	};

	const refreshContentHeading = (instance: any) => {
		firstContentHeading =
			instance && !instance.isDestroyed
				? findFirstContentBlockHeading(instance.state?.doc)
				: null;
	};
	const handleHeadingEditorUpdate = () => refreshContentHeading(headingEditor);
	const applyDuplicateHeadingMarker = () => {
		if (typeof HTMLElement === 'undefined') return;
		const target =
			visuallyDedupeBodyHeading && editor && !editor.isDestroyed && firstContentHeading
				? editor.view?.nodeDOM?.(firstContentHeading.pos)
				: null;
		const targetElement = target instanceof HTMLElement ? target : null;
		if (duplicateHeadingElement && duplicateHeadingElement !== targetElement) {
			duplicateHeadingElement.removeAttribute('data-note-title-duplicate');
		}
		noteContent?.querySelectorAll('[data-note-title-duplicate]').forEach((element) => {
			if (element !== targetElement) element.removeAttribute('data-note-title-duplicate');
		});
		if (targetElement) {
			targetElement.setAttribute('data-note-title-duplicate', 'true');
			duplicateHeadingElement = targetElement;
		} else {
			duplicateHeadingElement = null;
		}
	};
	$: if (editor !== headingEditor) {
		headingEditor?.off?.('update', handleHeadingEditorUpdate);
		headingEditor = editor;
		if (headingEditor) {
			headingEditor.on?.('update', handleHeadingEditorUpdate);
			refreshContentHeading(headingEditor);
		} else {
			firstContentHeading = null;
		}
	}
	$: if (typeof window !== 'undefined') {
		// Re-apply when the rendered heading, title, edit mode or compact header changes.
		visuallyDedupeBodyHeading;
		firstContentHeading;
		editor;
		activePageId;
		noteContent;
		note?.title;
		note?.write_access;
		if (noteContent) {
			applyDuplicateHeadingMarker();
			void tick().then(applyDuplicateHeadingMarker);
		}
	}

	// Computed HTML for editor: fall back to markdown if HTML is missing
	$: editorHtml =
		activePage?.content?.html ||
		(activePage?.content?.md ? markdownToHtml(activePage.content.md) : '');

	const init = async () => {
		const generation = ++loadGeneration;
		const noteId = id;
		autoFormat = true;
		loading = true;
		const res = await getNoteById(localStorage.token, id).catch((error) => {
			toast.error(`${error}`);
			return null;
		});

		if (generation !== loadGeneration || id !== noteId) return;
		if (res) {
			if (note?.id && note.id !== res.id) $socket?.emit('note:leave', { note_id: note.id });
			previousPage = null;
			saveError = '';
			saveConflict = false;
			conflictMessage = '';
			skipNextAutoSave = false;
			draftCheckKey = '';
			note = res;
			savedTitle = note.title;
			compactReadingHeader = false;
			compactHeaderBusy = false;
			savedCommentHashes = Object.fromEntries(
				res.data.pages.map((p: NotePage) => [p.id, contentHash(noteCommentText(p.content))])
			);
			savedPageSnapshots = rememberPageSnapshots(note.data.pages);
			saveState = 'saved';
			editMode = !!note.write_access && $pageUrl.searchParams.get('edit') === '1';
			await tick();
			resizeTitleInput();
			const requested = $pageUrl.searchParams.get('page');
			const remembered = localStorage.getItem(`note-page:${$user?.id}:${id}`);
			activePageId = '';
			activatePage(
				note.data.pages.find((p) => p.id === (requested || remembered))?.id ?? note.data.pages[0].id
			);
			if (requested && requested !== activePageId)
				toast.info($i18n.t('This page no longer exists'));
			if (!Array.isArray(note?.access_grants)) {
				note.access_grants = [];
			}

			$socket?.off('events', noteEventHandler);
			$socket?.on('events', noteEventHandler);
			$socket?.off('disconnect', clearPresence);
			$socket?.on('disconnect', clearPresence);
			$socket?.off('connect', joinNote);
			$socket?.on('connect', joinNote);
			joinNote();
		} else {
			goto('/');
			return;
		}

		loading = false;
	};

	const moveHandler = async (folderId: string | null) => {
		const previous = note.folder_id;
		const res = await updateNoteFolderIdById(localStorage.token, id, folderId).catch((e) => {
			toast.error(`${e}`);
			return null;
		});
		if (!res) return;

		note.folder_id = folderId;
		toast.success($i18n.t('Note moved successfully'));
		for (const moved of [previous, folderId]) if (moved) void refreshFolderChatLists(moved);
	};

	let debounceTimeout: NodeJS.Timeout | null = null;
	let showKnowledgeModal = false;
	let expandedNote = false;
	const toggleExpandedNote = () => {
		prepareReadingLayerChange();
		expandedNote = !expandedNote;
		void tick().then(applyDuplicateHeadingMarker);
	};
	let knowledgeNamesLoaded = false;

	const openKnowledgeModal = async () => {
		if (debounceTimeout) {
			clearTimeout(debounceTimeout);
			debounceTimeout = null;
			toast.info($i18n.t('Saving note before snapshot'));
			await saveHandler();
		}
		showKnowledgeModal = true;
	};

	let savingPage: Promise<void> | null = null;
	let savedTitle = '';
	const persistEdits = async () => {
		const target = note;
		const noteId = id;
		const pageId = activePageId;
		while (note === target && id === noteId && editMode && note?.write_access) {
			const page = note.data.pages.find((item: NotePage) => item.id === pageId);
			if (!page) throw new Error($i18n.t('This page no longer exists'));
			const operation = buildNoteSaveOperation({
				page,
				pageId,
				savedSnapshots: savedPageSnapshots,
				noteTitle: note.title,
				savedTitle
			});
			if (!operation) {
				if (canonicalNoteTitle(note.title) === savedTitle && note.title !== savedTitle) {
					note.title = savedTitle;
				}
				break;
			}
			const { title, titleChanged, changed, snapshot, revision } = operation;
			const payload = {
				...(titleChanged ? { title } : {}),
				...(changed ? {
					page_id: pageId,
					page_revision: revision,
					data: { content: { ...page.content } }
				} : {})
			};
			saveState = 'saving';
			saveError = '';
			const res = await updateNoteById(localStorage.token, noteId, payload);
			if (!res) throw new Error($i18n.t('Save failed'));
			if (note !== target || noteId !== id) return;
			if (changed) {
				const ack = res.data?.pages?.find((item: NotePage) => item.id === pageId);
				const local = note.data.pages.find((item: NotePage) => item.id === pageId);
				if (!local || ack?.revision !== revision + 1 || ack.content?.md !== snapshot)
					throw new Error($i18n.t('Save failed'));
				// Keep any edits typed during the request and send them against the new revision.
				local.revision = ack.revision;
				local.generation = ack.generation;
				savedPageSnapshots = { ...savedPageSnapshots, [pageId]: snapshot };
			}
			if (payload.title !== undefined) {
				if (typeof res.title === 'string' && res.title !== title) {
					throw new Error($i18n.t('Save failed'));
				}
				savedTitle = title;
				if (canonicalNoteTitle(note.title) === title) {
					note.title = typeof res.title === 'string' ? res.title : title;
					const localPage = note.data.pages.find((item: NotePage) => item.id === pageId);
					const ackPage = res.data?.pages?.find((item: NotePage) => item.id === pageId);
					if (
						localPage &&
						ackPage?.title &&
						localPage.id === 'main' &&
						localPage.inherit_note_title !== false
					) {
						localPage.title = ackPage.title;
					}
				}
			}
			const confirmedDraftCleared = clearConfirmedDraftForPage(pageId, {
				title: savedTitle,
				contentMd: savedPageSnapshots[pageId] ?? pageContentSnapshot(page)
			});
			if (confirmedDraftCleared && recoverableDraft?.pageId === pageId) {
				recoverableDraft = null;
			}
		}
		if (note === target) {
			saveState = hasUnsavedChanges() ? 'dirty' : 'saved';
			if (saveState === 'saved') {
				saveError = '';
				saveConflict = false;
				conflictMessage = '';
			}
			void getPinnedNoteList(localStorage.token).then((items) => pinnedNotes.set(items)).catch(() => {});
		}
	};

	const saveHandler = async (propagateError = false) => {
		if (!note?.write_access || !editMode) return;
		if (debounceTimeout) clearTimeout(debounceTimeout);
		debounceTimeout = null;
		try {
			savingPage ??= persistEdits().finally(() => { savingPage = null; });
			await savingPage;
		} catch (e) {
			const kind = classifySaveError(e);
			saveError = describeApiError(e);
			snapshotDraftForActivePage();
			if (kind === 'conflict') {
				saveState = 'conflict';
				saveConflict = true;
				conflictMessage = saveError;
			} else {
				saveState = 'error';
			}
			toast.error(describeApiError(e));
			if (propagateError) throw e;
		}
	};

	const changeDebounceHandler = () => {
		if (!note?.write_access || !editMode) return;
		if (skipNextAutoSave) {
			skipNextAutoSave = false;
			saveState = 'dirty';
			snapshotDraftForActivePage();
			return;
		}
		saveState = 'dirty';
		snapshotDraftForActivePage();
		if (debounceTimeout) {
			clearTimeout(debounceTimeout);
		}

		debounceTimeout = setTimeout(() => {
			debounceTimeout = null;
			void saveHandler();
		}, 700);
	};

	async function copyTextToClipboard(text: string) {
		const ok = await copyToClipboard(text).catch(() => false);
		if (ok) toast.success($i18n.t('Copied to clipboard'));
		else toast.error(uiCopy('复制失败', 'Copy failed'));
	}

	async function copyRecoverableDraft() {
		if (!recoverableDraft) return;
		await copyTextToClipboard(
			draftDocumentText(recoverableDraft.title, recoverableDraft.content.md)
		);
	}

	async function copyActiveDraft() {
		const page = note?.data?.pages?.find((item: NotePage) => item.id === activePageId);
		if (!note || !page) return;
		await copyTextToClipboard(
			draftDocumentText(canonicalNoteTitle(note.title), pageContentSnapshot(page))
		);
	}

	function restoreRecoverableDraft() {
		const draft = recoverableDraft;
		if (!note || !draft || !note.write_access) return;
		const page = note.data.pages.find((item: NotePage) => item.id === draft.pageId);
		if (!page) {
			recoverableDraft = null;
			return;
		}
		skipNextAutoSave = true;
		page.content = {
			...(page.content ?? {}),
			md: draft.content.md,
			html: markdownToHtml(draft.content.md),
			json: null
		};
		page.revision = Number(draft.baseRevision ?? page.revision ?? 0);
		page.generation = Number(draft.baseGeneration ?? page.generation ?? 0);
		if (draft.title) note.title = draft.title;
		editMode = true;
		saveState = 'dirty';
		saveError = '';
		saveConflict = false;
		conflictMessage = '';
		recoverableDraft = null;
		snapshotDraftForActivePage();
		void tick().then(resizeTitleInput);
	}

	function discardRecoverableDraft() {
		const storage = draftStorage();
		if (storage && note && recoverableDraft) {
			discardNoteDraft(storage, draftUserId(), note.id, recoverableDraft.pageId);
		}
		recoverableDraft = null;
	}

	async function reloadLatestAfterConflict() {
		if (!note || !id) return;
		snapshotDraftForActivePage();
		const latest = await getNoteById(localStorage.token, id).catch((error) => {
			toast.error(describeApiError(error));
			return null;
		});
		if (!latest) return;
		note = latest;
		savedTitle = note.title;
		savedCommentHashes = Object.fromEntries(
			note.data.pages.map((page: NotePage) => [page.id, contentHash(noteCommentText(page.content))])
		);
		savedPageSnapshots = rememberPageSnapshots(note.data.pages);
		saveState = 'saved';
		saveError = '';
		saveConflict = false;
		conflictMessage = '';
		draftCheckKey = '';
		if (!note.data.pages.some((page: NotePage) => page.id === activePageId)) {
			activatePage(note.data.pages[0].id);
		} else {
			refreshRecoverableDraft(activePageId);
		}
	}

	async function overwriteServerWithDraft() {
		if (!note || !id) return;
		if (
			typeof window !== 'undefined' &&
			!window.confirm(
				uiCopy(
					'服务器已有新内容。确定用本机草稿覆盖服务器版本吗？',
					'The server has newer content. Overwrite it with your local draft?'
				)
			)
		) {
			return;
		}
		const latest = await getNoteById(localStorage.token, id).catch(() => null);
		if (latest) {
			const remote = latest.data?.pages?.find((page: NotePage) => page.id === activePageId);
			const local = note.data.pages.find((page: NotePage) => page.id === activePageId);
			if (remote && local) {
				if (
					pageContentSnapshot(remote) &&
					pageContentSnapshot(remote) !== pageContentSnapshot(local)
				) {
					previousPage = structuredClone(remote);
				}
				local.revision = Number(remote.revision ?? 0);
				local.generation = Number(remote.generation ?? 0);
			}
		}
		saveConflict = false;
		conflictMessage = '';
		saveError = '';
		saveState = 'dirty';
		await saveHandler();
	}

	const saveFailureHint = () =>
		typeof navigator !== 'undefined' && navigator.onLine === false
			? uiCopy(
					'设备当前离线，草稿已保存在本机；联网后请重试。',
					'You appear offline. Your draft is kept on this device; retry when connected.'
				)
			: uiCopy(
					'草稿已保存在本机，可重试或复制，不会自动覆盖服务器新内容。',
					'Your draft is kept on this device. Retry or copy it; server changes are never overwritten automatically.'
				);

	const enterEditing = async () => {
		if (!note?.write_access) return;
		const anchor = readingKeeper.capture();
		const keepTitleFocus = document.activeElement === titleInputElement;
		editMode = true;
		saveState = hasUnsavedChanges() ? 'dirty' : 'saved';
		await tick();
		resizeTitleInput();
		if (keepTitleFocus) {
			titleInputFocused = true;
			readingKeeper.restore(anchor);
			return;
		}
		// Keep the current reading position; focusing the DOM does not scroll to the end.
		if (editor && !editor.isDestroyed) editor.view?.focus();
		else titleInputElement?.focus({ preventScroll: true });
		readingKeeper.restore(anchor);
	};

	const finishEditing = async () => {
		if (!editMode) return;
		try {
			await flushActivePage();
			const anchor = readingKeeper.capture();
			editMode = false;
			saveState = hasUnsavedChanges() ? 'dirty' : 'saved';
			await tick();
			readingKeeper.restore(anchor);
		} catch {
			saveState = 'error';
		}
	};

	const flushBeforeLeave = async () => {
		if (!note || !inputElement || loading || pageBusy) return;
		// Persist the current viewport before Svelte detaches the editor DOM.
		rememberScrollPosition(true);
		try {
			await flushActivePage();
		} catch (error) {
			toast.error(String(error));
			throw error;
		}
	};
	onNavigate(flushBeforeLeave);
	onTabLeave(flushBeforeLeave);

	$: if (id) {
		init();
	}


	function areContentsEqual(a, b) {
		return equalEditorJSON(a, b);
	}

	function insertNoteVersion(note) {
		const current = {
			json: activePage.content.json,
			html: activePage.content.html,
			md: activePage.content.md
		};
		const lastVersion = activePage.versions?.at(-1);

		if (!lastVersion || !areContentsEqual(lastVersion, current)) {
			activePage.versions = (activePage.versions ?? []).concat(current);
			return true;
		}
		return false;
	}

	const generateTitleHandler = async () => {
		const content = note.data.pages.map((p) => `${p.title}\n${p.content.md}`).join('\n\n');
		const DEFAULT_TITLE_GENERATION_PROMPT_TEMPLATE = `### Task:
Generate a concise title summarizing the content in the content's primary language.
### Guidelines:
- The title should clearly represent the main theme or subject of the content.
- Keep it short: 2-4 words is best.
- Do not use emojis, quotation marks, or special formatting.
- Write the title in the content's primary language.
- Prioritize accuracy over creativity.
- Your entire response must consist solely of the JSON object, without any introductory or concluding text.
- The output must be a single, raw JSON object, without any markdown code fences or other encapsulating text.
- Ensure no conversational text, affirmations, or explanations precede or follow the raw JSON output, as this will cause direct parsing failure.
### Output:
JSON format: { "title": "your concise title here" }
### Examples:
- { "title": "Stock Trends" },
- { "title": "Chocolate Chip Cookies" },
- { "title": "Music Streaming" },
- { "title": "Remote Work" }
### Content:
<content>
${content}
</content>`;

		const oldTitle = JSON.parse(JSON.stringify(note.title));
		note.title = '';
		titleGenerating = true;

		const res = await generateOpenAIChatCompletion(
			localStorage.token,
			{
				model: selectedModelId,
				stream: false,
				messages: [
					{
						role: 'user',
						content: DEFAULT_TITLE_GENERATION_PROMPT_TEMPLATE
					}
				]
			},
			`${WEBUI_BASE_URL}/api`
		);
		if (res) {
			// Step 1: Safely extract the response string
			const response = res?.choices[0]?.message?.content ?? '';

			try {
				const jsonStartIndex = response.indexOf('{');
				const jsonEndIndex = response.lastIndexOf('}');

				if (jsonStartIndex !== -1 && jsonEndIndex !== -1) {
					const jsonResponse = response.substring(jsonStartIndex, jsonEndIndex + 1);
					const parsed = JSON.parse(jsonResponse);

					if (parsed && parsed.title) {
						note.title = parsed.title.trim();
					}
				}
			} catch (e) {
				console.error('Error parsing JSON response:', e);
				toast.error($i18n.t('Failed to generate title'));
			}
		}

		if (!note.title) {
			note.title = oldTitle;
		}

		titleGenerating = false;
		await tick();
		if (document.activeElement === document.body) titleInputElement?.focus();
		changeDebounceHandler();
	};

	function setContentByVersion(versionIdx) {
		if (!activePage.versions?.length) return;
		let idx = versionIdx;

		if (idx === null) idx = activePage.versions.length - 1; // latest
		const v = activePage.versions[idx];

		activePage.content.json = v.json;
		activePage.content.html = v.html;
		activePage.content.md = v.md;

		if (versionIdx === null) {
			const lastVersion = activePage.versions.at(-1);
			const currentContent = activePage.content;

			if (areContentsEqual(lastVersion, currentContent)) {
				// remove the last version
				activePage.versions = activePage.versions.slice(0, -1);
			}
		}
	}

	// Navigation
	function versionNavigateHandler(direction) {
		if (!activePage.versions || activePage.versions.length === 0) return;

		if (versionIdx === null) {
			// Get latest snapshots
			const lastVersion = activePage.versions.at(-1);
			const currentContent = activePage.content;

			if (!areContentsEqual(lastVersion, currentContent)) {
				// If the current content is different from the last version, insert a new version
				insertNoteVersion(note);
				versionIdx = activePage.versions.length - 1;
			} else {
				versionIdx = activePage.versions.length;
			}
		}

		if (direction === 'prev') {
			if (versionIdx > 0) versionIdx -= 1;
		} else if (direction === 'next') {
			if (versionIdx < activePage.versions.length - 1) versionIdx += 1;
			else versionIdx = null; // Reset to latest

			if (versionIdx === activePage.versions.length - 1) {
				// If we reach the latest version, reset to null
				versionIdx = null;
			}
		}

		setContentByVersion(versionIdx);
	}

	const compressImageHandler = async (imageUrl, settings = {}, config = {}) => {
		// Quick shortcut so we don’t do unnecessary work.
		const settingsCompression = settings?.imageCompression ?? false;
		const configWidth = config?.file?.image_compression?.width ?? null;
		const configHeight = config?.file?.image_compression?.height ?? null;

		// If neither settings nor config wants compression, return original URL.
		if (!settingsCompression && !configWidth && !configHeight) {
			return imageUrl;
		}

		// Default to null (no compression unless set)
		let width = null;
		let height = null;

		// If user/settings want compression, pick their preferred size.
		if (settingsCompression) {
			width = settings?.imageCompressionSize?.width ?? null;
			height = settings?.imageCompressionSize?.height ?? null;
		}

		// Apply config limits as an upper bound if any
		if (configWidth && (width === null || width > configWidth)) {
			width = configWidth;
		}
		if (configHeight && (height === null || height > configHeight)) {
			height = configHeight;
		}

		// Do the compression if required
		if (width || height) {
			return await compressImage(imageUrl, width, height);
		}
		return imageUrl;
	};

	const inputFileHandler = (
		file,
		uploadEditor = editor,
		pos = uploadEditor?.state.selection.from
	) => {
		if (!uploadEditor || uploadEditor.isDestroyed || !file) return Promise.resolve(null);
		const id = uuidv4();
		// Keep upload UI local so unfinished files never enter saved or shared content.
		uploadEditor.view.dispatch(
			uploadEditor.state.tr.setMeta(fileUploadsKey, { add: { id, pos, file } })
		);
		const pending = (async () => {
			try {
				const item = await processInputFile(file);
				if (!item || uploadEditor.isDestroyed) return null;
				const placeholder = fileUploadsKey
					.getState(uploadEditor.state)
					?.find(undefined, undefined, (spec) => spec.id === id)[0];
				if (!placeholder) return null;
				uploadEditor
					.chain()
					.setMeta(fileUploadsKey, { remove: id })
					.insertContentAt(
						placeholder.from,
						item.type === 'image'
							? { type: 'image', attrs: { src: item.url } }
							: { type: 'fileAttachment', attrs: { id: item.id, name: item.name, size: item.size } }
					)
					.focus()
					.run();
				return item;
			} catch (error) {
				toast.error(String(error));
				return null;
			} finally {
				if (!uploadEditor.isDestroyed) {
					uploadEditor.view.dispatch(uploadEditor.state.tr.setMeta(fileUploadsKey, { remove: id }));
				}
			}
		})();
		pendingFileUploads.add(pending);
		pending.finally(() => pendingFileUploads.delete(pending));
		return pending;
	};

	const processInputFile = async (file) => {
		console.log('Processing file:', {
			name: file.name,
			type: file.type,
			size: file.size,
			extension: file.name.split('.').at(-1)
		});

		if (
			($config?.file?.max_size ?? null) !== null &&
			file.size > ($config?.file?.max_size ?? 0) * 1024 * 1024
		) {
			console.log('File exceeds max size limit:', {
				fileSize: file.size,
				maxSize: ($config?.file?.max_size ?? 0) * 1024 * 1024
			});
			toast.error(
				$i18n.t(`File size should not exceed {{maxSize}} MB.`, {
					maxSize: $config?.file?.max_size
				})
			);
			return;
		}

		if (file['type'].startsWith('image/') || isHeicImage(file)) {
			const uploadImagePromise = new Promise(async (resolve, reject) => {
				let reader = new FileReader();
				reader.onload = async (event) => {
					try {
						let imageUrl = event.target.result;
						imageUrl = await compressImageHandler(imageUrl, $settings, $config);

						const fileId = uuidv4();
						const fileItem = {
							id: fileId,
							type: 'image',
							url: `${imageUrl}`
						};
						resolve(fileItem);
					} catch (err) {
						reject(err);
					}
				};

				reader.readAsDataURL(isHeicImage(file) ? await convertHeicToJpeg(file) : file);
			});

			return await uploadImagePromise;
		} else {
			if (!file.size) throw new Error($i18n.t('You cannot upload an empty file.'));
			const metadata =
				(file.type.startsWith('audio/') || file.type.startsWith('video/')) &&
				$settings?.audio?.stt?.language
					? { language: $settings.audio.stt.language }
					: null;
			// Save the attachment as soon as it is uploaded; transcription runs on the server.
			const uploaded = await uploadFile(localStorage.token, file, metadata, null, false);
			if (!uploaded?.id) return null;
			if (uploaded.error) toast.warning(uploaded.error);
			return { type: 'file', id: uploaded.id, name: file.name, size: file.size };
		}
	};

	const inputFilesHandler = async (
		inputFiles,
		uploadEditor = editor,
		position = uploadEditor?.state.selection.from
	) => {
		for (const file of inputFiles) {
			await inputFileHandler(file, uploadEditor, position);
			position = uploadEditor?.state.selection.to;
		}
	};

	const uploadNoteFilesHandler = () => {
		const input = document.createElement('input');
		input.type = 'file';
		input.multiple = true;
		const uploadEditor = editor;
		const position = uploadEditor?.state.selection.from;
		input.onchange = () => inputFilesHandler(Array.from(input.files ?? []), uploadEditor, position);
		input.click();
	};

	// The docked composer is always mounted, so list existing chats without creating one;
	// an empty note gets a draft whose backing chat is created on the first message.
	const loadNoteChat = async (noteId: string) => {
		noteChatId = null;
		noteChats = [];
		noteChatDraftKey = '';
		noteChatExpanded = false;
		noteChatLoading = true;
		const chats = await getNoteChatsById(localStorage.token, noteId).catch((error) => {
			console.error('[note-chat] history failed', { noteId, error });
			return [];
		});
		if (noteId !== noteChatNoteId) return;
		noteChatLoading = false;
		noteChats = chats ?? [];
		if (noteChats.length > 0) noteChatId = noteChats[0].id;
		else noteChatDraftKey = `${Date.now()}`;
	};
	$: if (note?.id && note.id !== noteChatNoteId) {
		noteChatNoteId = note.id;
		loadNoteChat(note.id);
	}

	const createNoteChat = async () => {
		if (!note?.id || noteChatLoading) return;

		noteChatId = null;
		noteChatDraftKey = `${Date.now()}`;
		noteChatExpanded = true;
	};

	const focusNoteAssistantButton = () => {
		if (compactReadingHeader) noteAssistantCompactButtonElement?.focus({ preventScroll: true });
		else noteAssistantButtonElement?.focus({ preventScroll: true });
	};

	// Text-bearing entry to the note assistant (hidden until explicitly opened).
	const openNoteChat = async () => {
		if (!note?.id) return;
		const anchor = readingKeeper.capture();
		noteChatExpanded = true;
		if (!noteChatId && !noteChatDraftKey) {
			if (noteChatLoading) noteChatDraftKey = `${Date.now()}`;
			else await createNoteChat();
		}
		await tick();
		readingKeeper.restore(anchor);
	};

	const createNoteChatOnFirstMessage = async () => {
		if (!note?.id || noteChatCreating) return null;

		noteChatCreating = true;
		try {
			const chat = await createNoteChatById(localStorage.token, note.id).catch((error) => {
				console.error('[note-chat] create failed', { noteId: note?.id, error });
				toast.error(`${error}`);
				return null;
			});
			const chats = chat
				? await getNoteChatsById(localStorage.token, note.id).catch((error) => {
						console.error('[note-chat] history failed', { noteId: note?.id, error });
						return null;
					})
				: null;

			if (chat?.id) {
				noteChats = chats ?? [chat, ...noteChats.filter((item) => item.id !== chat.id)];
			}

			return chat;
		} finally {
			noteChatCreating = false;
		}
	};

	const deleteNoteChat = async (chatId) => {
		if (!note?.id || !chatId) return;

		const deleted = await deleteChatById(localStorage.token, chatId).catch((error) => {
			console.error('[note-chat] delete failed', { noteId: note?.id, chatId, error });
			toast.error(`${error}`);
			return null;
		});

		if (!deleted) return;
		updateFolderChatLists({ id: chatId }, undefined, true);
		closeChatTabs(chatId);

		let chats =
			(await getNoteChatsById(localStorage.token, note.id).catch((error) => {
				console.error('[note-chat] history failed', { noteId: note?.id, error });
				return null;
			})) ?? [];

		if (noteChatId === chatId) {
			noteChatId = chats[0]?.id ?? null;
			if (!noteChatId) noteChatDraftKey = `${Date.now()}`;
		}

		noteChats = chats;
	};

	const downloadHandler = async (type, pageId: string | null = null) => {
		try {
			await flushActivePage();
			const saved = await getNoteById(localStorage.token, id);
			await downloadNote(saved, type, pageId);
		} catch (error) {
			toast.error(String(error));
		}
	};

	const deleteNoteHandler = async (id) => {
		const res = await deleteNoteById(localStorage.token, id).catch((error) => {
			toast.error(`${error}`);
			return null;
		});

		if (res) {
			if (debounceTimeout) clearTimeout(debounceTimeout);
			debounceTimeout = null;
			$socket?.emit('note:leave', { note_id: id });
			const storage = draftStorage();
			if (storage) clearNoteDrafts(storage, draftUserId(), id);
			note = null;
			pinnedNotes.set(await getPinnedNoteList(localStorage.token).catch(() => []));
			toast.success($i18n.t('Note deleted successfully'));
			goto('/notes');
		} else {
			toast.error($i18n.t('Failed to delete note'));
		}
	};

	const onDragOver = (e) => {
		e.preventDefault();

		if (
			e.dataTransfer?.types?.includes('text/plain') ||
			e.dataTransfer?.types?.includes('text/html')
		) {
			dragged = false;
			return;
		}

		// Check if the dragged item is a file or image
		if (e.dataTransfer?.types?.includes('Files') && e.dataTransfer?.items) {
			const items = Array.from(e.dataTransfer.items);
			const hasFiles = items.some((item) => item.kind === 'file');
			const hasImages = items.some((item) => item.type.startsWith('image/'));

			if (hasFiles && !hasImages) {
				dragged = true;
			} else {
				dragged = false;
			}
		} else {
			dragged = false;
		}
	};

	const onDragLeave = () => {
		dragged = false;
	};

	const onDrop = async (e) => {
		e.preventDefault();
		console.log(e);

		if (e.dataTransfer?.files) {
			const inputFiles = Array.from(e.dataTransfer?.files);
			if (inputFiles && inputFiles.length > 0) {
				console.log(inputFiles);
				inputFilesHandler(inputFiles);
			}
		}

		dragged = false;
	};

	const insertHandler = (content) => {
		insertNoteVersion(note);
		inputElement?.insertContent(content);
	};

	const noteEventHandler = async (event) => {
		const { type, data } = event?.data ?? {};
		if (!data) return;
		if (type === 'note:presence') {
			presenceEventHandler(data);
			return;
		}
		if (type !== 'note:updated') return;
		const _note = data;
		if (_note.id !== id || !note) return;
		if (_note.page) {
			const remote = _note.page;
			const local = note.data.pages.find((p) => p.id === remote.id);
			if (!local || remote.revision < local.revision || remote.generation < local.generation)
				return;
			savedCommentHashes[remote.id] = contentHash(noteCommentText(remote.content));
			const result = reconcileRemotePage(local, remote, {
				activePageId,
				editMode,
				writeAccess: !!note.write_access,
				saving: savingPage !== null,
				pageBusy,
				savedSnapshots: savedPageSnapshots
			});
			if (result.preservedLocal) {
				if (result.page !== local) {
					note.data.pages = note.data.pages.map((p) => (p.id === remote.id ? result.page : p));
				}
				if (result.conflict) {
					saveConflict = true;
					conflictMessage = uiCopy(
						'服务器已有更新，你的草稿未被覆盖。',
						'This page changed elsewhere; your draft was not overwritten.'
					);
					if (editMode) saveState = 'conflict';
					snapshotDraftForActivePage();
				}
			} else if (result.acceptedRemote) {
				note.data.pages = note.data.pages.map((p) => (p.id === remote.id ? result.page : p));
				if (remote.id === activePageId) {
					savedPageSnapshots[remote.id] = pageContentSnapshot(remote);
					if (
						!note.write_access ||
						pageContentSnapshot(local) !== pageContentSnapshot(remote)
					) {
						editor?.commands.setContent(
							remote.content.json || remote.content.html || markdownToHtml(remote.content.md)
						);
					}
					clearConfirmedDraftForPage(remote.id, {
						title: canonicalNoteTitle(note.title),
						contentMd: pageContentSnapshot(remote)
					});
				}
			}
			return;
		}
		if (_note.data?.pages) {
			mergePages(_note.data.pages, _note.data.pages_revision);
			if (!note.write_access) savedPageSnapshots = rememberPageSnapshots(note.data.pages);
		}
		if (_note.access_grants) note.access_grants = _note.access_grants;
		if (
			typeof _note.title === 'string' &&
			!titleInputFocused &&
			!debounceTimeout &&
			!savingPage &&
			note.title === savedTitle
		) {
			if (_note.title !== note.title) {
				note.title = _note.title;
				savedTitle = _note.title;
			}
		}

		if (_note.updated_at) note.updated_at = _note.updated_at;
	};

	onMount(async () => {
		showNoteTabs = !$mobile && localStorage.getItem(`note-tabs-open:${$user?.id}`) === 'true';
		noteTabsPreferenceReady = true;
		await tick();

		selectedModelId =
			resolveDefaultModelIds(
				$baseModels,
				$settings?.models,
				$config?.default_models?.split(','),
				$config?.fallback_default_models?.split(',')
			)[0] ?? '';

		const dropzoneElement = document.getElementById('note-editor');

		// dropzoneElement?.addEventListener('dragover', onDragOver);
		// dropzoneElement?.addEventListener('drop', onDrop);
		// dropzoneElement?.addEventListener('dragleave', onDragLeave);
	});

	onDestroy(() => {
		loadGeneration++;
		headingEditor?.off?.('update', handleHeadingEditorUpdate);
		if (noteContent?.isConnected && noteContent.scrollHeight > 0) rememberScrollPosition(true);
		readingKeeper.destroy();
		readingContinuity.dispose();
		if (note?.id) $socket?.emit('note:leave', { note_id: note.id });
		if (debounceTimeout) clearTimeout(debounceTimeout);
		if (notePositionTimer) clearTimeout(notePositionTimer);
		if (noteScrollFrame) cancelAnimationFrame(noteScrollFrame);
		$socket?.off('events', noteEventHandler);
		$socket?.off('disconnect', clearPresence);
		$socket?.off('connect', joinNote);

		const dropzoneElement = document.getElementById('note-editor');

		if (dropzoneElement) {
			// dropzoneElement?.removeEventListener('dragover', onDragOver);
			// dropzoneElement?.removeEventListener('drop', onDrop);
			// dropzoneElement?.removeEventListener('dragleave', onDragLeave);
		}
	});
	import PageTitle from '$lib/components/common/PageTitle.svelte';
</script>

<!-- LICENSE covers this Open WebUI browser-title identifier.
	Do not alter, remove, obscure, or replace it except as LICENSE permits:
	https://docs.openwebui.com/license. -->
<PageTitle
	title={note?.title
		? `${note?.title.length > 30 ? `${note?.title.slice(0, 30)}...` : note?.title} / ${$WEBUI_NAME}`
		: `${$WEBUI_NAME}`}
/>

{#if note && activePage}
	<AccessControlModal
		bind:show={showAccessControlModal}
		bind:accessGrants={note.access_grants}
		accessRoles={['read', 'write']}
		share={$user?.permissions?.sharing?.notes || $user?.role === 'admin'}
		sharePublic={$user?.permissions?.sharing?.public_notes || $user?.role === 'admin'}
		shareUsers={($user?.permissions?.access_grants?.allow_users ?? true) || $user?.role === 'admin'}
		allowGroups={($user?.permissions?.access_grants?.allow_groups ?? true) ||
			$user?.role === 'admin'}
		onChange={async () => {
			if (id) {
				try {
					const saved = await updateNoteAccessGrants(
						localStorage.token,
						id,
						note.access_grants ?? []
					);
					savedAccessGrants = structuredClone(saved.access_grants);
					toast.success($i18n.t('Saved'));
				} catch (error) {
					note.access_grants = structuredClone(savedAccessGrants);
					toast.error(`${error}`);
				}
			}
		}}
	/>
{/if}

<FilesOverlay show={dragged} />

<DeleteConfirmDialog
	bind:show={showDeleteConfirm}
	title={$i18n.t('Delete note?')}
	on:confirm={() => {
		deleteNoteHandler(note.id);
		showDeleteConfirm = false;
	}}
>
	<div class=" text-sm text-base-500">
		{$i18n.t('This will delete')} <span class="  font-normal">{note?.title}</span>.
	</div>
</DeleteConfirmDialog>

<svelte:window
	on:keydown|capture={(e) => {
		if (expandedNote && e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			e.stopImmediatePropagation();
			toggleExpandedNote();
		}
	}}
	on:resize={() => {
		if (titleInputElement) resizeTitleInput();
	}}
	on:beforeunload={(e) => {
		if (editMode && hasUnsavedChanges()) {
			e.preventDefault();
			e.returnValue = '';
		}
	}}
/>
<div
	bind:this={noteRoot}
	data-qy-paper="note"
	use:focusLayer={expandedNote}
	role={expandedNote ? 'dialog' : undefined}
	aria-modal={expandedNote ? true : undefined}
	aria-label={expandedNote ? note?.title : undefined}
	class:note-expanded={expandedNote}
	class="note-root qy-note-editor w-full h-full flex"
	data-reader-active={$pageActive ? 'true' : 'false'}
>
	<ReadingContinuityPrompt
		prompt={continuityPrompt}
		onApply={() => readingContinuity.acceptPrompt()}
		onDismiss={() => readingContinuity.dismissPrompt()}
	/>
	<div class="h-full flex flex-col min-w-0 flex-1 relative">
		{#if note?.meta?.recording_id && note?.user_id === $user?.id}
			<a
				class="mx-auto px-4 py-2 text-xs underline"
				href={`/notes/recordings?id=${note.meta.recording_id}`}
				>{$i18n.t('Recording and transcription details')}</a
			>
		{/if}
		<div class="relative flex-1 w-full h-full flex justify-center" id="note-editor">
			{#if loading}
				<div class=" absolute top-0 bottom-0 left-0 right-0 flex">
					<div class="m-auto">
						<Spinner className="size-5" />
					</div>
				</div>
			{:else if note && activePage}
				<div class=" w-full flex flex-col {loading ? 'opacity-20' : ''}">
					<header
						class="note-header shrink-0 w-full min-w-0 px-1 md:px-2"
						class:note-header--compact={compactReadingHeader}
						class:note-header--edit-compact={compactReadingHeader && editMode}
					>
						<div class="note-header__bar flex min-w-0 items-center gap-1">
							{#if $mobile && !pageTab}
								<Tooltip
									content={$showSidebar ? $i18n.t('Close Sidebar') : $i18n.t('Open Sidebar')}
								>
									<button
										id="sidebar-toggle-button"
										class="flex shrink-0 items-center justify-center rounded-lg p-1.5 transition hover:bg-base-100 dark:hover:bg-base-850"
										aria-label={$showSidebar ? $i18n.t('Close Sidebar') : $i18n.t('Open Sidebar')}
										type="button"
										on:click={() => {
											showSidebar.set(!$showSidebar);
										}}
									>
										<Sidebar className="size-4" />
									</button>
								</Tooltip>
							{/if}

							<Tooltip content={$i18n.t('Back')} className="flex shrink-0">
								<button
									class="flex size-8 items-center justify-center rounded-lg text-base-500 transition-colors hover:bg-base-100 hover:text-base-800 dark:hover:bg-base-850 dark:hover:text-base-100"
									aria-label={$i18n.t('Back')}
									type="button"
									on:click={() => goto('/notes')}
								>
									<ChevronLeft className="size-4" strokeWidth="2" />
								</button>
							</Tooltip>

							<div class="note-header__actions ml-auto flex min-w-0 shrink-0 items-center gap-0.5">
								{#if note?.write_access}
									{#if editMode}
										<button
											type="button"
											class="note-mode-button note-mode-button--active"
											aria-pressed="true"
											on:click={finishEditing}
											>{$i18n.t('Finish editing')}</button
										>
									{:else}
										<button
											type="button"
											class="note-mode-button note-mode-button--primary"
											aria-pressed="false"
											on:click={enterEditing}
											>{$i18n.t('Edit')}</button
										>
									{/if}
								{/if}
								{#if note && !editMode}
									<MaterialReturnLink noteId={note?.id ?? id ?? ''} mobile={$mobile} />
								{/if}
								<NoteOutline {editor} />
								{#if $qyShellState.ready && (expandedNote || !$qyShellState.visible)}
									<span class="qy-reader-appearance">
										<Appearance />
									</span>
								{/if}
								<button
									type="button"
									class="note-header__action note-header__fullscreen shrink-0 rounded-lg border px-2 py-1 text-xs"
									aria-pressed={expandedNote}
									on:click={toggleExpandedNote}
									>{$i18n.t(expandedNote ? 'Exit full screen' : 'Full screen')}</button
								>
								{#if compactReadingHeader && !editMode}
									<Tooltip content={$i18n.t('AI assistant')}>
										<button
											type="button"
											class="note-header__action note-header__assistant-compact shrink-0 rounded-lg border"
											aria-label={$i18n.t('AI assistant: summarise or rewrite this note')}
											bind:this={noteAssistantCompactButtonElement}
											on:click={openNoteChat}
										>
											<Sparkles className="size-4" strokeWidth="1.6" />
										</button>
									</Tooltip>
								{/if}
								{#if compactReadingHeader && editMode}
									<Tooltip content={$i18n.t('Expand')}>
										<button
											type="button"
											class="note-header__action note-header__assistant-compact shrink-0 rounded-lg border"
											aria-label={$i18n.t('Expand')}
											on:click={() => {
												compactReadingHeader = false;
												compactHeaderBusy = false;
											}}
										>
											<ChevronDown className="size-4" strokeWidth="2" />
										</button>
									</Tooltip>
								{/if}

								<NoteMenu
									menuClass="reader-menu"
									bind:autoFormat
									showPageLayout
									showAutoFormat={note?.write_access ?? false}
									onUploadFiles={note?.write_access ? uploadNoteFilesHandler : null}
									folderId={note?.folder_id}
									onMove={note?.user_id === $user?.id ? moveHandler : null}
									onDownload={(type) => {
										downloadHandler(type);
									}}
									onCopyLink={async () => {
										const baseUrl = window.location.origin;
										const res = await copyToClipboard(`${baseUrl}/notes/${note.id}`);

										if (res) {
											toast.success($i18n.t('Copied link to clipboard'));
										} else {
											toast.error($i18n.t('Failed to copy link'));
										}
									}}
									onCopyToClipboard={async () => {
										const res = await copyToClipboard(
											activePage.content.md,
											activePage.content.html,
											true
										).catch((error) => {
											toast.error(`${error}`);
											return null;
										});

										if (res) {
											toast.success($i18n.t('Copied to clipboard'));
										}
									}}
									onDelete={() => {
										showDeleteConfirm = true;
									}}
									isPinned={$pinnedNotes.some((n) => n.id === note.id)}
									onPin={async () => {
										await toggleNotePinnedStatusById(localStorage.token, note.id);
										note.is_pinned = !note.is_pinned;
										pinnedNotes.set(await getPinnedNoteList(localStorage.token).catch(() => []));
									}}
								>
									<button
										type="button"
										class="flex size-8 items-center justify-center rounded-lg text-base-500 transition hover:bg-base-100 hover:text-base-800 dark:hover:bg-base-850 dark:hover:text-base-100"
										aria-label={$i18n.t('Note Menu')}
									>
										<EllipsisHorizontal className="size-5" />
									</button>
								</NoteMenu>
							</div>
						</div>

						<div class="note-title-row flex min-w-0 items-start gap-1 px-0.5">
							<textarea
								class="reading-title note-title-input min-w-0 flex-1 resize-none overflow-hidden bg-transparent px-0 py-1 outline-hidden"
								rows="1"
								spellcheck="false"
								bind:this={titleInputElement}
								bind:value={note.title}
								placeholder={titleGenerating ? $i18n.t('Generating...') : $i18n.t('Title')}
								aria-label={$i18n.t('Title')}
								readOnly={!editMode || !note?.write_access}
								disabled={(note?.user_id !== $user?.id && $user?.role !== 'admin') ||
									titleGenerating}
								required
								on:focus={() => {
									if (!editMode && note?.write_access) {
										void enterEditing();
									} else {
										titleInputFocused = true;
									}
								}}
								on:input={() => {
									resizeTitleInput();
									if (editMode) changeDebounceHandler();
								}}
								on:keydown={(e) => {
									if (e.key === 'Enter' && !e.isComposing) {
										e.preventDefault();
										titleInputElement?.blur();
									}
								}}
								on:blur={(e) => {
									// check if target is generate button
									if (ignoreBlur) {
										ignoreBlur = false;
										return;
									}

									if (
										e.relatedTarget instanceof HTMLElement &&
										e.relatedTarget.id === 'generate-title-button'
									) {
										return;
									}

									titleInputFocused = false;
									if (editMode) changeDebounceHandler();
									void tick().then(resizeTitleInput);
								}}
							></textarea>

							{#if editMode && titleInputFocused && !titleGenerating}
								<div class="flex shrink-0 items-center self-center">
									<Tooltip content={$i18n.t('Generate')}>
										<button
											class="flex size-7 items-center justify-center self-center transition disabled:cursor-not-allowed dark:hover:text-base-0"
											id="generate-title-button"
											aria-label={$i18n.t('Generate')}
											disabled={(note?.user_id !== $user?.id && $user?.role !== 'admin') ||
												titleGenerating}
											on:mouseenter={() => {
												ignoreBlur = true;
											}}
											on:blur={() => {
												titleInputFocused = false;
												changeDebounceHandler();
											}}
											on:click={(e) => {
												e.preventDefault();
												e.stopImmediatePropagation();
												e.stopPropagation();

												generateTitleHandler();
												titleInputFocused = false;
											}}
										>
											<Sparkles strokeWidth="1.5" />
										</button>
									</Tooltip>
								</div>
							{/if}
						</div>

						<div class="note-meta-row flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-0.5 pb-1 text-xs text-base-500 dark:text-base-400">
							<div class="min-w-0 max-w-48">
								<button
									class="flex max-w-full items-center gap-1 bg-transparent text-xs text-base-500 transition hover:text-base-900 dark:hover:text-base-100"
									aria-expanded={showNoteTabs}
									aria-controls="note-tabs-panel"
									aria-label={pageSelectorRepeatsTitle
										? $i18n.t('Pages') || 'Pages'
										: pageSelectorTitle}
									data-page-title-deduped={pageSelectorRepeatsTitle ? 'true' : 'false'}
									bind:this={pagesToggleElement}
									on:click={() => {
										showNoteTabs = !showNoteTabs;
									}}
									><span class="sr-only">{$i18n.t('Toggle pages')}</span>{#if !pageSelectorRepeatsTitle}<span class="truncate"
											>{pageSelectorTitle}</span
										>{/if}<ChevronDown className="size-3 shrink-0" /></button
								>
							</div>

							<span class="shrink-0">
								{#if dayjs(note.created_at / 1000000)
									.locale($i18n.language)
									.isSame(dayjs().locale($i18n.language), 'day')}
									{dayjs(note.created_at / 1000000)
										.locale($i18n.language)
										.format($i18n.t('[Today at] h:mm A'))}
								{:else if dayjs(note.created_at / 1000000)
									.locale($i18n.language)
									.isSame(dayjs().locale($i18n.language).subtract(1, 'day'), 'day')}
									{dayjs(note.created_at / 1000000)
										.locale($i18n.language)
										.format($i18n.t('[Yesterday at] h:mm A'))}
								{:else if dayjs(note.created_at / 1000000)
									.locale($i18n.language)
									.isSame(dayjs().locale($i18n.language).subtract(1, 'week'), 'week')}
									{dayjs(note.created_at / 1000000)
										.locale($i18n.language)
										.format($i18n.t('[Last] dddd [at] h:mm A'))}
								{:else}
									{dayjs(note.created_at / 1000000)
										.locale($i18n.language)
										.format($i18n.t('DD/MM/YYYY'))}
								{/if}
							</span>

							{#if editor}
								<span class="shrink-0">
									{$i18n.t('{{COUNT}} words', { COUNT: wordCount })} ·
									{$i18n.t('{{COUNT}} characters', { COUNT: charCount })}
								</span>
							{/if}

							{#if editMode && note?.write_access}
								{#if editor}
									<div class="flex shrink-0 items-center gap-0.5" dir="ltr">
										<button
											type="button"
											class="flex size-7 items-center justify-center rounded-md transition hover:enabled:bg-base-1000/5 disabled:cursor-not-allowed disabled:text-base-400 dark:hover:enabled:bg-base-0/10 dark:hover:enabled:text-base-0"
											aria-label={$i18n.t('Undo')}
											on:click={() => {
												editor.chain().focus().undo().run();
											}}
											disabled={!editor.can().undo()}
										>
											<ArrowUturnLeft className="size-4" />
										</button>
										<button
											type="button"
											class="flex size-7 items-center justify-center rounded-md transition hover:enabled:bg-base-1000/5 disabled:cursor-not-allowed disabled:text-base-400 dark:hover:enabled:bg-base-0/10 dark:hover:enabled:text-base-0"
											aria-label={$i18n.t('Redo')}
											on:click={() => {
												editor.chain().focus().redo().run();
											}}
											disabled={!editor.can().redo()}
										>
											<ArrowUturnRight className="size-4" />
										</button>
									</div>
								{/if}
								<button
									type="button"
									class="note-save-button shrink-0 rounded-lg border px-2 py-0.5 text-xs transition disabled:opacity-55"
									aria-label={$i18n.t('Save')}
									disabled={saveState === 'saving' || saveState === 'saved'}
									on:click={() => void saveHandler()}
								>
									{$i18n.t(
										saveState === 'saving'
											? 'Saving…'
											: saveState === 'error'
												? 'Save failed'
												: saveState === 'conflict'
													? uiCopy('保存冲突', 'Conflict')
													: saveState === 'dirty'
														? 'Save'
														: 'Saved'
									)}
								</button>
							{/if}

							{#if commentsEnabled}
								<Dropdown
									show={!!currentNoteComments}
									align="end"
									maxHeight="min(36rem, calc(100dvh - 6rem))"
									contentClass="w-[min(24rem,calc(100vw-2rem))] h-[min(36rem,calc(100dvh-6rem))] rounded-3xl border border-base-100/50 dark:border-base-800/50 bg-base-0 dark:bg-base-900 shadow-lg overflow-hidden! z-50"
									onOpenChange={(open) => {
										if (!open) currentNoteComments = null;
										else currentNoteComments ??= { resource_type: 'note', resource_id: note.id };
									}}
								>
									<CommentButton
										className="flex items-center justify-center p-1 bg-transparent hover:bg-base-0/5 transition rounded-lg"
										onComment={(request) =>
											(currentNoteComments = currentNoteComments ? null : request)}
										resource={{ resource_type: 'note', resource_id: note.id }}
									/>
									<div slot="content" class="h-full">
										{#if currentNoteComments}
											{#key `${$user.id}:${note.id}:${currentNoteComments.comment_id ?? ''}`}
												<CommentsPanel
													bind:view={currentNoteComments}
													onClose={() => (currentNoteComments = null)}
												/>
											{/key}
										{/if}
									</div>
								</Dropdown>
							{/if}

							{#if note?.write_access}
								<RecordMenu
									menuClass="reader-menu"
									onRecord={async () => {
										displayMediaRecord = false;
										const issue = microphoneAccessIssue();
										if (issue) {
											toast.error($i18n.t(microphoneErrorKey(issue)));
											return;
										}
										try {
											const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
											if (stream) {
												recording = true;
												stream.getTracks().forEach((track) => track.stop());
											}
										} catch (err) {
											toast.error($i18n.t(microphoneErrorKey(microphoneErrorKind(err))));
										}
									}}
									onCaptureAudio={async () => {
										displayMediaRecord = true;

										recording = true;
									}}
									onUpload={async () => {
										const input = document.createElement('input');
										input.type = 'file';
										input.accept = 'audio/*';
										input.multiple = false;
										input.click();

										input.onchange = async (e: Event) => {
											const files = (e.target as HTMLInputElement | null)?.files;

											if (files && files.length > 0) {
												await inputFileHandler(files[0]);
											}
										};
									}}
								>
									<Tooltip content={$i18n.t('Record')} placement="top">
										<button
											type="button"
											class="flex size-7 items-center justify-center rounded-lg bg-transparent transition hover:bg-white/5"
											aria-label={$i18n.t('Record')}
										>
											<Mic className="size-4" />
										</button>
									</Tooltip>
								</RecordMenu>
							{/if}

							{#if liveParticipants.length > 0}
								<div class="shrink-0">
									<ChatParticipants
										participants={liveParticipants}
										onSelect={goToParticipant}
										mode="presence"
										avatarClass="size-5"
									/>
								</div>
							{/if}

							{#if note?.write_access}
								<button
									type="button"
									class="note-meta-action shrink-0 rounded-lg px-1.5 py-0.5 text-xs transition hover:bg-base-100 dark:hover:bg-base-850"
									on:click={note?.write_access ? openKnowledgeModal : null}
								>
									<span>{$i18n.t('Save to knowledge base')}</span>
								</button>
							{/if}
							<button
								type="button"
								class="note-meta-action shrink-0 rounded-lg px-1.5 py-0.5 text-xs transition hover:bg-base-100 dark:hover:bg-base-850"
								aria-label={$i18n.t('AI assistant: summarise or rewrite this note')}
								title={$i18n.t('Summarise or rewrite this note with AI')}
								bind:this={noteAssistantButtonElement}
								on:click={openNoteChat}
							>
								<span>{$i18n.t('AI assistant')}</span>
							</button>

							{#if note?.write_access}
								{#if $user?.permissions?.sharing?.notes || $user?.role === 'admin'}
									<AccessButton
										on:click={() => {
											savedAccessGrants = structuredClone(note.access_grants ?? []);
											showAccessControlModal = true;
										}}
										disabled={note?.user_id !== $user?.id && $user?.role !== 'admin'}
									/>
								{/if}
							{:else}
								<span class="shrink-0 rounded px-1 py-0.5 text-xs text-base-500">
									{$i18n.t('Read-Only Access')}
								</span>
							{/if}
						</div>
					</header>
				{#if recoverableDraft}
					<div role="status" class="note-save-banner" data-testid="note-draft-recovery">
						<div class="min-w-0 flex-1">
							<div class="font-medium">{uiCopy('发现未保存草稿', 'Unsaved draft found')}</div>
							<div class="break-words opacity-80">
								{uiCopy(
									'本机保存的草稿与服务器内容不同，未自动覆盖。',
									'A draft on this device differs from the server and was not applied automatically.'
								)}
							</div>
						</div>
						<div class="note-save-actions">
							<button
								type="button"
								class="note-save-action note-save-action--primary"
								on:click={restoreRecoverableDraft}
								data-testid="restore-note-draft"
							>
								{uiCopy('恢复草稿', 'Restore draft')}
							</button>
							<button
								type="button"
								class="note-save-action"
								on:click={() => void copyRecoverableDraft()}
								data-testid="copy-note-draft"
							>
								{uiCopy('复制草稿', 'Copy draft')}
							</button>
							<button
								type="button"
								class="note-save-action"
								on:click={discardRecoverableDraft}
								data-testid="discard-note-draft"
							>
								{uiCopy('丢弃', 'Discard')}
							</button>
						</div>
					</div>
				{/if}
				{#if saveConflict}
					<div role="alert" class="note-save-banner note-save-banner--error" data-testid="note-save-conflict">
						<div class="min-w-0 flex-1">
							<div class="font-medium">
								{uiCopy('保存冲突，未自动覆盖服务器内容', 'Save conflict; server content was not overwritten')}
							</div>
							<div class="break-words opacity-80">
								{conflictMessage ||
									uiCopy(
										'服务器已有更新，草稿仍保留在本机。',
										'The server changed; your draft is still kept on this device.'
									)}
							</div>
						</div>
						<div class="note-save-actions">
							<button
								type="button"
								class="note-save-action"
								on:click={() => void copyActiveDraft()}
								data-testid="copy-conflict-draft"
							>
								{uiCopy('复制草稿', 'Copy draft')}
							</button>
							<button
								type="button"
								class="note-save-action"
								on:click={() => void reloadLatestAfterConflict()}
								data-testid="reload-server-note"
							>
								{uiCopy('加载最新', 'Load latest')}
							</button>
							<button
								type="button"
								class="note-save-action note-save-action--primary"
								on:click={() => void overwriteServerWithDraft()}
								data-testid="overwrite-with-draft"
							>
								{uiCopy('用草稿覆盖', 'Use draft')}
							</button>
						</div>
					</div>
				{:else if saveState === 'error' && saveError}
					<div role="alert" class="note-save-banner note-save-banner--error" data-testid="note-save-error">
						<div class="min-w-0 flex-1">
							<div class="font-medium">
								{uiCopy('保存失败，草稿已保护', 'Save failed; draft protected')}
							</div>
							<div class="break-words opacity-80">{saveFailureHint()}</div>
							<div class="break-words opacity-70">{saveError}</div>
						</div>
						<div class="note-save-actions">
							<button
								type="button"
								class="note-save-action note-save-action--primary"
								on:click={() => void saveHandler()}
								data-testid="retry-note-save"
							>
								{$i18n.t('Retry')}
							</button>
							<button
								type="button"
								class="note-save-action"
								on:click={() => void copyActiveDraft()}
								data-testid="copy-save-error-draft"
							>
								{uiCopy('复制草稿', 'Copy draft')}
							</button>
						</div>
					</div>
				{/if}
				{#if previousPage}
						<div
							role="status"
							class="mx-3 mt-2 mb-1 flex items-center gap-3 rounded-xl bg-base-50 px-3 py-1.5 text-xs text-base-600 dark:bg-base-850 dark:text-base-300"
						>
							<span class="min-w-0 flex-1"
								>{$i18n.t(
									'A page changed elsewhere. Your previous text is available to download.'
								)}</span
							>
							<button
								type="button"
								class="shrink-0 text-base-900 transition hover:underline dark:text-base-100"
								on:click={() =>
									saveAs(
										new Blob([previousPage.content.md], { type: 'text/markdown' }),
										`${previousPage.title}.md`
									)}>{$i18n.t('Download')}</button
							>
							<button
								type="button"
								class="shrink-0 text-base-500 transition hover:text-base-900 dark:text-base-400 dark:hover:text-base-100"
								on:click={() => (previousPage = null)}>{$i18n.t('Dismiss')}</button
							>
						</div>
					{/if}
					<div class="relative flex min-h-0 flex-1">
						<NotePanel
							bind:show={showNoteTabs}
							ariaLabel={$i18n.t('Pages')}
							side="left"
							panelWidth={280}
							minWidth={180}
							closeOnDragBelowMinWidth={false}
							resizerId="note-tabs-resizer"
							storageKey={`note-tabs-width:${$user?.id}`}
							floating
						>
							<NoteTabs
								onClose={async () => {
									showNoteTabs = false;
									await tick();
									pagesToggleElement?.focus();
								}}
								pages={note.data.pages.map((page) =>
									page.id === 'main' && page.inherit_note_title !== false
										? { ...page, title: note.title || $i18n.t('Untitled') }
										: page
								)}
								activeId={activePageId}
								editable={note.write_access}
								busy={pageBusy}
								onSelect={async (pageId) => {
									await selectPage(pageId);
									if ($mobile) showNoteTabs = false;
								}}
								onAction={pageAction}
								onCopyLink={async (pageId) => {
									await copyToClipboard(
										`${window.location.origin}/notes/${id}?page=${encodeURIComponent(pageId)}`
									);
									toast.success($i18n.t('Copied link to clipboard'));
								}}
								onDownload={(pageId, format) => downloadHandler(format, pageId)}
							/>
						</NotePanel>
						<aside class="qy-note-outline-rail-host" aria-label={$i18n.t('Contents')}>
							<NoteOutline {editor} rail />
						</aside>
						<div class="relative min-w-0 flex-1 h-full flex flex-col">
							<div
								class="note-reading min-w-0 flex-1 h-full overflow-auto relative flex flex-col"
								class:note-reading--assistant-open={noteChatExpanded}
								data-note-body-title-deduped={visuallyDedupeBodyHeading ? 'true' : 'false'}
								id="note-content-container"
								bind:this={noteContent}
								role="tabpanel"
								aria-label={activePage?.id === 'main' && activePage.inherit_note_title !== false
									? note.title || $i18n.t('Untitled')
									: activePage?.title}
								on:scroll={handleNoteScroll}
							>
								<div
									class="note-reading-column flex min-h-full w-full flex-1 flex-col"
									use:commentSurface={{
										resource_type: 'note',
										resource_id: note.id,
										target_type: 'note_page',
										target_id: activePageId,
										surface_id: activePageId,
										content_hash: note.write_access
											? contentHash(noteCommentText(activePage.content))
											: savedCommentHashes[activePageId],
										enabled: versionIdx === null,
										toolbar_id: selectionCommentsEnabled ? `note-${note.id}-formatting` : undefined,
										prepare: flushActivePage,
										onComment: (target) =>
											(currentNoteComments = {
												resource_type: 'note',
												resource_id: note.id,
												...target
											})
									}}
								>
									{#each [activePage] as renderedPage (`${note.id}:${renderedPage.id}:${renderedPage.generation}:${autoFormat}`)}
										<RichTextInput
											{autoFormat}
											readerSurface={true}
											bind:this={inputElement}
											on:editor={(event) => {
												editor = event.detail;
												focusOpenedNote(event.detail);
												requestAnimationFrame(() => {
													readingKeeper.connect();
													readingKeeper.refresh();
												});
											}}
											id={`note-${note.id}-${renderedPage.id}`}
											className="reading-prose input-prose-sm flex-1 min-h-[12rem] py-2"
											json={true}
											bind:value={renderedPage.content.json}
											html={editorHtml}
											documentId={activeDocumentId}
											bind:cursorTarget
											/* The 0.13.5 Yjs provider does not seed a fresh document
							from the stored note, so with collaboration on (and no Redis
							document backing) the editor opened empty. Keep the fork's
							local editing path until collaboration has a seeded store. */
							collaboration={false}
											socket={$socket}
											user={$user}
											dragHandle={true}
											link={true}
											image={true}
											attachments={true}
											placeholder={$i18n.t('Write something...')}
											editable={versionIdx === null && note?.write_access && editMode}
											onComment={selectionCommentsEnabled ? commentOnSelection : null}
											onSelectionUpdate={({ editor }) => {
												const { from, to } = editor.state.selection;
												const selectedText = editor.state.doc.textBetween(from, to, ' ');

												if (selectedText.length === 0) {
													selectedContent = null;
												} else {
													selectedContent = {
														text: selectedText,
														from: from,
														to: to
													};
												}
											}}
											onChange={(content) => {
												renderedPage.content.json = content.json;
												renderedPage.content.html = content.html;
												renderedPage.content.md = content.md;
												if (!editMode || !note?.write_access) {
													// Read-only mounts may normalize Markdown; that is not a user edit.
													if (note?.write_access && renderedPage.id in savedPageSnapshots) {
														savedPageSnapshots[renderedPage.id] =
															pageContentSnapshot(renderedPage);
													}
													saveState = 'saved';
													return;
												}
												if (
													savedPageSnapshots[renderedPage.id] !==
													pageContentSnapshot(renderedPage)
												) {
													changeDebounceHandler();
												} else {
													saveState = hasUnsavedContent() ? 'dirty' : 'saved';
												}
											}}
											fileHandler={true}
											onFileDrop={(currentEditor, files, pos) =>
												inputFilesHandler(files, currentEditor, pos)}
											onFilePaste={() => {}}
											on:paste={(event) => {
												const e = event.detail.event || event;
												const pasted = Array.from(e.clipboardData?.files ?? []);
												if (pasted.length) {
													e.preventDefault();
													inputFilesHandler(pasted);
												}
											}}
										/>
									{/each}
								</div>
							</div>
						</div>
						{#if note}
							{#if recording}
								<div class="pointer-events-auto absolute bottom-14 right-2 z-40 flex w-[min(24rem,calc(100%-1rem))] select-none">
									<div class="flex-1 w-full">
										<VoiceRecording
											bind:recording
											className="p-1 w-full max-w-full"
											transcribe={false}
											displayMedia={displayMediaRecord}
											echoCancellation={false}
											noiseSuppression={false}
											onCancel={() => {
												recording = false;
												displayMediaRecord = false;
											}}
											onConfirm={(data) => {
												if (data?.file) {
													inputFileHandler(data?.file);
												}

												recording = false;
												displayMediaRecord = false;
											}}
										/>
									</div>
								</div>
							{/if}
							<!-- The note assistant stays mounted but hidden until explicitly opened. -->
							<div
								class="note-assistant-dock pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col"
								class:note-assistant-hidden={!noteChatExpanded}
								aria-hidden={!noteChatExpanded}
							>
								{#if noteChatExpanded}
									<!-- The fade stays at the composer's height, so text beside the open chat stays readable. -->
									<div
										class="absolute inset-x-0 bottom-0 h-36 bg-linear-to-t from-base-0 from-40% to-transparent dark:from-base-900"
									></div>
								{/if}
								<div class="relative flex justify-center">
									<!-- Side padding lives on the column so the composer keeps its box in both states. -->
									<div
										class="pointer-events-auto flex h-[min(60dvh,36rem)] w-full max-w-3xl flex-col rounded-t-3xl border border-b-0 border-base-100/40 bg-base-0 pt-1.5 dark:border-base-800/25 dark:bg-base-900"
									>
										<div class="flex min-h-0 flex-1 flex-col">
											{#if !noteChatLoading && (noteChatId || noteChatDraftKey)}
												{#key note.id}
													<Chat
														embedded={true}
														chatIdProp={noteChatId ?? ''}
														embeddedChats={noteChats}
														embeddedDraftKey={noteChatDraftKey}
														suggestedPrompts={noteChatSuggestedPrompts}
														selectedText={selectedContent?.text ?? ''}
														notePageId={activePageId}
														noteFiles={noteAttachmentFiles}
														embeddedCollapsed={!noteChatExpanded}
														embeddedInset
														onRecordedAudio={noteAudioHandler}
														bind:messageInput={noteChatMessageInput}
														onCollapseEmbedded={async () => {
															const anchor = readingKeeper.capture();
															noteChatExpanded = false;
															await tick();
															readingKeeper.restore(anchor);
															if (document.activeElement === document.body)
																focusNoteAssistantButton();
														}}
														onBeforeNoteSubmit={async () => {
															noteChatExpanded = true;
															await flushActivePage();
														}}
														onInsertToNote={note?.write_access ? insertHandler : null}
														onNewEmbeddedChat={createNoteChat}
														onCreateEmbeddedChat={createNoteChatOnFirstMessage}
														onSelectEmbeddedChat={(chatId) => {
															if (!chatId || chatId === noteChatId) return;
															noteChatId = chatId;
															noteChatDraftKey = '';
														}}
														onDeleteEmbeddedChat={deleteNoteChat}
														onEmbeddedChatTitle={(chatId, title) => {
															noteChats = noteChats.map((chat) =>
																chat.id === chatId
																	? {
																			...chat,
																			title,
																			chat: {
																				...(chat.chat ?? {}),
																				title
																			}
																		}
																	: chat
															);
														}}
													/>
												{/key}
											{/if}
										</div>
									</div>
								</div>
							</div>
						{/if}
					</div>
				</div>
			{/if}
		</div>
	</div>
</div>{#if note}
	<NoteKnowledgeModal
		bind:show={showKnowledgeModal}
		{note}
		onSaved={(updated) => {
			if (updated?.meta) note.meta = updated.meta;
			knowledgeNamesLoaded = false;
		}}
	/>
{/if}

<style>
	.note-header {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		padding-top: 0.2rem;
		color: var(--owui-paper-ink, #0b1118);
	}
	.note-header__bar :global(button.text-base-500),
	.note-meta-row :global(.text-base-500),
	.note-meta-row :global(.text-base-400) {
		color: var(--owui-paper-muted, #4d5d6e);
	}
	.note-header__bar :global(button.text-base-500:hover),
	.note-meta-row :global(button.text-base-500:hover) {
		color: var(--owui-paper-ink, #0b1118);
	}
	.note-header--compact {
		gap: 0;
		padding-top: 0.2rem;
		padding-bottom: 0.1rem;
	}
	.note-header--compact .note-title-row,
	.note-header--compact .note-meta-row {
		display: none;
	}
	.note-header__assistant-compact {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2rem;
		min-width: 2rem;
		padding: 0;
	}
	.note-header--edit-compact :global(.outline-control),
	.note-header--edit-compact .note-header__fullscreen {
		display: none;
	}
	.note-title-row {
		padding-top: 0.15rem;
	}
	.note-title-input {
		display: block;
		width: 100%;
		min-height: 2.75rem;
		font-family: var(
			--owui-reading-font-family,
			ui-sans-serif
		), system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
		font-size: clamp(1.45rem, 4.6vw, 2rem);
		font-weight: 650;
		line-height: 1.32;
		letter-spacing: 0.01em;
		color: var(--owui-paper-ink, #0b1118) !important;
		background-color: transparent !important;
		border: 0 !important;
		box-shadow: none !important;
		border-radius: 0.35rem;
		caret-color: var(--owui-paper-link, #2563eb);
	}
	.note-title-input:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--owui-paper-link, #2563eb) 45%, transparent);
		outline-offset: 2px;
	}
	.note-title-input[readonly] {
		cursor: text;
	}
	.note-title-input::placeholder {
		color: var(--owui-paper-muted, #4d5d6e);
		font-weight: 500;
	}
	.note-mode-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 2rem;
		padding: 0 0.65rem;
		border: 1px solid var(--owui-paper-border, rgb(85 65 40 / 0.16));
		border-radius: 0.6rem;
		font-size: 0.78rem;
		font-weight: 550;
		color: var(--owui-paper-ink, #0b1118);
		background: transparent;
		white-space: nowrap;
		transition:
			background-color 120ms ease,
			border-color 120ms ease,
			color 120ms ease;
	}
	.note-mode-button:hover {
		background: color-mix(in srgb, var(--owui-paper-link, #2563eb) 9%, transparent);
		border-color: color-mix(in srgb, var(--owui-paper-link, #2563eb) 35%, var(--owui-paper-border, rgb(85 65 40 / 0.16)));
	}
	.note-mode-button:focus-visible,
	.note-header__action:focus-visible,
	.note-meta-row button:focus-visible {
		outline: 2px solid var(--owui-paper-link, #2563eb);
		outline-offset: 2px;
	}
	.note-mode-button--primary {
		border-color: color-mix(in srgb, var(--owui-paper-link, #2563eb) 55%, var(--owui-paper-border, rgb(85 65 40 / 0.16)));
		background: color-mix(in srgb, var(--owui-paper-link, #2563eb) 12%, transparent);
	}
	.note-mode-button--active {
		border-color: color-mix(in srgb, var(--owui-paper-link, #2563eb) 45%, var(--owui-paper-border, rgb(85 65 40 / 0.16)));
	}
	.note-header__action {
		min-height: 2rem;
		border-color: var(--owui-paper-border, rgb(85 65 40 / 0.16));
		color: var(--owui-paper-ink, #0b1118);
		white-space: nowrap;
		transition:
			background-color 120ms ease,
			border-color 120ms ease;
	}
	.note-header__action:hover {
		background: color-mix(in srgb, var(--owui-paper-link, #2563eb) 9%, transparent);
		border-color: color-mix(in srgb, var(--owui-paper-link, #2563eb) 35%, var(--owui-paper-border, rgb(85 65 40 / 0.16)));
	}
	.note-header__action[aria-pressed='true'] {
		border-color: color-mix(in srgb, var(--owui-paper-link, #2563eb) 45%, var(--owui-paper-border, rgb(85 65 40 / 0.16)));
		background: color-mix(in srgb, var(--owui-paper-link, #2563eb) 11%, transparent);
	}
	.note-meta-row {
		line-height: 1.6;
		color: var(--owui-paper-muted, #4d5d6e);
	}
	.note-meta-row button {
		border-radius: 0.5rem;
		transition:
			background-color 120ms ease,
			color 120ms ease;
	}
	.note-meta-action {
		color: var(--owui-paper-muted, #4d5d6e);
		white-space: nowrap;
	}
	.note-meta-action:hover {
		color: var(--owui-paper-ink, #0b1118);
		background: color-mix(in srgb, var(--owui-paper-link, #2563eb) 7%, transparent);
	}
	.note-save-button {
		border-color: var(--owui-paper-border, rgb(85 65 40 / 0.16));
		color: var(--owui-paper-ink, #0b1118);
	}
	.note-save-banner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		margin: 0.5rem 0.75rem 0.25rem;
		padding: 0.625rem 0.75rem;
		border-radius: 0.75rem;
		background: color-mix(in srgb, var(--owui-paper-link, #2563eb) 7%, transparent);
		color: var(--owui-paper-ink, #0b1118);
		font-size: 0.75rem;
		line-height: 1.45;
	}
	.note-save-banner--error {
		background: color-mix(in srgb, #ef4444 10%, transparent);
	}
	.note-save-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.note-save-action {
		min-height: 2.25rem;
		padding: 0 0.7rem;
		border: 1px solid var(--owui-paper-border, rgb(85 65 40 / 0.16));
		border-radius: 0.6rem;
		font-size: 0.75rem;
		font-weight: 550;
		white-space: nowrap;
		color: var(--owui-paper-ink, #0b1118);
		background: transparent;
		transition:
			background-color 120ms ease,
			border-color 120ms ease;
	}
	.note-save-action:hover {
		background: color-mix(in srgb, var(--owui-paper-link, #2563eb) 9%, transparent);
	}
	.note-save-action--primary {
		border-color: color-mix(in srgb, var(--owui-paper-link, #2563eb) 55%, var(--owui-paper-border, rgb(85 65 40 / 0.16)));
		background: color-mix(in srgb, var(--owui-paper-link, #2563eb) 12%, transparent);
	}
	@media (max-width: 640px) {
		.note-save-banner {
			margin-inline: 0.5rem;
			padding: 0.75rem;
		}
		.note-save-actions {
			width: 100%;
		}
		.note-save-action {
			flex: 1 1 auto;
			min-height: 2.75rem;
			padding-inline: 0.9rem;
		}
	}
	@media (max-width: 640px) {
		.note-mode-button,
		.note-header__action,
		.note-header__bar :global(button[aria-label]),
		.note-meta-row button {
			min-height: 2.5rem;
		}
		.note-header__bar :global(button[aria-label]) {
			min-width: 2.5rem;
		}
		.note-title-input {
			font-size: clamp(1.15rem, 5.2vw, 1.4rem);
			padding-block: 0.25rem;
		}
		.note-header {
			gap: 0.2rem;
		}
		.note-meta-row {
			padding-bottom: 0.25rem;
			gap: 0.3rem 0.5rem;
		}
		:global(.note-meta-row button) {
			min-height: 2.5rem;
		}
		:global(.note-assistant-dock button[aria-label]) {
			min-height: 36px !important;
			min-width: 36px !important;
		}
	}
	/* ProseMirror is rendered by RichTextInput, so target it through :global. */
	:global(.note-reading .ProseMirror) {
		padding-bottom: calc(7rem + env(safe-area-inset-bottom)) !important;
	}
	:global(.note-reading--assistant-open .ProseMirror) {
		padding-bottom: calc(9rem + env(safe-area-inset-bottom)) !important;
	}
	.note-assistant-hidden {
		display: none !important;
	}
	.note-expanded {
		position: fixed;
		inset: 0;
		z-index: 999;
		box-sizing: border-box;
		height: 100dvh !important;
		padding-top: env(safe-area-inset-top);
		padding-bottom: env(safe-area-inset-bottom);
		background-color: var(--owui-paper-bg, #f8f1e6) !important;
		color: var(--owui-paper-ink, #0b1118) !important;
	}
</style>
