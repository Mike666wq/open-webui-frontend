<script lang="ts" context="module">
	import { Marked } from 'marked';
	import markedKatexExtension from '$lib/utils/marked/katex-extension';
	import { footnoteExtension } from '$lib/utils/marked/footnote-extension';

	// Documents must not inherit chat's global extensions or soft-line-break settings.
	const documentMarkdown = new Marked(markedKatexExtension(), {
		breaks: false,
		extensions: [
			{
				...footnoteExtension(),
				renderer: (token) => `<sup class="footnote-ref">${token.escapedText}</sup>`
			}
		]
	});
	/** Local document resources never become arbitrary network requests. */
	export function resolveDocumentPath(documentPath: string, reference: string): string | null {
		if (!reference || reference.startsWith('#') || reference.startsWith('//')) return null;
		if (/^[a-z][a-z\d+.-]*:/i.test(reference) && !/^[a-z]:[\\/]/i.test(reference)) return null;
		let path: string;
		try {
			path = decodeURIComponent(reference.split(/[?#]/)[0]).replace(/\\/g, '/');
		} catch {
			return null;
		}
		if (/[\x00-\x1f]/.test(path)) return null;
		const base = documentPath.replace(/\\/g, '/');
		if (!path.startsWith('/') && !/^[a-z]:\//i.test(path))
			path = base.slice(0, base.lastIndexOf('/') + 1) + path;
		const prefix = /^[a-z]:\//i.test(path) ? path.slice(0, 3) : '/';
		const parts: string[] = [];
		for (const part of path.slice(prefix.length).split('/')) {
			if (part === '..') parts.pop();
			else if (part && part !== '.') parts.push(part);
		}
		return prefix + parts.join('/');
	}
</script>

<script lang="ts">
	import '$lib/styles/qiyue-studio.css';
	import type { MachineTarget } from '$lib/apis/machines';
	export let target: MachineTarget | null = null;
	import { getAllContexts, getContext, mount, unmount, setContext, onDestroy, onMount, tick } from 'svelte';
	import { getPageContext } from '$lib/utils/page';
	const { active: pageActive } = getPageContext();
	import { writable } from 'svelte/store';
	import { createReadingKeeper } from '$lib/reading/anchor';
	import ReadingContinuityPrompt from '$lib/reading/ReadingContinuityPrompt.svelte';
	import {
		createReadingContinuity,
		knowledgeReadingProgressTarget,
		type ReadingResumePrompt
	} from '$lib/reading/continuity';
	import {
		activeHeadingIndex,
		loadReadingAnchor,
		loadReadingPosition,
		saveReadingPosition
	} from '$lib/reading/position';
	import DOMPurify from 'dompurify';
	import { v4 as uuidv4 } from 'uuid';
	import { downloadFileBlob } from '$lib/apis/machines';
	import MarkdownTokens from '../Messages/Markdown/MarkdownTokens.svelte';
	import type { Token, Tokens } from 'marked';
	import { toast } from 'svelte-sonner';

	export let content: string;
	export let onSave: ((content: string) => Promise<void>) | null = null;
	export let saving = false;
	export let id: string;
	export let path = '';
	export let chatId: string | null = null;
	export let resourceVersion = 0;
	export let onLocalLink: (path: string) => void = () => {};
	/** Stable per-user/document key for remembering the reading position. */
	export let readingKey = '';
	/** Keep search-highlight scrolling instead of restoring an older stored position. */
	export let skipStoredRestore = false;

	const i18n = getContext<any>('i18n');
	let scrollEl: HTMLDivElement;
	let readerEl: HTMLDivElement;
	let articleEl: HTMLElement;
	let outline: { text: string; level: number; el: HTMLElement }[] = [];
	let activeHeading = -1;
	let outlineOpen = true;
	let mobileOutlineOpen = false;
	let mobileOutlineButton: HTMLButtonElement;
	// Keep the inline outline only while the reading pane has enough room for
	// the 700px reading column plus the 13.5rem outline. Below this width the
	// outline prefers the existing popover trigger instead of squeezing text.
	const OUTLINE_INLINE_MIN_WIDTH = 940;
	let narrowReader = false;
	let readerObserver: ResizeObserver | null = null;
	const updateReaderFit = () => {
		if (!readerEl) return;
		const width = readerEl.getBoundingClientRect().width;
		narrowReader = width > 0 && width < OUTLINE_INLINE_MIN_WIDTH;
	};
	let scrollFrame = 0;
	let positionTimer: ReturnType<typeof setTimeout> | null = null;
	let collectTicket = 0;
	let restoredKey = '';
	let previousReadingKey = '';

	const collectOutline = () => {
		if (!articleEl) {
			outline = [];
			activeHeading = -1;
			return;
		}
		const nodes = Array.from(
			articleEl.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')
		);
		nodes.forEach((node, index) => {
			node.dataset.readingHeading = String(index);
		});
		outline = nodes.map((node, index) => ({
			text: (node.textContent ?? '').replace(/\s+/g, ' ').trim() || `#${index + 1}`,
			level: Number(node.tagName.slice(1)) || 1,
			el: node
		}));
		if (!outline.length) activeHeading = -1;
		else if (activeHeading < 0 || activeHeading >= outline.length) activeHeading = 0;
		updateActiveHeading();
	};

	const updateActiveHeading = () => {
		if (!scrollEl || !outline.length) {
			activeHeading = -1;
			return;
		}
		const containerTop = scrollEl.getBoundingClientRect().top;
		const rows = outline.map((item) => {
			const rect = item.el.getBoundingClientRect();
			return { top: rect.top, bottom: rect.bottom };
		});
		const next = activeHeadingIndex(rows, containerTop);
		if (next !== activeHeading) activeHeading = next;
	};

	const readingKeeper = createReadingKeeper({
		getContainer: () => scrollEl,
		getContent: () => articleEl,
		getKey: () => readingKey,
		onSettled: () => {
			updateActiveHeading();
			savePosition();
		}
	});
	let continuityPrompt: ReadingResumePrompt | null = null;
	const readingContinuity = createReadingContinuity({
		getContainer: () => scrollEl,
		getKeeper: () => readingKeeper,
		getKey: () => readingKey,
		getTarget: () => knowledgeReadingProgressTarget(readingKey),
		getToken: () => (typeof localStorage !== 'undefined' ? localStorage.token : ''),
		getStorage: () => (typeof localStorage !== 'undefined' ? localStorage : null),
		isActive: () => $pageActive,
		onPrompt: (prompt) => {
			continuityPrompt = prompt;
		}
	});

	const restorePosition = () => {
		if (!scrollEl || !readingKey || restoredKey === readingKey) return;
		restoredKey = readingKey;
		readingKeeper.connect();
		readingKeeper.setKey(readingKey);
		if (skipStoredRestore) return;
		const stored = loadReadingPosition(window.localStorage, readingKey);
		const anchor = loadReadingAnchor(window.localStorage, readingKey);
		if (stored === null && !anchor) return;
		readingKeeper.restore(anchor, stored);
	};

	const savePosition = () => {
		if (!scrollEl || !readingKey || readingKeeper.isRestoring()) return;
		const anchor = readingKeeper.lastAnchor();
		saveReadingPosition(
			window.localStorage,
			readingKey,
			scrollEl.scrollTop,
			anchor ?? undefined
		);
	};

	const scheduleCollect = () => {
		const ticket = ++collectTicket;
		void tick().then(() => {
			if (ticket !== collectTicket) return;
			readingKeeper.connect();
			collectOutline();
			restorePosition();
		});
	};

	const handleScroll = () => {
		if (scrollFrame) return;
		scrollFrame = requestAnimationFrame(() => {
			scrollFrame = 0;
			updateActiveHeading();
			if (readingKeeper.isRestoring()) return;
			if (positionTimer) clearTimeout(positionTimer);
			positionTimer = setTimeout(() => {
				positionTimer = null;
				savePosition();
			}, 180);
		});
	};

	const jumpToHeading = async (index: number) => {
		const item = outline[index];
		if (!item || !scrollEl) return;
		readingKeeper.cancel();
		const top =
			item.el.getBoundingClientRect().top -
			scrollEl.getBoundingClientRect().top +
			scrollEl.scrollTop -
			16;
		scrollEl.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
		activeHeading = index;
		mobileOutlineOpen = false;
		await tick();
		readingKeeper.capture();
		if (mobileOutlineButton && (narrowReader || window.matchMedia('(max-width: 899px)').matches)) {
			mobileOutlineButton.focus({ preventScroll: true });
		}
	};

	onMount(() => {
		updateReaderFit();
		if (typeof ResizeObserver !== 'undefined' && readerEl) {
			readerObserver = new ResizeObserver(updateReaderFit);
			readerObserver.observe(readerEl);
		}
		return () => readerObserver?.disconnect();
	});

	let generation = 0;
	let urls = new Map<string, Promise<string | null>>();
	let objectUrls: string[] = [];
	const release = () => {
		generation++;
		objectUrls.forEach((url) => URL.revokeObjectURL(url));
		objectUrls = [];
		urls.clear();
	};
	onDestroy(() => {
		release();
		readingKeeper.destroy();
		readingContinuity.dispose();
	});
	const resolveImage = (reference: string): Promise<string | null> => {
		const file = resolveDocumentPath(path, reference);
		if (!file || !target?.baseUrl) return Promise.resolve(null);
		if (!urls.has(file)) {
			const current = generation;
			urls.set(
				file,
				downloadFileBlob(target, file).then((result) => {
					if (!result || current !== generation) return null;
					const url = URL.createObjectURL(result.blob);
					objectUrls.push(url);
					return url;
				})
			);
		}
		return urls.get(file)!;
	};
	const resources = {
		resolveImage,
		localPath: (ref: string) => (target?.baseUrl ? resolveDocumentPath(path, ref) : null),
		open: (ref: string) => {
			const file = resolveDocumentPath(path, ref);
			if (file) onLocalLink(file);
		}
	};
	setContext('machine-document', resources);
	$: {
		(resourceVersion, path, target?.baseUrl, chatId);
		release();
	}

	function markdownTasks(tokens: Token[]) {
		const tasks: Tokens.ListItem[] = [];
		documentMarkdown.walkTokens(tokens, (token) => {
			if (token.type === 'list_item' && token.task) tasks.push(token as Tokens.ListItem);
		});
		return tasks;
	}

	function toggleMarkdownTask(content: string, index: number, checked: boolean) {
		const tasks = markdownTasks(documentMarkdown.lexer(content));
		if (!tasks[index]) throw new Error('Task no longer exists. Reload the file and try again.');
		if (tasks[index].checked === checked) return content;

		// Confirm the marker with the renderer's parser, so duplicates and code examples stay untouched.
		for (const match of content.matchAll(/\[[ xX]\]/g)) {
			const offset = match.index! + 1;
			if ((content[offset].toLowerCase() === 'x') === checked) continue;
			const updated = content.slice(0, offset) + (checked ? 'x' : ' ') + content.slice(offset + 1);
			const next = markdownTasks(documentMarkdown.lexer(updated));
			if (
				next.length === tasks.length &&
				next.every((task, i) => task.checked === (i === index ? checked : tasks[i].checked))
			) {
				return updated;
			}
		}
		throw new Error('Could not locate the task in the file. Reload the file and try again.');
	}

	const taskEnabled = writable(false);
	$: taskEnabled.set(!!onSave);
	setContext('markdown', {
		document: true,
		taskEnabled,
		onTaskClick: async ({
			item,
			checked,
			input
		}: {
			item: Tokens.ListItem;
			checked: boolean;
			input: HTMLInputElement;
		}) => {
			input.checked = !!item.checked;
			if (!onSave || saving) return;
			const previous = content;
			const wasChecked = !!item.checked;
			saving = true;
			try {
				const index = markdownTasks(tokens).indexOf(item);
				const updated = toggleMarkdownTask(content, index, checked);
				// Keep the rendered document in place while saving this single marker.
				parsedContent = content = updated;
				item.checked = input.checked = checked;
				await onSave(updated);
			} catch (error) {
				parsedContent = content = previous;
				item.checked = input.checked = wasChecked;
				toast.error(String(error));
			} finally {
				saving = false;
			}
		},
		allowRemoteContent: true,
		lexer: (source: string) => documentMarkdown.lexer(source),
		parseInline: (tokens: Token[]) =>
			documentMarkdown.Parser.parseInline(tokens, documentMarkdown.defaults),
		renderHtml
	});
	const context = getAllContexts();
	function renderHtml(node: HTMLElement, props: { id: string; tokens: Token[]; top: boolean }) {
		let components: ReturnType<typeof mount>[] = [];
		const destroy = () => {
			components.forEach((component) => unmount(component));
			components = [];
		};
		const update = ({ id, tokens, top }: typeof props) => {
			destroy();
			const prefix = `markdown-${uuidv4()}`;
			// Parse HTML together; keep Markdown components in slots the document cannot forge.
			node.replaceChildren(
				DOMPurify.sanitize(
					tokens
						.map((token, index) =>
							token.type === 'html'
								? token.text
								: `<div id="${prefix}-${index}" style="display: contents"></div>`
						)
						.join(''),
					{ RETURN_DOM_FRAGMENT: true }
				)
			);
			tokens.forEach((token, index) => {
				const target = node.querySelector(`#${prefix}-${index}`);
				if (target) {
					components.push(
						mount(MarkdownTokens, {
							target,
							context,
							props: { id: `${id}-${index}`, tokens: [token], top, editCodeBlock: false }
						})
					);
				}
			});
		};
		update(props);
		return { update, destroy };
	}
	let parsedContent: string | undefined;
	let tokens: Token[] = [];
	$: if (content !== parsedContent) {
		tokens = documentMarkdown.lexer(content);
		parsedContent = content;
	}
	$: if (readingKey !== previousReadingKey) {
		previousReadingKey = readingKey;
		restoredKey = '';
		readingKeeper.setKey(readingKey);
	}
	$: if (scrollEl && articleEl) readingKeeper.connect();
	$: if (skipStoredRestore) readingKeeper.cancel();
	$: if (scrollEl) {
		readingKey;
		$pageActive;
		readingContinuity.connect();
	}
	$: if (articleEl && parsedContent !== undefined) {
		readingKey;
		scheduleCollect();
	}
	const resolveHtmlImages = (node: HTMLElement) => {
		let alive = true;
		const update = () => {
			for (const img of node.querySelectorAll<HTMLImageElement>(
				'img:not([data-machine-resolved])'
			)) {
				const src = img.getAttribute('src') ?? '';
				if (!resources.localPath(src)) continue;
				img.dataset.machineResolved = 'true';
				img.removeAttribute('src');
				void resolveImage(src).then((url) => {
					if (alive && url) img.src = url;
				});
			}
		};
		const observer = new MutationObserver(update);
		observer.observe(node, { childList: true, subtree: true });
		update();
		return {
			destroy: () => {
				alive = false;
				observer.disconnect();
			}
		};
	};
	const openLink = (event: MouseEvent) => {
		const anchor = (event.target as Element)?.closest('a');
		const href = anchor?.getAttribute('href');
		if (href && resources.localPath(href)) {
			event.preventDefault();
			event.stopPropagation();
			resources.open(href);
		}
	};
</script>

<svelte:window
	on:keydown={(event) => {
		if (mobileOutlineOpen && event.key === 'Escape') {
			event.preventDefault();
			mobileOutlineOpen = false;
			mobileOutlineButton?.focus({ preventScroll: true });
		}
	}}
/>

<div
	bind:this={readerEl}
	data-qy-paper="material"
	class="document-reader relative flex h-full min-h-0 w-full min-w-0"
	class:document-reader--narrow={narrowReader}
	data-reader-active={$pageActive ? 'true' : 'false'}
>
	<ReadingContinuityPrompt
		prompt={continuityPrompt}
		onApply={() => readingContinuity.acceptPrompt()}
		onDismiss={() => readingContinuity.dismissPrompt()}
	/>
	{#if outline.length}
		<div class="document-reader__mobile-head">
			<button
				bind:this={mobileOutlineButton}
				type="button"
				class="document-outline-trigger"
				aria-label={$i18n.t('Document outline')}
				aria-expanded={mobileOutlineOpen}
				aria-controls="document-outline-mobile"
				on:click={() => (mobileOutlineOpen = !mobileOutlineOpen)}
			>
				☷ <span>{$i18n.t('Contents')}</span>
			</button>
		</div>
	{/if}
	<div
		bind:this={scrollEl}
		class="document-reader__main relative min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain"
		on:scroll={handleScroll}
	>
		<article
			bind:this={articleEl}
			use:resolveHtmlImages
			on:click|capture={openLink}
			class="document-markdown reading-prose reading-column prose dark:prose-invert min-w-0 max-w-none"
		>
			{#key resourceVersion}
				<MarkdownTokens {id} {tokens} editCodeBlock={false} />
			{/key}
		</article>
	</div>

	{#if outline.length && !narrowReader}
		<aside
			class="document-outline shrink-0 border-s border-base-100 dark:border-base-800"
			class:is-collapsed={!outlineOpen}
			aria-label={$i18n.t('Document outline')}
		>
			{#if outlineOpen}
				<div class="document-outline__inner">
					<div class="document-outline__head">
						<span>{$i18n.t('Contents')}</span>
						<button
							type="button"
							class="document-outline__collapse"
							aria-label={$i18n.t('Collapse outline')}
							title={$i18n.t('Collapse outline')}
							on:click={() => (outlineOpen = false)}
						>
							×
						</button>
					</div>
					<nav class="document-outline__nav" aria-label={$i18n.t('Document outline')}>
						{#each outline as item, index (index)}
							<button
								type="button"
								class="document-outline__item"
								class:active={activeHeading === index}
								aria-current={activeHeading === index ? 'location' : undefined}
								style:padding-inline-start={`${0.55 + (item.level - 1) * 0.65}rem`}
								on:click={() => jumpToHeading(index)}
							>
								{item.text}
							</button>
						{/each}
					</nav>
				</div>
			{:else}
				<button
					type="button"
					class="document-outline__expand"
					aria-label={$i18n.t('Expand outline')}
					title={$i18n.t('Expand outline')}
					on:click={() => (outlineOpen = true)}
				>
					☷
				</button>
			{/if}
		</aside>
	{/if}

	{#if mobileOutlineOpen && outline.length}
		<nav
			id="document-outline-mobile"
			class="document-outline-popover"
			aria-label={$i18n.t('Document outline')}
		>
			<div class="document-outline__head">
				<strong>{$i18n.t('Contents')}</strong>
				<button
					type="button"
					class="document-outline__collapse"
					aria-label={$i18n.t('Close')}
					on:click={() => {
						mobileOutlineOpen = false;
						mobileOutlineButton?.focus({ preventScroll: true });
					}}
				>
					×
				</button>
			</div>
			{#each outline as item, index (index)}
				<button
					type="button"
					class="document-outline__item"
					class:active={activeHeading === index}
					aria-current={activeHeading === index ? 'location' : undefined}
					style:padding-inline-start={`${0.65 + (item.level - 1) * 0.7}rem`}
					on:click={() => jumpToHeading(index)}
				>
					{item.text}
				</button>
			{/each}
		</nav>
	{/if}
</div>

<style>
	.document-outline {
		--mist-ink: var(--owui-paper-soft-ink);
		--mist-muted: var(--owui-paper-soft-muted);
		--mist-accent: var(--owui-paper-soft-link);
		--mist-accent-text: var(--owui-paper-soft-link);
		--mist-border: var(--owui-paper-soft-border);
		display: flex;
		width: 13.5rem;
		max-width: 40vw;
		flex-direction: column;
		color: var(--owui-paper-soft-muted, #4d5d6e);
		background: var(--owui-paper-bg-soft, #fcf7ef);
		border-inline-start-color: var(--owui-paper-soft-border, rgb(85 65 40 / 0.16)) !important;
	}
	.document-outline.is-collapsed {
		width: 2.4rem;
		align-items: center;
		padding-top: 0.5rem;
	}
	.document-outline__inner {
		display: flex;
		flex-direction: column;
		min-height: 0;
		height: 100%;
	}
	.document-outline__head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		min-height: 2.25rem;
		padding: 0.35rem 0.5rem 0.35rem 0.8rem;
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--owui-paper-soft-ink, #0b1118);
	}
	.document-outline__collapse,
	.document-outline__expand,
	.document-outline-trigger {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 2rem;
		min-height: 2rem;
		border: 1px solid var(--owui-paper-soft-border, rgb(85 65 40 / 0.16));
		border-radius: 0.55rem;
		background: transparent;
		color: inherit;
		transition:
			background-color 120ms ease,
			border-color 120ms ease,
			color 120ms ease;
	}
	.document-outline__collapse:hover,
	.document-outline__expand:hover,
	.document-outline-trigger:hover {
		background: color-mix(in srgb, var(--owui-paper-soft-link, #2563eb) 9%, transparent);
		border-color: color-mix(in srgb, var(--owui-paper-soft-link, #2563eb) 35%, var(--owui-paper-soft-border, rgb(85 65 40 / 0.16)));
		color: var(--owui-paper-soft-ink, #0b1118);
	}
	.document-outline__collapse:focus-visible,
	.document-outline__expand:focus-visible,
	.document-outline-trigger:focus-visible,
	.document-outline__item:focus-visible {
		outline: 2px solid var(--owui-paper-soft-link, #2563eb);
		outline-offset: 2px;
	}
	.document-outline__expand {
		border-color: transparent;
		font-size: 1rem;
	}
	.document-outline__nav {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		min-height: 0;
		flex: 1;
		overflow-y: auto;
		padding: 0.25rem 0.45rem 1rem;
	}
	.document-outline__item {
		display: block;
		width: 100%;
		padding-block: 0.45rem;
		padding-inline-end: 0.55rem;
		border-inline-start: 2px solid transparent;
		border-radius: 0 0.45rem 0.45rem 0;
		font-size: 0.78rem;
		line-height: 1.5;
		text-align: start;
		color: var(--owui-paper-soft-muted, #4d5d6e);
		overflow-wrap: anywhere;
		transition:
			background-color 120ms ease,
			color 120ms ease;
	}
	.document-outline__item:hover {
		background: color-mix(in srgb, var(--owui-paper-soft-link, #2563eb) 8%, transparent);
		color: var(--owui-paper-soft-ink, #0b1118);
	}
	.document-outline__item.active {
		border-inline-start-color: var(--owui-paper-soft-link, #2563eb);
		background: color-mix(in srgb, var(--owui-paper-soft-link, #2563eb) 10%, transparent);
		color: var(--owui-paper-soft-ink, #0b1118);
		font-weight: 600;
	}
	.document-reader__mobile-head {
		display: none;
	}
	.document-reader--narrow {
		flex-direction: column;
	}
	.document-reader--narrow .document-outline {
		display: none;
	}
	.document-reader--narrow .document-reader__mobile-head {
		display: flex;
		flex-shrink: 0;
		justify-content: flex-end;
		padding: 0.35rem 0.75rem 0;
	}
	.document-outline-trigger {
		gap: 0.35rem;
		padding-inline: 0.65rem;
		font-size: 0.8rem;
		color: var(--owui-paper-ink, #0b1118);
		border-color: var(--owui-paper-border, rgb(85 65 40 / 0.16));
		background: var(--owui-paper-toolbar, #f1e9db);
		box-shadow: 0 1px 2px var(--owui-paper-shadow, rgb(19 32 48 / 0.12));
	}
	.document-outline-popover {
		--mist-ink: var(--owui-paper-soft-ink);
		--mist-muted: var(--owui-paper-soft-muted);
		--mist-accent: var(--owui-paper-soft-link);
		--mist-accent-text: var(--owui-paper-soft-link);
		--mist-border: var(--owui-paper-soft-border);
		position: absolute;
		top: 0.35rem;
		right: 0.75rem;
		z-index: 40;
		display: flex;
		flex-direction: column;
		width: min(19rem, calc(100% - 1.5rem));
		max-height: min(62dvh, 28rem);
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 0.35rem;
		border: 1px solid var(--owui-paper-soft-border, rgb(85 65 40 / 0.16));
		border-radius: 0.85rem;
		background: var(--owui-paper-bg-soft, #fcf7ef);
		box-shadow: 0 12px 34px var(--owui-paper-shadow, rgb(19 32 48 / 0.12));
		backdrop-filter: blur(var(--mist-reading-blur, 18px));
		-webkit-backdrop-filter: blur(var(--mist-reading-blur, 18px));
		color: var(--owui-paper-soft-ink, #0b1118);
	}
	@media (max-width: 640px) {
		.document-reader .document-outline-trigger {
			min-height: 2.25rem;
			min-width: 2.25rem;
		}
		.document-outline-popover .document-outline__item {
			min-height: 2.25rem;
		}
	}
	.document-markdown {
		padding-bottom: calc(7rem + env(safe-area-inset-bottom));
	}
	@media (max-width: 899px) {
		.document-outline {
			display: none;
		}
		.document-reader {
			flex-direction: column;
		}
		.document-reader__mobile-head {
			display: flex;
			flex-shrink: 0;
			justify-content: flex-end;
			padding: 0.35rem 0.75rem 0;
		}
	}
</style>
