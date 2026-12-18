<script lang="ts">
	import { getContext } from 'svelte';
	import type { SearchResult } from '$lib/apis/search';
	import HighlightedText from './HighlightedText.svelte';

	const i18n: any = getContext('i18n');
	export let result: SearchResult;
	export let query = '';

	// The search response carries the raw ASR transcript excerpt directly.
	$: text = (result.preview || result.snippet || '').trim();
</script>

{#if text}
	<div class="recording-preview" data-testid="recording-preview">
		<p class="whitespace-pre-wrap break-words text-xs leading-snug">
			<HighlightedText {text} {query} />
		</p>
	</div>
{:else}
	<p
		class="recording-preview text-xs text-base-500 dark:text-base-400"
		data-testid="recording-preview"
	>
		{$i18n.t('No transcript preview available')}
	</p>
{/if}
