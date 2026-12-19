import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('chat navigation follows workspace home routing', () => {
	it('Chat keeps canonical chat-home URLs for new chat, fallbacks and temporary toggles', () => {
		const chat = read('./components/chat/Chat.svelte');
		expect(chat).not.toContain("goto('/')");
		expect(chat).not.toContain("replaceState(window.history.state, '', `/`)");
		expect(chat).toContain("window.history.replaceState(window.history.state, '', CHAT_HOME_HREF)");
		expect(chat).toContain('mainChatHref = CHAT_HOME_HREF;');
		expect(chat).toContain('mainChatHref = buildChatHomeHref(url.search, url.hash);');
		expect(chat.match(/await goto\(CHAT_HOME_HREF\)/g)?.length ?? 0).toBeGreaterThanOrEqual(6);
		expect(chat).toContain('updateTemporaryChatSearch(');
		expect(chat).toContain("const urlTemporary = searchParams.get('temporary-chat');");
		expect(chat).toContain('temporary !== undefined');
		expect(chat).not.toContain('value === ($settings?.temporaryChatByDefault ?? false)');
	});

	it('Tabs treat /?chat=1 as main chat and preserve chat=1 when syncing temporary mode', () => {
		const tabs = read('./components/chat/Tabs.svelte');
		expect(tabs).toContain('export let mainChatHref = CHAT_HOME_HREF;');
		expect(tabs).toContain('isMainChatUrl(url) || request.href === mainChatHref');
		expect(tabs).toContain('if (isMainChatUrl(url)) {');
		expect(tabs).not.toContain("url.pathname === '/' && !url.search");
		expect(tabs).toContain('url.search = updateTemporaryChatSearch(');
		expect(tabs).not.toContain("url.searchParams.delete('temporary-chat')");
	});

	it('layout shortcuts leave no unmounted Chat/Tabs race on workspace Home', () => {
		const layout = read('../routes/(app)/+layout.svelte');
		expect(layout).not.toContain('setTimeout(() => appLayout.initNewChat?.({ temporary }), 0)');
		expect(layout).toContain("const search = updateTemporaryChatSearch('/', '', temporary, true);");
		expect(layout).toContain('await goto(buildChatHomeHref(search));');
		expect(layout).toContain('else await goto(CHAT_HOME_HREF);');
		expect(layout).toContain('shortcut === Shortcut.NEW_CHAT_TAB && showWorkspaceHome');
	});
});
