<script lang="ts">
	import { getContext } from 'svelte';
	import Spinner from '$lib/components/common/Spinner.svelte';

	export let value = '';
	export let readOnly = false;
	export let saving = false;
	export let uploading = false;
	export let onInput: (value: string) => void = () => {};
	export let onFiles: (files: File[], selection: { start: number; end: number }) => void = () => {};
	export let onSave: () => void = () => {};

	const i18n = getContext<any>('i18n');
	let zh = false;
	$: zh = String($i18n?.language ?? '')
		.toLowerCase()
		.startsWith('zh');
	const copy = (chinese: string, english: string) => (zh ? chinese : english);

	let textareaElement: HTMLTextAreaElement | null = null;
	let fileInput: HTMLInputElement | null = null;
	let selection = { start: 0, end: 0 };

	const isImageFile = (file: File): boolean =>
		file.type.startsWith('image/') ||
		/\.(png|jpe?g|gif|webp|svg|bmp|avif|heic|heif)$/i.test(file.name || '');

	const currentSelection = () => {
		const length = String(value ?? '').length;
		const start = Math.max(0, Math.min(length, selection.start));
		const end = Math.max(start, Math.min(length, selection.end));
		return { start, end };
	};

	const rememberSelection = () => {
		if (!textareaElement) return;
		selection = {
			start: textareaElement.selectionStart ?? 0,
			end: textareaElement.selectionEnd ?? 0
		};
	};

	const collectImageFiles = (transfer: DataTransfer | null | undefined): File[] => {
		if (!transfer) return [];
		const result: File[] = [];
		const seen = new Set<File>();
		const add = (file: File | null | undefined) => {
			if (!file || seen.has(file) || !isImageFile(file)) return;
			seen.add(file);
			result.push(file);
		};
		for (const file of Array.from(transfer.files ?? [])) add(file);
		for (const item of Array.from(transfer.items ?? [])) {
			if (item.kind === 'file' && item.type.startsWith('image/')) add(item.getAsFile());
		}
		return result;
	};

	const handleFiles = (files: File[]) => {
		if (readOnly || uploading || saving || !files.length) return;
		onFiles(files, currentSelection());
	};

	const handlePaste = (event: ClipboardEvent) => {
		if (readOnly) return;
		const files = collectImageFiles(event.clipboardData);
		if (!files.length) return;
		event.preventDefault();
		event.stopPropagation();
		handleFiles(files);
	};

	const handleDragOver = (event: DragEvent) => {
		if (readOnly) return;
		const types = Array.from(event.dataTransfer?.types ?? []);
		if (types.includes('Files')) {
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
		}
	};

	const handleDrop = (event: DragEvent) => {
		if (readOnly) return;
		const files = collectImageFiles(event.dataTransfer);
		if (!files.length) return;
		event.preventDefault();
		event.stopPropagation();
		rememberSelection();
		handleFiles(files);
	};

	const handlePicked = (event: Event) => {
		const input = event.currentTarget as HTMLInputElement;
		const files = Array.from(input.files ?? []).filter(isImageFile);
		input.value = '';
		if (!files.length) return;
		rememberSelection();
		handleFiles(files);
	};

	const handleKeyDown = (event: KeyboardEvent) => {
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
			event.preventDefault();
			event.stopPropagation();
			if (!readOnly && !saving && !uploading) onSave();
		}
	};
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	class="knowledge-doc-editor"
	role="group"
	aria-label={copy('Markdown 原文编辑', 'Markdown source editor')}
	on:dragover={handleDragOver}
	on:drop={handleDrop}
	on:paste={handlePaste}
	on:keydown={handleKeyDown}
