<script lang="ts">
	import { onMount, getContext } from 'svelte';
	import {
		initPageChrome,
		pageChromeState,
		restorePageChrome,
		setPageChromeReposition,
		togglePageNavigation,
		togglePageTopbar,
		detachPageChrome
	} from '$lib/utils/page-chrome';
	const i18n = getContext<any>('i18n');
	let open = false;
	let dock: HTMLDivElement;
	let dockBottom = 'calc(4rem + env(safe-area-inset-bottom))';
	let reposition = () => {};
	onMount(() => {
		// Keep the layout control above mobile page-tab drawers (portaled to body).
		if (dock && dock.parentElement !== document.body) document.body.append(dock);
		initPageChrome();
		let frame = 0;
		let composer: HTMLElement | null = null;
		const resize = new ResizeObserver(schedule);
		function measure() {
			frame = 0;
			const next = document.querySelector<HTMLElement>('#message-input-container');
			if (next !== composer) {
				resize.disconnect();
				composer = next;
				if (composer) resize.observe(composer);
			}
			let input = composer?.getBoundingClientRect() ?? null;
			if (input && (input.height <= 0 || input.width <= 0)) input = null;
			if (input && composer) {
				// Ignore a composer hidden behind a page-tab drawer/modal.
				const x = Math.max(0, Math.min(window.innerWidth - 1, input.left + input.width / 2));
				const y = Math.max(0, Math.min(window.innerHeight - 1, input.top + Math.min(input.height / 2, 32)));
				const top = document.elementFromPoint(x, y);
				if (!top || (top !== composer && !composer.contains(top))) input = null;
			}
			const control = dock?.getBoundingClientRect();
			const overlap =
				input &&
				control &&
				control.left < input.right &&
				control.right > input.left;
			dockBottom = overlap
				? `${Math.min(window.innerHeight - 48, Math.max(64, window.innerHeight - input.top + 8))}px`
				: 'calc(4rem + env(safe-area-inset-bottom))';
		}
		function schedule() {
			if (!frame) frame = requestAnimationFrame(measure);
		}
		reposition = schedule;
		setPageChromeReposition(schedule);
		const changes = new MutationObserver(schedule);
		const content = document.querySelector('.owui-app-shell') ?? document.body;
		changes.observe(content, { childList: true, subtree: true });
		window.addEventListener('resize', schedule);
		window.visualViewport?.addEventListener('resize', schedule);
		schedule();
		return () => {
			reposition = () => {};
			changes.disconnect();
			resize.disconnect();
			if (frame) cancelAnimationFrame(frame);
			window.removeEventListener('resize', schedule);
			window.visualViewport?.removeEventListener('resize', schedule);
			detachPageChrome();
		};
	});
</script>

<div
	bind:this={dock}
	style:bottom={dockBottom}
	class="chrome-dock"
	data-testid="page-chrome-controls"
>
	{#if open}<div class="chrome-menu" role="group" aria-label={$i18n.t('Page layout')}>
			<strong>{$i18n.t('Page layout')}</strong>
			<button
				aria-pressed={$pageChromeState.topHidden}
				on:click={togglePageTopbar}
				>{$i18n.t($pageChromeState.topHidden ? 'Show page toolbar' : 'Hide page toolbar')}</button
			>
			<button
				aria-pressed={$pageChromeState.sideHidden}
				on:click={togglePageNavigation}
				>{$i18n.t($pageChromeState.sideHidden ? 'Show navigation' : 'Hide navigation')}</button
			>
			<button
				on:click={() => {
					restorePageChrome();
					open = false;
				}}>{$i18n.t('Restore page layout')}</button
			>
		</div>{/if}
	<button
		class="chrome-trigger"
		aria-label={$i18n.t('Page layout')}
		aria-expanded={open}
		on:click={() => (open = !open)}>☷ <span>{$i18n.t('Layout')}</span></button
	>
</div>

<style>
	.chrome-dock {
		position: fixed;
		bottom: calc(4rem + env(safe-area-inset-bottom));
		left: 0.6rem;
		z-index: 1000;
		pointer-events: auto;
	}
	:global(html:has(.note-expanded, .reader-expanded)) .chrome-dock,
	:global(html:has(.note-assistant-dock:not(.note-assistant-hidden))) .chrome-dock,
	:global(html:has(.note-root, .file-reader)) .chrome-dock {
		display: none !important;
	}
	.chrome-trigger,
	.chrome-menu {
		background: rgb(var(--mist-surface-rgb, 255 255 255) / 0.98);
		color: var(--mist-ink, #172334);
		border: 1px solid var(--mist-border, #cbd5e1);
		border-radius: 0.75rem;
		box-shadow: 0 3px 16px #0002;
	}
	.chrome-trigger {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		min-height: 40px !important;
		min-width: 40px !important;
		padding: 0.45rem 0.7rem;
		font-size: 0.8125rem;
	}
	.chrome-menu {
		display: grid;
		gap: 0.35rem;
		padding: 0.7rem;
		margin-bottom: 0.5rem;
		min-width: 12rem;
		font-size: 0.85rem;
	}
	.chrome-menu button {
		min-height: 40px !important;
		text-align: left;
		padding: 0.6rem 0.7rem;
		border-radius: 0.5rem;
	}
	.chrome-menu button:hover {
		background: rgb(128 128 128 / 0.15);
	}
	@media (max-width: 640px) {
		.chrome-trigger span {
			display: none;
		}
		.chrome-trigger {
			justify-content: center;
			padding-inline: 0.55rem;
		}
	}
	.chrome-trigger:focus-visible,
	.chrome-menu button:focus-visible {
		outline: 2px solid var(--mist-accent, #2563eb);
		outline-offset: 2px;
	}
	:global(html[data-sidebar-hidden] #sidebar),
	:global(html[data-sidebar-hidden] .owui-sidebar-shell) {
		display: none !important;
	}
	:global(html[data-sidebar-hidden] #main-content > div) {
		max-width: 100% !important;
		width: 100%;
	}
	:global(html[data-topbar-hidden] #main-content [data-page-toolbar]),
	:global(html[data-topbar-hidden] #main-content nav.drag-region),
	:global(html[data-topbar-hidden] #main-content .owui-chat-topbar) {
		display: none !important;
	}
</style>
