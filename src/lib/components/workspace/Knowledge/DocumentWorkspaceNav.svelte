<script module lang="ts">
	import { readable } from 'svelte/store';

	export type QyShellState = {
		ready: boolean;
		present: boolean;
		visible: boolean;
	};

	/**
	 * Tracks the new outer shell (`[data-qy-shell]`) owned by the shell thread.
	 * When the shell is visible, document pages must reuse its single global
	 * Appearance entry instead of rendering duplicate navigation or triggers.
	 * When the shell is hidden (fullscreen reading, mobile reading, or no shell
	 * at all), pages keep a local fallback so the paper palette stays switchable.
	 */
	export const qyShellState = readable<QyShellState>(
		{ ready: false, present: false, visible: false },
		(set) => {
			if (typeof document === 'undefined' || typeof window === 'undefined') return;

			const shellSelector = '[data-qy-shell]';
			const appearanceSelector =
				'[data-qy-shell-appearance], .qy-shell-rail-appearance';
			// Bounded layout nodes only: shell containers, the sidebar state and the
			// reading/fullscreen roots that can hide the global shell chrome.
			const layoutContainerSelector =
				'.app, .owui-mist-app, .owui-app-shell, #main-content, #sidebar, .note-root, .file-reader';
			const watchedAttributes = [
				'class',
				'style',
				'hidden',
				'inert',
				'aria-hidden',
				'data-qy-shell',
				'data-state'
			];

			const isRendered = (node: Element): boolean => {
				if (!(node instanceof HTMLElement || node instanceof SVGElement)) return false;
				if (node.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
				const style = getComputedStyle(node);
				if (style.display === 'none') return false;
				if (style.visibility === 'hidden' || style.visibility === 'collapse') return false;
				if (parseFloat(style.opacity) === 0) return false;
				if (style.display === 'contents') {
					return Array.from(node.children).some((child) => isRendered(child));
				}
				if (node.getClientRects().length === 0) return false;
				const rect = node.getBoundingClientRect();
				return rect.width > 0 && rect.height > 0;
			};

			let lastKey = '';
			const emit = (next: QyShellState) => {
				const key = `${next.ready}:${next.present}:${next.visible}`;
				if (key === lastKey) return;
				lastKey = key;
				set(next);
			};

			let frame = 0;
			let observedNodes: Element[] = [];
			// Only the shell element, its ancestor chain and the known layout
			// containers are observed (direct children + attributes). Avoid a
			// document-wide subtree observer: document pages mutate constantly.
			const observer = new MutationObserver(() => schedule());

			const syncObservedNodes = () => {
				const next = new Set<Element>();
				if (document.documentElement) next.add(document.documentElement);
				if (document.body) next.add(document.body);
				for (const node of Array.from(document.querySelectorAll(layoutContainerSelector))) {
					next.add(node);
				}
				for (const shell of Array.from(document.querySelectorAll(shellSelector))) {
					let node: Element | null = shell;
					while (node) {
						next.add(node);
						if (node === document.body || node === document.documentElement) break;
						node = node.parentElement;
					}
				}
				for (const appearance of Array.from(document.querySelectorAll(appearanceSelector))) {
					next.add(appearance);
				}
				const nodes = Array.from(next);
				if (
					nodes.length === observedNodes.length &&
					nodes.every((node) => node.isConnected && observedNodes.includes(node))
				) {
					return;
				}
				observer.disconnect();
				observedNodes = nodes;
				for (const node of nodes) {
					observer.observe(node, {
						childList: true,
						attributes: true,
						attributeFilter: watchedAttributes
					});
				}
			};

			const measure = () => {
				const shells = Array.from(document.querySelectorAll(shellSelector));
				const appearances = Array.from(document.querySelectorAll(appearanceSelector));
				// Prefer the shell's real global Appearance entry: reading/fullscreen
				// layouts hide it with CSS while the shell DOM itself stays mounted.
				const visible = appearances.length
					? appearances.some((node) => isRendered(node))
					: shells.some((node) => isRendered(node));
				emit({ ready: true, present: shells.length > 0, visible });
				syncObservedNodes();
			};
			const schedule = () => {
				if (frame) return;
				frame = requestAnimationFrame(() => {
					frame = 0;
					measure();
				});
			};

			measure();
			window.addEventListener('resize', schedule, { passive: true });
			document.addEventListener('fullscreenchange', schedule);

			return () => {
				if (frame) cancelAnimationFrame(frame);
				observer.disconnect();
				observedNodes = [];
				window.removeEventListener('resize', schedule);
				document.removeEventListener('fullscreenchange', schedule);
			};
		}
	);
</script>

<script lang="ts">
	import { getContext } from 'svelte';
	import { config, showSearch, user } from '$lib/stores';
	import { createBilingual } from '$lib/utils/bilingual';
	import SearchIcon from '$lib/components/icons/Search.svelte';
	import Appearance from '$lib/components/qiyue/Appearance.svelte';

	export let active: 'knowledge' | 'notes' | 'recordings' = 'knowledge';
	export let compact = false;

	const i18n = getContext<typeof import('$lib/i18n').default>('i18n');
	$: copy = createBilingual($i18n.language);
	$: canKnowledge = $user?.role === 'admin' || !!$user?.permissions?.workspace?.knowledge;
	$: canNotes =
		($config?.features?.enable_notes ?? false) &&
		($user?.role === 'admin' || ($user?.permissions?.features?.notes ?? true));
	$: canRecordings =
		canNotes && ($config?.features?.enable_recording_documents ?? false);

	$: shellReady = $qyShellState.ready;
	$: shellPresent = $qyShellState.present;
	$: shellVisible = $qyShellState.visible;
	// Legacy layouts without the new shell keep the original compact links.
	$: showLegacyNav = shellReady && !shellPresent;
	// Fullscreen reading or a hidden shell has no global entry to click.
	$: showFallbackAppearance = shellReady && shellPresent && !shellVisible;

	const itemClass = (isActive: boolean) =>
		`inline-flex min-h-10 sm:min-h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs transition ${
			isActive
				? 'bg-base-100 text-base-900 dark:bg-base-850 dark:text-base-50'
				: 'text-base-500 hover:bg-base-100/70 hover:text-base-800 dark:text-base-400 dark:hover:bg-base-850/70 dark:hover:text-base-100'
		}`;
	const iconButtonClass =
		'inline-flex size-10 sm:size-8 shrink-0 items-center justify-center rounded-lg text-base-500 transition hover:bg-base-100/70 hover:text-base-800 dark:text-base-400 dark:hover:bg-base-850/70 dark:hover:text-base-100 focus-visible:outline-2 focus-visible:outline-offset-2';
</script>

{#if canKnowledge || canNotes || canRecordings}
	{#if showLegacyNav}
		<div class="qy-workspace-nav flex min-w-0 items-center gap-1">
			<nav
				aria-label={copy('文档工作区', 'Document workspace')}
				class="flex min-w-0 items-center gap-1 overflow-x-auto scrollbar-none {compact
					? ''
					: 'pb-1.5'}"
			>
				{#if canKnowledge}
					<a
						href="/workspace/knowledge"
						aria-current={active === 'knowledge' ? 'page' : undefined}
						class={itemClass(active === 'knowledge')}
					>
						{copy('知识库', 'Knowledge')}
					</a>
				{/if}
				{#if canNotes}
					<a
						href="/notes"
						aria-current={active === 'notes' ? 'page' : undefined}
						class={itemClass(active === 'notes')}
					>
						{copy('笔记', 'Notes')}
					</a>
				{/if}
				{#if canRecordings}
					<a
						href="/notes/recordings"
						aria-current={active === 'recordings' ? 'page' : undefined}
						class={itemClass(active === 'recordings')}
					>
						{copy('录音转文档', 'Recordings')}
					</a>
				{/if}
			</nav>
			<div class="flex shrink-0 items-center gap-0.5 {compact ? '' : 'pb-1.5'}">
				<button
					type="button"
					class={iconButtonClass}
					data-testid="document-workspace-search-trigger"
					aria-label={copy('搜索工作区', 'Search workspace')}
					title={copy('搜索工作区', 'Search workspace')}
					on:click={() => showSearch.set(true)}
				>
					<SearchIcon className="size-4" strokeWidth="1.5" />
				</button>
				<Appearance />
			</div>
		</div>
	{:else if showFallbackAppearance}
		<span class="qy-reader-appearance qy-workspace-nav__fallback">
			<Appearance />
		</span>
	{/if}
{/if}
