<script lang="ts">
	import { getContext } from 'svelte';
	import { toast } from 'svelte-sonner';

	import { page } from '$app/stores';
	import { showSidebar, WEBUI_NAME } from '$lib/stores';
	import Home from '$lib/components/qiyue/Home.svelte';
	import { formatQiyueTitle } from '$lib/utils/qiyue-title';

	const i18n = getContext<any>('i18n');

	$: error = $page.url.searchParams.get('error');
	$: if (error) toast.error(error);
</script>

<svelte:head>
	<!-- LICENSE covers this Open WebUI browser-title identifier.
	Do not alter, remove, obscure, or replace it except as LICENSE permits:
	https://docs.openwebui.com/license. -->
	<title>{formatQiyueTitle('', $WEBUI_NAME, $i18n?.language)}</title>
</svelte:head>

<div
	class="owui-workspace-home relative flex-1 min-w-0 w-full h-screen max-h-[100dvh] overflow-y-auto {$showSidebar
		? 'md:max-w-[calc(100%-var(--sidebar-width))]'
		: ''}"
	data-testid="workspace-home"
>
	<Home />
</div>
