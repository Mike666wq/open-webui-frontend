<script lang="ts">
	import { toast } from 'svelte-sonner';
	import equal from 'fast-deep-equal';
	import { v4 as uuidv4 } from 'uuid';
	import Sortable from 'sortablejs';

	import { goto, afterNavigate } from '$app/navigation';
	import type { AppLayoutContext } from '$lib/types';
	import { pageTabKey } from '$lib/components/chat/Tabs/tabs';
	import { page } from '$app/stores';
	import { subscribeShellHistory } from '$lib/utils/qiyue-shell-history';
	import {
		user,
		chats,
		settings,
		chatId,
		tags,
		folders as _folders,
		showSidebar,
		showTabs,
		showSearch,
		showSettings,
		mobile,
		pinnedChats,
		pinnedNotes,
		channels,
		socket,
		onSocketRestored,
		config,
		visiblePinnedModels,
		visibleControls,
		selectedFolder,
		WEBUI_NAME,
		sidebarWidth
	} from '$lib/stores';
	import {
		allLoaded,
		loadNextChatListPage,
		refreshChatList,
		refreshFolderChatLists,
		refreshSidebar,
		registerFolderRefreshHandler,
		setAllChatsRead,
		setChatActive,
		setChatReadAt,
		chatListView,
		setChatListView
	} from '$lib/stores/chatList';
	import {
		folderStates,
		markFolderChatsDirty,
		updateFolderChatLists,
		updateFolderDetails,
		removeFolderState
	} from '$lib/stores/folderStates';
	import { onMount, getContext, setContext, tick, onDestroy } from 'svelte';
	import { writable } from 'svelte/store';

	const i18n: any = getContext('i18n');
	$: copy = createBilingual($i18n.language);
	// 页签与对话用 history.replaceState 改地址而不更新 $page；与布局一致地桥接地址栏，
	// 导航高亮（aria-current）随当前激活路由/页签立即更新。
	let shellUrl: URL = $page.url;
	$: shellUrl = $page.url;
	$: homeActive =
		typeof window === 'undefined' ? isWorkspaceHomeUrl($page.url) : isWorkspaceHomeUrl(shellUrl);
	const syncShellFromLocation = () => {
		if (typeof window === 'undefined') return;
		const href = window.location.href;
		if (shellUrl.href === href) return;
		shellUrl = new URL(href);
	};
	afterNavigate(() => {
		syncShellFromLocation();
	});
	onMount(() => {
		let disposed = false;
		const stopHistory = subscribeShellHistory(() => {
			if (!disposed) syncShellFromLocation();
		});
		syncShellFromLocation();
		return () => {
			disposed = true;
			stopHistory();
		};
	});
	const appLayout = getContext<AppLayoutContext | undefined>('appLayout');
	// Preserve the former app sidebar label for i18n extraction.
	// t('App navigation')

	$: canImportChats = $user?.role === 'admin' || ($user?.permissions?.chat?.import ?? true);

	import {
		getAllTags,
		toggleChatPinnedStatusById,
		getChatById,
		updateChatFolderIdById,
		importChats,
		deleteAllChats,
		archiveChatById,
		deleteChatById,
		getChatListBySearchText,
		markChatsRead
	} from '$lib/apis/chats';
	import {
		createNewFolder,
		getFolders,
		getSharedFolders,
		updateFolderParentIdById
	} from '$lib/apis/folders';
	import { createNewNote, getPinnedNoteList, toggleNotePinnedStatusById } from '$lib/apis/notes';
	import { updateUserSettings } from '$lib/apis/users';
	import { createNoteHandler } from '$lib/components/notes/utils';
	import { supportsChatArchive } from '$lib/utils/slim';
	import { WEBUI_API_BASE_URL, WEBUI_BASE_URL } from '$lib/constants';

	import InboxButton from './InboxButton.svelte';
	import InboxHost from './InboxHost.svelte';
	import InboxPanel from './InboxPanel.svelte';
	let inboxHost: InboxHost;
	let inboxPanel: InboxPanel;
	$: inboxOpened =
		$config?.features?.enable_notifications &&
		!!$page.state.inbox &&
		$page.state.inboxUserId === $user?.id;
	import InboxBadge from './InboxBadge.svelte';
	import { inboxCount } from '$lib/stores/inbox';
