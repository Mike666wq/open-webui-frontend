<script lang="ts">
	import type { CommentsRequest } from '$lib/components/comments/CommentsPanel.svelte';
	export let onComment: (request: CommentsRequest) => void;
	import CommentButton from '$lib/components/comments/CommentButton.svelte';
	export let resourceId = '';
	import LockClosed from '$lib/components/icons/LockClosed.svelte';
	import { getContext, createEventDispatcher } from 'svelte';
	const dispatch = createEventDispatcher();

	import Dropdown from '$lib/components/common/Dropdown.svelte';
	import DropdownMenu from '$lib/components/common/DropdownMenu.svelte';
	import { createBilingual } from '$lib/utils/bilingual';
	import GarbageBin from '$lib/components/icons/GarbageBin.svelte';
	import Tooltip from '$lib/components/common/Tooltip.svelte';
	import Download from '$lib/components/icons/Download.svelte';
	import EllipsisHorizontal from '$lib/components/icons/EllipsisHorizontal.svelte';

	const i18n = getContext<typeof import('$lib/i18n').default>('i18n');
	$: copy = createBilingual($i18n.language);

	export let onExport: null | Function = null;
	export let onHealth: null | Function = null;
	export let exportDisabled = false;
	export let exportLabel = '';
	export let accessHandler: (() => void) | null = null;
	export let canDelete = true;
	export let onClose: Function = () => {};

	let show = false;

	const closeMenu = () => {
		show = false;
		onClose();
	};
</script>

<Dropdown
	bind:show
	align="end"
	onOpenChange={(state) => {
		if (state === false) {
			onClose();
		}
	}}
>
	<Tooltip content={$i18n.t('More')}>
		<slot
			><button
				class="flex size-6 items-center justify-center rounded-lg text-base-400 transition dark:text-base-500"
				type="button"
				data-focus-row={resourceId}
				aria-label={$i18n.t('More Options')}
				on:click={(e) => {
					e.preventDefault();
					e.stopPropagation();
					show = !show;
				}}
			>
				<EllipsisHorizontal className="size-4" />
			</button>
		</slot>
	</Tooltip>

	<div slot="content">
		<DropdownMenu className="min-w-[10.625rem]">
			<CommentButton
				{onComment}
				modal
				menu
				resource={{ resource_type: 'knowledge', resource_id: resourceId }}
				onOpen={() => (show = false)}
			/>
			{#if accessHandler}
				<button
					type="button"
					class="select-none flex h-[1.6875rem] w-full cursor-pointer items-center gap-2 rounded-xl bg-transparent px-2 text-[0.8125rem] hover:text-base-900 dark:hover:text-base-100"
					on:click={() => {
						accessHandler?.();
						closeMenu();
					}}
				>
					<LockClosed className="size-3.5" />
					<div class="flex items-center">{$i18n.t('Access')}</div>
				</button>
			{/if}

			{#if onHealth}
				<button
					type="button"
					class="select-none flex h-[1.6875rem] w-full cursor-pointer items-center gap-2 rounded-xl bg-transparent px-2 text-[0.8125rem] hover:text-base-900 dark:hover:text-base-100"
					on:click={() => {
						onHealth();
						closeMenu();
					}}
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="1.6"
						class="size-3.5"
					>
						<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />
						<path d="M9 12l2 2 4-4" />
					</svg>
					<div class="flex items-center">
						{copy('健康检查', 'Health check')}
					</div>
				</button>
			{/if}

			{#if onExport}
				<button
					class="select-none flex h-[1.6875rem] w-full cursor-pointer items-center gap-2 rounded-xl bg-transparent px-2 text-[0.8125rem] hover:text-base-900 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:text-base-100"
					disabled={exportDisabled}
					on:click={() => {
						onExport();
						closeMenu();
					}}
				>
					<Download className="size-3.5" />
					<div class="flex items-center">{exportLabel || $i18n.t('Export')}</div>
				</button>
			{/if}

			{#if canDelete}
				<button
					class="select-none flex h-[1.6875rem] w-full cursor-pointer items-center gap-2 rounded-xl bg-transparent px-2 text-[0.8125rem] hover:text-base-900 dark:hover:text-base-100"
					on:click={() => {
						dispatch('delete');
						closeMenu();
					}}
				>
					<GarbageBin className="size-3.5" />
					<div class="flex items-center">{$i18n.t('Delete')}</div>
				</button>
			{/if}
		</DropdownMenu>
	</div>
</Dropdown>
