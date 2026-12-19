import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '../../..');
const read = (path: string) => readFileSync(join(src, path), 'utf8');

const chat = read('lib/components/chat/Chat.svelte');
const navbar = read('lib/components/chat/Navbar.svelte');
const placeholder = read('lib/components/chat/Placeholder.svelte');
const chatPlaceholder = read('lib/components/chat/ChatPlaceholder.svelte');
const messageInput = read('lib/components/chat/MessageInput.svelte');
const css = read('lib/styles/qiyue-chat.css');

const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '');

const splitTopLevel = (selector: string) => {
	const parts: string[] = [];
	let current = '';
	let depth = 0;
	for (const char of selector) {
		if (char === '(') depth += 1;
		if (char === ')') depth -= 1;
		if (char === ',' && depth === 0) {
			parts.push(current.trim());
			current = '';
			continue;
		}
		current += char;
	}
	if (current.trim()) parts.push(current.trim());
	return parts;
};

const ruleSelectors = (source: string) => {
	const selectors: string[] = [];
	let buffer = '';
	for (const char of stripComments(source)) {
		if (char === '{') {
			const selector = buffer.trim();
			if (selector && !selector.startsWith('@')) {
				selectors.push(...splitTopLevel(selector));
			}
			buffer = '';
		} else if (char === '}') {
			buffer = '';
		} else {
			buffer += char;
		}
	}
	return selectors;
};

