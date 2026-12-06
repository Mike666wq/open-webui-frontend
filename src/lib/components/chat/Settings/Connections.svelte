<script lang="ts">
	import ProviderConnections from '$lib/components/ProviderConnections.svelte';
	import { user } from '$lib/stores';

	// Administrators manage provider connections for everyone; a normal user
	// manages only their own. Same component either way, so the add/test/delete
	// flow from the provider-management guide stays in one place.
	$: mode = $user?.role === 'admin' ? ('admin' as const) : ('personal' as const);
</script>

<ProviderConnections {mode} />
