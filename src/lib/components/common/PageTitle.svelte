<script lang="ts">
	import { getContext } from 'svelte';
	import { WEBUI_NAME } from '$lib/stores';
	import { getPageContext } from '$lib/utils/page';
	import { formatQiyueTitle, stripQiyueTitleBrand } from '$lib/utils/qiyue-title';

	const i18n = getContext<any>('i18n');
	export let title: string;
	const { tab } = getPageContext();

	$: baseTitle = stripQiyueTitleBrand(title, $WEBUI_NAME, $i18n?.language);
	$: tab?.setTitle(baseTitle);
</script>

<svelte:head
	>{#if !tab}<title
			>{formatQiyueTitle(baseTitle, $WEBUI_NAME, $i18n?.language)}</title
		>{/if}</svelte:head
>