import UserMenu from './Sidebar/UserMenu.svelte';
import Spinner from '../common/Spinner.svelte';
import Loader from '../common/Loader.svelte';
import Folder from '../common/Folder.svelte';
import SidebarSection from './Sidebar/Section.svelte';
import Tooltip from '../common/Tooltip.svelte';
	import PinnedModelList from './Sidebar/PinnedModelList.svelte';
	import PinnedNoteList from './Sidebar/PinnedNoteList.svelte';
	import CalendarIcon from './Sidebar/icons/Calendar.svelte';
	import ClockIcon from './Sidebar/icons/Clock.svelte';
	import CodeIcon from './Sidebar/icons/Code.svelte';
	import EditPencilIcon from './Sidebar/icons/EditPencil.svelte';
	import NotesIcon from './Sidebar/icons/Notes.svelte';
	import MicIcon from '../icons/Mic.svelte';
	import SearchIcon from './Sidebar/icons/Search.svelte';
	import SearchModal from './SearchModal.svelte';
	import Sidebar from '../icons/Sidebar.svelte';
	import HomeIcon from '../icons/Home.svelte';
	import WorkspaceIcon from './Sidebar/icons/Workspace.svelte';
	import { createBilingual } from '$lib/utils/bilingual';
	import { CHAT_HOME_HREF, isWorkspaceHomeUrl } from '$lib/utils/workspace-home';
	import Appearance from '$lib/components/qiyue/Appearance.svelte';
	import QiyueBrandMark from './QiyueBrandMark.svelte';
	import ShellLayoutMenu from './ShellLayoutMenu.svelte';
	import SettingsIcon from '../icons/Settings.svelte';
	import HotkeyHint from '../common/HotkeyHint.svelte';
	import Dropdown from '../common/Dropdown.svelte';
	import DropdownMenu from '../common/DropdownMenu.svelte';
	import CheckIcon from '../icons/Check.svelte';
	import ChevronRight from '../icons/ChevronRight.svelte';
	import DropdownSub from '../common/DropdownSub.svelte';
	import ArchiveBoxIcon from '../icons/ArchiveBox.svelte';
	import GarbageBinIcon from '../icons/GarbageBin.svelte';
	import XMarkIcon from '../icons/XMark.svelte';
	import ConfirmDialog from '../common/ConfirmDialog.svelte';
	import MoreHorizontalIcon from './Sidebar/icons/MoreHorizontal.svelte';
	import MobileSwipePanel from '../common/MobileSwipePanel.svelte';

	// 'recordings' sits directly under 'notes': /notes/recordings shipped without
	// any way to reach it from the sidebar, so users could not find the page.
	const DEFAULT_PINNED_ITEMS = ['notes', 'recordings', 'workspace'];

	let scrollTop = 0;

	let navElement: HTMLDivElement;
	let openSidebarButton: HTMLButtonElement;
	let closeSidebarButton: HTMLButtonElement;
	let shiftKey = false;

	let selectedChatId = null;
	const selectedChatIds = writable(new Set<string>());
	const selectionBusy = writable(false);
	let selectionAnchor: string | null = null;
	const chatSelection = {
		ids: selectedChatIds,
		busy: selectionBusy,
		setAnchor(id: string) {
			if (!$selectionBusy) selectionAnchor = id;
		},
		clear() {
			if ($selectionBusy) return;
			selectedChatIds.set(new Set());
			selectionAnchor = null;
		},
		select(id: string, shift = false) {
			if ($selectionBusy) return;
			const visible = [
				...new Set(
					Array.from(navElement?.querySelectorAll<HTMLElement>('[data-sidebar-chat-id]') ?? [])
						.filter(
							(element) =>
								element.getClientRects().length > 0 &&
								element.dataset.sidebarChatReadonly !== 'true'
						)
						.map((element) => element.dataset.sidebarChatId!)
				)
			];
			const index = visible.indexOf(id);
			if (index < 0) return;
			const next = new Set([...$selectedChatIds].filter((id) => visible.includes(id)));
			const remove = next.has(id);
			const start = selectionAnchor === null ? -1 : visible.indexOf(selectionAnchor);
			if (shift && !remove && start >= 0) {
				for (const id of visible.slice(Math.min(start, index), Math.max(start, index) + 1)) {
					next.add(id);
				}
			} else if (remove) {
				next.delete(id);
			} else {
				next.add(id);
			}
			if (!shift || start < 0) selectionAnchor = id;
			selectedChatIds.set(next);
		}
	};
	let showDeleteSelectedConfirm = false;
	let deleteSelectedIds: string[] = [];
	$: canDeleteChats = $user?.role === 'admin' || ($user?.permissions?.chat?.delete ?? true);
	setContext('sidebar-chat-selection', chatSelection);

	// Keeps the selection bar's aria-labels in the i18n catalogs; the parser misses them in the markup.
	// $i18n.t('Archive selected chats')
	// $i18n.t('Delete selected chats')
	const applySelectedChatAction = async (action: 'archive' | 'delete', ids: string[]) => {
		if ($selectionBusy || ids.length === 0 || (action === 'delete' && !canDeleteChats)) return;
		selectionBusy.set(true);
		const succeeded = new Set<string>();
		try {
			for (const id of ids) {
				try {
					const result = await (action === 'archive' ? archiveChatById : deleteChatById)(
						localStorage.token,
						id
					);
					if (!result) throw new Error('Chat action failed');
					updateFolderChatLists({ id }, undefined, true);
					succeeded.add(id);
				} catch (error) {
					console.error(`Failed to ${action} chat:`, error);
				}
			}
			selectedChatIds.update(
				(selected) => new Set([...selected].filter((id) => !succeeded.has(id)))
			);
			if (succeeded.size > 0) {
				toast.success(
					$i18n.t(action === 'archive' ? '{{count}} chats archived.' : '{{count}} chats deleted.', {
						count: succeeded.size
					})
				);
				if (succeeded.has($chatId)) {
					await goto('/');
					chatId.set('');
				}
				await Promise.all([
					refreshSidebar(localStorage.token),
					...(action === 'delete'
						? [getAllTags(localStorage.token).then((value) => tags.set(value))]
						: [])
				]);
			}
		} catch (error) {
			toast.error(`${error}`);
		} finally {
			if (succeeded.size < ids.length) {
				toast.error(
					$i18n.t('Could not update {{count}} chats. They remain selected so you can try again.', {
						count: ids.length - succeeded.size
					})
				);
			}
			selectionBusy.set(false);
			if ($selectedChatIds.size === 0) chatSelection.clear();
		}
	};

	// Follow chatId changes on navigation; preserve the click's optimistic highlight until chatId catches up.
	$: selectedChatId = $chatId || null;

	let showCreateChannel = false;

	// Pagination variables
	let chatListLoading = false;
	let chatListReady = false;
	// Read pagination state when the shared list publishes its rows.
	$: allChatsLoaded = $chats !== null && allLoaded;

	let showCreateFolderModal = false;

	let showPinnedModels = true;
	let showPinnedNotes = false;
	let showChannels = false;
	$: channelGroups = [
		$channels.filter((channel) => channel.type !== 'group' && channel.type !== 'dm'),
		$channels.filter((channel) => channel.type === 'group'),
		$channels.filter((channel) => channel.type === 'dm')
	].filter((group) => group.length > 0);
	let showFolders = false;
	let showSharedFolders = false;
	let showChatsMenu = false;
	$: chatListMenus = [
		{
			label: $i18n.t('Status'),
			key: 'status',
			choices: [
				{ value: 'active', label: $i18n.t('Active') },
				...(supportsChatArchive($config)
					? [{ value: 'archived', label: $i18n.t('Archived') }]
					: []),
				{ value: 'all', label: $i18n.t('All') }
			]
		},
		{
			label: $i18n.t('Sort by'),
			key: 'sortBy',
			choices: [
				{ value: 'updated_at', label: $i18n.t('Last activity') },
				{ value: 'created_at', label: $i18n.t('Created') }
			]
		}
	] as const;

	let folders: Record<string, any> = {};
	type SelectedSidebarFolder = { id: string } | null;
	let folderRegistry: Record<
		string,
		{
			setFolderItems?: (append?: boolean, refresh?: boolean) => unknown;
			setChatActive?: (chatId: string, active: boolean, pendingApproval: boolean) => boolean;
			setChatReadAt?: (chatId: string, lastReadAt: number) => boolean;
			setAllChatsRead?: () => unknown;
		}
	> = {};

	let newFolderId = null;

	let sharedFolders: any[] = [];

	let retainedFolderId: string | null = null;
	$: if ($selectedFolder?.id) {
		const id = $selectedFolder.id;
		const details = $folderStates[id]?.details;
		if (details) {
			retainedFolderId = id;
			const display = {
				name: details.name,
				meta: details.meta,
				write_access: details.write_access,
				access_grants: details.access_grants
			};
			const current = {
				name: $selectedFolder.name,
				meta: $selectedFolder.meta,
				write_access: $selectedFolder.write_access,
				access_grants: $selectedFolder.access_grants
			};
			if (!equal(display, current)) selectedFolder.set({ ...$selectedFolder, ...display });
		} else if (!$folderStates[id] && retainedFolderId === id) {
			selectedFolder.set(null);
			if ($page.url.pathname.startsWith('/folders/')) void goto('/');
		}
	} else retainedFolderId = null;

	const initSelectedFolderChats = (folder: SelectedSidebarFolder) => {
		if (!folder?.id) {
			return;
		}

		folderRegistry[folder.id]?.setFolderItems?.(false, false);
	};

	$: pinnedItems = $settings?.pinnedMenuItems ?? DEFAULT_PINNED_ITEMS;

	// Default navigation reads 工作台 → 笔记 → 知识库 → 录音 → 对话; a user-saved drag order is respected.
	$: shellNavItems = $settings?.pinnedMenuItems
		? [...pinnedItems]
		: ['notes', 'workspace', 'recordings'];

	$: isMenuItemVisible = (id) => {
		switch (id) {
			case 'notes':
				return (
					($config?.features?.enable_notes ?? false) &&
					($user?.role === 'admin' || ($user?.permissions?.features?.notes ?? true))
				);
			case 'recordings':
				// Same gate the recordings page itself uses, plus the notes page it lives under.
				return (
					($config?.features?.enable_recording_documents ?? false) &&
					($config?.features?.enable_notes ?? false) &&
					($user?.role === 'admin' || ($user?.permissions?.features?.notes ?? true))
				);
			case 'workspace':
				return $user?.role === 'admin' || !!$user?.permissions?.workspace?.knowledge;
			default:
				return false;
		}
	};

	const getMenuItemMeta = (id: string) => {
		// Typed explicitly: the pinned-item list hands us plain strings, and an
		// untyped literal makes `items[id]` an implicit-any index read.
		const items: Record<string, { label: string; href: string; iconType: string }> = {
			notes: { label: $i18n.t('Notes'), href: '/notes', iconType: 'note' },
			recordings: {
				label: $i18n.t('Recording to document'),
				href: '/notes/recordings',
				iconType: 'recordings'
			},
			workspace: { label: $i18n.t('Knowledge'), href: '/workspace/knowledge', iconType: 'workspace' }
		};
		return items[id];
	};

	const navActiveFor = (url: URL) => {
		const path = url.pathname;
		const home = isWorkspaceHomeUrl(url);
		return (href: string) => {
			if (href === '/') return home;
			if (href === '/workspace/knowledge')
				return path === '/workspace' || path.startsWith('/workspace/');
			if (href === '/notes/recordings')
				return path === '/notes/recordings' || path.startsWith('/notes/recordings/');
			if (href === '/notes')
				return (
					path === '/notes' ||
					(path.startsWith('/notes/') && !path.startsWith('/notes/recordings'))
				);
			if (href === '/?chat=1') return path === '/' && url.searchParams.get('chat') === '1';
			return false;
		};
	};

	$: isNavActive = navActiveFor(shellUrl);

	const initPinnedMenuSortable = () => {
		const el = document.getElementById('pinned-menu-items-list');
		if (el && !$mobile) {
			new Sortable(el, {
				animation: 150,
				onUpdate: async (event) => {
					const itemId = event.item.dataset.id;
					const newIndex = event.newIndex;
					const current = [...shellNavItems];
					const oldIndex = current.indexOf(itemId);
					if (oldIndex >= 0) current.splice(oldIndex, 1);
					current.splice(newIndex, 0, itemId);
					settings.set({ ...$settings, pinnedMenuItems: current });
					await updateUserSettings(localStorage.token, { ui: { pinnedMenuItems: current } });
				}
			});
		}
	};

	$: initSelectedFolderChats($selectedFolder as SelectedSidebarFolder);

	const initFolders = async () => {
		if ($config?.features?.enable_folders === false) {
			return;
		}

		const [folderList, sharedFolderList] = await Promise.all([
			getFolders(localStorage.token).catch((error) => {
				return [];
			}),
			getSharedFolders(localStorage.token).catch((error) => {
				return [];
			})
		]);
		_folders.set(folderList.sort((a, b) => b.updated_at - a.updated_at));

		sharedFolders = sharedFolderList;
		const folderMap: Record<string, any> = {};

		// First pass: Initialize all folder entries
		for (const folder of folderList) {
			// Ensure folder is added to folders with its data
			folderMap[folder.id] = { ...(folderMap[folder.id] || {}), ...folder };

			if (newFolderId && folder.id === newFolderId) {
				folderMap[folder.id].new = true;
				newFolderId = null;
			}
		}

		// Second pass: Tie child folders to their parents
		for (const folder of folderList) {
			if (folder.parent_id) {
				// Ensure the parent folder is initialized if it doesn't exist
				if (!folderMap[folder.parent_id]) {
					folderMap[folder.parent_id] = {}; // Create a placeholder if not already present
				}

				// Initialize childrenIds array if it doesn't exist and add the current folder id
				folderMap[folder.parent_id].childrenIds = folderMap[folder.parent_id].childrenIds
					? [...folderMap[folder.parent_id].childrenIds, folder.id]
					: [folder.id];

				// Recently updated folders get the front seats.
				folderMap[folder.parent_id].childrenIds.sort((a, b) => {
					return folderMap[b].updated_at - folderMap[a].updated_at;
				});
			}
		}

		// Merge shared folders into the same structure
		for (const sf of sharedFolders) {
			if (folderMap[sf.id]) {
				folderMap[sf.id].showOwnerInfo = true;
				continue;
			}
			folderMap[sf.id] = { ...sf, shared: true };
		}

		// Build parent-child relationships for shared folders
		for (const sf of sharedFolders) {
			if (folderMap[sf.id]?.shared && sf.parent_id && folderMap[sf.parent_id]) {
				folderMap[sf.parent_id].childrenIds = folderMap[sf.parent_id].childrenIds
					? [...new Set([...folderMap[sf.parent_id].childrenIds, sf.id])]
					: [sf.id];
			}
		}

		folders = folderMap;
	};

	const createFolder = async ({ name, data, meta, parent_id }) => {
		name = name?.trim();
		if (!name) {
			toast.error($i18n.t('Folder name cannot be empty.'));
			return;
		}

		// Check sibling names before adding another folder called "New folder".
		const siblings = Object.values(folders).filter((folder) => folder.parent_id === parent_id);
		if (siblings.find((folder) => folder.name.toLowerCase() === name.toLowerCase())) {
			// Same name? Issue a numbered sequel.
			let i = 1;
			while (
				siblings.find((folder) => folder.name.toLowerCase() === `${name} ${i}`.toLowerCase())
			) {
				i++;
			}

			name = `${name} ${i}`;
		}

		// Add a dummy folder to the list to show the user that the folder is being created
		const tempId = uuidv4();
		folders = {
			...folders,
			[tempId]: {
				id: tempId,
				name: name,
				parent_id: parent_id,
				created_at: Date.now(),
				updated_at: Date.now()
			}
		};

		const res = await createNewFolder(localStorage.token, {
			name,
			data,
			meta,
			parent_id
		}).catch((error) => {
			toast.error(`${error}`);
			return null;
		});

		if (res) {
			// newFolderId = res.id;
			await initFolders();
			showFolders = true;
		}
	};

	const initChatList = async () => {
		// Mark the chat list as loading while tags, pinned notes, and chats refresh.
		console.log('initChatList');
		chatListReady = false;

		await Promise.all([
			(async () => {
				console.log('Init tags');
				const _tags = await getAllTags(localStorage.token).catch(() => []);
				tags.set(_tags);
			})(),
			(async () => {
				if (
					$config?.features?.enable_notes &&
					($user?.role === 'admin' || ($user?.permissions?.features?.notes ?? true))
				) {
					console.log('Init pinned notes');
					const _pinnedNotes = await getPinnedNoteList(localStorage.token).catch(() => []);
					pinnedNotes.set(_pinnedNotes);
				}
			})(),
			(async () => {
				console.log('Init chat list');
				await refreshChatRows();
			})()
		]);
	};

	const initSidebarData = async () => {
		if (
			$config?.features?.enable_notes &&
			($user?.role === 'admin' || ($user?.permissions?.features?.notes ?? true))
		) {
			const _pinnedNotes = await getPinnedNoteList(localStorage.token).catch(() => []);
			pinnedNotes.set(_pinnedNotes);
		}
	};

	const refreshChatRows = async () => {
		markFolderChatsDirty();
		try {
			const result = await refreshChatList(localStorage.token, { refreshPinned: true });
			if (result.accepted) {
				await initFolders();
				await Promise.all(Object.values(folderRegistry).map((folder) => folder?.setFolderItems?.()));
				chatListReady = true;
			}
		} catch (error) {
			// A minimal backend serves no chat history; the sidebar still works without it.
			console.error('Failed to refresh chats:', error);
		}
	};

	const loadMoreChats = async () => {
		if (chatListLoading || allChatsLoaded || !$showSidebar) {
			return;
		}

		chatListLoading = true;

		await loadNextChatListPage(localStorage.token);

		chatListLoading = false;
	};

	const applyFolderUnreadCounts = (folderUnreadCounts: Record<string, number>) => {
		folders = Object.fromEntries(
			Object.entries(folders).map(([id, folder]) => [
				id,
				id in folderUnreadCounts ? { ...folder, unread_count: folderUnreadCounts[id] } : folder
			])
		);
		_folders.update((folderList) =>
			folderList.map((folder) =>
				folder.id in folderUnreadCounts
					? { ...folder, unread_count: folderUnreadCounts[folder.id] }
					: folder
			)
		);
	};

	const applyChatReadState = (data) => {
		if (data?.folder_unread_counts) {
			applyFolderUnreadCounts(data.folder_unread_counts);
		}

		if (data?.chat_id && typeof data?.last_read_at === 'number') {
			setChatReadAt(data.chat_id, data.last_read_at);
			for (const folder of Object.values(folderRegistry)) {
				folder?.setChatReadAt?.(data.chat_id, data.last_read_at);
			}
		}
	};

	const markAllChatsReadHandler = async () => {
		const res = await markChatsRead(localStorage.token).catch((error) => {
			toast.error(`${error}`);
			return null;
		});
		if (!res) return;

		showChatsMenu = false;
		if (res.folder_unread_counts) {
			applyFolderUnreadCounts(res.folder_unread_counts);
		}
		setAllChatsRead();
		for (const folder of Object.values(folderRegistry)) {
			folder?.setAllChatsRead?.();
		}
	};

	const importChatHandler = async (items, pinned = false, folderId = null) => {
		if (!canImportChats) {
			toast.error($i18n.t('Access prohibited'));
			return;
		}

		console.log('importChatHandler', items, pinned, folderId);
		for (const item of items) {
			console.log(item);
			if (item.chat) {
				await importChats(localStorage.token, [
					{
						chat: item.chat,
						meta: item?.meta ?? {},
						pinned: pinned,
						folder_id: folderId,
						created_at: item?.created_at ?? null,
						updated_at: item?.updated_at ?? null
					}
				]);
			}
		}

		initChatList();
	};

	const inputFilesHandler = async (files) => {
		console.log(files);

		for (const file of files) {
			const reader = new FileReader();
			reader.onload = async (e) => {
				const content = e.target.result;

				try {
					const chatItems = JSON.parse(content);
					importChatHandler(chatItems);
				} catch {
					toast.error($i18n.t(`Invalid file format.`));
				}
			};

			reader.readAsText(file);
		}
	};

	const tagEventHandler = async (type, tagName, chatId) => {
		console.log(type, tagName, chatId);
		if (type === 'delete') {
			initChatList();
		} else if (type === 'add') {
			initChatList();
		}
	};

	let draggedOver = false;

	const onDragOver = (e) => {
		e.preventDefault();

		// Check if a file is being draggedOver.
		if (e.dataTransfer?.types?.includes('Files')) {
			draggedOver = true;
		} else {
			draggedOver = false;
		}
	};

	const onDragLeave = () => {
		draggedOver = false;
	};

	const onDrop = async (e) => {
		e.preventDefault();
		console.log(e); // Log the drop event

		// Perform file drop check and handle it accordingly
		if (e.dataTransfer?.files) {
			const inputFiles = Array.from(e.dataTransfer?.files);

			if (inputFiles && inputFiles.length > 0) {
				console.log(inputFiles); // Log the dropped files
				inputFilesHandler(inputFiles); // Handle the dropped files
			}
		}

		draggedOver = false; // Reset draggedOver status after drop
	};

	const onKeyDown = (e) => {
		if (
			e.key === 'Escape' &&
			!inboxOpened &&
			$selectedChatIds.size > 0 &&
			!showDeleteSelectedConfirm
		) {
			e.preventDefault();
			chatSelection.clear();
		}
		if (e.key === 'Shift') {
			shiftKey = true;
		}
	};

	const onKeyUp = (e) => {
		if (e.key === 'Shift') {
			shiftKey = false;
		}
	};

	const onFocus = () => {};

	const onBlur = () => {
		shiftKey = false;
		selectedChatId = null;
	};

	const closeMobileSidebar = () => {
		if ($mobile) {
			showSidebar.set(false);
		}
	};

	// 手机抽屉里点搜索先收起抽屉，再打开搜索面板；桌面保持侧栏不动。
	const openWorkspaceSearch = () => {
		closeMobileSidebar();
		showSearch.set(true);
	};

	const MIN_WIDTH = 220;
	const MAX_WIDTH = 480;
	let viewportWidth = 320;
	$: mobileWidth = Math.min(380, Math.max(0, viewportWidth - 40));

	let isResizing = false;
	let activePointerId: number | null = null;
	let activeResizer: HTMLElement | null = null;

	let startWidth = 0;
	let startClientX = 0;

	const resizeStartHandler = (e: PointerEvent) => {
		if ($mobile) return;

		e.preventDefault();
		isResizing = true;
		activePointerId = e.pointerId;
		activeResizer = e.currentTarget as HTMLElement;
		activeResizer.setPointerCapture?.(e.pointerId);

		startClientX = e.clientX;
		startWidth = $sidebarWidth ?? 245;

		document.body.style.userSelect = 'none';
	};

	const resizeEndHandler = (e?: PointerEvent) => {
		if (!isResizing) return;
		if (e && activePointerId !== null && e.pointerId !== activePointerId) return;

		isResizing = false;

		if (activePointerId !== null && activeResizer?.hasPointerCapture?.(activePointerId)) {
			activeResizer.releasePointerCapture(activePointerId);
		}
		activePointerId = null;
		activeResizer = null;

		document.body.style.userSelect = '';
		localStorage.setItem('sidebarWidth', String($sidebarWidth));
	};

	const resizeSidebarHandler = (endClientX: number) => {
		const dx = endClientX - startClientX;
		const newSidebarWidth = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startWidth + dx));

		sidebarWidth.set(newSidebarWidth);
		document.documentElement.style.setProperty('--sidebar-width', `${newSidebarWidth}px`);
	};

	const resizeKeyHandler = (e: KeyboardEvent) => {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;

		e.preventDefault();
		const delta = e.key === 'ArrowLeft' ? -10 : 10;
		sidebarWidth.set(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, ($sidebarWidth ?? 245) + delta)));
		localStorage.setItem('sidebarWidth', String($sidebarWidth));
	};

	onDestroy(() => {
		if (isResizing) {
			document.body.style.userSelect = '';
		}
	});

	onMount(() =>
		onSocketRestored(() => {
			initSidebarData();
		})
	);

	onMount(async () => {
		try {
			const width = Number(localStorage.getItem('sidebarWidth'));
			if (!Number.isNaN(width) && width >= MIN_WIDTH && width <= MAX_WIDTH) {
				sidebarWidth.set(width);
			}
		} catch {}

		document.documentElement.style.setProperty('--sidebar-width', `${$sidebarWidth}px`);
		sidebarWidth.subscribe((w) => {
			document.documentElement.style.setProperty('--sidebar-width', `${w}px`);
		});

		showSidebar.set(!$mobile ? localStorage.sidebar === 'true' : false);

		const unsubscribers = [
			mobile.subscribe((value) => {
				if ($showSidebar && value) {
					showSidebar.set(false);
				}

				if ($showSidebar && !value) {
					const navElement = document.getElementsByTagName('nav')[0];
					if (navElement) {
						navElement.style['-webkit-app-region'] = 'drag';
					}
				}
			}),
			showSidebar.subscribe(async (value) => {
				localStorage.sidebar = value;

				// nav element is not available on the first render
				const navElement = document.getElementsByTagName('nav')[0];

				if (navElement) {
					if ($mobile) {
						if (!value) {
							navElement.style['-webkit-app-region'] = 'drag';
						} else {
							navElement.style['-webkit-app-region'] = 'no-drag';
						}
					} else {
						navElement.style['-webkit-app-region'] = 'drag';
					}
				}
			})
		];

		window.addEventListener('keydown', onKeyDown);
		window.addEventListener('keyup', onKeyUp);

		window.addEventListener('focus', onFocus);
		window.addEventListener('blur', onBlur);

		const dropZone = document.getElementById('sidebar');
		if (dropZone) {
			dropZone.addEventListener('dragover', onDragOver);
			dropZone.addEventListener('drop', onDrop);
			dropZone.addEventListener('dragleave', onDragLeave);
		}

		const socketInstance = $socket;
		socketInstance?.on('events', chatActiveEventHandler);

		const unregisterFolderRefreshHandler = registerFolderRefreshHandler(async (folderId, chat) => {
			// null refreshes the folder tree; undefined refreshes all folder chat lists.
			if (folderId === null) {
				return initFolders();
			}

			if (folderId) {
				return folderRegistry[folderId]?.setFolderItems?.();
			}

			return Promise.all(Object.values(folderRegistry).map((folder) => folder?.setFolderItems?.()));
		});

		await tick();
		await initSidebarData();
		initPinnedMenuSortable();

		return () => {
			unsubscribers.forEach((unsubscriber) => unsubscriber());

			window.removeEventListener('keydown', onKeyDown);
			window.removeEventListener('keyup', onKeyUp);

			window.removeEventListener('focus', onFocus);
			window.removeEventListener('blur', onBlur);

			if (dropZone) {
				dropZone.removeEventListener('dragover', onDragOver);
				dropZone.removeEventListener('drop', onDrop);
				dropZone.removeEventListener('dragleave', onDragLeave);
			}

			socketInstance?.off('events', chatActiveEventHandler);

			unregisterFolderRefreshHandler();
		};
	});

	// Handler for chat events (defined outside onMount for proper cleanup)
	const chatActiveEventHandler = async (event: {
		chat_id: string;
		message_id: string;
		data: {
			type: string;
			data: {
				active?: boolean;
				pending_approval?: boolean;
				folder_id?: string | null;
				last_read_at?: number;
				folder_unread_counts?: Record<string, number>;
			};
		};
	}) => {
		if (event.data?.type === 'chat:active') {
			updateFolderChatLists({
				id: event.chat_id,
				active: event.data.data?.active ?? false,
				pending_approval: event.data.data?.pending_approval ?? false
			});
			const eventData = event.data.data ?? {};
			if (eventData.folder_unread_counts) {
				applyFolderUnreadCounts(eventData.folder_unread_counts);
			}
			const active = eventData.active ?? false;
			const pendingApproval = eventData.pending_approval ?? false;
			const found = setChatActive(event.chat_id, active, pendingApproval);
			let foundInFolder = false;
			for (const folder of Object.values(folderRegistry)) {
				foundInFolder =
					folder?.setChatActive?.(event.chat_id, active, pendingApproval) || foundInFolder;
			}
			if (!foundInFolder && active && eventData.folder_id) {
				await folderRegistry[eventData.folder_id]?.setFolderItems?.();
			}
			if (!found && active) {
				await refreshChatRows();
			}
		} else if (event.data?.type === 'chat:list') {
			if (typeof event.data.data?.last_read_at === 'number')
				updateFolderChatLists({ id: event.chat_id, last_read_at: event.data.data.last_read_at });
			const eventData = event.data.data ?? {};
			const folderUnreadCounts = eventData.folder_unread_counts;
			if (folderUnreadCounts) {
				applyFolderUnreadCounts(folderUnreadCounts);
			}

			if (typeof eventData.last_read_at === 'number') {
				setChatReadAt(event.chat_id, eventData.last_read_at);
				for (const folder of Object.values(folderRegistry)) {
					folder?.setChatReadAt?.(event.chat_id, eventData.last_read_at);
				}
				return;
			}

			await refreshChatRows();
			if (eventData.folder_id) {
				await folderRegistry[eventData.folder_id]?.setFolderItems?.();
			}
		}
	};

	const openSidebarPage = (href: string, label = '') => {
		const url = new URL(href, location.origin);
		if (!appLayout?.openPageTab || url.origin !== location.origin || !pageTabKey(url)) return false;
		appLayout.openPageTab({ href: url.pathname + url.search + url.hash, label });
		closeMobileSidebar();
		return true;
	};
	const sidebarLinkClickHandler = (event: MouseEvent) => {
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
			return;
		const link = (event.target as Element)?.closest<HTMLAnchorElement>('#sidebar a[href]');
		if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
		if (link.closest('#sidebar-chat-item')?.querySelector('[role="checkbox"]')) return;
		if (link.pathname.startsWith('/c/') && link.pathname !== `/c/${$chatId}`) return;
		const linkUrl = new URL(link.href);
		if (
			linkUrl.pathname === '/' &&
			(!linkUrl.search || linkUrl.searchParams.get('chat') === '1')
		)
			return;
		if (openSidebarPage(link.href, link.getAttribute('aria-label') || link.textContent?.trim())) {
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	};

	const sidebarPageDragHandler = (event: DragEvent) => {
		if (!(event.target instanceof Element) || !event.dataTransfer) return;
		const link =
			event.target.closest<HTMLAnchorElement>('#sidebar a[href]') ??
			(event.target.closest('#sidebar')
				? event.target.querySelector<HTMLAnchorElement>('a[href]')
				: null);
		if (!link) return;
		const url = new URL(link.href);
		if (
			url.origin !== location.origin ||
			!pageTabKey(url) ||
			url.pathname.startsWith('/c/') ||
			(url.pathname === '/' && (!url.search || url.searchParams.get('chat') === '1'))
		)
			return;
		const item = {
			type: 'page',
			href: url.pathname + url.search + url.hash,
			label: link.getAttribute('aria-label') || link.textContent?.trim() || ''
		};
		event.dataTransfer.setData('application/x-open-webui-page', JSON.stringify(item));
		event.dataTransfer.setData('application/x-open-webui-drag', '');
		event.dataTransfer.setData('text/plain', JSON.stringify(item));
		event.dataTransfer.effectAllowed = 'copyMove';
	};

	const newChatHandler = async (event?: MouseEvent) => {
		if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
		event?.preventDefault();
		selectedChatId = null;
		selectedFolder.set(null);
		closeMobileSidebar();

		if (!isWorkspaceHomeUrl(shellUrl) && appLayout?.initNewChat)
			await appLayout.initNewChat({ preserveTabs: true });
		else await goto(CHAT_HOME_HREF);
	};

	const itemClickHandler = async () => {
		selectedChatId = null;
		chatId.set('');

		closeMobileSidebar();

		await tick();
	};

	const isWindows = /Windows/i.test(navigator.userAgent);
</script>

<ConfirmDialog
	bind:show={showDeleteSelectedConfirm}
	title={$i18n.t('Delete {{count}} chats?', { count: deleteSelectedIds.length })}
	confirmLabel={$i18n.t('Delete')}
	on:confirm={() => applySelectedChatAction('delete', deleteSelectedIds)}
/>

<svelte:document on:click|capture={sidebarLinkClickHandler} />

<svelte:window
	on:dragstart|capture={sidebarPageDragHandler}
	bind:innerWidth={viewportWidth}
	on:pointermove={(e) => {
		if (!isResizing) return;
		if (activePointerId !== null && e.pointerId !== activePointerId) return;
		resizeSidebarHandler(e.clientX);
	}}
	on:pointerup={resizeEndHandler}
	on:pointercancel={resizeEndHandler}
/>

{#if $config?.features?.enable_notifications}
	{#key $user?.id}<InboxHost bind:this={inboxHost} panel={inboxPanel} />{/key}
{/if}

<MobileSwipePanel
	open={$showSidebar}
	enabled={$mobile}
	blocked={!!$showTabs}
	width={$mobile ? mobileWidth : $sidebarWidth}
	onOpenChange={(open) => showSidebar.set(open)}
	let:visible
	let:progress
	let:panelStyle
	let:backdropStyle
>
	<!-- svelte-ignore a11y-no-static-element-interactions -->

	{#if visible}
		<div
			class="qy-shell-scrim fixed md:hidden z-40 top-0 right-0 left-0 bottom-0 bg-base-1000 w-full min-h-screen h-screen flex justify-center overflow-hidden overscroll-contain {progress >
			0.02
				? ''
				: 'pointer-events-none'}"
			style={backdropStyle}
			on:mousedown={() => {
				showSidebar.set(false);
			}}
		></div>
	{/if}

	<button
		id="sidebar-new-chat-button"
		class="hidden"
		on:click={() => {
			newChatHandler();
		}}
	/>

	{#if !$mobile && !$showSidebar}
		<div
			class="qy-shell-rail owui-reader-rail w-[calc(42px*var(--app-text-scale,1))] shrink-0 pt-0.5 pb-1 px-1 flex flex-col justify-between text-base-700 dark:text-base-300 hover:bg-base-50/30 dark:hover:bg-base-800/30 h-full z-10 transition-all border-e-[0.5px] border-base-50 dark:border-base-850/30"
			id="sidebar"
			role="navigation"
			aria-label={$i18n.t(inboxOpened ? 'Notifications' : 'Chat history')}
		>
			<div
				class="flex flex-col flex-1 gap-1 {isWindows ? 'cursor-pointer' : 'cursor-[e-resize]'}"
				role="presentation"
				on:click={async () => {
					showSidebar.set(!$showSidebar);
					await tick();
					closeSidebarButton?.focus();
				}}
			>
				<div class="pb-0.5 flex justify-center">
					<Tooltip
						content={$showSidebar ? $i18n.t('Close Sidebar') : $i18n.t('Open Sidebar')}
						placement="right"
					>
						<button
							bind:this={openSidebarButton}
							id="sidebar-open-button"
							class="qy-shell-rail-btn qy-shell-rail-brand flex size-8.5 shrink-0 items-center justify-center transition group {isWindows
								? 'cursor-pointer'
								: 'cursor-[e-resize]'}"
							aria-label={`${$i18n.t('Open Sidebar')}${$config?.features?.enable_notifications && $inboxCount ? ` · ${$i18n.t('Notifications')} (${$inboxCount})` : ''}`}
						>
							<div
								class="self-center relative flex size-[calc(30px*var(--app-text-scale,1))] items-center justify-center rounded-lg transition group-hover:bg-base-100 dark:group-hover:bg-base-900"
							>
								<!-- Upstream Open WebUI attribution/logo stays visible in the expanded sidebar footer (LICENSE). -->
								<span class="qy-shell-brand-mark group-hover:hidden">
									<QiyueBrandMark className="size-5" />
								</span>

								<Sidebar className="size-4 hidden group-hover:flex" />
								<InboxBadge className="-top-0.5 -translate-x-0.5 text-[0.5625rem]" />
							</div>
						</button>
					</Tooltip>
				</div>

				<div class="qy-shell-rail-group">
					<div class="">
						<Tooltip content={$i18n.t('Search')} placement="right">
							<button
								type="button"
								data-testid="workspace-search-trigger"
								class="qy-shell-rail-btn cursor-pointer flex size-8 items-center justify-center transition group"
								aria-label={$i18n.t('Search')}
								on:click={(e) => {
									e.stopPropagation();
									openWorkspaceSearch();
								}}
							>
								<div
									class="self-center flex size-[calc(30px*var(--app-text-scale,1))] items-center justify-center rounded-lg transition group-hover:bg-base-100 dark:group-hover:bg-base-900"
								>
									<SearchIcon className="size-4" strokeWidth="1.5" />
								</div>
							</button>
						</Tooltip>
					</div>

					<div class="">
						<Tooltip content={copy('工作台', 'Home')} placement="right">
							<a
								class="qy-shell-rail-btn cursor-pointer flex size-8 items-center justify-center transition group {homeActive
									? 'text-base-900 dark:text-base-100'
									: ''}"
								href="/"
								draggable="false"
								aria-label={copy('工作台', 'Home')}
								aria-current={homeActive ? 'page' : undefined}
								on:click={(e) => {
									e.stopPropagation();
									closeMobileSidebar();
								}}
							>
								<div
									class="self-center flex size-[calc(30px*var(--app-text-scale,1))] items-center justify-center rounded-lg transition group-hover:bg-base-100 dark:group-hover:bg-base-900 {homeActive
										? 'bg-base-100 dark:bg-base-900'
										: ''}"
								>
									<HomeIcon className="size-4" strokeWidth="1.5" />
								</div>
							</a>
						</Tooltip>
					</div>

					<div
						class="qy-rail-appearance qy-shell-rail-appearance flex items-center justify-center"
						data-qy-shell-appearance
						on:click={(e) => e.stopPropagation()}
					>
						<Appearance />
					</div>

					<div class="">
						<Tooltip content={copy('对话', 'Chat')} placement="right">
							<a
								class="qy-shell-rail-btn cursor-pointer flex size-8 items-center justify-center transition group"
								href="/?chat=1"
								draggable="false"
								aria-current={isNavActive('/?chat=1') ? 'page' : undefined}
								on:click={async (e) => {
									e.stopImmediatePropagation();
									e.preventDefault();

									newChatHandler();
								}}
								aria-label={$i18n.t('New Chat')}
							>
								<div
									class="self-center flex size-[calc(30px*var(--app-text-scale,1))] items-center justify-center rounded-lg transition group-hover:bg-base-100 dark:group-hover:bg-base-900"
								>
									<EditPencilIcon className="size-4" strokeWidth="1.5" />
								</div>
							</a>
						</Tooltip>
					</div>

					{#each pinnedItems as itemId (itemId)}
						{@const meta = getMenuItemMeta(itemId)}
						{#if meta && isMenuItemVisible(itemId)}
							<div class="">
								<Tooltip content={$i18n.t(meta.label)} placement="right">
									<a
										class="qy-shell-rail-btn cursor-pointer flex size-8 items-center justify-center transition group"
										href={meta.href}
										aria-current={isNavActive(meta.href) ? 'page' : undefined}
										on:click={async (e) => {
											e.stopImmediatePropagation();
											e.preventDefault();
											goto(meta.href);
											itemClickHandler();
										}}
										draggable="true"
										aria-label={$i18n.t(meta.label)}
									>
										<div
											class="self-center flex size-[calc(30px*var(--app-text-scale,1))] items-center justify-center rounded-lg transition group-hover:bg-base-100 dark:group-hover:bg-base-900"
										>
										{#if itemId === 'notes'}
											<NotesIcon className="size-4" strokeWidth="1.5" />
										{:else if itemId === 'recordings'}
											<MicIcon className="size-4" strokeWidth="1.5" />
										{:else if itemId === 'workspace'}
											<WorkspaceIcon className="size-4" strokeWidth="1.5" />
											{/if}
										</div>
									</a>
								</Tooltip>
							</div>
						{/if}
					{/each}
				</div>
			</div>

			<div class="qy-shell-rail-user flex flex-col items-center gap-1.5">
				<div class="qy-shell-rail-layout flex items-center justify-center">
					<ShellLayoutMenu compact />
				</div>
				<div>
					<div class=" flex justify-center items-center">
						{#if $user !== undefined && $user !== null}
							<UserMenu role={$user?.role} profile={$config?.features?.enable_user_status ?? true}>
								<button
									type="button"
									class=" cursor-pointer flex size-8.5 items-center justify-center transition group"
									aria-label={$i18n.t('User menu')}
								>
									<div
										class="self-center relative flex size-[calc(30px*var(--app-text-scale,1))] items-center justify-center rounded-lg transition group-hover:bg-base-100 dark:group-hover:bg-base-900"
									>
										<img
											src={`${WEBUI_API_BASE_URL}/users/${$user?.id}/profile/image`}
											class="size-5.5 object-cover rounded-full"
											alt={$i18n.t('Open User Profile Menu')}
											aria-label={$i18n.t('Open User Profile Menu')}
										/>

										{#if $config?.features?.enable_user_status}
											<div class="absolute -bottom-0.5 -right-0.5">
												<span class="relative flex size-2.5">
													<span
														class="relative inline-flex size-2.5 rounded-full {true
															? 'bg-green-500'
															: 'bg-base-300 dark:bg-base-700'} border-2 border-base-0 dark:border-base-900"
													></span>
												</span>
											</div>
										{/if}
									</div>
								</button>
							</UserMenu>
						{/if}
					</div>
				</div>
			</div>
		</div>
	{/if}

	<!-- {$i18n.t('New Folder')} -->
	<!-- {$i18n.t('Pinned')} -->

	{#if visible || !$mobile}
		<div
			bind:this={navElement}
			id={visible ? 'sidebar' : undefined}
			role="navigation"
			aria-label={$i18n.t('Chat history')}
			aria-hidden={!$showSidebar}
			inert={!$showSidebar}
			class="qy-shell-sidebar h-screen max-h-[100dvh] min-h-screen select-none {$mobile
				? visible
					? 'bg-base-50 dark:bg-base-950 z-50'
					: 'bg-transparent z-0 pointer-events-none'
				: `bg-base-50 dark:bg-base-950 z-50 ${$showSidebar ? '' : 'pointer-events-none'}`} shrink-0 text-base-700 dark:text-base-300 text-[0.8125rem] leading-5 fixed top-0 left-0 overflow-x-hidden"
			style={$mobile
				? `${panelStyle} --sidebar-width: ${mobileWidth}px;`
				: `width: ${$showSidebar ? 'var(--sidebar-width)' : '0'}; transition: width 250ms cubic-bezier(0.22, 1, 0.36, 1);`}
			data-state={$showSidebar}
		>
			<div
				class="qy-shell-sidebar-body my-auto flex flex-col justify-between h-screen max-h-[100dvh] w-[var(--sidebar-width)] overflow-x-hidden scrollbar-hidden z-50 border-e border-base-50 dark:border-base-850/30"
			>
				<div
					class="qy-shell-sidebar-head sidebar {$mobile
						? 'px-0.75 pt-1 pb-1 -mb-2'
						: 'px-1 pt-0.5 pb-0.5'} flex shrink-0 items-center justify-between gap-1 text-base-600 dark:text-base-400 sticky top-0 z-10"
				>
					<a class="qy-shell-brand no-drag-region" href="/" on:click={closeMobileSidebar}>
						<span class="qy-shell-brand-mark">
							<QiyueBrandMark className="size-5" />
						</span>
						<span class="qy-shell-brand-text">
							<span class="qy-shell-brand-name">{copy('栖页', 'Qiyue')}</span>
							<span class="qy-shell-brand-sub">{copy('学习空间', 'Study space')}</span>
						</span>
					</a>

					<div class="flex shrink-0 items-center gap-0.5">
						<Tooltip content={$i18n.t('Search')} placement="bottom">
							<button
								type="button"
								data-testid="workspace-search-trigger"
								class="qy-shell-icon-btn flex size-[1.875rem] cursor-pointer justify-center items-center rounded-lg transition"
								aria-label={$i18n.t('Search')}
								on:click={openWorkspaceSearch}
							>
								<SearchIcon className="size-4" strokeWidth="1.5" />
							</button>
						</Tooltip>
						{#if $config?.features?.enable_notifications}<InboxButton
								onClose={() => inboxHost.close()}
							/>{/if}
						<Tooltip
							content={$showSidebar ? $i18n.t('Close Sidebar') : $i18n.t('Open Sidebar')}
							placement="bottom"
						>
							<button
								bind:this={closeSidebarButton}
								class="qy-shell-icon-btn flex size-[1.875rem] justify-center items-center rounded-lg transition {isWindows
									? 'cursor-pointer'
									: 'cursor-[w-resize]'}"
								on:click={async () => {
									showSidebar.set(!$showSidebar);
									await tick();
									openSidebarButton?.focus();
								}}
								aria-label={$showSidebar ? $i18n.t('Close Sidebar') : $i18n.t('Open Sidebar')}
							>
								<div class=" self-center">
									<Sidebar className="size-4" />
								</div>
							</button>
						</Tooltip>
					</div>

					<div
						class="{!inboxOpened && scrollTop > 0
							? 'visible'
							: 'invisible'} sidebar-bg-gradient-to-b bg-linear-to-b from-base-50 dark:from-base-950 to-transparent from-50% pointer-events-none absolute inset-0 -z-10 -mb-6"
					></div>
				</div>

				{#if $config?.features?.enable_notifications}
					{#key $user?.id}
						<InboxPanel
							bind:this={inboxPanel}
							active={inboxOpened}
							onClose={() => void inboxHost.close()}
							onSelect={(item) => inboxHost.select(item)}
						/>
					{/key}
				{/if}

				<div
					class="relative flex flex-col flex-1 overflow-y-auto scrollbar-hidden space-y-1.5 {$mobile
						? 'pt-1.5'
						: ''} pb-2.5"
					style:display={inboxOpened ? 'none' : undefined}
					on:scroll={(e) => {
						if (e.target.scrollTop === 0) {
							scrollTop = 0;
						} else {
							scrollTop = e.target.scrollTop;
						}
					}}
				>
					<nav class="qy-shell-nav" aria-label={copy('主导航', 'Primary navigation')}>
						<div class="qy-shell-nav-label">{copy('导航', 'Navigate')}</div>

						<a
							id="sidebar-home-button"
							class="qy-shell-nav-item"
							href="/"
							draggable="false"
							on:click={closeMobileSidebar}
							aria-label={copy('工作台', 'Home')}
							aria-current={homeActive ? 'page' : undefined}
						>
							<div class="self-center flex size-4 shrink-0 items-center justify-center">
								<HomeIcon className="size-4" strokeWidth="1.5" />
							</div>
							<div class="flex flex-1 self-center">
								<div class=" self-center text-[0.8125rem] leading-5">{copy('工作台', 'Home')}</div>
							</div>
						</a>

						<div id="pinned-menu-items-list">
							{#each shellNavItems as itemId (itemId)}
								{@const meta = getMenuItemMeta(itemId)}
								{#if meta && isMenuItemVisible(itemId)}
									<div data-id={itemId}>
										<a
											id="sidebar-{itemId}-button"
											class="qy-shell-nav-item"
											href={meta.href}
											aria-current={isNavActive(meta.href) ? 'page' : undefined}
											on:click={itemClickHandler}
											draggable="true"
											aria-label={$i18n.t(meta.label)}
										>
											<div class="self-center flex size-4 shrink-0 items-center justify-center">
												{#if itemId === 'notes'}
													<NotesIcon className="size-4" strokeWidth="1.5" />
												{:else if itemId === 'recordings'}
													<MicIcon className="size-4" strokeWidth="1.5" />
												{:else if itemId === 'workspace'}
													<WorkspaceIcon className="size-4" strokeWidth="1.5" />
												{/if}
											</div>

											<div class="flex self-center">
												<div class=" self-center text-[0.8125rem] leading-5">
													{$i18n.t(meta.label)}
												</div>
											</div>
										</a>
									</div>
								{/if}
							{/each}
						</div>

						<a
							id="sidebar-new-chat-button"
							class="qy-shell-nav-item qy-shell-nav-chat"
							href="/?chat=1"
							draggable="false"
							on:click={newChatHandler}
							aria-current={isNavActive('/?chat=1') ? 'page' : undefined}
							aria-label={$i18n.t('New Chat')}
						>
							<div class="self-center flex size-4 shrink-0 items-center justify-center">
								<EditPencilIcon className="size-4" strokeWidth="1.5" />
							</div>

							<div class="flex flex-1 self-center">
								<div class=" self-center text-[0.8125rem] leading-5">{copy('对话', 'Chat')}</div>
							</div>

							<HotkeyHint name="newChat" className=" hover-reveal " />
						</a>
					</nav>

					{#if $visiblePinnedModels.length > 0}
						<SidebarSection
							id="sidebar-models"
							bind:open={showPinnedModels}
							name={$i18n.t('Models')}
							dragAndDrop={false}
						>
							<PinnedModelList bind:selectedChatId {shiftKey} />
						</SidebarSection>
					{/if}

					{#if ($config?.features?.enable_notes ?? false) && ($user?.role === 'admin' || ($user?.permissions?.features?.notes ?? true)) && $pinnedNotes.length > 0}
						<SidebarSection
							id="sidebar-pinned-notes"
							bind:open={showPinnedNotes}
							name={$i18n.t('Notes')}
							dragAndDrop={false}
							onAdd={async () => {
								const note = await createNoteHandler('New Note');
								if (note) {
									if (!openSidebarPage(`/notes/${note.id}?edit=1`, note.title)) goto(`/notes/${note.id}?edit=1`);
								}
							}}
							onAddLabel={$i18n.t('New Note')}
						>
							<PinnedNoteList bind:selectedChatId />
						</SidebarSection>
					{/if}
				</div>

				<div class="qy-shell-foot sidebar">
					<div class="qy-shell-foot-actions">
						<div class="qy-shell-appearance" data-qy-shell-appearance>
							<Appearance />
						</div>
						<ShellLayoutMenu compact />
						<button
							type="button"
							class="qy-shell-tool-btn is-compact"
							aria-label={$i18n.t('Settings')}
							title={$i18n.t('Settings')}
							on:click={() => {
								showSettings.set(true);
								if ($mobile) showSidebar.set(false);
							}}
						>
							<SettingsIcon className="size-4" strokeWidth="1.5" />
						</button>
					</div>
					<div class="flex flex-col">
						{#if $user !== undefined && $user !== null}
							<UserMenu
								role={$user?.role}
								profile={$config?.features?.enable_user_status ?? true}
								className="w-[calc(var(--sidebar-width)-1rem)]"
							>
								<button
									type="button"
									class="qy-shell-user-btn flex items-center rounded-xl py-1.5 px-1.5 w-full hover:bg-base-100 dark:hover:bg-base-900 transition"
									aria-label={$i18n.t('User menu')}
								>
									<div class=" self-center mr-3 relative flex-shrink-0">
										<img
											src={`${WEBUI_API_BASE_URL}/users/${$user?.id}/profile/image`}
											class="size-5.5 object-cover rounded-full"
											alt={$i18n.t('Open User Profile Menu')}
											aria-label={$i18n.t('Open User Profile Menu')}
										/>

										{#if $config?.features?.enable_user_status}
											<div class="absolute -bottom-0.5 -right-0.5">
												<span class="relative flex size-2.5">
													<span
														class="relative inline-flex size-2.5 rounded-full {true
															? 'bg-green-500'
															: 'bg-base-300 dark:bg-base-700'} border-2 border-base-0 dark:border-base-900"
													></span>
												</span>
											</div>
										{/if}
									</div>
									<div class=" self-center font-normal truncate">{$user?.name}</div>
								</button>
							</UserMenu>
						{/if}
					</div>

					<a class="qy-shell-attribution no-drag-region" href="/?chat=1" on:click={newChatHandler}>
						<!-- LICENSE covers this Open WebUI sidebar logo.
					Do not alter, remove, obscure, or replace it except as LICENSE permits:
					https://docs.openwebui.com/license. -->
						<img
							crossorigin="anonymous"
							src="{WEBUI_BASE_URL}/static/favicon.png"
							class="sidebar-new-chat-icon"
							alt=""
						/>
						<!-- LICENSE covers this Open WebUI sidebar name.
					Do not alter, remove, obscure, or replace it except as LICENSE permits:
					https://docs.openwebui.com/license. -->
						<span id="sidebar-webui-name">{$WEBUI_NAME}</span>
					</a>
				</div>
			</div>
		</div>

		{#if !$mobile && visible}
			<div
				class="relative flex items-center justify-center group border-r border-base-50 dark:border-base-850/30 hover:border-base-200 dark:hover:border-base-800 transition z-20 bg-transparent p-0 appearance-none"
				id="sidebar-resizer"
				on:pointerdown={resizeStartHandler}
				on:keydown={resizeKeyHandler}
				role="separator"
				tabindex="0"
				aria-label={$i18n.t('Resize panel')}
				aria-orientation="vertical"
				aria-valuenow={$sidebarWidth}
				aria-valuemin={MIN_WIDTH}
				aria-valuemax={MAX_WIDTH}
			>
				<div
					class=" absolute -left-1.5 -right-1.5 -top-0 -bottom-0 z-20 cursor-col-resize bg-transparent"
					style="touch-action: none;"
				></div>
			</div>
		{/if}
	{/if}
</MobileSwipePanel>

<SearchModal bind:show={$showSearch} />

<style>
	@media (max-width: 767px) {
		#sidebar {
			will-change: transform;
			touch-action: pan-y;
		}
	}

	.qy-rail-appearance :global(button.qy-ap-trigger) {
		width: 30px;
		min-width: 30px;
		height: 30px;
		min-height: 30px;
		padding: 0;
		border-radius: 9px;
	}

	.qy-rail-appearance :global(.qy-ap-trigger-label),
	.qy-rail-appearance :global(.qy-ap-trigger-dots) {
		display: none;
	}
</style>
