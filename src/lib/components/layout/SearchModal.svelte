<script lang="ts">
	import { getContext, onDestroy, onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { folders, mobile, settings, tags } from '$lib/stores';
	import { copyToClipboard } from '$lib/utils';
	import { qyShellTheme } from '$lib/utils/qy-shell-theme';
	import DropdownMenu from '$lib/components/common/DropdownMenu.svelte';
	import DropdownSub from '$lib/components/common/DropdownSub.svelte';
	import Check from '$lib/components/icons/Check.svelte';
	import ChevronRight from '$lib/components/icons/ChevronRight.svelte';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import Loader from '$lib/components/common/Loader.svelte';
	import {
		searchWorkspace,
		SearchRequestError,
		type SearchResult,
		type SearchScope,
		type SearchKind
	} from '$lib/apis/search';
	import Modal from '$lib/components/common/Modal.svelte';
	import Search from '$lib/components/icons/Search.svelte';
	import ChatBubble from '$lib/components/icons/ChatBubble.svelte';
	import Hashtag from '$lib/components/icons/Hashtag.svelte';
	import Document from '$lib/components/icons/Document.svelte';
	import DocumentPage from '$lib/components/icons/DocumentPage.svelte';
	import BookOpen from '$lib/components/icons/BookOpen.svelte';
	import Adjustments from '$lib/components/icons/AdjustmentsHorizontal.svelte';
	import XMark from '$lib/components/icons/XMark.svelte';
	import Eye from '$lib/components/icons/Eye.svelte';
	import ArrowLeft from '$lib/components/icons/ArrowLeft.svelte';
	import Pin from '$lib/components/icons/Pin.svelte';
	import Cloud from '$lib/components/icons/Cloud.svelte';
	import Mic from '$lib/components/icons/Mic.svelte';
	import HighlightedText from './Search/HighlightedText.svelte';
	import ChatPreview from './Sidebar/ChatPreview.svelte';
	import NotePreview from './Search/NotePreview.svelte';
	import KnowledgePreview from './Search/KnowledgePreview.svelte';
	import RecordingPreview from './Search/RecordingPreview.svelte';
	import PreviewMarkdown from './Search/PreviewMarkdown.svelte';
	import {
		groupSearchResults,
		isExtendedSearchKind,
		orderedSearchKinds,
		searchErrorKey,
		searchKindLabel,
		searchResultPath,
		searchResultTarget,
		resolveSearchTarget
	} from './Search/search-utils';
	import './Search/qiyue-search.css';

	const i18n: any = getContext('i18n');
	// Preserve translations from the former chat search and preview during extraction.
	// $i18n.t('Failed to load chat'); $i18n.t('Select a conversation to preview');
	export let show = false;
	export let onClose = () => {};
	export let kind: 'all' | SearchKind = 'all';
	export let scope = '';
	let query = '';
	let sharing = 'all';
	let kinds: SearchKind[] = ['chat'];
	let scopes: SearchScope[] = [];
	let results: SearchResult[] = [];
	let selectedIndex = 0;
	let loading = false;
	let error = '';
	let page = 1;
	let hasMore = false;
	let preview = false;
	let mobilePreviewOpen = false;
	let compact = false;
	let online = true;
	let media: MediaQueryList | undefined;
	let panel: 'filters' | 'actions' | null = null;
	let input: HTMLInputElement;
	let list: HTMLDivElement;
	let searchPanel: HTMLDivElement;
	let panelMenu: HTMLDivElement;
	let panelTrigger: HTMLElement | null = null;
	let request: AbortController | undefined;
	let timer: ReturnType<typeof setTimeout>;
	let generation = 0;
	let suggesting = false;
	let suggestionIndex = -1;
	let lastOpen = false;

	const icons: Record<string, any> = {
		chat: ChatBubble,
		message: Hashtag,
		note: Document,
		recording: Mic,
		knowledge: BookOpen,
		knowledge_file: DocumentPage
	};
	const iconFor = (kind: string) => icons[kind] ?? Document;
	const locations = [
		{ kind: 'folder', label: 'Folders', type: 'chat' },
		{ kind: 'channel', label: 'Channels', type: 'message' }
	];
	const filterDescriptions: Record<string, string> = {
		tag: 'search for tags',
		folder: 'search for folders',
		pinned: 'search for pinned chats',
		shared: 'search for shared chats',
		archived: 'search for archived chats'
	};
	// Fixed labels from the search API; folder and channel names stay as typed.
	$: contextLabels = new Map([
		['Personal chat', $i18n.t('Personal chat')],
		['Shared chat', $i18n.t('Shared chat')],
		['Shared snapshot', $i18n.t('Shared snapshot')],
		['Personal note', $i18n.t('Personal note')],
		['Shared note', $i18n.t('Shared note')],
		['Personal recording', $i18n.t('Personal recording')],
		['Personal knowledge', $i18n.t('Personal knowledge')],
		['Shared knowledge', $i18n.t('Shared knowledge')]
	]);
	$: labelContext = (value: string) => contextLabels.get(value) ?? value;
	$: categories = orderedSearchKinds(kinds);
	$: resultGroups = groupSearchResults(results);
	$: displayResults = resultGroups.flatMap((group) => group.items.map((entry) => entry.result));
	$: selected = displayResults[selectedIndex];
	$: selectedNoteId = selected?.kind === 'note' ? resolveSearchTarget(selected).noteId : '';
	$: selectedPath = selected ? searchResultPath(selected, labelContext) : [];
	$: suggestions = suggesting && !panel ? getSuggestions(query, $tags, $folders) : [];
	$: scopeName = scopes.find((item) => item.id === scope)?.name ?? '';
	$: canCreateNote = kinds.includes('note');
	$: activeFilterCount = (sharing !== 'all' ? 1 : 0) + (scope ? 1 : 0);
	$: showPreview = Boolean(selected) && (compact ? mobilePreviewOpen : preview);
	$: selectionClass = $settings?.highContrastMode
		? 'bg-base-200 dark:bg-base-800'
		: 'bg-base-50/70 dark:bg-base-800/60';

	$: if (show !== lastOpen) {
		lastOpen = show;
		if (show && typeof window !== 'undefined') {
			const savedPreview = localStorage.getItem('searchPreview');
			preview =
				savedPreview === null
					? window.matchMedia('(min-width: 768px)').matches
					: savedPreview === 'true';
			mobilePreviewOpen = false;
		}
		if (!show) {
			mobilePreviewOpen = false;
		}
	}
	$: schedule(show, query, kind, sharing, scope);

	onMount(() => {
		online = typeof navigator === 'undefined' || navigator.onLine !== false;
		if (typeof window !== 'undefined' && window.matchMedia) {
			media = window.matchMedia('(max-width: 639px)');
			compact = media.matches;
			media.addEventListener?.('change', handleMediaChange);
		}
		return () => media?.removeEventListener?.('change', handleMediaChange);
	});

	function handleMediaChange(event: MediaQueryListEvent) {
		compact = event.matches;
	}

	function handleOnline() {
		online = true;
		if (show && error) fetchResults(1);
	}

	function handleOffline() {
		online = false;
	}

	function setPreview(value: boolean) {
		preview = value;
		localStorage.setItem('searchPreview', String(value));
	}

	function togglePreviewPane() {
		if (!selected) return;
		if (compact) mobilePreviewOpen = !mobilePreviewOpen;
		else setPreview(!preview);
		input?.focus();
	}

	function backFromPreview() {
		if (compact) mobilePreviewOpen = false;
		else setPreview(false);
		input?.focus();
	}

	function shouldSelectOnly() {
		return compact ? mobilePreviewOpen : preview;
	}

	function chooseKind(type: 'all' | SearchKind) {
		kind = type;
		if (type !== 'all') {
			if (type === 'recording' && sharing === 'shared') sharing = 'all';
			if (!locations.some((group) => group.type === type && scope.startsWith(`${group.kind}:`)))
				scope = '';
		}
		panel = null;
		input?.focus();
	}

	function schedule(visible: boolean, q: string, type: string, share: string, location: string) {
		clearTimeout(timer);
		request?.abort();
		generation += 1;
		if (!visible) return;
		loading = true;
		error = '';
		results = [];
		selectedIndex = 0;
		hasMore = false;
		page = 1;
		mobilePreviewOpen = false;
		timer = setTimeout(() => fetchResults(1), q.trim() ? 180 : 0);
	}

	async function fetchResults(nextPage: number) {
		request?.abort();
		const controller = new AbortController();
		request = controller;
		const version = ++generation;
		const requestedKind = kind;
		loading = true;
		error = '';
		try {
			const response = await searchWorkspace(
				localStorage.token,
				{ q: query, kind, sharing, scope, page: nextPage },
				controller.signal
			);
			if (version !== generation || !show) return;
			if (
				isExtendedSearchKind(requestedKind) &&
				!response.kinds.includes(requestedKind as SearchKind)
			) {
				// Permissions or a legacy backend may not expose the extended kinds.
				kinds = response.kinds;
				scopes = response.scopes;
				kind = 'all';
				return;
			}
			const existingIds = new Set(results.map((item) => item.id));
			results =
				nextPage === 1
					? response.items
					: [...results, ...response.items.filter((item) => !existingIds.has(item.id))];
			scopes = response.scopes;
			kinds = response.kinds;
			hasMore = response.has_more;
			page = nextPage;
		} catch (cause) {
			if (version !== generation || controller.signal.aborted) return;
			if (
				cause instanceof SearchRequestError &&
				cause.status === 422 &&
				isExtendedSearchKind(requestedKind)
			) {
				// Old servers reject unknown kind values; fall back without breaking search.
				const remaining = kinds.filter((item) => !isExtendedSearchKind(item));
				kinds = remaining.length ? remaining : ['chat'];
				kind = 'all';
				return;
			}
			error = $i18n.t(searchErrorKey(cause));
		} finally {
			if (version === generation) loading = false;
		}
	}

	function getSuggestions(
		text: string,
		tagList: { id: string; name: string }[],
		folderList: { name: string }[]
	) {
		const word = text.split(' ').at(-1)?.toLowerCase() ?? '';
		const [name, value] = word.split(':');
		if (value === undefined) {
			return word
				? Object.keys(filterDescriptions)
						.filter((key) => key.startsWith(word))
						.map((key) => ({
							value: `${key}:`,
							label: `${key}:`,
							description: $i18n.t(filterDescriptions[key])
						}))
				: [];
		}
		const items =
			name === 'tag'
				? [...tagList, { id: 'none', name: $i18n.t('Untagged') }]
				: name === 'folder'
					? folderList.map((folder) => ({
							id: folder.name.replaceAll(' ', '_').toLowerCase(),
							name: folder.name
						}))
					: name in filterDescriptions
						? [
								{ id: 'true', name: 'true' },
								{ id: 'false', name: 'false' }
							]
						: [];
		return items
			.filter((item) => item.id.startsWith(value) && item.id !== value)
			.map((item) => ({
				value: `${name}:${item.id} `,
				label: item.name,
				description: item.id === item.name ? '' : item.id
			}));
	}

	function applySuggestion(suggestion: { value: string }) {
		query = query.slice(0, query.lastIndexOf(' ') + 1) + suggestion.value;
		suggestionIndex = 0;
		input.focus();
	}

	async function togglePanel(name: 'filters' | 'actions') {
		if (panel === name) {
			const restoreFocus = panelMenu?.contains(document.activeElement);
			panel = null;
			if (restoreFocus) panelTrigger?.focus();
			return;
		}
		panelTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		panel = name;
		if ($mobile) return;
		await tick();
		panelMenu?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
	}

	function close() {
		show = false;
		suggesting = false;
		panel = null;
		preview = false;
		mobilePreviewOpen = false;
		onClose();
	}

	// Escape must always dismiss the search overlay, even when focus sits in a
	// portalled filter menu or on the results listbox (the shared Modal ignores
	// Escape from menus/listboxes). Actions reachable here are the ones the
	// panel-level `keydown` does not already stop.
	function windowKeydown(event: KeyboardEvent) {
		if (!show || event.defaultPrevented || event.isComposing || event.key !== 'Escape') return;
		const target = event.target instanceof Node ? event.target : null;
		if (searchPanel && target && searchPanel.contains(target)) return;
		event.preventDefault();
		if (panel) {
			panel = null;
			panelTrigger?.focus();
			return;
		}
		event.stopImmediatePropagation();
		if (compact && showPreview) backFromPreview();
		else close();
	}

	async function open(result = selected) {
		if (!result) return;
		const target = searchResultTarget(result, query);
		if (!target) return;
		await goto(target);
		close();
	}

	async function select(index: number) {
		selectedIndex = Math.max(0, Math.min(displayResults.length - 1, index));
		await tick();
		list?.querySelector(`[data-index="${selectedIndex}"]`)?.scrollIntoView({ block: 'nearest' });
	}

	function keydown(event: KeyboardEvent) {
		if (!show || event.isComposing) return;
		if (event.target === input && suggestions.length) {
			if (event.key === 'Escape') {
				event.stopPropagation();
				suggesting = false;
				return;
			}
			if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
				event.preventDefault();
				suggestionIndex = Math.max(
					0,
					Math.min(suggestions.length - 1, suggestionIndex + (event.key === 'ArrowDown' ? 1 : -1))
				);
				return;
			}
			if (event.key === 'Tab' || (event.key === 'Enter' && suggestions[suggestionIndex])) {
				event.preventDefault();
				applySuggestion(suggestions[Math.max(0, suggestionIndex)]);
				return;
			}
		}
		if (event.key === 'Escape' && panel && panelMenu?.contains(event.target as Node)) {
			event.stopPropagation();
			panel = null;
			panelTrigger?.focus();
			return;
		}
		if (panel && panelMenu && event.target instanceof Node && panelMenu.contains(event.target)) {
			const items = Array.from(
				panelMenu.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')
			);
			const current = items.indexOf(document.activeElement as HTMLElement);
			if (
				items.length &&
				(event.key === 'ArrowDown' ||
					event.key === 'ArrowUp' ||
					event.key === 'Home' ||
					event.key === 'End')
			) {
				event.preventDefault();
				const next =
					event.key === 'Home'
						? 0
						: event.key === 'End'
							? items.length - 1
							: (Math.max(0, current) + (event.key === 'ArrowDown' ? 1 : -1) + items.length) %
								items.length;
				items[next]?.focus();
				return;
			}
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			if (panel) {
				panel = null;
				panelTrigger?.focus();
			} else if (compact && showPreview) {
				backFromPreview();
			} else {
				close();
			}
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
			event.preventDefault();
			event.stopPropagation();
			togglePanel('actions');
			return;
		}
		if (panel || (event.target !== input && event.target !== list)) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			if (displayResults.length)
				select(selectedIndex + (event.key === 'ArrowDown' ? 1 : -1));
		} else if (event.key === 'Home' || event.key === 'End') {
			event.preventDefault();
			if (displayResults.length) select(event.key === 'Home' ? 0 : displayResults.length - 1);
		} else if (event.key === 'Enter' && selected) {
			event.preventDefault();
			if (event.metaKey || event.ctrlKey) togglePreviewPane();
			else open();
		}
	}

	function formatSearchDate(seconds: number) {
		if (!Number.isFinite(seconds) || seconds <= 0) return '';
		const date = new Date(seconds * 1000);
		return Number.isFinite(date.getTime())
			? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
			: '';
	}

	async function copyLink() {
		if (!selected) return;
		const target = searchResultTarget(selected, query);
		if (!target) return;
		if (await copyToClipboard(new URL(target, location.origin).href)) {
			toast.success($i18n.t('Link copied to clipboard'));
			panel = null;
		} else {
			toast.error($i18n.t('Unable to copy link'));
		}
	}

	async function create(type: 'chat' | 'note') {
		await goto(
			type === 'chat'
				? `/?q=${encodeURIComponent(query)}`
				: `/notes/new?content=${encodeURIComponent(query)}`
		);
		close();
	}

	function resetFilters() {
		kind = 'all';
		sharing = 'all';
		scope = '';
		panel = null;
		input?.focus();
	}
	onDestroy(() => {
		clearTimeout(timer);
		request?.abort();
		generation += 1;
	});
