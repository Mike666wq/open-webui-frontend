<script module lang="ts">
	import { appearanceDialogOwner } from './appearance';

	const escapeClosers = new Map<string, () => void>();

	/**
	 * 模块加载时即注册 window 捕获监听：位于阅读器全屏（NoteEditor / FileViewer）等
	 * 后注册的 window capture Esc 监听之前；只关闭当前最上层的外观面板，不把 Esc 传给父级。
	 * 外观面板未打开时不拦截，全屏 Esc 行为保持原样。
	 */
	function handleAppearanceEscape(event: KeyboardEvent) {
		if (event.key !== 'Escape' && event.key !== 'Esc') return;
		if (event.defaultPrevented || event.isComposing) return;
		const owner = appearanceDialogOwner.get();
		if (!owner) return;
		const close = escapeClosers.get(owner);
		if (!close) return;
		event.preventDefault();
		event.stopPropagation();
		event.stopImmediatePropagation();
		close();
	}

	if (typeof window !== 'undefined') {
		window.addEventListener('keydown', handleAppearanceEscape, true);
	}

	function registerAppearanceEscapeCloser(id: string, close: () => void): () => void {
		escapeClosers.set(id, close);
		return () => {
			if (escapeClosers.get(id) === close) escapeClosers.delete(id);
		};
	}
</script>

