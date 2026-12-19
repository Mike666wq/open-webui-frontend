import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('qiyue workspace shell wiring', () => {
	it('mounts Home without props as the default root workbench', () => {
		const page = read('../routes/(app)/+page.svelte');
		expect(page).toContain("import Home from '$lib/components/qiyue/Home.svelte'");
		expect(page).toContain('<Home />');
		expect(page).toContain('data-testid="workspace-home"');
		expect(page).toContain('owui-workspace-home');

		const layout = read('../routes/(app)/+layout.svelte');
		expect(layout).toContain("import '$lib/styles/qiyue-scene.css'");
		expect(layout).toContain('showWorkspaceHome');
		expect(layout).toContain('isChatRootUrl($page.url)');
		expect(layout).toContain('mountChat');
		expect(layout).toContain('{#if mountChat}');
		expect(layout).toContain('{#if showSlot}<slot />{/if}');
		expect(layout).toContain('<Chat');
		expect(layout).toContain('CHAT_HOME_HREF');
	});

	it('keeps root chat deep links and the chat return path', () => {
		const rootLayout = read('../routes/+layout.svelte');
		expect(rootLayout).toContain("await goto('/?chat=1')");

		const sidebar = read('./components/layout/Sidebar.svelte');
		expect(sidebar).toContain('sidebar-home-button');
		expect(sidebar).toContain('isWorkspaceHomeUrl($page.url)');
		expect(sidebar).toContain('href="/"');
		expect(sidebar).toContain('goto(CHAT_HOME_HREF)');
		const newChatLinks = sidebar.match(/href="\/\?chat=1"/g) ?? [];
		expect(newChatLinks.length).toBeGreaterThanOrEqual(3);
		expect(sidebar).toContain("searchParams.get('chat') === '1'");
	});

	it('keeps workspace search and adds Appearance to shared navigation', () => {
		const nav = read('./components/workspace/Knowledge/DocumentWorkspaceNav.svelte');
		expect(nav).toContain("import Appearance from '$lib/components/qiyue/Appearance.svelte'");
		expect(nav).toContain('<Appearance />');
		expect(nav).toContain('showSearch.set(true)');
		expect(nav).toContain('data-testid="document-workspace-search-trigger"');
		expect(nav).toContain('href="/workspace/knowledge"');
		expect(nav).toContain('href="/notes"');
		expect(nav).toContain('href="/notes/recordings"');

		const sidebar = read('./components/layout/Sidebar.svelte');
		expect(sidebar).toContain("import Appearance from '$lib/components/qiyue/Appearance.svelte'");
		expect(sidebar).toContain('<Appearance />');
		const triggers = sidebar.match(/data-testid="workspace-search-trigger"/g) ?? [];
		expect(triggers.length).toBeGreaterThanOrEqual(2);
	});

	it('drops the duplicate knowledge link from the workspace topbar', () => {
		const workspace = read('./components/workspace/Workspace.svelte');
		expect(workspace).not.toContain('href="/workspace/knowledge"');
		expect(workspace).toContain('<SplitCreateButton actions={visibleActions} />');
	});

	it('keeps scene styles isolated to html[data-qy-scene] and adapts top-level containers', () => {
		const css = read('./styles/qiyue-scene.css');
		expect(css).toContain('--qy-scene-bg');
		expect(css).toContain("[data-qy-paper='material']");
		expect(css).toContain("[data-qy-paper='note']");
		expect(css).toContain('.owui-app-shell');
		expect(css).toContain('.owui-workspace-home');
		expect(css).toContain('#workspace-container');
		expect(css).toContain('var(--qy-paper)');
		expect(css).toContain('var(--qy-ink)');

		const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
		const selectors = withoutComments
			.split('}')
			.map((block) => block.split('{')[0].replace(/\s+/g, ' ').trim())
			.filter(Boolean);
		expect(selectors.length).toBeGreaterThan(0);
		for (const group of selectors) {
			for (const selector of group.split(',')) {
				expect(selector.trim().startsWith('html[data-qy-scene]')).toBe(true);
			}
		}
	});
});
