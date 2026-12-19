<script lang="ts">
	import english from '$lib/i18n/locales/en-US/translation.json';
	import {
		buildSettingsSearchIndex,
		searchSettingsTabs,
		type SettingsTab
	} from '$lib/utils/settings-search';
	import { getContext, tick } from 'svelte';
	import type { Writable } from 'svelte/store';
	import { toast } from 'svelte-sonner';
	import { config, mobile, settings, user, visibleControls } from '$lib/stores';
	import type { SettingsModalRequest } from '$lib/stores';
	import { getUserSettings, updateUserSettings } from '$lib/apis/users';
	import { getBackendConfig, getModels as _getModels } from '$lib/apis';
	import { qyShellTheme } from '$lib/utils/qy-shell-theme';

	import Modal from '../common/Modal.svelte';
	import SettingsTabRail from './SettingsTabRail.svelte';
	import './Settings/qiyue-settings.css';
	import Account from './Settings/Account.svelte';
	import About from './Settings/About.svelte';
	import General from './Settings/General.svelte';
	import Interface from './Settings/Interface.svelte';
	import AppearanceSettings from '$lib/components/appearance/AppearanceSettings.svelte';
	import AppearanceEditor from '$lib/components/appearance/AppearanceEditor.svelte';
	import Notifications from './Settings/Notifications.svelte';
	import Shortcuts from './Settings/Shortcuts.svelte';
	import Audio from './Settings/Audio.svelte';
	import DataControls from './Settings/DataControls.svelte';
	import Usage from './Settings/Usage.svelte';
	import ArchivedChats from './Settings/ArchivedChats.svelte';
	import { supportsChatArchive } from '$lib/utils/slim';
	import Personalization from './Settings/Personalization.svelte';
	import Search from '../icons/Search.svelte';
	import ChevronRight from '../icons/ChevronRight.svelte';
	import DatabaseSettings from '../icons/DatabaseSettings.svelte';
	import SettingsAlt from '../icons/SettingsAlt.svelte';
	import UserCircle from '../icons/UserCircle.svelte';
	import SoundHigh from '../icons/SoundHigh.svelte';
	import InfoCircle from '../icons/InfoCircle.svelte';
	import Face from '../icons/Face.svelte';
	import AppNotification from '../icons/AppNotification.svelte';
	import AdjustmentsHorizontal from '../icons/AdjustmentsHorizontal.svelte';
	import ArchiveBox from '../icons/ArchiveBox.svelte';
	import ChevronLeft from '../icons/ChevronLeft.svelte';
	import Keyboard from '../icons/Keyboard.svelte';
	import UsageIcon from '../icons/UsageIcon.svelte';
	import AdminTabIcon from '$lib/components/admin/Settings/AdminTabIcon.svelte';
	import AdminAuthentication from '$lib/components/admin/Settings/Authentication.svelte';
	import AdminConnections from '$lib/components/admin/Settings/Connections.svelte';
	import Connections from './Settings/Connections.svelte';
	import AdminDocuments from '$lib/components/admin/Settings/Documents.svelte';
	import AdminInterface from '$lib/components/admin/Settings/Interface.svelte';
	import AdminAudio from '$lib/components/admin/Settings/Audio.svelte';
	import ServiceDispatchSettings from '$lib/components/admin/Settings/ServiceDispatchSettings.svelte';

	const i18n: Writable<any> = getContext('i18n');

	export let show: boolean | string | SettingsModalRequest = false;
	let modalShow = false;
	let lastShow: boolean | string | SettingsModalRequest = false;
	let tabState: Record<string, unknown> | null = null;
	let personalUiSettings: Record<string, any> = {};
	// Reading and appearance settings lead the panel, so that is the tab a
	// plain "open settings" lands on (and the first one visible on phones).
	const DEFAULT_TAB = 'appearance';

	const mergeUiSettings = (defaults: Record<string, any>, userSettings: Record<string, any>) => {
		const merged = { ...defaults };
		for (const [key, value] of Object.entries(userSettings)) {
			const defaultValue = merged[key];
			merged[key] =
				defaultValue &&
				value &&
				typeof defaultValue === 'object' &&
				typeof value === 'object' &&
				!Array.isArray(defaultValue) &&
				!Array.isArray(value)
					? mergeUiSettings(defaultValue, value)
					: value;
		}
		return merged;
	};

	const loadPersonalUiSettings = async () => {
		const userSettings = await getUserSettings(localStorage.token, true).catch((error) => {
			console.error(error);
			return null;
		});
		personalUiSettings =
			userSettings?.ui && typeof userSettings.ui === 'object' && !Array.isArray(userSettings.ui)
				? userSettings.ui
				: {};
	};

	$: if (show !== lastShow) {
		lastShow = show;
		search = '';
		showSearch = false;
		if (show && typeof show === 'object') {
			selectedTab = show.tab;
			tabState = show.state ?? null;
			show = true;
			lastShow = true;
			modalShow = true;
			loadPersonalUiSettings();
		} else if (typeof show === 'string') {
			selectedTab = show;
			show = true;
			lastShow = true;
			modalShow = true;
			loadPersonalUiSettings();
		} else {
			modalShow = show;
			if (show) {
				loadPersonalUiSettings();
			}
			if (!show) {
				selectedTab = DEFAULT_TAB;
				tabState = null;
			}
		}
	}

	$: if (!modalShow && show !== false) {
		show = false;
		search = '';
		showSearch = false;
		lastShow = false;
		selectedTab = DEFAULT_TAB;
		tabState = null;
	}

	const isAdminTab = (tabId: string) => tabId.startsWith('admin:');
	const adminTabSegment = (tabId: string) => tabId.replace('admin:', '');
	const adminTabPanelId = (tabId: string) => `tab-${tabId.replace(':', '-')}`;
	let personalSettingGroups: Record<string, string> = {};
	let adminSettingGroups: Record<string, string> = {};

	$: personalSettingGroups = {
		appearance: $i18n.t('Experience'),
		interface: $i18n.t('Experience'),
		general: $i18n.t('Experience'),
		connections: $i18n.t('Services'),
		notifications: $i18n.t('Preferences'),
		shortcuts: $i18n.t('Preferences'),
		personalization: $i18n.t('Preferences'),
		audio: $i18n.t('Preferences'),
		data_controls: $i18n.t('Data'),
		usage: $i18n.t('Data'),
		archived_chats: $i18n.t('Data'),
		account: $i18n.t('Profile'),
		about: $i18n.t('Profile')
	};
	$: adminSettingGroups = {
		'admin:general': $i18n.t('System'),
		'admin:authentication': $i18n.t('System'),
		'admin:interface': $i18n.t('System'),
		'admin:connections': $i18n.t('AI'),
		'admin:models': $i18n.t('AI'),
		'admin:subagents': $i18n.t('AI'),
		'admin:integrations': $i18n.t('Tools'),
		'admin:documents': $i18n.t('Tools'),
		'admin:audio': $i18n.t('Tools'),
		'admin:services': $i18n.t('Tools'),
		'admin:images': $i18n.t('Tools'),
		'admin:web': $i18n.t('Tools'),
		'admin:code-execution': $i18n.t('Tools'),
		'admin:pipelines': $i18n.t('Tools'),
		'admin:analytics': $i18n.t('Quality'),
		'admin:db': $i18n.t('Data')
	};
	const settingGroupTitle = (tabId: string) =>
		(isAdminTab(tabId) ? adminSettingGroups[tabId] : personalSettingGroups[tabId]) ??
		$i18n.t('General');
	const shouldShowSettingGroup = (tabIds: string[], index: number) =>
		index === 0 || settingGroupTitle(tabIds[index]) !== settingGroupTitle(tabIds[index - 1]);
	// Code Execution and Pipelines are kept for existing setups, so they sit behind a closed
	// "Legacy" row at the end of Tools. It opens on click, when one of them gets selected, or
	// while searching.
	const legacyAdminTabs: string[] = [];
	let showLegacyTabs = false;
	let appearanceEditorOpen = false;
	// One close path for the back button, Escape, the scrim and the parent store.
	const closeSettings = () => {
		appearanceEditorOpen = false;
		modalShow = false;
		show = false;
	};
	// Open once when a legacy tab becomes selected, but leave it collapsible afterwards.
	$: if (legacyAdminTabs.includes(selectedTab)) showLegacyTabs = true;
	$: legacyTabsOpen = showLegacyTabs || search.trim() !== '';
	const settingGroupHeadingClass = (first: boolean) =>
		`qy-settings-group-title ${first ? 'is-first' : ''}`;

	let allSettings: SettingsTab[];
	$: allSettings = [
		{
			id: 'appearance',
			titleKey: 'settings.personal.appearance.title',
			title: $i18n.t('Appearance & reading'),
			searchPrefixes: ['settings.personal.appearance.', 'appearance', 'wallpaper', 'glass'],
			keywords: [
				'appearance',
				'reading',
				'theme',
				'wallpaper',
				'glass',
				'font',
				'外观',
				'阅读',
				'壁纸',
				'主题',
				'字体',
				'字号',
				'配色',
				'纸张'
			]
		},
		{
			id: 'interface',
			titleKey: 'settings.personal.interface.title',
			title: $i18n.t('settings.personal.interface.title'),
			searchPrefixes: ['settings.personal.interface.'],
			keywords: ['interface', 'ui', 'scale', 'language', '界面', '缩放', '语言', '布局', '字号']
		},
		{
			id: 'general',
			titleKey: 'settings.personal.general.title',
			title: $i18n.t('settings.personal.general.title'),
			searchPrefixes: ['settings.personal.general.'],
			keywords: ['general', 'model', 'system prompt', 'parameters', '通用', '模型', '系统提示词', '参数']
		},
		{
			id: 'connections',
			titleKey: 'settings.admin.modelConnections.title',
			title: $i18n.t('settings.admin.modelConnections.title'),
			searchPrefixes: [
				'settings.admin.modelConnections.',
				'settings.personal.connections.',
				'settings.admin.connections.'
			],
			keywords: [
				'model connections',
				'connections',
				'providers',
				'models',
				'模型连接',
				'连接',
				'供应商',
				'模型'
			]
		},
		{
			id: 'notifications',
			titleKey: 'settings.personal.notifications.title',
			title: $i18n.t('settings.personal.notifications.title'),
			searchPrefixes: ['settings.personal.notifications.'],
			keywords: ['notifications', 'alerts', '通知', '提醒']
		},
		{
			id: 'shortcuts',
			titleKey: 'settings.personal.shortcuts.title',
			title: $i18n.t('settings.personal.shortcuts.title'),
			searchPrefixes: ['settings.personal.shortcuts.'],
			keywords: ['shortcuts', 'keyboard', 'hotkeys', '快捷键', '键盘']
		},
		{
			id: 'personalization',
			titleKey: 'settings.personal.personalization.title',
			title: $i18n.t('settings.personal.personalization.title'),
			searchPrefixes: ['settings.personal.personalization.'],
			keywords: ['personalization', 'memories', '个性化', '记忆']
		},
		{
			id: 'audio',
			titleKey: 'settings.personal.audio.title',
			title: $i18n.t('settings.personal.audio.title'),
			searchPrefixes: ['settings.personal.audio.'],
			keywords: ['audio', 'voice', 'speech', 'tts', 'stt', '录音', '语音', '朗读']
		},
		{
			id: 'data_controls',
			titleKey: 'settings.personal.dataControls.title',
			title: $i18n.t('settings.personal.dataControls.title'),
			searchPrefixes: ['settings.personal.dataControls.'],
			keywords: ['data controls', 'import', 'export', 'delete', '数据', '导入', '导出', '删除']
		},
		{
			id: 'usage',
			titleKey: 'settings.personal.usage.title',
			title: $i18n.t('settings.personal.usage.title'),
			searchPrefixes: ['settings.personal.usage.'],
			keywords: ['usage', 'stats', '统计', '用量']
		},
		{
			id: 'archived_chats',
			titleKey: 'settings.personal.archivedChats.title',
			title: $i18n.t('settings.personal.archivedChats.title'),
			searchPrefixes: ['settings.personal.archivedChats.'],
			keywords: ['archived chats', 'archive', '归档', '已归档']
		},
		{
			id: 'account',
			titleKey: 'settings.personal.account.title',
			title: $i18n.t('settings.personal.account.title'),
			searchPrefixes: ['settings.personal.account.'],
			keywords: ['account', 'profile', 'password', 'api key', '账户', '个人资料', '密码', '密钥']
		},
		{
			id: 'about',
			titleKey: 'settings.personal.about.title',
			title: $i18n.t('settings.personal.about.title'),
			searchPrefixes: ['settings.personal.about.'],
			keywords: ['about', 'version', 'update', '关于', '版本', '更新']
		}
	];
	let adminSettings: SettingsTab[];
	$: adminSettings = [
		{
			id: 'admin:authentication',
			titleKey: 'settings.admin.authentication.title',
			title: $i18n.t('settings.admin.authentication.title'),
			searchPrefixes: ['settings.admin.authentication.']
		},
		{
			id: 'admin:interface',
			titleKey: 'settings.admin.interface.title',
			title: $i18n.t('settings.admin.interface.title'),
			searchPrefixes: ['settings.admin.interface.', 'settings.personal.general.parameters.']
		},
		{
			id: 'admin:connections',
			titleKey: 'settings.admin.connections.title',
			title: $i18n.t('settings.admin.connections.title'),
			searchPrefixes: ['settings.admin.connections.']
		},
		{
			id: 'admin:documents',
			titleKey: 'settings.admin.documents.title',
			title: $i18n.t('settings.admin.documents.title'),
			searchPrefixes: ['settings.admin.documents.']
		},
		{
			id: 'admin:audio',
			titleKey: 'settings.admin.audio.title',
			title: $i18n.t('settings.admin.audio.title'),
			searchPrefixes: ['settings.admin.audio.']
		},
		{
			id: 'admin:services',
			titleKey: 'settings.admin.services.title',
			title: $i18n.t('settings.admin.services.title'),
			searchPrefixes: ['settings.admin.services.']
		}
	];
	let availableSettings: SettingsTab[] = [];
	let filteredSettings: string[] = [];
	let filteredPersonalSettings: string[] = [];
	let filteredAdminSettings: string[] = [];

	let search = '';
	let showSearch = false;
	let searchInput: HTMLInputElement;
	let searchButton: HTMLButtonElement;
	let englishRequested = false;
	$: if (modalShow && !englishRequested) {
		englishRequested = true;
		$i18n.loadLanguages('en-US').catch((error: unknown) => {
			console.error(error);
		});
	}

	const getAvailableSettings = (personalTabs: SettingsTab[], administratorTabs: SettingsTab[]) => {
		const personalSettings = personalTabs.filter((tab) => {
			if (tab.id === 'interface') {
				return $user?.role === 'admin' || ($user?.permissions?.settings?.interface ?? true);
			}

			if (tab.id === 'audio') {
				return (
					$user?.role === 'admin' ||
					($user?.permissions?.chat?.stt ?? true) ||
					($user?.permissions?.chat?.tts ?? true) ||
					($user?.permissions?.chat?.call ?? true)
				);
			}

			if (tab.id === 'usage') {
				return $visibleControls['settings.usage'];
			}

			if (tab.id === 'archived_chats') {
				return supportsChatArchive($config);
			}

			if (tab.id === 'personalization') {
				return (
					$config?.features?.enable_memories &&
					($user?.role === 'admin' || ($user?.permissions?.features?.memories ?? true))
				);
			}

			return true;
		});

		return (
			$user?.role === 'admin' ? [...personalSettings, ...administratorTabs] : personalSettings
		).filter(
			(tab) => tab.id !== 'admin:analytics' || ($config?.features?.enable_admin_analytics ?? true)
		);
	};

	$: searchIndex = buildSettingsSearchIndex(availableSettings, english, $i18n, {
		user: $user,
		config: $config
	});
	$: filteredSettings = searchSettingsTabs(searchIndex, search);
	$: filteredPersonalSettings = filteredSettings.filter((id) => !isAdminTab(id));
	$: filteredAdminSettings = filteredSettings.filter(isAdminTab);

	const selectTab = (id: string) => {
		if (!availableSettings.some((tab) => tab.id === id)) return;
		selectedTab = id;
	};

	const toggleSearch = async () => {
		showSearch = !(showSearch || search);
		if (!showSearch) search = '';
		await tick();
		(showSearch ? searchInput : searchButton)?.focus();
	};

	const searchKeydown = (event: KeyboardEvent) => {
		if (event.key === 'Escape' && (search || $mobile)) {
			event.preventDefault();
			event.stopPropagation();
			if (search) search = '';
			else toggleSearch();
		} else if (event.key === 'Enter') {
			event.preventDefault();
			if (filteredSettings.length) selectTab(filteredSettings[0]);
		}
	};

	const saveSettings = async (updated: Record<string, any>) => {
		const saved = await updateUserSettings(localStorage.token, {
			ui: updated
		}).catch((error) => {
			toast.error(`${error}`);
			throw error;
		});
		personalUiSettings =
			saved?.ui && typeof saved.ui === 'object' && !Array.isArray(saved.ui) ? saved.ui : {};
		await settings.set(
			mergeUiSettings($config?.ui?.default_interface_settings ?? {}, personalUiSettings)
		);
	};

	const getModels = async () => {
		return await _getModels(localStorage.token);
	};

	const adminConfigSaveHandler = async () => {
		toast.success($i18n.t('Settings saved successfully!'));
		await tick();
		await config.set(await getBackendConfig());
	};

	const tabButtonClass = (active: boolean) => `qy-settings-tab ${active ? 'is-active' : ''}`;

	let selectedTab = DEFAULT_TAB;

	$: if ($user?.role !== 'admin' && isAdminTab(selectedTab)) {
		selectedTab = DEFAULT_TAB;
	}

	$: if (
		$config &&
		$user &&
		availableSettings.length &&
		!availableSettings.some((tab) => tab.id === selectedTab)
	) {
		selectedTab = DEFAULT_TAB;
	}

	$: if ($config && $user) {
		availableSettings = getAvailableSettings(allSettings, adminSettings);
	}
