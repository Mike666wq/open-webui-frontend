<script lang="ts">
	import { getContext } from 'svelte';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import type { KnowledgeDocumentAttachment } from '$lib/apis/knowledge/documents';
	import {
		attachmentStatusLabel,
		countUnresolvedAttachments,
		effectiveAttachmentStatus
	} from './document-library';

	export let attachments: KnowledgeDocumentAttachment[] = [];
	export let attachmentUrls: Record<string, string> = {};
	export let failedRefs: Record<string, boolean> = {};
	export let readOnly = true;
	export let busy = false;
	export let onRepair: (attachment: KnowledgeDocumentAttachment) => void = () => {};
	export let onClose: () => void = () => {};

	const i18n = getContext<any>('i18n');
	let zh = false;
	$: zh = String($i18n?.language ?? '')
		.toLowerCase()
		.startsWith('zh');
	const copy = (chinese: string, english: string) => (zh ? chinese : english);

	const unresolvedCount = (
		items: KnowledgeDocumentAttachment[],
		urls: Record<string, string>,
		failed: Record<string, boolean>
	) => countUnresolvedAttachments(items, urls, failed);

	const previewFor = (attachment: KnowledgeDocumentAttachment, urls: Record<string, string>) => {
		const url = urls[attachment.ref];
		if (url) return url;
		if (attachment.status === 'external' && /^(https?:\/\/|\/)/i.test(attachment.ref))
			return attachment.ref;
		return '';
	};

	const repairLabel = (
		attachment: KnowledgeDocumentAttachment,
		urls: Record<string, string>,
		failed: Record<string, boolean>
	) => {
		const status = effectiveAttachmentStatus(attachment, urls, failed);
		if (status === 'external') return copy('转存', 'Save copy');
		if (status === 'ready') return copy('替换', 'Replace');
		return copy('补图', 'Repair');
	};
</script>

