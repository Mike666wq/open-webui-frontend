<script lang="ts">
	import { v4 as uuidv4 } from 'uuid';
	import { config, settings, user as _user, mobile, temporaryChatEnabled } from '$lib/stores';
	import { refreshChatList } from '$lib/stores/chatList';
	import { tick, getContext, onMount, onDestroy, createEventDispatcher } from 'svelte';
	import { type Writable } from 'svelte/store';
	import type { i18n as i18nType } from 'i18next';
	const dispatch = createEventDispatcher();

	import { toast } from 'svelte-sonner';
	import {
		deleteChatMessageById,
		getChatById,
		updateChatById,
		updateChatByIdDetailed,
		updateChatMessageDelta
	} from '$lib/apis/chats';
	import {
		buildDelta,
		deltaForUpdatedMessage,
		explicitMessagePatch,
		insertMessagePayload,
		planHistoryWrite,
		supportsChatMessageDelta,
		type MessageDeltaBody
	} from '$lib/utils/chat-message-delta';
	import { applyDeltaResponse, normalizeServerMessages } from '$lib/utils/chat-delta-apply';
	import { runChatWrite } from '$lib/utils/chat-write-queue';
	import { sameSaveScope, type SaveScope } from '$lib/utils/save-scope';
	import {
		decideLegacySave,
		isMarkedChatConflict,
		readChatNormalized
	} from '$lib/utils/chat-save-policy';
	import { copyToClipboard, extractCurlyBraceWords, getDeepestChildId } from '$lib/utils';
	import { getOutputText } from './Messages/structuredOutput';

	import Message from './Messages/Message.svelte';
	import Loader from '../common/Loader.svelte';
	import Spinner from '../common/Spinner.svelte';

	import ChatPlaceholder from './ChatPlaceholder.svelte';
	import { branchFingerprint, buildNavigatorEntries } from '$lib/appearance/navigator';
	import { clearNavigator, publishNavigatorEntries } from '$lib/stores/navigator';

	const i18n: Writable<i18nType> = getContext('i18n');

	export let className = 'h-full flex pt-18';

	export let chatId = '';
	export let user = $_user;

	export let prompt;
	export let history = {};
	export let selectedModels;
	export let atSelectedModel;

	let messages: any[] = [];

	export let setInputText: Function = () => {};

	export let sendMessage: Function;
	export let continueResponse: Function;
	export let regenerateResponse: Function;
	export let mergeResponses: Function;

	export let chatActionHandler: Function;
	export let showMessage: Function = () => {};
	export let submitMessage: Function = () => {};
	export let addMessages: Function = () => {};
	export let onToolCallResolved: Function = () => {};
	export let forkHandler: Function | null = null;

	export let readOnly = false;
	export let shareMode: 'continue' | null = null;
	export let allowDelete = true;
	export let compactPreview = false;
	export let editCodeBlock = true;

	export let topPadding = false;
	export let bottomPadding = false;
	export let autoScroll;
	export let messagesContainerId = 'messages-container';

	export let onSelect = (e) => {};
	export let onInsertToNote: ((content: string) => void) | null = null;

	/**
	 * Shared record of what the server holds, owned by <Chat> so both views
	 * diff against the same state. `null` until <Chat> has loaded a chat.
	 * Passed by context so this component's public props stay unchanged.
	 */
	type PersistedChat = {
		messages: Record<string, any> | null;
		currentId: string | null;
		epoch: number;
	};
	const persistedChat: PersistedChat = getContext('persistedChat') ?? {
		messages: null,
		currentId: null,
		epoch: 0
	};

	/** Typed view of the untyped `history` prop, kept local to this component. */
	type ChatHistory = { messages: Record<string, any>; currentId: string | null };
	const h = () => history as ChatHistory;

	export let messagesCount: number | null = 8;
	let messagesLoading = false;

	const getMessagesContainer = () => document.getElementById(messagesContainerId);

	onDestroy(() => {
		cancelAnimationFrame(pendingRebuild);
		clearNavigator();
	});

	const loadMoreMessages = async () => {
		const element = getMessagesContainer();
		const previousScrollHeight = element?.scrollHeight ?? 0;

		messagesLoading = true;
		messagesCount += 8;

		buildMessages();

		await tick();

		if (element) {
			element.scrollTop += element.scrollHeight - previousScrollHeight;
		}

		messagesLoading = false;
	};

	let pendingRebuild = null;
	let lastCurrentId = null;
	let lastNavigatorSignature = '';

	const publishNavigator = () => {
		if (typeof window === 'undefined') return;
		const userMessages = messages.filter((message) => message?.role === 'user');
		if (!messages.length) {
			lastNavigatorSignature = '';
			clearNavigator();
			return;
		}
		const branchId = branchFingerprint(messages);
		const entries = buildNavigatorEntries(userMessages);
		const signature = JSON.stringify({
			chatId,
			branchId,
			entries: entries.map(({ id, ordinal, preview }) => ({ id, ordinal, preview }))
		});
		if (signature === lastNavigatorSignature) return;
		lastNavigatorSignature = signature;
		publishNavigatorEntries({
			origin: window.location.origin,
			chatId: chatId || 'local',
			branchId,
			messages: userMessages,
			currentMessageId: entries.at(-1)?.id ?? null
		});
	};

	const buildMessages = () => {
		let _messages = [];

		let message = h().currentId ? h().messages[h().currentId!] : null;
		const visitedMessageIds = new Set();

		while (message && (messagesCount !== null ? _messages.length < messagesCount : true)) {
			if (visitedMessageIds.has(message.id)) {
				console.warn('Circular dependency detected in message history', message.id);
				break;
			}
			visitedMessageIds.add(message.id);

			_messages.push(message);
			message = message.parentId !== null ? h().messages[message.parentId] : null;
		}

		messages = _messages.reverse();
		publishNavigator();
	};

	// Throttle message list rebuilds to once per animation frame during streaming.
	// Structural changes (currentId change) always rebuild immediately.
	const handleHistoryChange = (currentId, _messages) => {
		if (!currentId) {
			messages = [];
			publishNavigator();
			return;
		}

		const currentIdChanged = currentId !== lastCurrentId;
		lastCurrentId = currentId;

		if (currentIdChanged) {
			// Structural change: new chat, navigation, new message — rebuild immediately
			cancelAnimationFrame(pendingRebuild);
			pendingRebuild = null;
			buildMessages();
		} else if (_messages) {
			// Content update (streaming) — throttle to once per frame
			if (!pendingRebuild) {
				pendingRebuild = requestAnimationFrame(() => {
					pendingRebuild = null;
					buildMessages();
				});
			}
		}
	};

	$: {
		// `void history` is the dependency: `h()` is an opaque call, so without
		// naming `history` here Svelte compiles this effect with no dependencies
		// and the DOM would never update on incoming messages.
		void history;
		handleHistoryChange(h().currentId, h().messages);
	}

	$: if (autoScroll && bottomPadding) {
		(async () => {
			await tick();
			scrollToBottom();
		})();
	}

	export const scrollToBottom = () => {
		const element = getMessagesContainer();
		if (element) {
			element.scrollTop = element.scrollHeight;

			// Re-scroll across two frames as content-visibility resolves message heights.
			requestAnimationFrame(() => {
				if (element) {
					element.scrollTop = element.scrollHeight;
					requestAnimationFrame(() => {
						element.scrollTop = element.scrollHeight;
					});
				}
			});
		}
	};

	export const scrollToTop = async () => {
		messagesCount = null;
		buildMessages();
		await tick();

		const element = getMessagesContainer();
		if (!element) return;

		element.scrollTo({ top: 0, behavior: 'smooth' });
		requestAnimationFrame(() => {
			element.scrollTo({ top: 0, behavior: 'smooth' });
			requestAnimationFrame(() => {
				element.scrollTo({ top: 0, behavior: 'smooth' });
			});
		});
	};

	// Every save is diffed against the shared record of what the server holds
	// (owned by <Chat>), so the request carries only the messages that actually
	// changed — the write a row-authoritative (marked) chat accepts.

	// Removals are persisted by their own DELETE, so the next save must not
	// treat them as a snapshot-only removal.
	let externalRemovals: string[] = [];

	/** Which chat + baseline generation async work belongs to right now. */
	const saveScope = (): SaveScope => ({ chatId, epoch: persistedChat.epoch });

	const setPersistedBaseline = (serverMessages: Record<string, any>, currentId?: string | null) => {
		persistedChat.messages = structuredClone(normalizeServerMessages(serverMessages));
		// undefined = server did not report a pointer; keep the known one.
		if (currentId !== undefined) persistedChat.currentId = currentId;
		// A new generation: any response still in flight belongs to the old one.
		persistedChat.epoch += 1;
	};

	/**
	 * Re-read this chat and make the server copy the baseline — only while the
	 * save still belongs to the chat and generation it started on.
	 */
	const refreshBaseline = async (scope: SaveScope) => {
		if (!sameSaveScope(scope, saveScope())) return null;
		try {
			const fresh = await getChatById(localStorage.token, chatId);
			if (!sameSaveScope(scope, saveScope())) return null;
			const serverMessages = fresh?.chat?.history?.messages;
			if (!serverMessages) return null;
			setPersistedBaseline(serverMessages, fresh.chat?.history?.currentId ?? fresh.chat?.currentId);
			return { fresh, scope: saveScope() };
		} catch (error) {
			console.warn('[chat] could not refresh the saved baseline', error);
			return null;
		}
	};

	/**
	 * Adopt a delta response: only the messages the request wrote, only while
	 * the chat and baseline generation are still the ones it was sent against.
	 */
	const applyPersistedResponse = (res: any, delta: MessageDeltaBody, scope: SaveScope) => {
		const applied = applyDeltaResponse({
			baseline: persistedChat,
			localMessages: h().messages ?? {},
			delta,
			serverMessages: res?.chat?.history?.messages,
			// keep "omitted" distinct from an explicit null clear
			serverCurrentId: res?.chat?.history?.currentId,
			epochAtSend: scope.epoch,
			chatIdAtSend: scope.chatId,
			currentChatId: chatId
		});
		if (applied) history = history;
		return applied;
	};

	/**
	 * Pre-delta save path: whole/sparse history write, used whenever the backend
	 * does not advertise `chat_message_delta`. Direct callers (edit, rating,
	 * copy, voice) reach persistDelta without passing through updateChat, so the
	 * capability check has to live here as well.
	 *
	 * The response may only refresh the baseline and normalize the content we
	 * actually sent; a local edit made while the request was in flight is left
	 * alone.
	 */
	const persistLegacySnapshotDirect = async (scope: SaveScope): Promise<boolean> => {
		if (!sameSaveScope(scope, saveScope())) return false;
		const sentContent = new Map(
			Object.entries(h().messages ?? {}).map(([id, message]) => [id, (message as any)?.content])
		);

		const res = await updateChatById(localStorage.token, chatId, {
			history: history,
			messages: messages
		}).catch((error) => {
			if (sameSaveScope(scope, saveScope())) {
				console.error('[chat] failed to save conversation', error);
				toast.error($i18n.t('Failed to save conversation'));
			}
			return null;
		});
		if (!res || !sameSaveScope(scope, saveScope())) return Boolean(res);

		const serverMessages = res?.chat?.history?.messages;
		if (serverMessages) {
			for (const [id, msg] of Object.entries(serverMessages)) {
				const local = h().messages?.[id];
				if (!local) continue;
				// Only adopt the server's normalized text when the user has not
				// edited this message since the request was sent.
				if ('content' in (msg as any) && local.content === sentContent.get(id)) {
					local.content = (msg as any).content;
				}
			}
			history = history;
			setPersistedBaseline(serverMessages, res.chat.history.currentId);
		}
		await refreshChatList(localStorage.token);
		return true;
	};

	/** Send one explicit change set, already inside the chat's write queue. */
	const persistDeltaDirect = async (delta: MessageDeltaBody | null): Promise<boolean> => {
		if ($temporaryChatEnabled || !delta) return false;
		const scope = saveScope();
		const res = await updateChatMessageDelta(localStorage.token, chatId, delta).catch((error) => {
			if (sameSaveScope(scope, saveScope())) {
				console.error('[chat] failed to persist message delta', error);
				toast.error($i18n.t('Failed to save conversation'));
			}
			return null;
		});
		if (!res || !sameSaveScope(scope, saveScope())) return Boolean(res);
		applyPersistedResponse(res, delta, scope);
		await refreshChatList(localStorage.token);
		return true;
	};

	/**
	 * Queue one write for this chat. The delta is built *inside* the queue, so it
	 * sees the baseline the previous write just updated — two edits to the same
	 * message can no longer be planned from a stale baseline.
	 */
	const persistDelta = (
		build: MessageDeltaBody | null | (() => MessageDeltaBody | null)
	): Promise<boolean> =>
		runChatWrite(chatId, async () => {
			if ($temporaryChatEnabled) return false;
			if (!supportsChatMessageDelta($config)) {
				// Mixed-version: never send `message_delta` to a backend that did not
				// advertise it; keep the original snapshot write.
				return persistLegacySnapshotDirect(saveScope());
			}
			const delta = typeof build === 'function' ? build() : build;
			if (!delta) return false;
			return persistDeltaDirect(delta);
		});

	const warnNotSaved = () =>
		toast.warning(
			$i18n.t('This change was not saved: it cannot be sent as an explicit message update.')
		);

	/**
	 * Save whatever changed since the last known server state.
	 *
	 * Used by the callers that mutate the history in place without naming the
	 * message (rating, `updateChat` from a child, save-as-copy). The diff is
	 * still explicit: only changed fields and genuinely new messages are sent.
	 */
	const updateChatNow = async () => {
		if ($temporaryChatEnabled) return;
		history = history;
		await tick();

		let scope = saveScope();

		if (!supportsChatMessageDelta($config)) {
			// Older backends have no advertised delta semantics; preserve the
			// original whole/sparse snapshot write exactly for mixed-version use.
			await persistLegacySnapshotDirect(scope);
			return;
		}

		if (persistedChat.messages === null) {
			const refreshed = await refreshBaseline(scope);
			if (!refreshed) {
				// Still no usable baseline for this chat: say so instead of sending
				// something that cannot be diffed.
				if (sameSaveScope(scope, saveScope())) {
					console.warn('[chat] skipped message save: persisted history baseline is not loaded');
					toast.warning(
						$i18n.t('This change was not saved: the saved conversation state is not loaded yet.')
					);
				}
				return;
			}
			scope = refreshed.scope;
		}

		let plan = planHistoryWrite(persistedChat.messages, history, {
			persistedCurrentId: persistedChat.currentId,
			removalsAppliedExternally: externalRemovals.length > 0
		});
		externalRemovals = [];
		if (plan.mode === 'skip') return;
		if (plan.mode === 'delta') {
			await persistDeltaDirect(plan.delta);
			return;
		}

		// The plan cannot be a delta (a removal, or a baseline that disagrees).
		// Re-read the same chat and recompute before deciding anything.
		const refreshed = await refreshBaseline(scope);
		if (!refreshed) return;
		scope = refreshed.scope;

		plan = planHistoryWrite(persistedChat.messages, history, {
			persistedCurrentId: persistedChat.currentId
		});
		if (plan.mode === 'skip') return;
		if (plan.mode === 'delta') {
			await persistDeltaDirect(plan.delta);
			return;
		}

		// Row authority is per chat, not per server: only a marked chat refuses
		// the snapshot. Ordinary chats keep the previous safe whole-history write.
		if (decideLegacySave(readChatNormalized(refreshed.fresh?.chat ?? refreshed.fresh)) === 'skip') {
			if (!sameSaveScope(scope, saveScope())) return;
			console.warn(`[chat] marked chat cannot take a whole-history write (${plan.reason})`);
			warnNotSaved();
			return;
		}

		const sentContent = new Map(
			Object.entries(h().messages ?? {}).map(([id, message]) => [id, (message as any)?.content])
		);
		const result = await updateChatByIdDetailed(localStorage.token, chatId, {
			history: history,
			messages: messages
		});
		// The response describes the conversation as it was when the save began.
		if (!sameSaveScope(scope, saveScope())) return;

		if (!result.ok) {
			if (isMarkedChatConflict(result)) {
				console.warn('[chat] server refused a snapshot for a marked chat');
				warnNotSaved();
				await refreshBaseline(scope);
				return;
			}
			console.error('[chat] failed to save conversation', result);
			toast.error($i18n.t('Failed to save conversation'));
			return;
		}

		const savedMessages = result.body?.chat?.history?.messages;
		if (savedMessages) {
			for (const [id, msg] of Object.entries(savedMessages)) {
				const local = h().messages?.[id];
				if (!local) continue;
				if ('content' in (msg as any) && local.content === sentContent.get(id)) {
					local.content = (msg as any).content;
				}
			}
			history = history;
			setPersistedBaseline(savedMessages, result.body.chat.history.currentId);
		}
		await refreshChatList(localStorage.token);
	};

	/** Every save for this chat goes through the same ordered queue. */
	const updateChat = () => runChatWrite(chatId, updateChatNow);

	const gotoMessage = async (message, idx) => {
		// Determine the correct sibling list (either parent's children or root messages)
		let siblings;
		if (message.parentId !== null) {
			siblings = h().messages[message.parentId].childrenIds;
		} else {
			siblings = Object.values(h().messages)
				.filter((msg) => msg.parentId === null)
				.map((msg) => msg.id);
		}

		// Clamp index to a valid range
		idx = Math.max(0, Math.min(idx, siblings.length - 1));

		let messageId = siblings[idx];

		// If we're navigating to a different message
		if (message.id !== messageId) {
			h().currentId = getDeepestChildId(history, messageId);
		}

		// Mutating through h() bypasses the compiler; mark the store dirty.
		history = history;

		await tick();

		// Optional auto-scroll
		if ($settings?.scrollOnBranchChange ?? true) {
			const element = getMessagesContainer();
			autoScroll = element
				? element.scrollHeight - element.scrollTop <= element.clientHeight + 50
				: false;

			setTimeout(() => {
				scrollToBottom();
			}, 100);
		}
	};

	const showPreviousMessage = async (message) => {
		if (message.parentId !== null) {
			let messageId =
				h().messages[message.parentId].childrenIds[
					Math.max(h().messages[message.parentId].childrenIds.indexOf(message.id) - 1, 0)
				];

			if (message.id !== messageId) {
				h().currentId = getDeepestChildId(history, messageId);
			}
		} else {
			let childrenIds = Object.values(h().messages)
				.filter((message) => message.parentId === null)
				.map((message) => message.id);
			let messageId = childrenIds[Math.max(childrenIds.indexOf(message.id) - 1, 0)];

			if (message.id !== messageId) {
				h().currentId = getDeepestChildId(history, messageId);
			}
		}

		// Mutating through h() bypasses the compiler; mark the store dirty.
		history = history;

		await tick();

		if ($settings?.scrollOnBranchChange ?? true) {
			const element = getMessagesContainer();
			autoScroll = element
				? element.scrollHeight - element.scrollTop <= element.clientHeight + 50
				: false;

			setTimeout(() => {
				scrollToBottom();
			}, 100);
		}
	};

	const showNextMessage = async (message) => {
		if (message.parentId !== null) {
			let messageId =
				h().messages[message.parentId].childrenIds[
					Math.min(
						h().messages[message.parentId].childrenIds.indexOf(message.id) + 1,
						h().messages[message.parentId].childrenIds.length - 1
					)
				];

			if (message.id !== messageId) {
				h().currentId = getDeepestChildId(history, messageId);
			}
		} else {
			let childrenIds = Object.values(h().messages)
				.filter((message) => message.parentId === null)
				.map((message) => message.id);
			let messageId =
				childrenIds[Math.min(childrenIds.indexOf(message.id) + 1, childrenIds.length - 1)];

			if (message.id !== messageId) {
				h().currentId = getDeepestChildId(history, messageId);
			}
		}

		// Mutating through h() bypasses the compiler; mark the store dirty.
		history = history;

		await tick();

		if ($settings?.scrollOnBranchChange ?? true) {
			const element = getMessagesContainer();
			autoScroll = element
				? element.scrollHeight - element.scrollTop <= element.clientHeight + 50
				: false;

			setTimeout(() => {
				scrollToBottom();
			}, 100);
		}
	};

	const rateMessage = async (messageId, rating) => {
		h().messages[messageId].annotation = {
			...h().messages[messageId].annotation,
			rating: rating
		};
		// h() mutations are invisible to the compiler; mark the store dirty.
		history = history;

		// Only the annotation changed; send exactly that field.
		await persistDelta(() =>
			explicitMessagePatch(messageId, { annotation: h().messages[messageId].annotation })
		);
	};

	const editMessage = async (messageId, { content, files, output = undefined }, submit = true) => {
		if ((selectedModels ?? []).filter((id) => id).length === 0) {
			toast.error($i18n.t('Model not selected'));
			return;
		}
		if (h().messages[messageId].role === 'user') {
			if (submit) {
				// New user message
				let userPrompt = content;
				let userMessageId = uuidv4();

				let userMessage = {
					id: userMessageId,
					parentId: h().messages[messageId].parentId,
					childrenIds: [],
					role: 'user',
					user_id: $_user?.id,
					user: { id: $_user?.id, name: $_user?.name },
					content: userPrompt,
					...(files && { files: files }),
					models: selectedModels,
					timestamp: Math.floor(Date.now() / 1000) // Unix epoch
				};

				let messageParentId = h().messages[messageId].parentId;

				if (messageParentId !== null) {
					h().messages[messageParentId].childrenIds = [
						...h().messages[messageParentId].childrenIds,
						userMessageId
					];
				}

				h().messages[userMessageId] = userMessage;
				h().currentId = userMessageId;
				// h() mutations are invisible to the compiler; mark the store dirty.
				history = history;

				await tick();
				await sendMessage(history, userMessageId);
			} else {
				// Edit user message: only its content/files changed.
				h().messages[messageId].content = content;
				h().messages[messageId].files = files;
				// h() mutations are invisible to the compiler; mark the store dirty.
				history = history;

				// Explicit fields: a diff against a baseline that already holds the
				// new text would swallow the edit (A→B→A).
				await persistDelta(() => explicitMessagePatch(messageId, { content, files }));
			}
		} else {
			if (submit) {
				// New response message (Save As Copy)
				const responseMessageId = uuidv4();
				const message = h().messages[messageId];
				const parentId = message.parentId;

				const responseMessage = {
					...message,
					id: responseMessageId,
					parentId: parentId,
					childrenIds: [],
					files: undefined,
					annotation: undefined,
					feedbackId: undefined,
					content: output !== undefined ? getOutputText(output) : content,
					...(output !== undefined ? { output } : {}),
					timestamp: Math.floor(Date.now() / 1000) // Unix epoch
				};

				h().messages[responseMessageId] = responseMessage;
				h().currentId = responseMessageId;

				// Append messageId to childrenIds of parent message
				if (parentId !== null) {
					h().messages[parentId].childrenIds = [
						...h().messages[parentId].childrenIds,
						responseMessageId
					];
				}
				// h() mutations are invisible to the compiler; mark the store dirty.
				history = history;

				// Save As Copy: one new message plus the pointer. The parent's
				// childrenIds is derived by the server from parentId.
				await persistDelta(() =>
					buildDelta(
						{ [responseMessageId]: insertMessagePayload(responseMessage) },
						responseMessageId
					)
				);
			} else {
				// Edit response message: only its content/output changed.
				if (content !== undefined) {
					h().messages[messageId].originalContent = h().messages[messageId].content;
					h().messages[messageId].content = content;
				}
				if (output !== undefined) {
					h().messages[messageId].output = output;
					h().messages[messageId].content = getOutputText(output);
				}
				// h() mutations are invisible to the compiler; mark the store dirty.
				history = history;

				const current = h().messages[messageId];
				await persistDelta(() =>
					explicitMessagePatch(messageId, {
						content: current.content,
						...(output !== undefined ? { output } : {}),
						...(current.originalContent !== undefined
							? { originalContent: current.originalContent }
							: {})
					})
				);
			}
		}
	};

	const actionMessage = async (actionId, message, event = null) => {
		await chatActionHandler(chatId, actionId, message.model, message.id, event);
	};

	const saveMessage = async (messageId, message) => {
		if (!h().messages?.[messageId]) {
			return;
		}

		// Merge only the fields this operation owns. Replacing the whole message
		// with a stale copy is what let an async tag write erase a rating that had
		// just been saved, and would also re-send stale content.
		const current = h().messages[messageId];
		const annotation = { ...(current.annotation ?? {}), ...(message?.annotation ?? {}) };
		const feedbackId = message?.feedbackId ?? current.feedbackId;
		h().messages[messageId] = { ...current, annotation, feedbackId };
		// h() mutations are invisible to the compiler; mark the store dirty.
		history = history;

		await persistDelta(() =>
			explicitMessagePatch(messageId, {
				annotation,
				...(feedbackId !== undefined ? { feedbackId } : {})
			})
		);
	};

	const deleteMessage = async (messageId) => {
		const messageToDelete = h().messages[messageId];
		const parentMessageId = messageToDelete.parentId;
		const childMessageIds = messageToDelete.childrenIds ?? [];

		// Collect all grandchildren
		const grandchildrenIds = childMessageIds.flatMap(
			(childId) => h().messages[childId]?.childrenIds ?? []
		);

		// Update parent's children
		if (parentMessageId && h().messages[parentMessageId]) {
			h().messages[parentMessageId].childrenIds = [
				...h().messages[parentMessageId].childrenIds.filter((id) => id !== messageId),
				...grandchildrenIds
			];
		}

		// Update grandchildren's parent
		grandchildrenIds.forEach((grandchildId) => {
			if (h().messages[grandchildId]) {
				h().messages[grandchildId].parentId = parentMessageId;
			}
		});

		// Delete the message and its children
		[messageId, ...childMessageIds].forEach((id) => {
			delete h().messages[id];
		});

		h().currentId = getDeepestChildId(history, parentMessageId);
		history = history;

		if (!$temporaryChatEnabled) {
			// The DELETE is the authority for this removal; record it so the next
			// diff does not mistake the deletion for a snapshot-only removal.
			externalRemovals.push(messageId, ...childMessageIds);
			const scope = saveScope();
			const res = await deleteChatMessageById(localStorage.token, chatId, messageId);
			// A response for a chat the user already left must not replace the
			// baseline of the conversation now on screen.
			if (!sameSaveScope(scope, saveScope())) return;
			if (res?.chat?.history) {
				// Adopt the server's remaining rows as the baseline, but keep local
				// messages: another edit may have landed while the DELETE was out.
				setPersistedBaseline(res.chat.history.messages ?? {}, res.chat.history.currentId);
			} else if (persistedChat.messages) {
				// No history in the response: the removed ids are gone server-side
				// either way, so drop them from the baseline to keep the diff clean.
				for (const id of [messageId, ...childMessageIds]) delete persistedChat.messages[id];
				persistedChat.epoch += 1;
			}

			await refreshChatList(localStorage.token);
		}
	};

	const triggerScroll = () => {
		if (autoScroll) {
			const element = getMessagesContainer();
			if (element) {
				autoScroll = element.scrollHeight - element.scrollTop <= element.clientHeight + 50;
				setTimeout(() => {
					scrollToBottom();
				}, 100);
			}
		}
	};
