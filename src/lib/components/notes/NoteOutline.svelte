<script lang="ts">
	import { getContext, onDestroy, onMount, tick } from 'svelte';
	import { activeHeadingIndex } from '$lib/reading/position';
	const i18n = getContext<any>('i18n');
	export let editor: any = null;
	let open = false;
	let trigger: HTMLButtonElement;
	let headings: { level: number; text: string; pos: number }[] = [];
	let currentEditor: any;
	let activeIndex = -1;
	let scrollFrame = 0;
	const scrollContainer = () => document.getElementById('note-content-container');
	const updateActive = () => {
		const container = scrollContainer();
		if (!container || !editor) {
			activeIndex = -1;
			return;
		}
		const containerTop = container.getBoundingClientRect().top;
		const rows: { top: number; bottom: number }[] = [];
		for (const heading of headings) {
			const node = editor.view?.nodeDOM?.(heading.pos) as HTMLElement | null;
			if (!node) continue;
			const rect = node.getBoundingClientRect();
			rows.push({ top: rect.top, bottom: rect.bottom });
		}
		activeIndex = activeHeadingIndex(rows, containerTop);
	};
	function handleScroll() {
		if (!open || scrollFrame) return;
		scrollFrame = requestAnimationFrame(() => {
			scrollFrame = 0;
			updateActive();
		});
	}
	function refresh() {
		const rows: typeof headings = [];
		editor?.state.doc.descendants((node: any, pos: number) => {
			if (node.type.name === 'heading')
				rows.push({ level: node.attrs.level, text: node.textContent, pos });
		});
		headings = rows;
		if (open) void tick().then(updateActive);
	}
	onMount(() => {
		document.addEventListener('scroll', handleScroll, true);
		return () => {
			document.removeEventListener('scroll', handleScroll, true);
			if (scrollFrame) cancelAnimationFrame(scrollFrame);
		};
	});
	$: if (currentEditor !== editor) {
		currentEditor?.off('update', refresh);
		currentEditor = editor;
		editor?.on('update', refresh);
		refresh();
	}
	onDestroy(() => currentEditor?.off('update', refresh));
	function jump(pos: number) {
		const element = editor?.view.nodeDOM(pos) as HTMLElement;
		open = false;
		// Do not focus or modify ProseMirror's heading DOM: that can restore its
		// previous selection and move the viewport away from the chosen heading.
		trigger?.focus({ preventScroll: true });
		element?.scrollIntoView({ block: 'start', behavior: 'auto' });
		activeIndex = headings.findIndex((heading) => heading.pos === pos);
	}
</script>

<div class="outline-control">
	<button
		bind:this={trigger}
		type="button"
		aria-label={$i18n.t('Note outline')}
		aria-expanded={open}
		on:click={() => {
			open = !open;
			if (open) void tick().then(updateActive);
		}}>☷ <span>{$i18n.t('Contents')}</span></button
	>
	{#if open}<nav class="outline-popover" aria-label={$i18n.t('Note outline')}>
			<div class="outline-heading">
				<strong>{$i18n.t('Contents')}</strong><button
					aria-label={$i18n.t('Close')}
					on:click={() => (open = false)}>×</button
				>
			</div>
			{#each headings as heading, index}<button
					class:active={activeIndex === index}
					aria-current={activeIndex === index ? 'location' : undefined}
					style:padding-left={`${0.75 + (heading.level - 1) * 0.8}rem`}
					on:click={() => jump(heading.pos)}>{heading.text || $i18n.t('Untitled')}</button
				>{/each}
			{#if !headings.length}<p>{$i18n.t('Add headings to create an outline.')}</p>{/if}
		</nav>{/if}
</div>

<style>
	.outline-control {
		position: relative;
		flex-shrink: 0;
		font-size: 0.8rem;
	}
	.outline-control > button {
		padding: 0.4rem 0.6rem;
		border: 1px solid var(--mist-border, #cbd5e1);
		border-radius: 0.6rem;
		color: var(--mist-ink, #172334);
		transition:
			background-color 120ms ease,
			border-color 120ms ease;
	}
	.outline-control > button:hover,
	.outline-control > button[aria-expanded='true'] {
		background: color-mix(in srgb, var(--mist-accent, #2563eb) 9%, transparent);
		border-color: color-mix(in srgb, var(--mist-accent, #2563eb) 35%, var(--mist-border, #cbd5e1));
	}
	.outline-control > button:focus-visible,
	.outline-popover button:focus-visible {
		outline: 2px solid var(--mist-accent, #2563eb);
		outline-offset: 2px;
	}
	.outline-popover {
		position: absolute;
		top: 100%;
		right: 0;
		width: min(20rem, 85vw);
		max-height: 60dvh;
		overflow: auto;
		overscroll-behavior: contain;
		background: rgb(var(--mist-surface-rgb, 255 255 255) / 0.97);
		color: var(--mist-ink, #172334);
		border: 1px solid var(--mist-border, #cbd5e1);
		box-shadow: 0 12px 34px color-mix(in srgb, var(--mist-shadow, #000) 90%, transparent);
		backdrop-filter: blur(var(--mist-reading-blur, 18px));
		-webkit-backdrop-filter: blur(var(--mist-reading-blur, 18px));
		padding: 0.5rem;
		border-radius: 0.8rem;
		z-index: 35;
	}
	.outline-heading {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 0.4rem 0.7rem;
		color: var(--mist-ink, #172334);
	}
	.outline-popover > button {
		display: block;
		width: 100%;
		text-align: left;
		padding: 0.6rem 0.75rem;
		border-radius: 0.5rem;
		color: var(--mist-ink, #172334);
		overflow-wrap: anywhere;
		transition: background-color 120ms ease;
	}
	.outline-popover > button:hover {
		background: color-mix(in srgb, var(--mist-accent, #2563eb) 8%, transparent);
	}
	.outline-popover > button.active {
		background: color-mix(in srgb, var(--mist-accent, #2563eb) 12%, transparent);
		color: var(--mist-ink, #172334);
		font-weight: 600;
	}
	.outline-popover p {
		padding: 0.8rem;
		color: var(--mist-muted, #526174);
	}
	@media (max-width: 640px) {
		.outline-control > button {
			min-height: 2.25rem;
			padding: 0.45rem 0.65rem;
		}
		.outline-popover {
			position: fixed;
			top: calc(3.5rem + env(safe-area-inset-top));
			left: 1rem;
			right: 1rem;
			width: auto;
		}
		.outline-popover > button {
			min-height: 2.25rem;
			line-height: 1.5;
		}
	}
</style>