</script>

<svelte:window
	on:keydown={windowKeydown}
	on:click={(event) => {
		if (panel && event.target instanceof Element && !event.target.closest('[data-search-panel]'))
			panel = null;
	}}
	on:online={handleOnline}
	on:offline={handleOffline}
/>

<Modal
	bind:show
	size={showPreview && !compact ? 'xl' : 'lg'}
	ariaLabel={$i18n.t('Search workspace')}
	onRequestClose={close}
	className="qy-search-modal-shell rounded-2xl"
>
	<!-- svelte-ignore a11y-no-static-element-interactions -->
	<div class="qy-search-panel" bind:this={searchPanel} use:qyShellTheme on:keydown={keydown}>
		<div class="qy-search-header">
			<div class="qy-search-field">
				<Search className="qy-search-field-icon size-4" strokeWidth="2" />
				<input
					bind:this={input}
					bind:value={query}
					class="qy-search-input"
					placeholder={$i18n.t('Search knowledge, files, notes, recordings…')}
					aria-label={$i18n.t('Search your workspace')}
					role="combobox"
					aria-autocomplete="list"
					aria-expanded={suggestions.length > 0 || displayResults.length > 0}
					aria-controls={suggestions.length
						? 'workspace-search-suggestions'
						: 'workspace-search-results'}
					aria-activedescendant={suggestions.length
						? suggestions[suggestionIndex]
							? `search-suggestion-${suggestionIndex}`
							: undefined
						: selected
							? `search-result-${selectedIndex}`
							: undefined}
					autocomplete="off"
					spellcheck="false"
					maxlength="500"
					on:input={(event) => {
						suggesting = true;
						suggestionIndex = event.currentTarget.value.split(' ').at(-1)?.includes(':') ? 0 : -1;
					}}
					on:blur={() => (suggesting = false)}
				/>
				{#if query}<button
						class="qy-search-clear"
						aria-label={$i18n.t('Clear search')}
						on:click={() => {
							query = '';
							input.focus();
						}}><XMark className="size-3.5" /></button
					>{/if}
				{#if suggestions.length}
					<div
						id="workspace-search-suggestions"
						class="qy-search-suggestions"
						role="listbox"
						aria-label={$i18n.t('Search options')}
					>
						<DropdownMenu className="max-h-64 overflow-y-auto scrollbar-hover font-normal"
							>{#each suggestions as suggestion, index}<button
									id="search-suggestion-{index}"
									role="option"
									aria-selected={suggestionIndex === index}
									tabindex="-1"
									class={suggestionIndex === index ? selectionClass : ''}
									on:mousedown={(e) => e.preventDefault()}
									on:mouseenter={() => (suggestionIndex = index)}
									on:click={() => applySuggestion(suggestion)}
									><span class="min-w-0 truncate">{suggestion.label}</span
									>{#if suggestion.description}<span
											class="ml-auto truncate text-[0.6875rem] text-base-500 dark:text-base-400"
											>{suggestion.description}</span
										>{/if}</button
								>{/each}</DropdownMenu
						>
					</div>
				{/if}
			</div>
			<button
				class="qy-search-icon-btn"
				aria-label={$i18n.t('Filters')}
				data-search-panel
				data-testid="search-filters-trigger"
				aria-expanded={panel === 'filters'}
				on:click={() => togglePanel('filters')}
			>
				<Adjustments className="size-4" />
				{#if activeFilterCount}
					<span class="qy-search-filter-badge" aria-hidden="true">{activeFilterCount}</span>
				{/if}
			</button>
			<button
				class="qy-search-icon-btn"
				aria-label={$i18n.t('Close search')}
				on:click={close}><XMark className="size-4" /></button
			>
		</div>

		<div
			class="qy-search-scopes"
			role="group"
			aria-label={$i18n.t('Content type')}
			data-testid="search-categories"
		>
			<button
				type="button"
				class="qy-search-chip"
				aria-pressed={kind === 'all'}
				data-testid="search-kind-all"
				on:click={() => chooseKind('all')}>{$i18n.t('All')}</button
			>
			{#each categories as type (type)}
				<button
					type="button"
					class="qy-search-chip"
					data-testid={`search-kind-${type}`}
					data-kind={type}
					aria-pressed={kind === type}
					on:click={() => chooseKind(type)}
				>
					<svelte:component this={iconFor(type)} className="size-3.5" />
					<span>{$i18n.t(searchKindLabel(type))}</span>
				</button>
			{/each}
		</div>

		{#if sharing !== 'all' || scope}
			<div class="qy-search-active-filters">
				{#if sharing !== 'all'}<button
						type="button"
						class="qy-search-filter-pill"
						on:click={() => (sharing = 'all')}
						aria-label={$i18n.t('Remove sharing filter')}
						>{$i18n.t(sharing === 'mine' ? 'Created by you' : 'Shared with you')}<XMark
							className="size-3"
						/></button
					>{/if}
				{#if scope}<button
						type="button"
						class="qy-search-filter-pill"
						on:click={() => (scope = '')}
						aria-label={$i18n.t('Remove location filter')}
						><span class="truncate">{scopeName}</span><XMark className="size-3 shrink-0" /></button
					>{/if}
			</div>
		{/if}

		{#if panel === 'filters'}
			<div
				class="qy-search-panel-menu qy-search-panel-menu--filters"
				data-search-panel
				bind:this={panelMenu}
			>
				<DropdownMenu className="font-normal">
					<DropdownSub maxWidth={208} contentClass="w-52 font-normal">
						<button
							slot="trigger"
							class="focus-ring flex h-[1.6875rem] w-full items-center gap-2 rounded-xl px-2 text-[0.8125rem] font-normal"
						>
							<span>{$i18n.t('View')}</span>
							<span class="ml-auto truncate text-base-500 dark:text-base-400"
								>{$i18n.t(
									sharing === 'all'
										? 'All'
										: sharing === 'mine'
											? 'Created by you'
											: 'Shared with you'
								)}</span
							>
							<ChevronRight className="size-3.5 shrink-0 text-base-400" />
						</button>
						{#each [{ value: 'all', label: 'All' }, { value: 'mine', label: 'Created by you' }, { value: 'shared', label: 'Shared with you' }] as option}
							<button
								data-search-panel
								aria-pressed={sharing === option.value}
								on:click={() => {
									sharing = option.value;
									if (option.value === 'shared' && kind === 'recording') kind = 'all';
									panel = null;
									input.focus();
								}}
							>
								{$i18n.t(option.label)}
								{#if sharing === option.value}<Check className="ml-auto size-3.5" />{/if}
							</button>
						{/each}
					</DropdownSub>
					<DropdownSub
						maxWidth={208}
						contentClass="w-52 max-h-64 overflow-y-auto scrollbar-hover font-normal"
					>
						<button
							slot="trigger"
							class="focus-ring flex h-[1.6875rem] w-full items-center gap-2 rounded-xl px-2 text-[0.8125rem] font-normal"
						>
							<span>{$i18n.t('Location')}</span>
							<span class="ml-auto truncate text-base-500 dark:text-base-400"
								>{scopeName || $i18n.t('Everywhere')}</span
							>
							<ChevronRight className="size-3.5 shrink-0 text-base-400" />
						</button>
						<button
							data-search-panel
							aria-pressed={!scope}
							on:click={() => {
								scope = '';
								panel = null;
								input.focus();
							}}
						>
							{$i18n.t('Everywhere')}{#if !scope}<Check className="ml-auto size-3.5" />{/if}
						</button>
						{#each locations as group}
							{#if (kind === 'all' || kind === group.type) && scopes.some((item) => item.kind === group.kind)}
								<div
									data-search-panel
									class="px-2 pb-1 pt-2 text-[0.6875rem] text-base-500 dark:text-base-400"
								>
									{$i18n.t(group.label)}
								</div>
								{#each scopes.filter((item) => item.kind === group.kind) as item}
									<button
										data-search-panel
										aria-pressed={scope === item.id}
										on:click={() => {
											kind = 'all';
											scope = item.id;
											panel = null;
											input.focus();
										}}
									>
										<span class="min-w-0 truncate">{item.name}</span>{#if scope === item.id}<Check
												className="ml-auto size-3.5 shrink-0"
											/>{/if}
									</button>
								{/each}
							{/if}
						{/each}
					</DropdownSub>
					{#if kind !== 'all' || sharing !== 'all' || scope}
						<hr class="border-base-100 dark:border-base-800" />
						<button on:click={resetFilters}>{$i18n.t('Reset')}</button>
					{/if}
				</DropdownMenu>
			</div>
		{/if}

		<div class="qy-search-body" aria-busy={loading}>
			<div class="qy-search-results-pane {showPreview ? 'is-previewing' : ''}">
				<div class="qy-search-results-head">
					<span id="workspace-search-results-label"
						>{query.trim() ? $i18n.t('Results') : $i18n.t('Pinned & recent')}</span
					><span aria-live="polite"
						>{loading
							? $i18n.t('Searching…')
							: displayResults.length
								? `${displayResults.length}${hasMore ? '+' : ''}`
								: ''}</span
					>
				</div>
				<div
					bind:this={list}
					id="workspace-search-results"
					role="listbox"
					aria-labelledby="workspace-search-results-label"
					tabindex="-1"
					class="qy-search-list"
				>
					{#if !online && !displayResults.length && !loading}
						<div class="qy-search-state" data-testid="search-offline" role="status">
							<span class="qy-search-state-icon"><Cloud className="size-5" strokeWidth="1.6" /></span>
							<p class="qy-search-state-title">{$i18n.t('Connection lost. Please retry.')}</p>
							<p class="qy-search-state-hint">
								{$i18n.t('Could not reach the search service. Check your connection and try again.')}
							</p>
							<div class="qy-search-state-actions">
								<button
									type="button"
									class="qy-search-state-btn qy-search-state-btn--primary"
									on:click={() => fetchResults(1)}>{$i18n.t('Try again')}</button
								>
							</div>
						</div>
					{:else if error && !displayResults.length && !loading}
						<div class="qy-search-state" data-testid="search-error" role="alert">
							<span class="qy-search-state-icon"><Cloud className="size-5" strokeWidth="1.6" /></span>
							<p class="qy-search-state-title">{$i18n.t('Search is unavailable. Please try again.')}</p>
							<p class="qy-search-state-hint">{error}</p>
							<div class="qy-search-state-actions">
								<button
									type="button"
									class="qy-search-state-btn qy-search-state-btn--primary"
									on:click={() => fetchResults(results.length ? page + 1 : 1)}
									>{$i18n.t('Try again')}</button
								>
							</div>
						</div>
					{:else if loading && !displayResults.length}
						<div class="qy-search-state" aria-label={$i18n.t('Searching')}>
							<Spinner className="size-4" />
						</div>
					{:else if !loading && !displayResults.length}
						<div class="qy-search-state" data-testid="search-empty">
							<span class="qy-search-state-icon"><Search className="size-5" strokeWidth="1.6" /></span>
							<p class="qy-search-state-title">
								{query.trim() ? $i18n.t('No matches found') : $i18n.t('Nothing here yet')}
							</p>
							{#if query.trim()}
								<p class="qy-search-state-hint">
									{$i18n.t('Try another word or broaden your filters.')}
								</p>
							{/if}
							<div class="qy-search-state-actions">
								{#if kind !== 'all' || sharing !== 'all' || scope}
									<button
										type="button"
										class="qy-search-state-btn"
										on:click={resetFilters}>{$i18n.t('Clear filters')}</button
									>
								{/if}
								{#if query.trim() && canCreateNote}
									<button
										type="button"
										class="qy-search-state-btn qy-search-state-btn--primary"
										on:click={() => create('note')}>{$i18n.t('Create a new note')}</button
									>
								{/if}
								{#if query.trim()}
									<button
										type="button"
										class="qy-search-state-btn"
										on:click={() => create('chat')}
										>{$i18n.t('Start a new conversation')}</button
									>
								{/if}
							</div>
						</div>
					{:else}
						{#each resultGroups as group (group.kind)}
							<div role="group" aria-labelledby={`search-group-${group.kind}`}>
								<div id={`search-group-${group.kind}`} class="qy-search-group-label">
									<span>{$i18n.t(searchKindLabel(group.kind))}</span>
									<span class="qy-search-group-count">{group.items.length}</span>
								</div>
								{#each group.items as { result, index } (result.id)}
									{@const path = searchResultPath(result, labelContext)}
									<!-- svelte-ignore a11y-click-events-have-key-events -->
									<div
										id="search-result-{index}"
										role="option"
										aria-selected={selectedIndex === index}
										tabindex="-1"
										data-index={index}
										data-kind={result.kind}
										class="qy-search-result"
										on:mouseenter={() => (selectedIndex = index)}
										on:click={() => {
											selectedIndex = index;
											if (shouldSelectOnly()) input?.focus();
											else open(result);
										}}
										on:dblclick={() => open(result)}
									>
										<span class="qy-search-result-icon">
											<svelte:component this={iconFor(result.kind)} className="size-4" />
										</span>
										<div class="qy-search-result-main">
											<span class="qy-search-result-title"
												><HighlightedText text={result.title} {query} /></span
											>
											{#if query.trim() && result.snippet}
												<p class="qy-search-result-snippet">
													<HighlightedText text={result.snippet} {query} />
												</p>
											{/if}
											<div class="qy-search-result-meta">
												<span class="qy-search-result-source" data-testid="search-result-source"
													>{$i18n.t(searchKindLabel(result.kind))}</span
												>
												{#if path.length}
													<span
														class="qy-search-result-path"
														data-testid="search-result-path"
														title={path.join(' › ')}
													>
														{#each path as segment, segmentIndex}
															{#if segmentIndex > 0}<span class="qy-search-result-path-sep">›</span
																>{/if}<span>{segment}</span>
														{/each}
													</span>
												{/if}
												{#if formatSearchDate(result.updated_at)}
													<span>{formatSearchDate(result.updated_at)}</span>
												{/if}
												{#if result.pinned}<Pin
														className="qy-search-result-pin size-3 shrink-0"
													/>{/if}
											</div>
										</div>
										<ChevronRight className="qy-search-result-arrow size-3.5" />
									</div>
								{/each}
							</div>
						{/each}
						{#if error}
							<div class="qy-search-state qy-search-state--inline" data-testid="search-error" role="alert">
								<p>{error}</p>
								<button
									type="button"
									class="qy-search-state-btn"
									on:click={() => fetchResults(results.length ? page + 1 : 1)}
									>{$i18n.t('Try again')}</button
								>
							</div>
						{:else if !online}
							<div class="qy-search-state qy-search-state--inline" data-testid="search-offline" role="status">
								<p>{$i18n.t('Connection lost. Please retry.')}</p>
							</div>
						{/if}
					{/if}
					{#if hasMore && !error && online}
						<Loader
							on:visible={() => {
								if (!loading) fetchResults(page + 1);
							}}
						>
							<div
								class="flex h-7 items-center justify-center text-base-400"
								role="status"
								aria-label={$i18n.t('Loading more results')}
							>
								<Spinner className="size-3" />
							</div>
						</Loader>
					{/if}
				</div>
			</div>
			{#if showPreview && selected}
				<section
					class="qy-search-preview"
					aria-label={$i18n.t('Result preview')}
					data-testid="search-preview"
				>
					<div class="qy-search-preview-head">
						<button
							type="button"
							class="qy-search-back"
							on:click={backFromPreview}
							data-testid="search-preview-back"
						>
							<ArrowLeft className="size-3.5" /><span>{$i18n.t('Back')}</span>
						</button>
						<div class="qy-search-preview-head-right">
							<span class="qy-search-preview-source" data-testid="search-preview-source"
								>{$i18n.t(searchKindLabel(selected.kind))}</span
							>
						</div>
					</div>
					{#if selected.kind === 'chat'}
						<div class="qy-search-preview-summary">
							<h2 class="qy-search-preview-title">
								<HighlightedText text={selected.title} {query} />
							</h2>
							<div class="qy-search-preview-meta">
								<span data-testid="search-preview-path">{selectedPath.join(' › ')}</span>
								{#if formatSearchDate(selected.updated_at)}
									<span>· {formatSearchDate(selected.updated_at)}</span>
								{/if}
							</div>
						</div>
						<div class="qy-search-chat-preview">
							<ChatPreview
								chatId={selected.id.startsWith('chat:') ? selected.id.slice(5) : ''}
								shareId={selected.id.startsWith('shared:') ? selected.id.slice(7) : ''}
								messageId={new URL(selected.url, 'http://localhost').searchParams.get('message') ??
									''}
							/>
						</div>
					{:else}
						<div class="qy-search-preview-body">
							<h2 class="qy-search-preview-title">
								<HighlightedText text={selected.title} {query} />
							</h2>
							<div class="qy-search-preview-meta">
								<span data-testid="search-preview-path">{selectedPath.join(' › ')}</span>
								{#if formatSearchDate(selected.updated_at)}
									<span>· {formatSearchDate(selected.updated_at)}</span>
								{/if}
							</div>
							<div class="qy-search-preview-content">
								{#if selected.kind === 'note'}
									<NotePreview id={selectedNoteId} {query} />
								{:else if selected.kind === 'recording'}
									<RecordingPreview result={selected} {query} />
								{:else if selected.kind === 'knowledge' || selected.kind === 'knowledge_file'}
									<KnowledgePreview result={selected} {query} />
								{:else}
									<PreviewMarkdown
										id={`message-preview-${selected.id}`}
										content={selected.preview}
									/>
								{/if}
							</div>
						</div>
					{/if}
				</section>
			{/if}
		</div>

		{#if panel === 'actions'}<div
				class="qy-search-panel-menu qy-search-panel-menu--actions"
				data-search-panel
				bind:this={panelMenu}
			>
				<DropdownMenu className="min-w-56 font-normal"
					>{#if selected}<button
							on:click={() => {
								panel = null;
								open();
							}}
							>{$i18n.t('Open result')}<span class="ml-auto text-xs text-base-400">↵</span></button
						><button
							on:click={() => {
								togglePreviewPane();
								panel = null;
							}}>{preview ? $i18n.t('Hide preview') : $i18n.t('Show preview')}</button
						><button on:click={copyLink}>{$i18n.t('Copy link')}</button>
						<hr class="border-base-100 dark:border-base-800" />{/if}<button
						on:click={() => create('chat')}>{$i18n.t('Start a new conversation')}</button
					>{#if canCreateNote}<button on:click={() => create('note')}
							>{$i18n.t('Create a new note')}</button
						>{/if}</DropdownMenu
				>
			</div>{/if}

		<div class="qy-search-footer">
			<span
				class="qy-search-footer-path"
				title={selectedPath.length ? selectedPath.join(' › ') : ''}
				>{selected
					? selectedPath.join(' › ')
					: $i18n.t('Workspace search')}</span
			>
			<div class="qy-search-footer-actions">
				<button
					class="qy-search-action"
					disabled={!selected}
					on:click={() => open()}
					aria-label={$i18n.t('Open')}
					>{$i18n.t('Open')}<span class="qy-search-kbd">↵</span></button
				>
				<button
					class="qy-search-action"
					disabled={!selected}
					on:click={togglePreviewPane}
					aria-pressed={compact ? mobilePreviewOpen : preview}
					title={$i18n.t('Preview (Ctrl/Cmd + Enter)')}
					aria-label={$i18n.t('Preview')}
					><Eye className="size-3.5" /><span class="hidden sm:inline"
						>{compact && mobilePreviewOpen ? $i18n.t('Back') : $i18n.t('Preview')}</span
					></button
				>
				<button
					class="qy-search-action"
					data-search-panel
					aria-expanded={panel === 'actions'}
					aria-label={$i18n.t('Actions')}
					on:click={() => togglePanel('actions')}
					>{$i18n.t('Actions')}<span class="qy-search-kbd">⌘K</span></button
				>
			</div>
		</div>
	</div>
</Modal>
