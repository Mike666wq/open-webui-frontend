<script lang="ts">
	import { toast } from 'svelte-sonner';

	import { page } from '$app/stores';
	import { showSidebar } from '$lib/stores';
	import Home from '$lib/components/qiyue/Home.svelte';

	$: error = $page.url.searchParams.get('error');
	$: if (error) toast.error(error);
</script>

<div
	class="owui-workspace-home relative flex-1 min-w-0 w-full h-screen max-h-[100dvh] overflow-y-auto {$showSidebar
		? 'md:max-w-[calc(100%-var(--sidebar-width))]'
		: ''}"
	data-testid="workspace-home"
>
	<Home />
</div>