describe('qiyue Q&A workspace surface', () => {
	it('keeps the main chat shell on note paper while embedded note chats stay isolated', () => {
		expect(chat).toContain("import '$lib/styles/qiyue-studio.css';");
		expect(chat).toContain("import '$lib/styles/qiyue-chat.css';");
		expect(chat).toContain("data-qy-chat={embedded ? 'embedded' : 'main'}");
		expect(chat).toContain("data-qy-paper={embedded ? undefined : 'note'}");
		expect(chat).toContain('class:qy-chat-shell={!embedded}');
		expect(chat).toContain('class:qy-chat-sheet={!embedded}');
		expect(chat).toContain('qy-chat-pane');
		expect(chat).toContain('qy-chat-composer');
		expect(chat).toContain('qy-chat-empty-host');

		// The embedded note assistant wiring stays intact.
		expect(chat).toContain('onInsertToNote');
		expect(chat).toContain('noteFiles');
		expect(chat).toContain('selectedText');
		expect(chat).toContain('onBeforeNoteSubmit');
	});

	it('labels the top bar as the Qiyue workspace and keeps existing chat actions', () => {
		expect(navbar).toContain('qy-chat-topbar');
		expect(navbar).toContain('qy-chat-titlebar');
		expect(navbar).toContain('qy-chat-overline');
		expect(navbar).toContain('qy-chat-title');
		expect(navbar).toContain("copy('栖页 · 问答', 'Qiyue · Q&A')");
		expect(navbar).toContain("copy('问答工作区', 'Q&A workspace')");
		expect(navbar).toContain('id="new-chat-button"');
		expect(navbar).toContain('id="delete-chat-button"');
		expect(navbar).toContain('{@render renderChatActions()}');
		expect(navbar).toContain('showTabs.set(!$showTabs)');
	});

	it('turns the workspace empty state into a left-aligned Qiyue entry with sources first', () => {
		expect(placeholder).toContain('qy-chat-empty');
		expect(placeholder).toContain('qy-chat-empty--folder');
		expect(placeholder).toContain('qy-chat-kicker');
		expect(placeholder).toContain('qy-chat-hero');
		expect(placeholder).toContain('qy-chat-composer');
		expect(placeholder).toContain('qy-chat-secondary');
		expect(placeholder).toContain('qy-chat-empty__hint');
		expect(placeholder).toContain('owui-home-hero');
		expect(placeholder).toContain('owui-home-suggestions');
		expect(placeholder).toContain('owui-home-notice');
		expect(placeholder).toContain(
			"copy('就资料或笔记提问…', 'Ask about your materials or notes…')"
		);
		expect(placeholder).toContain('ContinueFolders');
		expect(placeholder).toContain('<Suggestions');
		expect(placeholder).toContain('<FolderPlaceholder');
	});

	it('styles the empty-chat placeholder without dropping hero or suggestions hooks', () => {
		expect(chatPlaceholder).toContain('qy-chat-placeholder');
		expect(chatPlaceholder).toContain('qy-chat-kicker');
		expect(chatPlaceholder).toContain('qy-chat-placeholder__hero');
		expect(chatPlaceholder).toContain('qy-chat-placeholder__hint');
		expect(chatPlaceholder).toContain('qy-chat-placeholder__suggestions');
		expect(chatPlaceholder).toContain('owui-home-hero');
		expect(chatPlaceholder).toContain('owui-home-suggestions');
		expect(chatPlaceholder).toContain('owui-home-notice');
		expect(chatPlaceholder).toContain('<Suggestions');
		expect(chatPlaceholder).toContain('<RecentChats');
	});

	it('prioritizes real knowledge, note and upload source actions on a fresh composer', () => {
		expect(messageInput).toContain('qy-chat-sourcebar');
		expect(messageInput).toContain('qy-chat-source-btn');
		expect(messageInput).toContain('{#if showSourceBar}');
		expect(messageInput).toContain("on:click={() => openAttachTab('knowledge')}");
		expect(messageInput).toContain("on:click={() => openAttachTab('notes')}");
		expect(messageInput).toContain('on:click={openFilePicker}');
		expect(messageInput).toContain("'只加入本次提问，不会自动发送'");
		expect(messageInput).toContain("'Added to this question only — never sent automatically'");

		// Availability mirrors InputMenu and the existing upload permission checks.
		expect(messageInput).toContain(
			"$: canAttachKnowledge = fileUploadEnabled && !!$visibleControls['chat.attach_knowledge'];"
		);
		expect(messageInput).toContain('($config?.features?.enable_notes ?? false)');
		expect(messageInput).toContain("!!$visibleControls['chat.attach_notes'];");
		expect(messageInput).toContain('$: canUploadSource = fileUploadEnabled;');
		expect(messageInput).toContain('!embedded &&');
		expect(messageInput).toContain('!chatId &&');
		expect(messageInput).toContain('!history?.currentId &&');
		expect(messageInput).toContain('files.length === 0 &&');
		expect(messageInput).toContain('!generating &&');
		expect(messageInput).toContain('!isActive &&');

		// Reuses the existing menu and hidden file input instead of new pathways.
		expect(messageInput).toContain('bind:show={showInputMenu}');
		expect(messageInput).toContain('bind:tab={inputMenuTab}');
		expect(messageInput).toContain('inputMenuTab = tab;');
		expect(messageInput).toContain('showInputMenu = true;');
		expect(messageInput).toContain('filesInputElement?.click();');

		const handlers = messageInput.slice(
			messageInput.indexOf('const openAttachTab'),
			messageInput.indexOf('let webSearchCapableModels')
		);
		expect(handlers).toContain("if (tab === 'knowledge' && !canAttachKnowledge) return;");
		expect(handlers).toContain("if (tab === 'notes' && !canAttachNotes) return;");
		expect(handlers).toContain('if (!canUploadSource) return;');
		expect(handlers).not.toMatch(/\b(dispatch|submitHandler|fetch|uploadFile|generateOpenAI)\b/);

		const sourceBar = messageInput.slice(
			messageInput.indexOf('{#if showSourceBar}'),
			messageInput.indexOf('{#if askUser?.show}', messageInput.indexOf('{#if showSourceBar}'))
		);
		expect(sourceBar).toContain('type="button"');
		expect(sourceBar).not.toContain("dispatch('submit'");
		expect(sourceBar).not.toMatch(/\bfetch\s*\(/);
		expect(sourceBar).not.toContain('submitHandler');
		expect(sourceBar).not.toContain('createMessagePair');
		expect(sourceBar).not.toContain('appendToInput');
	});

	it('marks temporary chat and attached context while keeping answer import wiring', () => {
		expect(messageInput).toContain("data-qy-temporary={$temporary ? 'true' : undefined}");
		expect(messageInput).toContain('qy-chat-context-head');
		expect(messageInput).toContain('{#if files.length > 0 && !embedded}');
		expect(messageInput).toContain('appendToInput(current, block)');
		expect(messageInput).toContain('answerImportChatKey');
	});

	it('keeps the qiyue chat stylesheet scoped, token-driven and theme-aware', () => {
		const clean = stripComments(css);
		expect(clean).not.toContain(':global');
		expect(clean).not.toMatch(/^\s*(:root|html|body)\s*\{/m);
		expect(clean).not.toContain('--app-text-scale:');

		for (const token of [
			'--qy-shell-bg',
			'--qy-shell-ink',
			'--qy-shell-muted',
			'--qy-shell-line',
			'--qy-shell-accent',
			'--qy-paper',
			'--qy-panel',
			'--qy-ink',
			'--qy-muted',
			'--qy-line',
			'--qy-accent'
		]) {
			expect(css).toContain(token);
		}

		const selectors = ruleSelectors(css);
		expect(selectors.length).toBeGreaterThan(10);
		for (const selector of selectors) {
			expect(
				selector.includes('#chat-container.qy-chat-shell'),
				`unscoped selector: ${selector}`
			).toBe(true);
		}

		expect(css).toContain("[data-qy-temporary='true']");
		expect(css).toContain('@media (max-width: 640px)');
		expect(css).toContain('.qy-chat-sheet');
		expect(css).toContain('.qy-chat-topbar');
		expect(css).toContain('.qy-chat-sourcebar');
		expect(css).toContain('.qy-chat-source-btn');
		expect(css).toContain('.qy-chat-kicker');
		expect(css).toContain('.qy-chat-placeholder');
		expect(css).toContain('.owui-home-hero');
		expect(css).toContain('.owui-home-suggestions');
		expect(css).toContain(':focus-visible');
	});

	it('keeps the composer contenteditable on the paper panel with readable placeholder and caret', () => {
		const clean = stripComments(css);
		const composerBlock = clean.slice(
			clean.indexOf('#chat-container.qy-chat-shell #message-input-container .ProseMirror,'),
			clean.indexOf('#chat-container.qy-chat-shell #message-input-container textarea::placeholder')
		);
		expect(composerBlock).toContain(
			'#chat-container.qy-chat-shell #message-input-container #chat-input {'
		);
		expect(composerBlock).toContain('color: var(--qy-chat-ink) !important;');
		expect(composerBlock).toContain('background-color: transparent !important;');
		expect(composerBlock).toContain('caret-color: var(--qy-chat-accent) !important;');
		expect(composerBlock).toContain('p.is-editor-empty:first-child::before');
		expect(composerBlock).toContain('p.is-editor-empty::before');
		expect(composerBlock).toContain('.is-empty::before');
		expect(composerBlock).toContain('color: var(--qy-chat-muted) !important;');
		expect(composerBlock).toContain('opacity: 1 !important;');
	});

	it('maps CodeMirror chrome and syntax tokens onto local paper tokens', () => {
		const clean = stripComments(css);

		for (const token of [
			'--qy-chat-code-bg',
			'--qy-chat-code-gutter-bg',
			'--qy-chat-code-active-gutter',
			'--qy-chat-code-ink',
			'--qy-chat-code-muted',
			'--qy-chat-code-syntax-comment',
			'--qy-chat-code-syntax-keyword',
			'--qy-chat-code-syntax-string',
			'--qy-chat-code-syntax-number',
			'--qy-chat-code-syntax-title',
			'--qy-chat-code-syntax-builtin',
			'--qy-chat-code-syntax-attr'
		]) {
			expect(clean).toContain(token);
		}

		expect(clean).toContain('--owui-code-bg');
		expect(clean).toContain('--owui-code-syntax-keyword');
		expect(clean).toContain('--owui-code-syntax-comment');
		expect(clean).toContain('.cm-editor');
		expect(clean).toContain('.cm-gutters');
		expect(clean).toContain('.cm-activeLine');
		expect(clean).toContain('.cm-activeLineGutter');
		expect(clean).toContain('.cm-placeholder');
		expect(clean).toContain('border-left-color: var(--qy-chat-accent) !important;');
		expect(clean).toContain('caret-color: var(--qy-chat-accent) !important;');
		expect(clean).toContain('.cm-editor.ͼo');
		expect(clean).toContain('.cm-editor :is(.ͼp, .ͼv, .ͼ11, .ͼ14)');
		expect(clean).toContain('.cm-editor :is(.ͼq, .ͼ10)');
		expect(clean).toContain('.cm-editor :is(.ͼr, .ͼu)');
		expect(clean).toContain('.cm-editor :is(.ͼs, .ͼ12)');
		expect(clean).toContain('.cm-editor :is(.ͼb, .ͼf, .ͼn)');
		expect(clean).toContain('.cm-editor :is(.ͼd, .ͼe)');
		expect(clean).toContain('.cm-editor .ͼm');
		expect(clean).toContain('.markdown-prose div.relative:has(.cm-editor) > div.sticky');
		expect(clean).toContain('.owui-message-listitem .markdown-prose th');
		expect(clean).toContain('.owui-message-listitem .markdown-prose thead');
		expect(clean).toContain('.owui-message-listitem .markdown-prose pre.hljs');
		expect(clean).toContain('.owui-message-listitem .markdown-prose code:not(pre code)');
		expect(clean).toContain('.hljs-keyword');
		expect(clean).toContain('.hljs-comment');
	});

	it('enlarges chat touch targets on narrow screens without losing paper surfaces', () => {
		const clean = stripComments(css);
		const mobile = clean.slice(clean.indexOf('@media (max-width: 640px)'));

		expect(mobile).toContain('#chat-container.qy-chat-shell .qy-chat-topbar button');
		expect(mobile).toContain('min-width: 44px;');
		expect(mobile).toContain('min-height: 44px;');
		expect(mobile).toContain('#chat-container.qy-chat-shell #message-input-container button');
		expect(mobile).toContain(
			'#chat-container.qy-chat-shell #message-input-container #send-message-button'
		);
		expect(mobile).toContain('min-width: 40px;');
		expect(mobile).toContain('min-height: 40px;');
		expect(mobile).toContain('flex-wrap: wrap;');
		expect(mobile).toContain('.qy-chat-source-btn');
		expect(mobile).toContain('min-height: 40px;');
		expect(mobile).toContain('.qy-chat-material-ref__remove');
		expect(mobile).toContain('.qy-chat-material-ref__back');
	});
});
