<script lang="ts">
	import { getContext } from 'svelte';
	import { createBilingual } from '$lib/utils/bilingual';
	import type { ReadingResumePrompt } from '$lib/reading/continuity';

	export let prompt: ReadingResumePrompt | null = null;
	export let onApply: () => void = () => {};
	export let onDismiss: () => void = () => {};

	const i18n = getContext<typeof import('$lib/i18n').default>('i18n');
	$: copy = createBilingual($i18n?.language);
	$: percent = prompt ? Math.round(Math.max(0, Math.min(1, prompt.progress)) * 100) : 0;
</script>

{#if prompt}
	<div
		class="reading-continuity-prompt"
		role="status"
		aria-live="polite"
		data-reading-continuity-prompt
		data-conflict={prompt.conflict ? 'true' : 'false'}
	>
		<button
			type="button"
			class="reading-continuity-prompt__resume"
			on:click={(event) => {
				event.preventDefault();
				event.stopPropagation();
				onApply();
			}}
		>
			<span aria-hidden="true">↧</span>
			<span>
				{#if prompt.conflict}
					{copy(`另一台设备有新进度 · 继续阅读 ${percent}%`, `Another device moved ahead · Continue ${percent}%`)}
				{:else}
					{copy(`继续上次阅读 · ${percent}%`, `Continue reading · ${percent}%`)}
				{/if}
			</span>
		</button>
		<button
			type="button"
			class="reading-continuity-prompt__dismiss"
			aria-label={prompt.conflict
				? copy('保留当前阅读位置', 'Keep current position')
				: copy('忽略续读提示', 'Dismiss continue reading prompt')}
			title={prompt.conflict
				? copy('保留当前阅读位置', 'Keep current position')
				: copy('忽略', 'Dismiss')}
			on:click={(event) => {
				event.preventDefault();
				event.stopPropagation();
				onDismiss();
			}}
		>
			{#if prompt.conflict}
				<span>{copy('保留当前', 'Keep current')}</span>
			{/if}
			<span aria-hidden="true">✕</span>
		</button>
	</div>
{/if}

<style>
	.reading-continuity-prompt {
		position: fixed;
		right: max(0.85rem, env(safe-area-inset-right));
		bottom: calc(0.85rem + env(safe-area-inset-bottom));
		z-index: 70;
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		max-width: min(26rem, calc(100vw - 1.5rem));
		padding: 0.25rem;
		border: 1px solid var(--owui-paper-border, rgb(85 65 40 / 0.18));
		border-radius: 999px;
		background: var(--owui-paper-toolbar, #f1e9db);
		color: var(--owui-paper-ink, #0b1118);
		box-shadow: 0 6px 20px var(--owui-paper-shadow, rgb(19 32 48 / 0.16));
		font-size: 0.75rem;
		line-height: 1.35;
	}
	.reading-continuity-prompt__resume,
	.reading-continuity-prompt__dismiss {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		min-height: 2.25rem;
		border: 0;
		border-radius: 999px;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
		transition:
			background-color 120ms ease,
			color 120ms ease;
	}
	.reading-continuity-prompt__resume {
		min-width: 0;
		padding: 0.35rem 0.7rem;
		font-weight: 600;
		color: var(--owui-paper-soft-link, var(--owui-accent, #2563eb));
		text-align: left;
	}
	.reading-continuity-prompt__resume span:last-child {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.reading-continuity-prompt__resume:hover {
		background: color-mix(in srgb, var(--owui-paper-soft-link, #2563eb) 10%, transparent);
	}
	.reading-continuity-prompt__dismiss {
		flex-shrink: 0;
		padding: 0.35rem 0.55rem;
		color: var(--owui-paper-muted, #4d5d6e);
	}
	.reading-continuity-prompt__dismiss:hover {
		background: color-mix(in srgb, var(--owui-paper-ink, #0b1118) 8%, transparent);
		color: var(--owui-paper-ink, #0b1118);
	}
	.reading-continuity-prompt__resume:focus-visible,
	.reading-continuity-prompt__dismiss:focus-visible {
		outline: 2px solid var(--owui-paper-soft-link, #2563eb);
		outline-offset: 2px;
	}
	@media (max-width: 640px) {
		.reading-continuity-prompt {
			left: 50%;
			right: auto;
			transform: translateX(-50%);
			max-width: calc(100vw - 1.25rem);
		}
		.reading-continuity-prompt__resume,
		.reading-continuity-prompt__dismiss {
			min-height: 2.5rem;
		}
	}
</style>