</script>

<Modal
	size="full"
	containerClassName="p-3 sm:p-4 lg:p-6"
	className="qy-settings-modal-shell h-[calc(100dvh-1.5rem)] sm:h-[calc(100dvh-2rem)] lg:h-[calc(100dvh-3rem)] flex rounded-3xl overflow-hidden"
	ariaLabel={$i18n.t('Settings')}
	bind:show={modalShow}
	onRequestClose={closeSettings}
>
	<div class="qy-settings-panel" use:qyShellTheme>
		<nav id="settings-tabs-container" class="qy-settings-nav" aria-label={$i18n.t('Settings')}>
			<div class="qy-settings-nav-head">
				<button
					class="qy-settings-back"
					type="button"
					data-testid="settings-back"
					on:click={closeSettings}
				>
					<ChevronLeft className="size-3.5" strokeWidth="2" />
					<span>{$i18n.t('Back')}</span>
				</button>
				<span class="qy-settings-nav-title">{$i18n.t('Settings')}</span>
				<button
					bind:this={searchButton}
					type="button"
					class="qy-settings-search-toggle"
					aria-label={$i18n.t('Search')}
					aria-expanded={showSearch || !!search}
					aria-controls="search-input-settings-modal"
					on:click={toggleSearch}
				>
					<Search className="size-4" strokeWidth="1.7" />
				</button>
			</div>

			{#if !$mobile || showSearch || search}
				<div class="qy-settings-search-field">
					<Search className="size-3.5 shrink-0" strokeWidth="1.7" />
					<label class="sr-only" for="search-input-settings-modal">{$i18n.t('Search')}</label>
					<input
						bind:this={searchInput}
						data-settings-search
						class="qy-settings-search-input"
						bind:value={search}
						id="search-input-settings-modal"
						on:keydown={searchKeydown}
						placeholder={$i18n.t('Search')}
					/>
				</div>
			{/if}

			<div class="sr-only" role="status" aria-live="polite">
				{search
					? filteredSettings.length
						? $i18n.t('Matching tabs: {{count}}', { count: filteredSettings.length })
						: $i18n.t('No matches')
					: ''}
			</div>

			<SettingsTabRail
				previousLabel={$i18n.t('Previous')}
				nextLabel={$i18n.t('Next')}
				selectedId={selectedTab}
			>
				<span class="qy-settings-section-title qy-settings-section-title--personal">
					{$i18n.t('Personal')}
				</span>

				{#if filteredPersonalSettings.length > 0}
					<div role="tablist" aria-label={$i18n.t('Personal')} class="contents">
						{#each filteredPersonalSettings as tabId, index (tabId)}
							{#if shouldShowSettingGroup(filteredPersonalSettings, index)}
								<span class={settingGroupHeadingClass(index === 0)}>
									{settingGroupTitle(tabId)}
								</span>
							{/if}

							{#if tabId === 'connections'}
								<button
									type="button"
									role="tab"
									aria-controls="tab-connections"
									aria-selected={selectedTab === 'connections'}
									data-testid="settings-tab-connections"
									class={tabButtonClass(selectedTab === 'connections')}
									on:click={() => {
										selectTab('connections');
									}}
								>
									<AdjustmentsHorizontal className="size-3.5 shrink-0" strokeWidth="2" />
									<span>{$i18n.t('settings.admin.modelConnections.title')}</span>
								</button>
							{:else if tabId === 'general'}
								<button
									type="button"
									role="tab"
									aria-controls="tab-general"
									aria-selected={selectedTab === 'general'}
									data-testid="settings-tab-general"
									class={tabButtonClass(selectedTab === 'general')}
									on:click={() => {
										selectTab('general');
									}}
								>
									<SettingsAlt className="size-3.5 shrink-0" strokeWidth="2" />
									<span>{$i18n.t('settings.personal.general.title')}</span>
								</button>
							{:else if tabId === 'interface'}
								<button
									type="button"
									role="tab"
									aria-controls="tab-interface"
									aria-selected={selectedTab === 'interface'}
									data-testid="settings-tab-interface"
									class={tabButtonClass(selectedTab === 'interface')}
									on:click={() => {
										selectTab('interface');
									}}
								>
									<AdjustmentsHorizontal className="size-3.5 shrink-0" strokeWidth="2" />
									<span>{$i18n.t('settings.personal.interface.title')}</span>
								</button>
							{:else if tabId === 'appearance'}
								<button
									type="button"
									role="tab"
									aria-controls="tab-appearance"
									aria-selected={selectedTab === 'appearance'}
									data-testid="settings-tab-appearance"
									class={tabButtonClass(selectedTab === 'appearance')}
									on:click={() => {
										selectTab('appearance');
									}}
								>
									<AdjustmentsHorizontal className="size-3.5 shrink-0" strokeWidth="2" />
									<span>{$i18n.t('Appearance & reading')}</span>
								</button>
							{:else if tabId === 'notifications'}
								<button
									type="button"
									role="tab"
									aria-controls="tab-notifications"
									aria-selected={selectedTab === 'notifications'}
									data-testid="settings-tab-notifications"
									class={tabButtonClass(selectedTab === 'notifications')}
									on:click={() => {
										selectTab('notifications');
									}}
								>
									<AppNotification className="size-3.5 shrink-0" strokeWidth="2" />
									<span>{$i18n.t('settings.personal.notifications.title')}</span>
								</button>
							{:else if tabId === 'shortcuts'}
								<button
									type="button"
									role="tab"
									aria-controls="tab-shortcuts"
									aria-selected={selectedTab === 'shortcuts'}
									data-testid="settings-tab-shortcuts"
									class={tabButtonClass(selectedTab === 'shortcuts')}
									on:click={() => {
										selectTab('shortcuts');
									}}
								>
									<Keyboard className="size-3.5 shrink-0" strokeWidth="2" />
									<span>{$i18n.t('settings.personal.shortcuts.title')}</span>
								</button>
							{:else if tabId === 'personalization'}
								<button
									type="button"
									role="tab"
									aria-controls="tab-personalization"
									aria-selected={selectedTab === 'personalization'}
									data-testid="settings-tab-personalization"
									class={tabButtonClass(selectedTab === 'personalization')}
									on:click={() => {
										selectTab('personalization');
									}}
								>
									<Face className="size-3.5 shrink-0" strokeWidth="2" />
									<span>{$i18n.t('settings.personal.personalization.title')}</span>
								</button>
							{:else if tabId === 'audio'}
								<button
									type="button"
									role="tab"
									aria-controls="tab-audio"
									aria-selected={selectedTab === 'audio'}
									data-testid="settings-tab-audio"
									class={tabButtonClass(selectedTab === 'audio')}
									on:click={() => {
										selectTab('audio');
									}}
								>
									<SoundHigh className="size-3.5 shrink-0" strokeWidth="2" />
									<span>{$i18n.t('settings.personal.audio.title')}</span>
								</button>
							{:else if tabId === 'data_controls'}
								<button
									type="button"
									role="tab"
									aria-controls="tab-data-controls"
									aria-selected={selectedTab === 'data_controls'}
									data-testid="settings-tab-data_controls"
									class={tabButtonClass(selectedTab === 'data_controls')}
									on:click={() => {
										selectTab('data_controls');
									}}
								>
									<DatabaseSettings className="size-3.5 shrink-0" strokeWidth="2" />
									<span>{$i18n.t('settings.personal.dataControls.title')}</span>
								</button>
							{:else if tabId === 'usage'}
								<button
									type="button"
									role="tab"
									aria-controls="tab-usage"
									aria-selected={selectedTab === 'usage'}
									data-testid="settings-tab-usage"
									class={tabButtonClass(selectedTab === 'usage')}
									on:click={() => {
										selectTab('usage');
									}}
								>
									<UsageIcon className="size-3.5 shrink-0" strokeWidth="2" />
									<span>{$i18n.t('settings.personal.usage.title')}</span>
								</button>
							{:else if tabId === 'archived_chats'}
								<button
									type="button"
									role="tab"
									aria-controls="tab-archived-chats"
									aria-selected={selectedTab === 'archived_chats'}
									data-testid="settings-tab-archived_chats"
									class={tabButtonClass(selectedTab === 'archived_chats')}
									on:click={() => {
										selectTab('archived_chats');
									}}
								>
									<ArchiveBox className="size-3.5 shrink-0" strokeWidth="2" />
									<span>{$i18n.t('settings.personal.archivedChats.title')}</span>
								</button>
							{:else if tabId === 'account'}
								<button
									type="button"
									role="tab"
									aria-controls="tab-account"
									aria-selected={selectedTab === 'account'}
									data-testid="settings-tab-account"
									class={tabButtonClass(selectedTab === 'account')}
									on:click={() => {
										selectTab('account');
									}}
								>
									<UserCircle className="size-3.5 shrink-0" strokeWidth="2" />
									<span>{$i18n.t('settings.personal.account.title')}</span>
								</button>
							{:else if tabId === 'about'}
								<button
									type="button"
									role="tab"
									aria-controls="tab-about"
									aria-selected={selectedTab === 'about'}
									data-testid="settings-tab-about"
									class={tabButtonClass(selectedTab === 'about')}
									on:click={() => {
										selectTab('about');
									}}
								>
									<InfoCircle className="size-3.5 shrink-0" strokeWidth="2" />
									<span>{$i18n.t('settings.personal.about.title')}</span>
								</button>
							{/if}
						{/each}
					</div>
				{/if}

				{#if $user?.role === 'admin' && filteredAdminSettings.length > 0}
					<div class="qy-settings-divider" aria-hidden="true"></div>
					<span class="qy-settings-section-title qy-settings-section-title--admin">
						{$i18n.t('Admin')}
					</span>

					<div role="tablist" aria-label={$i18n.t('Admin')} class="contents">
						{#each filteredAdminSettings as tabId, index (tabId)}
							{#if shouldShowSettingGroup(filteredAdminSettings, index)}
								<span class={settingGroupHeadingClass(index === 0)}>
									{settingGroupTitle(tabId)}
								</span>
							{/if}

							{@const tab = adminSettings.find((setting) => setting.id === tabId)}
							{@const legacy = legacyAdminTabs.includes(tabId)}
							{#if legacy && tabId === filteredAdminSettings.find( (id) => legacyAdminTabs.includes(id) )}
								<button
									type="button"
									aria-expanded={legacyTabsOpen}
									class="qy-settings-legacy-toggle"
									on:click={() => {
										showLegacyTabs = !showLegacyTabs;
									}}
								>
									<!-- Small chevron in an icon-sized slot, so the label lines up with the tabs. -->
									<span class="flex size-3.5 shrink-0 items-center justify-center">
										<ChevronRight
											className="size-2.5 transition-transform duration-75 {legacyTabsOpen
												? 'rotate-90'
												: ''}"
											strokeWidth="2.5"
										/>
									</span>
									<span>{$i18n.t('Legacy')}</span>
								</button>
							{/if}
							{#if tab && (!legacy || legacyTabsOpen)}
								<button
									type="button"
									role="tab"
									aria-controls={adminTabPanelId(tab.id)}
									aria-selected={selectedTab === tab.id}
									data-testid={`settings-tab-${tab.id}`}
									class="{tabButtonClass(selectedTab === tab.id)} {legacy ? 'is-legacy' : ''}"
									on:click={() => {
										selectTab(tab.id);
									}}
								>
									<AdminTabIcon id={adminTabSegment(tab.id)} className="size-3.5 shrink-0" strokeWidth="2" />
									<span>{tab.title}</span>
								</button>
							{/if}
						{/each}
					</div>
				{/if}

				{#if filteredSettings.length === 0}
					<div class="qy-settings-empty">
						{$i18n.t('No matches')}
					</div>
				{/if}
			</SettingsTabRail>
		</nav>

		<main class="qy-settings-content" data-testid="settings-content">
			<div
				class="settings-content-scroll qy-settings-content-scroll"
				id={isAdminTab(selectedTab) ? adminTabPanelId(selectedTab) : `tab-${selectedTab}`}
			>
				{#if selectedTab === 'connections'}
					<Connections />
				{:else if selectedTab === 'general'}
					<General
						{getModels}
						{saveSettings}
						on:save={() => {
							toast.success($i18n.t('Settings saved successfully!'));
						}}
					/>
				{:else if selectedTab === 'interface'}
					<Interface
						{saveSettings}
						personalSettingsValue={personalUiSettings}
						on:save={() => {
							toast.success($i18n.t('Settings saved successfully!'));
						}}
					/>
				{:else if selectedTab === 'appearance'}
					<AppearanceSettings onedit={() => (appearanceEditorOpen = true)} />
				{:else if selectedTab === 'notifications'}
					<Notifications {saveSettings} />
				{:else if selectedTab === 'shortcuts'}
					<Shortcuts {saveSettings} />
				{:else if selectedTab === 'personalization'}
					<Personalization
						{saveSettings}
						on:save={() => {
							toast.success($i18n.t('Settings saved successfully!'));
						}}
					/>
				{:else if selectedTab === 'audio'}
					<Audio
						{saveSettings}
						on:save={() => {
							toast.success($i18n.t('Settings saved successfully!'));
						}}
					/>
				{:else if selectedTab === 'data_controls'}
					<DataControls {saveSettings} />
				{:else if selectedTab === 'usage'}
					<Usage />
				{:else if selectedTab === 'archived_chats'}
					<ArchivedChats />
				{:else if selectedTab === 'account'}
					<Account
						saveHandler={() => {
							toast.success($i18n.t('Settings saved successfully!'));
						}}
					/>
				{:else if selectedTab === 'about'}
					<About />

				{:else if selectedTab === 'admin:authentication'}
					<AdminAuthentication />
				{:else if selectedTab === 'admin:connections'}
					<AdminConnections
						on:save={() => {
							toast.success($i18n.t('Settings saved successfully!'));
						}}
					/>




				{:else if selectedTab === 'admin:documents'}
					<AdminDocuments on:save={adminConfigSaveHandler} />



				{:else if selectedTab === 'admin:interface'}
					<AdminInterface
						saveHandler={() => {
							toast.success($i18n.t('Settings saved successfully!'));
						}}
					/>
				{:else if selectedTab === 'admin:audio'}
					<AdminAudio
						saveHandler={() => {
							toast.success($i18n.t('Settings saved successfully!'));
						}}
					/>
				{:else if selectedTab === 'admin:services'}
					<ServiceDispatchSettings />


				{/if}
			</div>
		</main>
	</div>

<AppearanceEditor
	open={appearanceEditorOpen}
	onclose={() => (appearanceEditorOpen = false)}
/>
</Modal>
