<script lang="ts">
	import { getContext } from 'svelte';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import type {
		KnowledgeDocument,
		KnowledgeDocumentVersionSummary
	} from '$lib/apis/knowledge/documents';

	export let versions: KnowledgeDocumentVersionSummary[] = [];
	export let loading = false;
	export let error = '';
	export let selectedVersion = '';
	export let selectedDocument: KnowledgeDocument | null = null;
	export let loadingVersion = false;
	export let restoring = false;
	export let currentVersion = '';
	export let readOnly = false;
	export let onSelect: (version: string) => void = () => {};
	export let onRestore: (version: string) => void = () => {};
	export let onClose: () => void = () => {};

	const i18n = getContext<any>('i18n');
	let zh = false;
	$: zh = String($i18n?.language ?? '')
		.toLowerCase()
		.startsWith('zh');
	const copy = (chinese: string, english: string) => (zh ? chinese : english);

	const formatTime = (value: string | number | null | undefined): string => {
		if (value === null || value === undefined || value === '') return '';
		const date =
			typeof value === 'number'
				? new Date(value < 100000000000 ? value * 1000 : value)
				: new Date(value);
		return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
	};

	const shortVersion = (version: string): string =>
		version.length > 18 ? `${version.slice(0, 10)}…${version.slice(-6)}` : version;
</script>

