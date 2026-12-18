<script lang="ts">
	import { getContext, onDestroy, tick } from 'svelte';
	import { getNoteById } from '$lib/apis/notes';
	import PreviewMarkdown from './PreviewMarkdown.svelte';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import { previewErrorMessage, extractSearchTerms } from './search-utils';

	const i18n: any = getContext('i18n');
	export let id: string;
	export let query = '';
	let content = '';
	let loading = true;
	let error = false;
	let errorMessage = '';
	let generation = 0;
	let body: HTMLDivElement;
	$: load(id, query);

	async function load(noteId: string, search: string) {
		const version = ++generation;
		loading = true;
		error = false;
		errorMessage = '';
		content = '';
		try {
			const note = await getNoteById(localStorage.token, noteId);
			if (version !== generation) return;
			if (!note) throw new Error('Note not found');
			const terms = extractSearchTerms(search);
			const pages = note.data?.pages ?? [];
			const match =
				pages.find(
					(p: any) =>
						terms.length &&
						terms.every((term) => `${p.title} ${p.content.md}`.toLowerCase().includes(term))
				) ??
				pages.find((p: any) =>
					terms.some((term) => `${p.title} ${p.content.md}`.toLowerCase().includes(term))
				) ??
				pages[0];
			content = match ? `## ${match.title}\n\n${match.content.md}` : (note.data?.content?.md ?? '');
			loading = false;
			await tick();
			if (version !== generation || !body || !search.trim()) return;
			const termsLower = extractSearchTerms(search);
			const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
			let node: Node | null;
			while ((node = walker.nextNode())) {
				if (termsLower.some((term) => node!.textContent?.toLowerCase().includes(term))) {
					node.parentElement?.scrollIntoView({ block: 'center' });
					break;
				}
			}
		} catch (cause) {
			if (version !== generation) return;
			error = true;
			errorMessage = previewErrorMessage(cause, 'note', (key) => $i18n.t(key));
			loading = false;
		}
	}
	onDestroy(() => (generation += 1));
</script>

{#if loading}<div class="flex justify-center py-6 text-base-400">
		<Spinner className="size-4" />
	</div>
{:else if error}<div class="py-4 text-xs text-base-500 dark:text-base-400">
		<p role="alert">{errorMessage || $i18n.t('Failed to load note preview')}</p>
		<button class="mt-2 underline underline-offset-2" on:click={() => load(id, query)}
			>{$i18n.t('Try again')}</button
		>
	</div>
{:else}<div bind:this={body}>
		<PreviewMarkdown id={`note-search-preview-${id}`} {content} />
	</div>{/if}