</script>

<div class="min-w-0 w-full {className}">
	{#if Object.keys(history?.messages ?? {}).length == 0}
		<ChatPlaceholder modelIds={selectedModels} {atSelectedModel} {onSelect} />
	{:else}
		<div class="w-full min-w-0 pt-2">
			{#key chatId}
				<section class="w-full" aria-labelledby="chat-conversation">
					<h2 class="sr-only" id="chat-conversation">{$i18n.t('Chat Conversation')}</h2>
					{#if messages.at(0)?.parentId !== null}
						<Loader
							on:visible={(e) => {
								console.log('visible');
								if (!messagesLoading) {
									loadMoreMessages();
								}
							}}
						>
							<div class="w-full flex justify-center py-1 text-xs animate-pulse items-center gap-2">
								<Spinner className=" size-4" />
								<div class=" ">{$i18n.t('Loading...')}</div>
							</div>
						</Loader>
					{/if}
					<ul role="log" aria-live="polite" aria-relevant="additions" aria-atomic="false">
						{#each messages as message, messageIdx (message.id)}
							<Message
								{chatId}
								bind:history
								{selectedModels}
								messageId={message.id}
								idx={messageIdx}
								{user}
								{setInputText}
								{gotoMessage}
								{showPreviousMessage}
								{showNextMessage}
								{updateChat}
								{editMessage}
								{deleteMessage}
								{rateMessage}
								{actionMessage}
								{saveMessage}
								{submitMessage}
								{regenerateResponse}
								{continueResponse}
								{mergeResponses}
								{addMessages}
								{onToolCallResolved}
								{forkHandler}
								{allowDelete}
								{triggerScroll}
								{readOnly}
								{compactPreview}
								{editCodeBlock}
								{topPadding}
								{onInsertToNote}
								{shareMode}
							/>
						{/each}
					</ul>
				</section>
				<div class="pb-18" />
				{#if bottomPadding}
					<div class="  pb-6" />
				{/if}
			{/key}
		</div>
	{/if}
</div>