<script lang="ts">
	/**
	 * 栖页 · 外观（无参引用：`import Appearance from '$lib/components/qiyue/Appearance.svelte'`）
	 *
	 * 触发按钮：调色板线性图标 + 可见「外观」字样，桌面与手机一致。
	 * 弹层：teleport 到 body 的 fixed 遮罩，不受宿主 overflow / transform 裁切；
	 *       三组独立设置（外层背景 / 资料纸张 / 笔记纸张）、即时色样、分区与整体恢复默认。
	 * 偏好状态由 appearance.ts 单例维护；本组件不重建正文，仅更新枚举与根属性。
	 */
	import { tick, flushSync } from 'svelte';
	import './appearance.css';
	import './appearanceSync';
	import {
		QY_PAPER_OPTIONS,
		QY_SCENE_OPTIONS,
		QY_SECTIONS,
		appearance,
		appearanceDialog,
		appearanceHub,
		closeAppearanceDialog,
		openAppearanceDialog,
		type QyAppearanceOption,
		type QyPaper,
		type QyResetTarget,
		type QyScene,
		type QySectionId
	} from './appearance';

	const uid = $props.id();
	const triggerId = `qy-ap-trigger-${uid}`;
	const dialogId = `qy-ap-dialog-${uid}`;
	const titleId = `qy-ap-title-${uid}`;
	const subId = `qy-ap-sub-${uid}`;

	let triggerEl: HTMLButtonElement | undefined = $state();
	let panelEl: HTMLElement | undefined = $state();
	let restoreFocusEl: HTMLElement | null = null;

	const snapshot = $derived($appearance);
	const isOpen = $derived($appearanceDialog === uid);
	const sceneLabel = $derived(optionLabel(QY_SCENE_OPTIONS, snapshot.scene));
	const materialLabel = $derived(optionLabel(QY_PAPER_OPTIONS, snapshot.material));
	const noteLabel = $derived(optionLabel(QY_PAPER_OPTIONS, snapshot.note));
	const allDefault = $derived(
		snapshot.scene === 'original' &&
			snapshot.material === 'original' &&
			snapshot.note === 'original'
	);

	function optionLabel<T extends string>(
		options: readonly QyAppearanceOption<T>[],
		value: T
	): string {
		return options.find((option) => option.value === value)?.label ?? value;
	}

	/** 把弹层挪到 body，彻底避开祖先的 overflow / clip / stacking context。 */
	function portal(node: HTMLElement) {
		document.body.appendChild(node);
		return {
			destroy() {
				node.remove();
			}
		};
	}

	function openDialog() {
		const active = typeof document !== 'undefined' ? document.activeElement : null;
		restoreFocusEl =
			active instanceof HTMLElement && active !== document.body ? active : (triggerEl ?? null);
		openAppearanceDialog(uid);
		// 同步刷新使焦点在点击手势内移入面板，移动端浏览器更可靠地接受聚焦。
		flushSync();
		if (panelEl) ensurePanelFocus(panelEl);
	}

	function focusRestoreTarget() {
		if (restoreFocusEl?.isConnected && restoreFocusEl !== triggerEl) {
			restoreFocusEl.focus({ preventScroll: true });
			return;
		}
		triggerEl?.focus({ preventScroll: true });
	}

	function closeDialog(restoreFocus = false) {
		closeAppearanceDialog(uid);
		if (restoreFocus) {
			tick().then(() => {
				focusRestoreTarget();
			});
		}
	}

	function ensurePanelFocus(node: HTMLElement) {
		if (!node) return;
		const active = document.activeElement;
		if (active && node.contains(active)) return;
		const target =
			node.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') ?? node;
		target.focus({ preventScroll: true });
		if (!node.contains(document.activeElement)) node.focus({ preventScroll: true });
	}

	// 面板挂载即把焦点送入（包括触屏/375 宽度），并在下一帧处理被浏览器忽略的情况。
	function focusDialogPanel(node: HTMLElement) {
		ensurePanelFocus(node);
		const rafId =
			typeof requestAnimationFrame === 'function'
				? requestAnimationFrame(() => ensurePanelFocus(node))
				: 0;
		return {
			destroy() {
				if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
			}
		};
	}

	function select(group: QySectionId, value: string) {
		if (group === 'scene') appearanceHub.set({ scene: value as QyScene });
		else if (group === 'material') appearanceHub.set({ material: value as QyPaper });
		else appearanceHub.set({ note: value as QyPaper });
	}

	function reset(target: QyResetTarget) {
		appearanceHub.reset(target);
	}

	function onOptionKeydown(event: KeyboardEvent, group: QySectionId, index: number) {
		const options: readonly QyAppearanceOption<string>[] =
			group === 'scene' ? QY_SCENE_OPTIONS : QY_PAPER_OPTIONS;
		let next = -1;
		if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
			next = (index + 1) % options.length;
		} else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
			next = (index - 1 + options.length) % options.length;
		} else if (event.key === 'Home') {
			next = 0;
		} else if (event.key === 'End') {
			next = options.length - 1;
		}
		if (next < 0) return;
		event.preventDefault();
		select(group, options[next].value);
		// 选项节点不会因切换重建，直接聚焦即可（roving tabindex 仍是选中项）。
		const buttons = panelEl?.querySelectorAll<HTMLButtonElement>(`[data-qy-group="${group}"]`);
		buttons?.[next]?.focus({ preventScroll: true });
	}

	function focusableInPanel(): HTMLElement[] {
		if (!panelEl) return [];
		return Array.from(
			panelEl.querySelectorAll<HTMLElement>(
				'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
			)
		).filter((el) => el.getClientRects().length > 0 || el === document.activeElement);
	}

	function onPanelKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			event.stopImmediatePropagation();
			closeDialog(true);
			return;
		}
		if (event.key !== 'Tab' || !panelEl) return;

		const focusables = focusableInPanel();
		if (focusables.length === 0) {
			event.preventDefault();
			panelEl.focus({ preventScroll: true });
			return;
		}
		const first = focusables[0];
		const last = focusables[focusables.length - 1];
		const active = document.activeElement as HTMLElement | null;

		if (event.shiftKey) {
			if (!active || active === first || active === panelEl || !panelEl.contains(active)) {
				event.preventDefault();
				last.focus();
			}
		} else if (active === last) {
			event.preventDefault();
			first.focus();
		}
	}

	// 仅当前所有者注册 Esc 关闭句柄：多实例时只关最上层，关闭后自动注销。
	$effect(() => {
		if (!isOpen) return;
		return registerAppearanceEscapeCloser(uid, () => closeDialog(true));
	});

	// 每次打开（含从另一实例切换过来）把焦点送到当前选中项，避免落到 body。
	$effect(() => {
		if (!isOpen) return;
		let cancelled = false;
		tick().then(() => {
			if (cancelled || !panelEl) return;
			ensurePanelFocus(panelEl);
		});
		return () => {
			cancelled = true;
		};
	});
</script>

<button
	bind:this={triggerEl}
	id={triggerId}
	type="button"
	class="qy-ap-trigger"
	class:is-open={isOpen}
	aria-haspopup="dialog"
	aria-expanded={isOpen}
	aria-controls={dialogId}
	aria-label="外观设置：外层背景与纸张"
	title="外观 · 外层背景与纸张"
	data-qy-appearance-trigger
	onclick={openDialog}
