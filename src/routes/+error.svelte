<script lang="ts">
	import { getContext } from 'svelte';
	import { page } from '$app/stores';
	import { WEBUI_NAME } from '$lib/stores';
	import { WEBUI_BASE_URL } from '$lib/constants';
	import { formatQiyueTitle } from '$lib/utils/qiyue-title';

	const i18n = getContext<any>('i18n');
</script>

<svelte:head>
	<!-- LICENSE covers this Open WebUI browser-title identifier.
	Do not alter, remove, obscure, or replace it except as LICENSE permits:
	https://docs.openwebui.com/license. -->
	<title>{formatQiyueTitle(String($page.status), $WEBUI_NAME, $i18n?.language)}</title>
</svelte:head>

<div class="min-h-dvh bg-base-0 text-base-1000 dark:bg-base-1000 dark:text-base-0 relative">
	<div class="w-full absolute top-0 left-0 right-0 h-8 drag-region"></div>
	<main
		id="main-content"
		tabindex="-1"
		class="min-h-dvh w-full p-6 flex items-center justify-center text-center"
	>
		<h1 class="text-xl font-normal text-balance dark:text-base-100">
			{$page.status}{#if $page.error?.message}: {$page.error.message}{/if}
		</h1>
	</main>

	<div class="fixed top-0 left-0 m-10 z-50">
		<img
			crossorigin="anonymous"
			src="{WEBUI_BASE_URL}/static/favicon.png"
			class="w-6 rounded-full"
			alt="{$WEBUI_NAME} logo"
		/>
	</div>
</div>