>
	<div class="knowledge-doc-editor__toolbar">
		<button
			type="button"
			class="knowledge-doc-editor__insert"
			disabled={readOnly || uploading || saving}
			on:click={() => fileInput?.click()}
		>
			{uploading ? copy('图片上传中…', 'Uploading image…') : copy('插入图片', 'Insert image')}
		</button>
		<input
			bind:this={fileInput}
			type="file"
			accept="image/*"
			multiple
			hidden
			on:change={handlePicked}
		/>
		<span class="knowledge-doc-editor__hint">
			{copy(
				'可拖入、粘贴，或从相册/相机选择图片',
				'Drop, paste, or choose images from your gallery'
			)}
		</span>
		{#if saving || uploading}
			<span class="knowledge-doc-editor__status" role="status" aria-live="polite">
				<Spinner className="size-3.5" />
				{uploading ? copy('正在处理图片…', 'Processing images…') : copy('正在保存…', 'Saving…')}
			</span>
		{/if}
	</div>
	<textarea
		bind:this={textareaElement}
		class="knowledge-doc-editor__textarea"
		{value}
		readonly={readOnly}
		spellcheck="false"
		autocapitalize="off"
		aria-label={copy('Markdown 原文', 'Markdown source')}
		placeholder={copy('在这里编辑 Markdown 原文…', 'Edit the Markdown source here…')}
		on:input={(event) => {
			const target = event.currentTarget;
			selection = {
				start: target.selectionStart ?? 0,
				end: target.selectionEnd ?? 0
			};
			onInput(target.value);
		}}
		on:select={rememberSelection}
		on:keyup={rememberSelection}
		on:click={rememberSelection}
		on:focus={rememberSelection}
	></textarea>
</div>

<style>
	.knowledge-doc-editor {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
		color: var(--owui-paper-ink, #0b1118);
	}
	.knowledge-doc-editor__toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 0.65rem;
		padding: 0.5rem 0.85rem;
		border-bottom: 1px solid var(--owui-paper-border, rgb(85 65 40 / 0.16));
		background-color: var(--owui-paper-toolbar, #f1e9db);
		color: var(--owui-paper-toolbar-muted, #4d5d6e);
		font-size: 0.75rem;
	}
	.knowledge-doc-editor__insert {
		min-height: 2rem;
		padding: 0.25rem 0.65rem;
		border: 1px solid var(--owui-paper-toolbar-border, rgb(85 65 40 / 0.16));
		border-radius: 0.55rem;
		color: var(--owui-paper-toolbar-ink, #0b1118);
		background: transparent;
		white-space: nowrap;
		transition:
			background-color 120ms ease,
			border-color 120ms ease;
	}
	.knowledge-doc-editor__insert:hover:not(:disabled) {
		background: color-mix(in srgb, var(--owui-paper-toolbar-link, #1d4ed8) 9%, transparent);
		border-color: color-mix(
			in srgb,
			var(--owui-paper-toolbar-link, #1d4ed8) 35%,
			var(--owui-paper-toolbar-border, rgb(85 65 40 / 0.16))
		);
	}
	.knowledge-doc-editor__insert:focus-visible {
		outline: 2px solid var(--owui-paper-toolbar-link, #1d4ed8);
		outline-offset: 2px;
	}
	.knowledge-doc-editor__insert:disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}
	.knowledge-doc-editor__hint {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.knowledge-doc-editor__status {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		margin-inline-start: auto;
		color: var(--owui-paper-toolbar-ink, #0b1118);
	}
	.knowledge-doc-editor__textarea {
		flex: 1;
		width: 100%;
		min-height: 18rem;
		min-width: 0;
		resize: none;
		border: 0;
		outline: none;
		padding: 0.9rem 1.05rem 2rem;
		background-color: transparent;
		color: var(--owui-paper-ink, #0b1118);
		font-family:
			ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'PingFang SC',
			'Microsoft YaHei', monospace;
		font-size: 0.875rem;
		line-height: 1.65;
		tab-size: 2;
		caret-color: var(--owui-paper-link, #1d4ed8);
	}
	.knowledge-doc-editor__textarea::selection {
		background: var(--owui-paper-selection-bg);
		color: var(--owui-paper-selection-ink);
	}
	@media (max-width: 640px) {
		.knowledge-doc-editor__toolbar {
			padding: 0.4rem 0.65rem;
		}
		.knowledge-doc-editor__insert {
			min-height: 36px;
			padding-inline: 0.75rem;
		}
		.knowledge-doc-editor__hint {
			flex: 1 1 100%;
		}
		.knowledge-doc-editor__textarea {
			/* 16px avoids mobile browser zoom on focus while remaining readable. */
			font-size: 1rem;
			padding: 0.75rem 0.85rem 2rem;
		}
	}
</style>