>
	<svg class="qy-ap-trigger-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
		<path
			d="M10 2.75c-3.94 0-7.15 2.9-7.15 6.5 0 3.05 2.3 5.25 5.2 5.25h1.1c.74 0 1.3.54 1.3 1.24 0 .32-.12.6-.35.86-.22.26-.34.55-.34.9 0 .77.65 1.35 1.5 1.35 3.42 0 5.84-2.85 5.84-6.55 0-3.38-3.2-6.55-7.1-6.55Z"
			stroke="currentColor"
			stroke-width="1.35"
			stroke-linejoin="round"
		/>
		<circle cx="6.4" cy="9.1" r="1" fill="currentColor" />
		<circle cx="8.9" cy="6.4" r="1" fill="currentColor" />
		<circle cx="12.3" cy="6.8" r="1" fill="currentColor" />
		<circle cx="14.2" cy="9.5" r="1" fill="currentColor" />
	</svg>
	<span class="qy-ap-trigger-label">外观</span>
	<span class="qy-ap-trigger-dots" aria-hidden="true">
		<i class="qy-ap-dot" data-paper={snapshot.material}></i>
		<i class="qy-ap-dot" data-paper={snapshot.note}></i>
	</span>
</button>

{#if isOpen}
	<div class="qy-ap-layer" use:portal>
		<button
			type="button"
			class="qy-ap-scrim"
			tabindex="-1"
			aria-label="关闭外观设置"
			onclick={() => closeDialog(true)}
		></button>

		<div
			bind:this={panelEl}
			id={dialogId}
			class="qy-ap-panel"
			role="dialog"
			aria-modal="true"
			aria-labelledby={titleId}
			aria-describedby={subId}
			tabindex="-1"
			use:focusDialogPanel
			onkeydown={onPanelKeydown}
			data-qy-appearance-dialog
		>
			<header class="qy-ap-head">
				<div class="qy-ap-head-copy">
					<p class="qy-ap-kicker">外观 · 即时预览</p>
					<h2 id={titleId} class="qy-ap-title">调整外层背景与纸张</h2>
					<p id={subId} class="qy-ap-sub">
						背景与纸张彼此独立；切换即时生效，不重建正文，也不改动字号与滚动位置。
					</p>
				</div>
				<button
					type="button"
					class="qy-ap-close"
					aria-label="关闭外观设置"
					data-qy-close
					onclick={() => closeDialog(true)}
				>
					<svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path
							d="M3.6 3.6 12.4 12.4M12.4 3.6 3.6 12.4"
							stroke="currentColor"
							stroke-width="1.4"
							stroke-linecap="round"
						/>
					</svg>
				</button>
			</header>

			<div class="qy-ap-live" aria-live="polite">
				<span class="qy-ap-live-label">当前</span>
				<span class="qy-ap-live-item">
					<i class="qy-ap-chip" data-kind="scene" data-scene={snapshot.scene}></i>
					背景 · {sceneLabel}
				</span>
				<span class="qy-ap-live-item">
					<i class="qy-ap-chip" data-kind="paper" data-paper={snapshot.material}></i>
					资料 · {materialLabel}
				</span>
				<span class="qy-ap-live-item">
					<i class="qy-ap-chip" data-kind="paper" data-paper={snapshot.note}></i>
					笔记 · {noteLabel}
				</span>
				<span
					class="qy-ap-status"
					class:is-memory={!snapshot.storageOk}
					data-qy-storage-status={snapshot.storageOk ? 'local' : 'memory'}
				>
					{snapshot.storageOk ? '偏好仅存本机' : '本机存储不可用 · 仅本次会话生效'}
				</span>
			</div>

			{#each QY_SECTIONS as section (section.id)}
				{@const options = section.id === 'scene' ? QY_SCENE_OPTIONS : QY_PAPER_OPTIONS}
				{@const current =
					section.id === 'scene'
						? snapshot.scene
						: section.id === 'material'
							? snapshot.material
							: snapshot.note}
				{@const headingId = `qy-ap-sec-${uid}-${section.id}`}
				<section class="qy-ap-section" data-qy-section={section.id} aria-labelledby={headingId}>
					<div class="qy-ap-sec-head">
						<div class="qy-ap-sec-title">
							<h3 id={headingId} class="qy-ap-sec-name">{section.title}</h3>
							<p class="qy-ap-sec-hint">{section.hint}</p>
						</div>
						<button
							type="button"
							class="qy-ap-reset"
							disabled={current === 'original'}
							data-qy-reset={section.id}
							aria-label={`${section.title}恢复默认`}
							onclick={() => reset(section.id)}
						>
							恢复默认
						</button>
					</div>

					<div class="qy-ap-options" role="radiogroup" aria-labelledby={headingId}>
						{#each options as option, index (option.value)}
							{@const active = current === option.value}
							<button
								type="button"
								class="qy-ap-opt"
								class:is-active={active}
								role="radio"
								aria-checked={active}
								tabindex={active ? 0 : -1}
								data-qy-group={section.id}
								data-qy-value={option.value}
								onclick={() => select(section.id, option.value)}
								onkeydown={(event) => onOptionKeydown(event, section.id, index)}
							>
								{#if section.id === 'scene'}
									<span
										class="qy-ap-swatch qy-ap-swatch-scene"
										data-scene={option.value}
										aria-hidden="true"
									>
										<i></i>
									</span>
								{:else}
									<span
										class="qy-ap-swatch qy-ap-swatch-paper"
										data-paper={option.value}
										aria-hidden="true"
									>
										<i></i><i></i><i></i><i class="qy-ap-hl"></i>
									</span>
								{/if}
								<span class="qy-ap-opt-name">{option.label}</span>
								<small class="qy-ap-opt-hint">{option.hint}</small>
							</button>
						{/each}
					</div>
				</section>
			{/each}

			<footer class="qy-ap-foot">
				<p class="qy-ap-foot-note">只在本机记录外观偏好，不保存正文与笔记内容。</p>
				<button
					type="button"
					class="qy-ap-all-reset"
					disabled={allDefault}
					data-qy-reset="all"
					onclick={() => reset('all')}
				>
					恢复默认外观
				</button>
			</footer>
		</div>
	</div>
{/if}

<style>
	/* ---------- 触发按钮：继承宿主颜色，浅色 / 深色宿主都清晰 ---------- */
	.qy-ap-trigger {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		flex: none;
		min-height: 40px;
		padding: 0 11px 0 10px;
		border: 1px solid rgba(128, 128, 128, 0.32);
		border-radius: 999px;
		background: rgba(128, 128, 128, 0.1);
		color: inherit;
		font-family: inherit;
		font-size: 12.5px;
		font-weight: 500;
		line-height: 1;
		letter-spacing: 0.05em;
		white-space: nowrap;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		transition:
			background 0.16s ease,
			border-color 0.16s ease,
			color 0.16s ease;
	}

	.qy-ap-trigger:hover {
		background: rgba(128, 128, 128, 0.18);
		border-color: rgba(128, 128, 128, 0.48);
	}

	.qy-ap-trigger.is-open,
	.qy-ap-trigger.is-open:hover {
		background: #24465e;
		border-color: #24465e;
		color: #faf6ed;
	}

	.qy-ap-trigger-icon {
		display: block;
		flex: none;
		width: 16px;
		height: 16px;
	}

	.qy-ap-trigger-label {
		display: inline-block;
		white-space: nowrap;
	}

	.qy-ap-trigger-dots {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		flex: none;
		margin-left: 1px;
	}

	.qy-ap-dot {
		display: inline-block;
		box-sizing: border-box;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		border: 1px solid rgba(128, 128, 128, 0.5);
		background: #f7f1e6;
	}

	.qy-ap-dot[data-paper='white'] {
		background: #ffffff;
	}

	.qy-ap-dot[data-paper='green'] {
		background: #dbe8d2;
	}

	.qy-ap-dot[data-paper='night'] {
		background: #17232d;
	}

	:global(html.dark) .qy-ap-dot[data-paper='original'] {
		background: #243543;
	}

	:global(html.dark) .qy-ap-trigger.is-open,
	:global(html.dark) .qy-ap-trigger.is-open:hover {
		background: #2d526b;
		border-color: #4c7894;
		color: #f0ebe0;
	}

	.qy-ap-trigger:focus-visible {
		outline: 2px solid #24465e;
		outline-offset: 2px;
	}

	:global(html.dark) .qy-ap-trigger:focus-visible {
		outline-color: #a9cadd;
	}

	/* ---------- 弹层：独立中性纸面，固定视口并置于所有宿主层级之上 ---------- */
	.qy-ap-layer {
		--ap-bg: #fbf7ef;
		--ap-bg-2: #f2ebde;
		--ap-bg-3: #ebe2d2;
		--ap-ink: #1c2a35;
		--ap-ink-2: #34424e;
		--ap-muted: #5a574f;
		--ap-faint: #6e6659;
		--ap-rule: rgba(31, 49, 66, 0.14);
		--ap-rule-strong: rgba(31, 49, 66, 0.26);
		--ap-blue: #24465e;
		--ap-blue-hover: #1b374b;
		--ap-on-blue: #faf6ed;
		--ap-red: #a94a36;
		--ap-scrim: rgba(15, 24, 31, 0.46);
		--ap-opt-bg: rgba(255, 255, 255, 0.42);
		--ap-opt-bg-hover: rgba(255, 255, 255, 0.74);
		--ap-opt-bg-active: #fffdf8;
		--ap-soft: rgba(36, 70, 94, 0.08);
		--ap-soft-hover: rgba(36, 70, 94, 0.14);
		--ap-swatch-frame: rgba(31, 49, 66, 0.2);
		--ap-shadow: 0 24px 70px rgba(18, 27, 34, 0.28), 0 2px 10px rgba(18, 27, 34, 0.12);

		position: fixed;
		inset: 0;
		z-index: 10020;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 24px;
		color: var(--ap-ink);
		font-family:
			-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei',
			'Noto Sans CJK SC', 'Segoe UI', sans-serif;
		font-size: 13px;
		line-height: 1.55;
		text-align: left;
		animation: qy-ap-fade 0.16s ease-out;
	}

	:global(html.dark) .qy-ap-layer {
		--ap-bg: #17232d;
		--ap-bg-2: #111b24;
		--ap-bg-3: #0d161e;
		--ap-ink: #f0ebe0;
		--ap-ink-2: #d6d0c4;
		--ap-muted: #b5afa3;
		--ap-faint: #a39d91;
		--ap-rule: rgba(220, 228, 234, 0.15);
		--ap-rule-strong: rgba(220, 228, 234, 0.28);
		--ap-blue: #8fb6cc;
		--ap-blue-hover: #a9cadd;
		--ap-on-blue: #10202b;
		--ap-red: #e09a80;
		--ap-scrim: rgba(4, 9, 13, 0.64);
		--ap-opt-bg: rgba(255, 255, 255, 0.035);
		--ap-opt-bg-hover: rgba(255, 255, 255, 0.075);
		--ap-opt-bg-active: #1e2d3a;
		--ap-soft: rgba(143, 182, 204, 0.14);
		--ap-soft-hover: rgba(143, 182, 204, 0.22);
		--ap-swatch-frame: rgba(220, 228, 234, 0.2);
		--ap-shadow: 0 24px 70px rgba(0, 0, 0, 0.55), 0 2px 10px rgba(0, 0, 0, 0.35);
	}

	.qy-ap-scrim {
		position: absolute;
		inset: 0;
		z-index: 0;
		display: block;
		width: 100%;
		height: 100%;
		margin: 0;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: var(--ap-scrim);
		-webkit-backdrop-filter: blur(2px);
		backdrop-filter: blur(2px);
		cursor: default;
		touch-action: none;
	}

	.qy-ap-panel {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		box-sizing: border-box;
		width: min(760px, 100%);
		max-height: min(88dvh, 840px);
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 22px 24px 16px;
		border: 1px solid var(--ap-rule-strong);
		border-radius: 12px;
		background: var(--ap-bg);
		color: var(--ap-ink);
		box-shadow: var(--ap-shadow);
		scrollbar-width: thin;
		scrollbar-color: var(--ap-rule-strong) transparent;
		animation: qy-ap-panel-in 0.2s cubic-bezier(0.2, 0.75, 0.2, 1);
	}

	.qy-ap-panel:focus {
		outline: none;
	}

	.qy-ap-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 14px;
		margin-bottom: 12px;
	}

	.qy-ap-head-copy {
		min-width: 0;
	}

	.qy-ap-kicker {
		margin: 0 0 5px;
		font-size: 10px;
		font-weight: 600;
		line-height: 1.4;
		letter-spacing: 0.2em;
		color: var(--ap-red);
	}

	.qy-ap-title {
		margin: 0;
		font-family: 'Songti SC', 'STSong', 'Noto Serif CJK SC', 'Source Han Serif SC', Georgia, serif;
		font-size: 22px;
		font-weight: 700;
		line-height: 1.35;
		letter-spacing: 0.04em;
		color: var(--ap-ink);
	}

	.qy-ap-sub {
		margin: 5px 0 0;
		font-size: 11.5px;
		line-height: 1.65;
		letter-spacing: 0.02em;
		color: var(--ap-muted);
	}

	.qy-ap-close {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		width: 40px;
		height: 40px;
		margin: -4px -6px 0 0;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: transparent;
		color: var(--ap-muted);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		transition:
			background 0.15s ease,
			color 0.15s ease;
	}

	.qy-ap-close:hover {
		background: var(--ap-soft);
		color: var(--ap-ink);
	}

	.qy-ap-close svg {
		display: block;
		width: 15px;
		height: 15px;
	}

	.qy-ap-close:focus-visible,
	.qy-ap-reset:focus-visible,
	.qy-ap-opt:focus-visible,
	.qy-ap-all-reset:focus-visible {
		outline: 2px solid var(--ap-blue);
		outline-offset: 2px;
	}

	.qy-ap-live {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 5px 10px;
		margin-bottom: 4px;
		padding: 8px 11px;
		border: 1px solid var(--ap-rule);
		border-radius: 6px;
		background: var(--ap-bg-2);
		font-size: 10.5px;
		line-height: 1.55;
		letter-spacing: 0.03em;
		color: var(--ap-muted);
	}

	.qy-ap-live-label {
		letter-spacing: 0.16em;
		color: var(--ap-faint);
	}

	.qy-ap-live-item {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		color: var(--ap-ink-2);
		white-space: nowrap;
	}

	.qy-ap-chip {
		display: inline-block;
		flex: none;
		box-sizing: border-box;
		width: 16px;
		height: 11px;
		border: 1px solid var(--ap-swatch-frame);
		border-radius: 3px;
	}

	.qy-ap-chip[data-kind='scene'][data-scene='original'] {
		background: linear-gradient(180deg, #0d4142, #062a2c);
	}

	.qy-ap-chip[data-kind='scene'][data-scene='mist'] {
		background: linear-gradient(180deg, #dcece7, #a8c9c1);
	}

	.qy-ap-chip[data-kind='scene'][data-scene='dusk'] {
		background: linear-gradient(180deg, #24355c, #071126);
	}

	.qy-ap-chip[data-kind='scene'][data-scene='plain'] {
		background: #0e3f3d;
	}

	.qy-ap-chip[data-kind='paper'][data-paper='original'] {
		background: #f7f1e6;
	}

	.qy-ap-chip[data-kind='paper'][data-paper='white'] {
		background: #fbfbf9;
	}

	.qy-ap-chip[data-kind='paper'][data-paper='green'] {
		background: #e9f0e1;
	}

	.qy-ap-chip[data-kind='paper'][data-paper='night'] {
		background: #17232d;
	}

	:global(html.dark) .qy-ap-chip[data-kind='paper'][data-paper='original'] {
		background: #243543;
	}

	.qy-ap-status {
		margin-left: auto;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 10px;
		color: var(--ap-faint);
	}

	.qy-ap-status.is-memory {
		color: var(--ap-red);
		white-space: normal;
		text-align: right;
	}

	.qy-ap-section {
		padding: 13px 0 14px;
		border-top: 1px solid var(--ap-rule);
	}

	.qy-ap-live + .qy-ap-section {
		margin-top: 10px;
	}

	.qy-ap-sec-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 9px;
	}

	.qy-ap-sec-title {
		min-width: 0;
	}

	.qy-ap-sec-name {
		margin: 0;
		font-family: 'Songti SC', 'STSong', 'Noto Serif CJK SC', 'Source Han Serif SC', Georgia, serif;
		font-size: 14.5px;
		font-weight: 700;
		line-height: 1.4;
		letter-spacing: 0.05em;
		color: var(--ap-ink);
	}

	.qy-ap-sec-hint {
		margin: 2px 0 0;
		font-size: 10.5px;
		line-height: 1.5;
		letter-spacing: 0.02em;
		color: var(--ap-muted);
	}

	.qy-ap-reset {
		flex: none;
		min-height: 40px;
		margin-right: -6px;
		padding: 0 10px;
		border: 1px solid transparent;
		border-radius: 6px;
		background: transparent;
		color: var(--ap-blue);
		font-family: inherit;
		font-size: 11.5px;
		line-height: 1;
		letter-spacing: 0.04em;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		transition:
			background 0.15s ease,
			color 0.15s ease,
			border-color 0.15s ease;
	}

	.qy-ap-reset:hover:not(:disabled) {
		background: var(--ap-soft);
	}

	.qy-ap-reset:disabled {
		color: var(--ap-muted);
		opacity: 0.55;
		cursor: default;
	}

	.qy-ap-options {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 9px;
	}

	.qy-ap-opt {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: 2px;
		min-width: 0;
		padding: 8px 8px 9px;
		border: 1px solid var(--ap-rule);
		border-radius: 8px;
		background: var(--ap-opt-bg);
		color: var(--ap-ink);
		font-family: inherit;
		text-align: left;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		transition:
			background 0.15s ease,
			border-color 0.15s ease,
			box-shadow 0.15s ease,
			transform 0.15s ease;
	}

	.qy-ap-opt:hover {
		background: var(--ap-opt-bg-hover);
		border-color: var(--ap-rule-strong);
	}

	.qy-ap-opt.is-active {
		background: var(--ap-opt-bg-active);
		border-color: var(--ap-blue);
		box-shadow: 0 0 0 1px var(--ap-blue);
	}

	.qy-ap-opt.is-active::after {
		content: '';
		position: absolute;
		top: 7px;
		right: 7px;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--ap-red);
		box-shadow: 0 0 0 2px var(--ap-opt-bg-active);
	}

	.qy-ap-opt:active {
		transform: translateY(0.5px);
	}

	.qy-ap-swatch {
		position: relative;
		display: block;
		box-sizing: border-box;
		width: 100%;
		height: 46px;
		margin-bottom: 6px;
		overflow: hidden;
		border-radius: 5px;
		pointer-events: none;
	}

	/* 外层背景色样：场景渐变 + 一张探出的纸页 */
	.qy-ap-swatch-scene {
		display: flex;
		align-items: flex-end;
		justify-content: center;
		border: 1px solid var(--ap-swatch-frame);
	}

	.qy-ap-swatch-scene i {
		position: relative;
		display: block;
		width: 52%;
		height: 56%;
		border-radius: 3px 3px 0 0;
		background: var(--sw-sheet, #f3ecdf);
		box-shadow: 0 -1px 0 rgba(255, 255, 255, 0.35) inset;
	}

	.qy-ap-swatch-scene i::before,
	.qy-ap-swatch-scene i::after {
		content: '';
		position: absolute;
		left: 18%;
		height: 2px;
		border-radius: 2px;
		background: var(--sw-sheet-ink, #42505a);
		opacity: 0.5;
	}

	.qy-ap-swatch-scene i::before {
		top: 28%;
		right: 32%;
	}

	.qy-ap-swatch-scene i::after {
		top: 54%;
		right: 18%;
	}

	.qy-ap-swatch-scene[data-scene='original'] {
		--sw-sheet: #f3ecdf;
		--sw-sheet-ink: #42505a;
		background:
			radial-gradient(120% 90% at 78% -8%, rgba(64, 140, 132, 0.55), transparent 62%),
			linear-gradient(180deg, #0d4142 0%, #062a2c 58%, #03191b 100%);
	}

	.qy-ap-swatch-scene[data-scene='mist'] {
		--sw-sheet: #fbfbf8;
		--sw-sheet-ink: #54646a;
		background:
			radial-gradient(110% 80% at 22% -10%, rgba(255, 255, 255, 0.75), transparent 66%),
			linear-gradient(180deg, #dcece7 0%, #bcd7d0 56%, #8bb4ac 100%);
	}

	.qy-ap-swatch-scene[data-scene='dusk'] {
		--sw-sheet: #f2ebe0;
		--sw-sheet-ink: #485464;
		background:
			radial-gradient(110% 82% at 80% 2%, rgba(190, 128, 98, 0.45), transparent 62%),
			linear-gradient(180deg, #1a2a4d 0%, #0b1730 58%, #071126 100%);
	}

	.qy-ap-swatch-scene[data-scene='plain'] {
		--sw-sheet: #f3ecdf;
		--sw-sheet-ink: #42505a;
		background: #0e3f3d;
	}

	/* 纸张色样：纸底 + 三行正文 + 一道强调标记 */
	.qy-ap-swatch-paper {
		--sw-paper: #f7f1e6;
		--sw-ink: #1c2a35;
		--sw-accent: #24465e;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 4px;
		padding: 8px 9px;
		border: 1px solid var(--ap-swatch-frame);
		background: var(--sw-paper);
	}

	.qy-ap-swatch-paper i {
		display: block;
		height: 2.5px;
		border-radius: 2px;
		background: var(--sw-ink);
		opacity: 0.76;
	}

	.qy-ap-swatch-paper i:nth-child(1) {
		width: 82%;
	}

	.qy-ap-swatch-paper i:nth-child(2) {
		width: 62%;
		opacity: 0.6;
	}

	.qy-ap-swatch-paper i:nth-child(3) {
		width: 74%;
		opacity: 0.6;
	}

	.qy-ap-swatch-paper i.qy-ap-hl {
		width: 46%;
		height: 5px;
		margin-top: 1px;
		background: var(--sw-accent);
		opacity: 0.92;
	}

	.qy-ap-swatch-paper[data-paper='white'] {
		--sw-paper: #fbfbf9;
		--sw-ink: #17222b;
		--sw-accent: #1f4660;
	}

	.qy-ap-swatch-paper[data-paper='green'] {
		--sw-paper: #e9f0e1;
		--sw-ink: #1f3127;
		--sw-accent: #2a5563;
	}

	.qy-ap-swatch-paper[data-paper='night'] {
		--sw-paper: #17232d;
		--sw-ink: #f0ebe0;
		--sw-accent: #8fb6cc;
	}

	/* 原版纸张在应用深色模式下跟随深色 */
	:global(html.dark) .qy-ap-swatch-paper[data-paper='original'] {
		--sw-paper: #17232d;
		--sw-ink: #f0ebe0;
		--sw-accent: #8fb6cc;
	}

	.qy-ap-opt-name {
		display: block;
		padding-right: 12px;
		font-family: 'Songti SC', 'STSong', 'Noto Serif CJK SC', 'Source Han Serif SC', Georgia, serif;
		font-size: 14px;
		font-weight: 700;
		line-height: 1.45;
		letter-spacing: 0.04em;
		color: var(--ap-ink);
	}

	.qy-ap-opt-hint {
		display: block;
		overflow: hidden;
		font-size: 10.5px;
		line-height: 1.5;
		letter-spacing: 0.01em;
		color: var(--ap-muted);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.qy-ap-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 10px 14px;
		padding-top: 12px;
		border-top: 1px solid var(--ap-rule);
	}

	.qy-ap-foot-note {
		margin: 0;
		font-size: 10.5px;
		line-height: 1.6;
		letter-spacing: 0.02em;
		color: var(--ap-muted);
	}

	.qy-ap-all-reset {
		flex: none;
		min-height: 40px;
		padding: 0 15px;
		border: 1px solid var(--ap-rule-strong);
		border-radius: 7px;
		background: transparent;
		color: var(--ap-ink);
		font-family: inherit;
		font-size: 12.5px;
		font-weight: 500;
		line-height: 1;
		letter-spacing: 0.04em;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		transition:
			background 0.15s ease,
			border-color 0.15s ease,
			opacity 0.15s ease;
	}

	.qy-ap-all-reset:hover:not(:disabled) {
		background: var(--ap-soft);
		border-color: var(--ap-blue);
	}

	.qy-ap-all-reset:disabled {
		opacity: 0.45;
		cursor: default;
	}

	/* ---------- 触屏：加大可点区域 ---------- */
	@media (pointer: coarse) {
		.qy-ap-trigger {
			min-height: 44px;
			padding: 0 13px 0 11px;
		}

		.qy-ap-close {
			width: 44px;
			height: 44px;
			margin: -6px -8px 0 0;
		}

		.qy-ap-reset {
			min-height: 44px;
			padding: 0 12px;
		}

		.qy-ap-opt {
			padding: 10px 10px 11px;
		}

		.qy-ap-all-reset {
			min-height: 44px;
		}
	}

	/* ---------- 手机：底部抽屉式面板 + 两列色样 ---------- */
	@media (max-width: 640px) {
		.qy-ap-layer {
			align-items: flex-end;
			justify-content: center;
			padding: 0;
		}

		.qy-ap-panel {
			width: 100%;
			max-width: none;
			max-height: 92dvh;
			padding: 16px 16px calc(12px + env(safe-area-inset-bottom, 0px));
			border-right: 0;
			border-bottom: 0;
			border-left: 0;
			border-radius: 16px 16px 0 0;
			animation: qy-ap-sheet-in 0.22s cubic-bezier(0.2, 0.75, 0.2, 1);
		}

		.qy-ap-title {
			font-size: 19px;
		}

		.qy-ap-sub {
			font-size: 11px;
		}

		.qy-ap-live {
			gap: 5px 9px;
			padding: 8px 10px;
		}

		.qy-ap-status {
			margin-left: 0;
			flex-basis: 100%;
			text-align: left;
		}

		.qy-ap-options {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 8px;
		}

		.qy-ap-section {
			padding: 12px 0 13px;
		}

		.qy-ap-opt-hint {
			white-space: normal;
		}

		.qy-ap-foot {
			align-items: stretch;
			flex-direction: column;
		}

		.qy-ap-all-reset {
			width: 100%;
			min-height: 42px;
		}
	}

	@media (max-width: 420px) {
		.qy-ap-trigger {
			gap: 5px;
			padding: 0 9px 0 8px;
		}

		.qy-ap-trigger-dots {
			display: none;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.qy-ap-layer,
		.qy-ap-panel {
			animation: none;
		}

		.qy-ap-trigger,
		.qy-ap-close,
		.qy-ap-reset,
		.qy-ap-opt,
		.qy-ap-all-reset {
			transition: none;
		}
	}

	@keyframes qy-ap-fade {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}

	@keyframes qy-ap-panel-in {
		from {
			opacity: 0;
			transform: translateY(8px) scale(0.985);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}

	@keyframes qy-ap-sheet-in {
		from {
			opacity: 0;
			transform: translateY(22px);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}
</style>
