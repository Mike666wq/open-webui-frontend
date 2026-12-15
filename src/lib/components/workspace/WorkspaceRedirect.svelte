<script lang="ts">
	import { getPageContext } from '$lib/utils/page';
	const { goto } = getPageContext();

	import { user } from '$lib/stores';
	import { onMount } from 'svelte';

	onMount(() => {
		if ($user?.role === 'admin' || $user?.permissions?.workspace?.knowledge) {
			goto('/workspace/knowledge', { replaceState: true });
		} else {
			goto('/', { replaceState: true });
		}
	});
</script>
