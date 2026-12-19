<script lang="ts">
	/**
	 * 栖页 · 返回原资料（放在笔记页头部/工具栏）
	 *
	 * 只有在拿到真实的资料位置时才显示：
	 * 1) 从资料页打开笔记时附带的 URL ids（仅知识库/文件 id，无文件名）；
	 * 2) 当前账号本机的返回位置记录（按 user id 隔离）。
	 *
	 * 不读取共享笔记元数据，也不信任 URL 里的文件名；显示名只可来自当前账号
	 * 本机记录。链接直接指向 `/workspace/knowledge/{kb}?file={fileId}`，打开时
	 * 重新走知识库/文档的权限检查，并复用现有阅读进度键。
	 */
	import '$lib/styles/qiyue-studio.css';
	import { getContext } from 'svelte';

	import { user } from '$lib/stores';
	import { getPageContext } from '$lib/utils/page';
	import { createBilingual } from '$lib/utils/bilingual';

	import type { HomeStorage } from './homeData';
	import { materialReturnHref, resolveMaterialReturn } from './materialNotes';

	type MaterialReturnLinkProps = {
		noteId?: string;
		mobile?: boolean;
	};

	let { noteId = '', mobile = false }: MaterialReturnLinkProps = $props();

	const i18n = getContext<any>('i18n');
	const { url: pageUrl } = getPageContext();
	const language = $derived(String($i18n?.language ?? 'zh-CN'));
	const copy = $derived(createBilingual(language));

	const browserStorage = (): HomeStorage | null =>
		typeof localStorage !== 'undefined' ? localStorage : null;

	const material = $derived.by(() =>
		resolveMaterialReturn({
			searchParams: $pageUrl?.searchParams ?? null,
			storage: browserStorage(),
			userId: String($user?.id ?? ''),
			noteId
		})
	);
	const href = $derived(material ? materialReturnHref(material) : null);
	const label = $derived(copy('返回原资料', 'Back to material'));
	const fileName = $derived(material?.fileName?.trim() ?? '');
</script>

{#if material && href}
	<a
		class="qy-mr-chip"
		class:qy-mr-chip--compact={mobile}
		{href}
		title={fileName ? `${label} · ${fileName}` : label}
		data-qy-material-return
		data-testid="material-return-link"
	>
		<svg class="qy-mr-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
			<path
				d="M8.2 5.2 4.4 9l3.8 3.8M4.8 9h6.1c2.6 0 4.6 1.7 4.6 4.2"
				stroke="currentColor"
				stroke-width="1.5"
				stroke-linecap="round"
				stroke-linejoin="round"
			/>
		</svg>
		<span class="qy-mr-label">{label}</span>
		{#if fileName}
			<span class="qy-mr-file">{fileName}</span>
		{/if}
	</a>
{/if}

<style>
	.qy-mr-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		max-width: min(100%, 20rem);
		min-height: 32px;
		padding: 0 10px 0 8px;
		border: 1px solid
			var(--qy-accent-line, color-mix(in srgb, var(--qy-accent, #24465e) 34%, transparent));
		border-radius: 999px;
		background: color-mix(in srgb, var(--qy-accent, #24465e) 7%, transparent);
		color: var(--qy-accent, #24465e);
		font-family: var(--qy-sans, 'PingFang SC', system-ui, sans-serif);
		font-size: 12px;
		font-weight: 600;
		line-height: 1;
		text-decoration: none;
		white-space: nowrap;
		-webkit-tap-highlight-color: transparent;
		transition:
			background 0.16s ease,
			border-color 0.16s ease;
	}

	.qy-mr-chip:hover {
		background: color-mix(in srgb, var(--qy-accent, #24465e) 12%, transparent);
		border-color: var(--qy-accent, #24465e);
	}

	.qy-mr-chip:focus-visible {
		outline: 2px solid var(--qy-accent, #24465e);
		outline-offset: 2px;
	}

	.qy-mr-icon {
		flex: none;
		width: 15px;
		height: 15px;
	}

	.qy-mr-label {
		flex: none;
	}

	.qy-mr-file {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 400;
		color: var(--qy-muted, #605d55);
	}

	@media (max-width: 640px) {
		.qy-mr-chip {
			min-height: 40px;
			max-width: min(100%, 15rem);
		}

		.qy-mr-chip--compact .qy-mr-file {
			display: none;
		}
	}
</style>