<aside class="knowledge-doc-history" aria-label={copy('版本文档历史', 'Document version history')}>
	<header class="knowledge-doc-panel-head">
		<div class="knowledge-doc-panel-title">{copy('版本历史', 'Version history')}</div>
		<button
			type="button"
			class="knowledge-doc-panel-close"
			aria-label={copy('关闭版本历史', 'Close version history')}
			on:click={onClose}>×</button
		>
	</header>

	<div class="knowledge-doc-history__body">
		{#if error}
			<div class="knowledge-doc-history__error" role="alert">{error}</div>
		{/if}
		{#if loading}
			<div class="knowledge-doc-history__loading" role="status">
				<Spinner className="size-4" />
				<span>{copy('正在加载版本…', 'Loading versions…')}</span>
			</div>
		{:else if !versions.length && !error}
			<p class="knowledge-doc-panel-empty">
				{copy('暂无历史版本。', 'No saved versions yet.')}
			</p>
		{:else}
			<ul class="knowledge-doc-history__list">
				{#each versions as version (version.version)}
					<li>
						<button
							type="button"
							class="knowledge-doc-history__item"
							class:is-selected={selectedVersion === version.version}
							aria-pressed={selectedVersion === version.version}
							title={version.version}
							on:click={() => onSelect(version.version)}
						>
							<code>{shortVersion(version.version)}</code>
							{#if version.version === currentVersion}
								<span class="knowledge-doc-history__current">{copy('当前', 'Current')}</span>
							{/if}
							{#if formatTime(version.created_at)}
								<span class="knowledge-doc-history__time">{formatTime(version.created_at)}</span>
							{/if}
						</button>
					</li>
				{/each}
			</ul>
		{/if}

		{#if loadingVersion}
			<div class="knowledge-doc-history__loading" role="status">
				<Spinner className="size-4" />
				<span>{copy('正在读取所选版本…', 'Loading selected version…')}</span>
			</div>
		{:else if selectedDocument}
			<div class="knowledge-doc-history__preview">
				<div class="knowledge-doc-history__preview-meta">
					<span>{selectedDocument.filename}</span>
					<span>{copy('附件', 'Attachments')} {selectedDocument.attachments.length}</span>
				</div>
				<pre>{selectedDocument.content}</pre>
				{#if !readOnly}<button
						type="button"
						class="knowledge-doc-history__restore"
						disabled={restoring || selectedVersion === currentVersion || loadingVersion}
						on:click={() => onRestore(selectedVersion)}
					>
						{#if restoring}
							<Spinner className="size-3.5" />
							{copy('正在恢复…', 'Restoring…')}
						{:else if selectedVersion === currentVersion}
							{copy('已是当前版本', 'Already current')}
						{:else}
							{copy('恢复此版本', 'Restore this version')}
						{/if}
					</button>{/if}
			</div>
		{/if}
	</div>
</aside>

<style>
	.knowledge-doc-history {
		display: flex;
		flex-direction: column;
		min-height: 0;
		height: 100%;
		color: var(--owui-paper-ink, #0b1118);
		background: var(--owui-paper-bg-soft, #fcf7ef);
	}
	.knowledge-doc-panel-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.6rem 0.75rem;
		border-bottom: 1px solid var(--owui-paper-border, rgb(85 65 40 / 0.16));
	}
	.knowledge-doc-panel-title {
		font-weight: 600;
		font-size: 0.82rem;
		color: var(--owui-paper-soft-ink, #0b1118);
	}
	.knowledge-doc-panel-close {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 2rem;
		min-height: 2rem;
		border-radius: 0.55rem;
		border: 1px solid transparent;
		color: var(--owui-paper-soft-muted, #4d5d6e);
		background: transparent;
		font-size: 1.1rem;
		line-height: 1;
	}
	.knowledge-doc-panel-close:hover {
		background: color-mix(in srgb, var(--owui-paper-soft-link, #2563eb) 9%, transparent);
		color: var(--owui-paper-soft-ink, #0b1118);
	}
	.knowledge-doc-panel-close:focus-visible,
	.knowledge-doc-history__item:focus-visible,
	.knowledge-doc-history__restore:focus-visible {
		outline: 2px solid var(--owui-paper-soft-link, #2563eb);
		outline-offset: 2px;
	}
	.knowledge-doc-history__body {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 0.5rem;
	}
	.knowledge-doc-panel-empty {
		padding: 1rem 0.5rem;
		font-size: 0.78rem;
		color: var(--owui-paper-soft-muted, #4d5d6e);
	}
	.knowledge-doc-history__error {
		margin-bottom: 0.5rem;
		padding: 0.5rem 0.65rem;
		border-radius: 0.6rem;
		background: color-mix(in srgb, #b91c1c 10%, transparent);
		color: #7f1d1d;
		font-size: 0.75rem;
		overflow-wrap: anywhere;
	}
	.knowledge-doc-history__loading {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.7rem 0.35rem;
		font-size: 0.76rem;
		color: var(--owui-paper-soft-muted, #4d5d6e);
	}
	.knowledge-doc-history__list {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.knowledge-doc-history__item {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.3rem 0.45rem;
		width: 100%;
		min-width: 0;
		padding: 0.45rem 0.55rem;
		border: 1px solid var(--owui-paper-soft-border, rgb(85 65 40 / 0.16));
		border-radius: 0.6rem;
		background: transparent;
		color: var(--owui-paper-soft-ink, #0b1118);
		font-size: 0.75rem;
		text-align: start;
	}
	.knowledge-doc-history__item:hover,
	.knowledge-doc-history__item.is-selected {
		background: color-mix(in srgb, var(--owui-paper-soft-link, #2563eb) 9%, transparent);
		border-color: color-mix(
			in srgb,
			var(--owui-paper-soft-link, #2563eb) 35%,
			var(--owui-paper-soft-border, rgb(85 65 40 / 0.16))
		);
	}
	.knowledge-doc-history__item code {
		overflow-wrap: anywhere;
		font-size: 0.73rem;
	}
	.knowledge-doc-history__current {
		padding: 0.05rem 0.35rem;
		border-radius: 999px;
		background: color-mix(in srgb, #15803d 12%, transparent);
		font-size: 0.65rem;
	}
	.knowledge-doc-history__time {
		flex-basis: 100%;
		font-size: 0.67rem;
		color: var(--owui-paper-soft-muted, #4d5d6e);
	}
	.knowledge-doc-history__preview {
		margin-top: 0.65rem;
		padding-top: 0.65rem;
		border-top: 1px solid var(--owui-paper-soft-border, rgb(85 65 40 / 0.16));
	}
	.knowledge-doc-history__preview-meta {
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
		margin-bottom: 0.35rem;
		font-size: 0.72rem;
		color: var(--owui-paper-soft-muted, #4d5d6e);
	}
	.knowledge-doc-history__preview pre {
		max-height: 14rem;
		overflow: auto;
		margin: 0 0 0.55rem;
		padding: 0.55rem;
		border: 1px solid var(--owui-paper-soft-border, rgb(85 65 40 / 0.16));
		border-radius: 0.55rem;
		background: color-mix(in srgb, var(--owui-paper-bg-soft, #fcf7ef) 75%, transparent);
		color: var(--owui-paper-soft-ink, #0b1118);
		font-family:
			ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'PingFang SC',
			'Microsoft YaHei', monospace;
		font-size: 0.7rem;
		line-height: 1.55;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.knowledge-doc-history__restore {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		width: 100%;
		min-height: 2rem;
		padding: 0.25rem 0.65rem;
		border: 1px solid
			color-mix(
				in srgb,
				var(--owui-paper-soft-link, #2563eb) 40%,
				var(--owui-paper-soft-border, rgb(85 65 40 / 0.16))
			);
		border-radius: 0.55rem;
		background: color-mix(in srgb, var(--owui-paper-soft-link, #2563eb) 10%, transparent);
		color: var(--owui-paper-soft-ink, #0b1118);
		font-size: 0.77rem;
		font-weight: 550;
	}
	.knowledge-doc-history__restore:disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}
	@media (max-width: 640px) {
		.knowledge-doc-panel-close,
		.knowledge-doc-history__restore {
			min-height: 36px;
		}
	}
</style>
