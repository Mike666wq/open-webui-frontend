<script lang="ts">
	import { getContext, onMount } from 'svelte';
	import Dropdown from '$lib/components/common/Dropdown.svelte';
	import {
		initPageChrome,
		pageChromeState,
		restorePageChrome,
		togglePageNavigation,
		togglePageTopbar
	} from '$lib/utils/page-chrome';

	/** 折叠（rail）与展开侧栏共用，图标紧凑模式只显示图标。 */
	export let compact = false;

	const i18n = getContext<typeof import('$lib/i18n').default>('i18n');
	let open = false;

	onMount(() => {
		initPageChrome();
	});
</script>

<Dropdown
	bind:show={open}
	side="top"
	align="start"
	contentClass="qy-shell-layout-popover chrome-menu"
	triggerTestId="page-chrome-controls"
>
	<button
		type="button"
		class="qy-shell-tool-btn {compact ? 'is-compact' : ''}"
		class:is-open={open}
		aria-label={$i18n.t('Page layout')}
		title={$i18n.t('Page layout')}
		aria-expanded={open}
	>
		<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
			<rect x="3.6" y="4.5" width="16.8" height="15" rx="2.6" stroke="currentColor" stroke-width="1.7" />
			<path d="M9.4 4.8v14.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
			<path d="M12.6 9.1h4.8M12.6 12h4.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
		</svg>
		{#if !compact}
			<span class="qy-shell-tool-label">{$i18n.t('Layout')}</span>
		{/if}
	</button>

	<svelte:fragment slot="content">
		<div class="qy-shell-layout-panel" role="group" aria-label={$i18n.t('Page layout')}>
			<strong>{$i18n.t('Page layout')}</strong>
			<button
				type="button"
				aria-pressed={$pageChromeState.topHidden}
				on:click={togglePageTopbar}
				>{$i18n.t($pageChromeState.topHidden ? 'Show page toolbar' : 'Hide page toolbar')}</button
			>
			<button
				type="button"
				aria-pressed={$pageChromeState.sideHidden}
				on:click={togglePageNavigation}
				>{$i18n.t($pageChromeState.sideHidden ? 'Show navigation' : 'Hide navigation')}</button
			>
			<button
				type="button"
				on:click={() => {
					restorePageChrome();
					open = false;
				}}>{$i18n.t('Restore page layout')}</button
			>
		</div>
	</svelte:fragment>
</Dropdown>