<aside class="knowledge-doc-attachments" aria-label={copy('文档附件', 'Document attachments')}>
	<header class="knowledge-doc-panel-head">
		<div class="knowledge-doc-panel-title">
			<span>{copy('附件', 'Attachments')}</span>
			<span class="knowledge-doc-panel-count">{attachments.length}</span>
			{#if unresolvedCount(attachments, attachmentUrls, failedRefs) > 0}
				<span class="knowledge-doc-panel-warning">
					{copy('待处理', 'Needs attention')}
					{unresolvedCount(attachments, attachmentUrls, failedRefs)}
				</span>
			{/if}
		</div>
		<button
			type="button"
			class="knowledge-doc-panel-close"
			aria-label={copy('关闭附件面板', 'Close attachments panel')}
			on:click={onClose}>×</button
		>
	</header>

	<div class="knowledge-doc-attachments__body">
		{#if !attachments.length}
			<p class="knowledge-doc-panel-empty">
				{copy('本文档没有图片引用。', 'This document has no image references.')}
			</p>
		{:else}
			<ul class="knowledge-doc-attachments__list">
				{#each attachments as attachment (attachment.ref + ':' + (attachment.file_id ?? ''))}
					{@const status = effectiveAttachmentStatus(attachment, attachmentUrls, failedRefs)}
					{@const preview = previewFor(attachment, attachmentUrls)}
					<li class="knowledge-doc-attachment" data-status={status}>
						<div class="knowledge-doc-attachment__thumb">
							{#if preview}
								<img src={preview} alt={attachment.alt || attachment.ref} loading="lazy" />
							{:else}
								<span aria-hidden="true">{status === 'loading' ? '…' : '!'}</span>
							{/if}
						</div>
						<div class="knowledge-doc-attachment__meta">
							<div class="knowledge-doc-attachment__title">
								<span class="knowledge-doc-attachment__alt">
									{attachment.alt || copy('未命名图片', 'Untitled image')}
								</span>
								<span class="knowledge-doc-attachment__status" data-status={status}>
									{attachmentStatusLabel(status, copy)}
								</span>
							</div>
							<code class="knowledge-doc-attachment__ref" title={attachment.ref}
								>{attachment.ref}</code
							>
						</div>
						{#if !readOnly}
							<button
								type="button"
								class="knowledge-doc-attachment__action"
								disabled={busy}
								on:click={() => onRepair(attachment)}
							>
								{#if busy}
									<Spinner className="size-3" />
								{:else}
									{repairLabel(attachment, attachmentUrls, failedRefs)}
								{/if}
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</aside>

<style>
	.knowledge-doc-attachments {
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
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.4rem;
		font-weight: 600;
		font-size: 0.82rem;
		color: var(--owui-paper-soft-ink, #0b1118);
	}
	.knowledge-doc-panel-count {
		padding: 0.05rem 0.4rem;
		border-radius: 999px;
		background: color-mix(in srgb, var(--owui-paper-soft-link, #2563eb) 12%, transparent);
		font-size: 0.72rem;
		font-weight: 600;
	}
	.knowledge-doc-panel-warning {
		font-size: 0.72rem;
		font-weight: 500;
		color: var(--owui-paper-soft-link, #2563eb);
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
	.knowledge-doc-attachment__action:focus-visible {
		outline: 2px solid var(--owui-paper-soft-link, #2563eb);
		outline-offset: 2px;
	}
	.knowledge-doc-attachments__body {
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
	.knowledge-doc-attachments__list {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.knowledge-doc-attachment {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-width: 0;
		padding: 0.45rem;
		border: 1px solid var(--owui-paper-soft-border, rgb(85 65 40 / 0.16));
		border-radius: 0.65rem;
		background: color-mix(in srgb, var(--owui-paper-bg-soft, #fcf7ef) 70%, transparent);
	}
	.knowledge-doc-attachment[data-status='missing'],
	.knowledge-doc-attachment[data-status='ambiguous'],
	.knowledge-doc-attachment[data-status='unavailable'] {
		border-color: color-mix(in srgb, var(--owui-paper-soft-link, #2563eb) 38%, transparent);
	}
	.knowledge-doc-attachment__thumb {
		display: flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 auto;
		width: 2.4rem;
		height: 2.4rem;
		overflow: hidden;
		border-radius: 0.45rem;
		border: 1px solid var(--owui-paper-soft-border, rgb(85 65 40 / 0.16));
		color: var(--owui-paper-soft-muted, #4d5d6e);
		font-size: 0.8rem;
		font-weight: 700;
	}
	.knowledge-doc-attachment__thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.knowledge-doc-attachment__meta {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.15rem;
		min-width: 0;
	}
	.knowledge-doc-attachment__title {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		min-width: 0;
	}
	.knowledge-doc-attachment__alt {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 0.78rem;
		font-weight: 550;
		color: var(--owui-paper-soft-ink, #0b1118);
	}
	.knowledge-doc-attachment__status {
		flex-shrink: 0;
		padding: 0.05rem 0.35rem;
		border-radius: 999px;
		background: color-mix(in srgb, var(--owui-paper-soft-link, #2563eb) 10%, transparent);
		color: var(--owui-paper-soft-ink, #0b1118);
		font-size: 0.65rem;
		line-height: 1.4;
	}
	.knowledge-doc-attachment__status[data-status='ready'] {
		background: color-mix(in srgb, #15803d 12%, transparent);
	}
	.knowledge-doc-attachment__ref {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 0.67rem;
		color: var(--owui-paper-soft-muted, #4d5d6e);
	}
	.knowledge-doc-attachment__action {
		flex: 0 0 auto;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 1.85rem;
		padding: 0.2rem 0.5rem;
		border: 1px solid var(--owui-paper-soft-border, rgb(85 65 40 / 0.16));
		border-radius: 0.5rem;
		color: var(--owui-paper-soft-ink, #0b1118);
		background: transparent;
		font-size: 0.72rem;
		white-space: nowrap;
	}
	.knowledge-doc-attachment__action:hover:not(:disabled) {
		background: color-mix(in srgb, var(--owui-paper-soft-link, #2563eb) 9%, transparent);
	}
	.knowledge-doc-attachment__action:disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}
	@media (max-width: 640px) {
		.knowledge-doc-panel-close,
		.knowledge-doc-attachment__action {
			min-height: 36px;
		}
	}
</style>
