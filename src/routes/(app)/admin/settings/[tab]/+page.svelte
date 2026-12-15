<script>
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { onMount } from 'svelte';

	const KEPT_TABS = [
		'authentication',
		'interface',
		'connections',
		'models',
		'documents',
		'audio',
		'services'
	];

	onMount(() => {
		const params = new URLSearchParams($page.url.searchParams);
		const requested = $page.params.tab ?? 'connections';
		const tab = KEPT_TABS.includes(requested) ? requested : 'connections';
		params.set('settings', `admin:${tab}`);
		goto(`/?${params.toString()}`, { replaceState: true });
	});
</script>
