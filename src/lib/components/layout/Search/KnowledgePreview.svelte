<script lang="ts">
	import { getContext, onDestroy, tick } from 'svelte';
	import { getKnowledgeById } from '$lib/apis/knowledge';
	import { getKnowledgeDocument } from '$lib/apis/knowledge/documents';
	import type { SearchResult } from '$lib/apis/search';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import HighlightedText from './HighlightedText.svelte';
	import PreviewMarkdown from './PreviewMarkdown.svelte';
	import { previewErrorMessage, resolveSearchTarget } from './search-utils';
	import {
		clearSearchHighlight,
		highlightSearchInContainer,
		WORKSPACE_SEARCH_HIGHLIGHT
	} from './search-highlight';

	const i18n: any = getContext('i18n');
	export let result: SearchResult;
	export let query = '';

	let loading = true;
	let error = '';
	let knowledgeDescription = '';
	let knowledgeName = '';
	let documentContent = '';
	let documentName = '';
	let loadedKey = '';
	let generation = 0;
	let controller: AbortController | undefined;
	let body: HTMLDivElement;

	$: target = resolveSearchTarget(result);
	$: previewKey = `${result.id}\0${query}\0${target.knowledgeId}\0${target.fileId}`;
	$: if (previewKey !== loadedKey) {
		loadedKey = previewKey;
		void load();
	}

	async function load() {
		const ticket = ++generation;
		controller?.abort();
		controller = new AbortController();
		loading = true;
		error = '';
		knowledgeDescription = '';
		knowledgeName = '';
		documentContent = '';
		documentName = '';
		clearSearchHighlight(WORKSPACE_SEARCH_HIGHLIGHT);

		const subject = result.kind === 'knowledge' ? 'knowledge' : 'document';
		try {
			if (result.kind === 'knowledge') {
				if (!target.knowledgeId) throw new Error('Knowledge base id missing');
				const knowledge = await getKnowledgeById(localStorage.token, target.knowledgeId);
				if (ticket !== generation) return;
				if (!knowledge) throw new Error('Knowledge base unavailable');
				knowledgeName = String(knowledge.name ?? result.title ?? '');
				knowledgeDescription = String(knowledge.description ?? result.preview ?? '');
			} else {
				if (!target.knowledgeId || !target.fileId) throw new Error('Knowledge file id missing');
				const document = await getKnowledgeDocument(
					localStorage.token,
					target.knowledgeId,
					target.fileId,
					{ signal: controller.signal }
				);
				if (ticket !== generation) return;
				documentName = document.filename || result.title || '';
				documentContent = document.content || result.preview || '';
			}
		} catch (cause) {
			if (ticket !== generation || controller.signal.aborted) return;
			error = previewErrorMessage(cause, subject, (key) => $i18n.t(key));
		} finally {
			if (ticket === generation) loading = false;
		}

		if (ticket !== generation || !query.trim()) return;
		await tick();
		if (ticket !== generation || !body) return;
		highlightSearchInContainer(body, query, WORKSPACE_SEARCH_HIGHLIGHT);
	}

	onDestroy(() => {
		generation += 1;
		controller?.abort();
		clearSearchHighlight(WORKSPACE_SEARCH_HIGHLIGHT);
	});
</script>

{#if loading}
	<div class="flex justify-center py-6 text-base-400">
		<Spinner className="size-4" />
	</div>
{:else if error}
	<div class="py-4 text-xs text-base-500 dark:text-base-400">
		<p role="alert">{error}</p>
		<button class="mt-2 underline underline-offset-2" on:click={load}>
			{$i18n.t('Try again')}
		</button>
	</div>
{:else if result.kind === 'knowledge'}
	<div bind:this={body} class="space-y-1">
		{#if knowledgeName && knowledgeName !== result.title}
			<p class="text-[0.6875rem] text-base-500 dark:text-base-400">{knowledgeName}</p>
		{/if}
		{#if knowledgeDescription}
			<p class="whitespace-pre-wrap break-words text-xs leading-snug">
				<HighlightedText text={knowledgeDescription} {query} />
			</p>
		{:else}
			<p class="text-xs text-base-500 dark:text-base-400">{$i18n.t('No description')}</p>
		{/if}
	</div>
{:else}
	<div bind:this={body}>
		{#if documentContent}
			<PreviewMarkdown id={`knowledge-search-preview-${result.id}`} content={documentContent} />
		{:else}
			<p class="whitespace-pre-wrap break-words text-xs leading-snug">
				<HighlightedText text={result.preview} {query} />
			</p>
		{/if}
		{#if documentName && documentName !== result.title}
			<p class="mt-2 text-[0.6875rem] text-base-500 dark:text-base-400">{documentName}</p>
		{/if}
	</div>
{/if}

<style>
	:global(::highlight(workspace-search-match)) {
		background-color: color-mix(in srgb, #f59e0b 38%, transparent);
		color: inherit;
	}
</style>
