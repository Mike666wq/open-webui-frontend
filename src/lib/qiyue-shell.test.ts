import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (relative: string) => readFileSync(join(here, relative), 'utf8');

const layout = read('../routes/(app)/+layout.svelte');
const sidebar = read('./components/layout/Sidebar.svelte');
const tabs = read('./components/chat/Tabs.svelte');
const home = read('./components/qiyue/Home.svelte');
const shellCss = read('./styles/qiyue-shell.css');
const layoutMenu = read('./components/layout/ShellLayoutMenu.svelte');
const brandMark = read('./components/layout/QiyueBrandMark.svelte');
const historyBridge = read('./utils/qiyue-shell-history.ts');

describe('qiyue outer shell contract', () => {
	it('sets data-qy-shell on the root and exposes the shared shell variables', () => {
		expect(layout).toContain("import '$lib/styles/qiyue-shell.css'");
		expect(layout).toContain('data-qy-shell');
		expect(layout).toContain('data-qy-shell-surface');
		expect(layout).toContain("root.setAttribute('data-qy-shell', '')");
		expect(layout).toContain('syncShellAttributes(shellUrl)');
		expect(layout).toContain('data-qy-shell-surface={shellSurfaceForUrl(shellUrl)}');
		// 标签页 history.replaceState 改变地址栏但不更新 $page，外壳要随地址栏同步。
		// 框架导航走 afterNavigate；只有直接 History 调用经共享单例桥接。
		expect(layout).toContain('afterNavigate(() => {');
		expect(layout).toContain('subscribeShellHistory');
		expect(layout).toContain('syncShellFromLocation');
		expect(layout).not.toContain('window.history.replaceState =');
		expect(layout).not.toContain("addEventListener('popstate'");
		expect(historyBridge).toContain('listeners.add(listener)');
		expect(historyBridge).toContain('listeners.delete(listener)');
		expect(historyBridge).toContain('patchedPushState');
		expect(historyBridge).toContain('patchedReplaceState');
		expect(historyBridge).toContain('history.pushState = created.patchedPushState');
		expect(historyBridge).toContain('history.replaceState = created.patchedReplaceState');
		expect(historyBridge).toContain('history.pushState = activeBridge.originalPushState');
		expect(historyBridge).toContain('history.replaceState = activeBridge.originalReplaceState');
		expect(historyBridge).toContain('delete host[BRIDGE_KEY]');
		expect(historyBridge).toContain('queueMicrotask(notify)');
		expect(layout).toContain('shellSurfaceForUrl');
		expect(layout).toContain('/workspace');
		expect(layout).toContain('/notes/recordings');
		expect(layout).toContain("return 'note'");
		expect(layout).toContain("return 'material'");
		expect(layout).toContain('qy-shell-mobile-bar');
		expect(layout).toContain('qy-shell-mobile-menu');
		expect(layout).toContain('data-qy-shell-appearance');
		// Existing shell behaviours stay mounted, the floating dock is hidden through CSS.
		expect(layout).toContain('<PageChromeControls />');
		expect(layout).toContain('<Sidebar />');

		for (const token of [
			'--qy-shell-bg',
			'--qy-shell-ink',
			'--qy-shell-muted',
			'--qy-shell-line',
			'--qy-shell-accent'
		]) {
			expect(shellCss).toContain(token);
		}
		expect(shellCss).toContain(':root[data-qy-shell]');
		expect(shellCss).toContain(':root.dark[data-qy-shell]');
	});

	it('derives shell palettes from the selected paper and syncs scene + note paper', () => {
		for (const paper of ['original', 'white', 'green', 'night']) {
			expect(shellCss).toContain(`[data-qy-material='${paper}']`);
			expect(shellCss).toContain(`[data-qy-note='${paper}']`);
		}
		expect(shellCss).toContain(':root[data-qy-shell][data-qy-shell-surface=\'note\']');
		// Dark OS keeps white/green paper light while original/night turn night.
		expect(shellCss).toContain(":root.dark[data-qy-shell][data-qy-material='white']");
		expect(shellCss).toContain(":root.dark[data-qy-shell][data-qy-material='green']");
		expect(shellCss).toContain(":root.dark[data-qy-shell][data-qy-material='original']");
		for (const scene of ['original', 'mist', 'dusk', 'plain']) {
			expect(shellCss).toContain(`[data-qy-scene='${scene}']`);
		}
		// Legacy Mist appearance and wallpaper remain integrated.
		expect(shellCss).toContain("[data-owui-appearance='on']");
		expect(shellCss).toContain('backdrop-filter: none !important');
	});

	it('renders a Qiyue brand and direct destinations in the sidebar', () => {
		expect(sidebar).toContain('QiyueBrandMark');
		expect(sidebar).toContain('ShellLayoutMenu');
		expect(sidebar).toContain('qy-shell-brand');
		expect(sidebar).toContain("copy('栖页', 'Qiyue')");
		expect(sidebar).toContain("copy('工作台', 'Home')");
		expect(sidebar).toContain("copy('对话', 'Chat')");
		expect(sidebar).toContain("href=\"/\"");
		expect(sidebar).toContain("href: '/workspace/knowledge'");
		expect(sidebar).toContain("href: '/notes/recordings'");
		expect(sidebar).toContain("href: '/notes'");
		expect(sidebar).toMatch(/href="\/\?chat=1"/);
		expect(sidebar).toContain('qy-shell-nav-item');
		expect(sidebar).toContain('qy-shell-foot');
		expect(sidebar).toContain('data-qy-shell-appearance');
		expect(sidebar).toContain('qy-rail-appearance');
		// Layout, settings and user live in a stable footer position.
		expect(sidebar).toContain("showSettings.set(true)");
		expect(sidebar).toContain('qy-shell-user-btn');
		// Legal upstream attribution + admin custom branding stays visible.
		expect(sidebar).toContain('id="sidebar-webui-name"');
		expect(sidebar).toContain('{$WEBUI_NAME}');
		expect(sidebar).toContain('LICENSE covers this Open WebUI sidebar');
		expect(brandMark).toContain('viewBox="0 0 24 24"');
	});

	it('styles the tab strip and mobile drawer as lightweight paper chrome', () => {
		expect(tabs).toContain('qy-shell-tabbar');
		expect(tabs).toContain('data-panel-tab-bar');
		expect(tabs).toContain('qy-shell-tab ');
		expect(tabs).toContain('qy-shell-drawer');
		expect(shellCss).toContain('[data-panel-tab-bar]');
		expect(shellCss).toContain('.panel-tab');
		expect(shellCss).toContain('.qy-shell-drawer');
		expect(shellCss).toContain('var(--qy-shell-tabbar-height)');
	});

	it('replaces the floating layout dock with a stable menu and keeps page chrome behaviour', () => {
		expect(layoutMenu).toContain('togglePageTopbar');
		expect(layoutMenu).toContain('togglePageNavigation');
		expect(layoutMenu).toContain('restorePageChrome');
		expect(layoutMenu).toContain('initPageChrome');
		expect(layoutMenu).toContain('aria-label={$i18n.t(\'Page layout\')}');
		expect(shellCss).toContain('html[data-qy-shell] .chrome-dock');
		expect(shellCss).toContain('display: none !important');
		// PageChromeControls still portals and initializes; only its visual dock is hidden.
		const chrome = read('./components/layout/PageChromeControls.svelte');
		expect(chrome).toContain('document.body.append(dock)');
		expect(chrome).toContain('initPageChrome()');
	});

	it('keeps exactly one visible appearance entry per shell state and hands off in fullscreen', () => {
		// Home owns its appearance trigger; the sidebar hides its copy on the workspace home.
		expect(shellCss).toContain('html[data-qy-shell]:has(#qy-home) #sidebar.owui-reader-rail [data-qy-shell-appearance]');
		expect(shellCss).toContain('html[data-qy-shell]:has(#qy-home) .qy-shell-sidebar [data-qy-shell-appearance]');
		// Mobile drawer open hides the mobile bar trigger; the drawer footer provides the single entry.
		expect(shellCss).toContain("html[data-qy-shell]:has(#sidebar[data-state='true']) .qy-shell-mobile-appearance");
		// Focus/fullscreen reading hides the global entry so the reader's own trigger takes over.
		expect(shellCss).toContain('html[data-qy-shell]:has(.note-expanded, .reader-expanded) [data-qy-shell-appearance]');
		// Collapsed ghost sidebar no longer exposes offscreen controls.
		expect(shellCss).toContain("html[data-qy-shell] #sidebar.qy-shell-sidebar[data-state='false']");
		expect(shellCss).toContain('visibility: hidden !important');
		// The rail sits inside the sidebar expand-on-click wrapper; its appearance
		// trigger must stop propagation so opening the dialog does not expand the rail
		// and unmount the portal.
		expect(sidebar).toMatch(
			/qy-shell-rail-appearance[\s\S]{0,220}e\.stopPropagation\(\)/
		);
	});

	it('unifies Home outer-frame overrides instead of keeping the old dark rail rules', () => {
		expect(home).not.toContain('--qy-home-rail-ink');
		expect(home).not.toContain('--qy-home-rail-active');
		expect(shellCss).toContain('html[data-qy-shell] #qy-home .qy-sidebar-trigger');
		// Home keeps its own appearance trigger (the single entry on the workspace home).
		expect(home).toContain('<Appearance />');
	});

	it('keeps the mobile bar available without horizontal overflow hooks', () => {
		expect(shellCss).toContain('@media (max-width: 767px)');
		expect(shellCss).toContain('var(--qy-shell-mobile-bar-height)');
		expect(shellCss).toContain('100dvh - var(--qy-shell-mobile-bar-height)');
		expect(shellCss).toContain('padding-top: var(--qy-shell-mobile-bar-height)');
		expect(shellCss).toContain('html[data-qy-shell] #main-content #sidebar-toggle-button');
	});

	it('stacks the mobile navigation above the body tag drawer and gives fullscreen the full viewport', () => {
		// The expanded sidebar lives inside .app (isolation) and .owui-app-shell (z-10).
		// Both must release their stacking context while the mobile drawer is open so
		// #sidebar/.qy-shell-scrim can paint above the body-portalled Tabs drawer (z-999).
		expect(shellCss).toContain(
			"html[data-qy-shell]:has(#sidebar.qy-shell-sidebar[data-state='true']) .app.owui-mist-app"
		);
		expect(shellCss).toContain(
			"html[data-qy-shell]:has(#sidebar.qy-shell-sidebar[data-state='true']) .owui-app-shell"
		);
		expect(shellCss).toContain('isolation: auto !important');
		expect(shellCss).toContain('z-index: auto !important');
		// Fullscreen rules must carry :not(:has(#qy-home)) too so they win over the
		// 46px mobile-bar offset instead of being beaten by its ID specificity.
		expect(shellCss).toContain(
			"html[data-qy-shell]:not(:has(#qy-home)):has(.note-expanded, .reader-expanded)"
		);
		expect(shellCss).toContain('top: 0 !important;');
	});

	it('keeps the chat entry neutral so notes and knowledge stay the primary destinations', () => {
		// 对话入口与普通导航项同级：透明底 + 纸色前景，不再铺实色强调底。
		expect(shellCss).toMatch(
			/html\[data-qy-shell\] \.qy-shell-nav-chat \{[\s\S]*?background: transparent !important;[\s\S]*?color: var\(--qy-shell-ink\) !important;/
		);
		expect(shellCss).not.toMatch(/\.qy-shell-nav-chat \{[\s\S]*?background: var\(--qy-shell-accent\) !important/);
		expect(shellCss).toContain(".qy-shell-nav-chat[aria-current='page']");
		// 旧版 Mist 外观兼容层不能把活动项或对话图标的纸色前景盖回低对比组合。
		expect(shellCss).toContain(
			"html[data-qy-shell][data-qy-shell-surface][data-owui-appearance='on']"
		);
		expect(shellCss).toContain('a.qy-shell-nav-item[aria-current=\'page\']');
		// 展开侧栏的对话入口也暴露当前页状态，与折叠 rail 一致。
		expect(sidebar).toContain("aria-current={isNavActive('/?chat=1') ? 'page' : undefined}");
	});

	it('syncs sidebar active state with history tab switches and closes the mobile drawer before search', () => {
		// 页签/新对话用 history.replaceState 更新地址栏时，$page.url 不会变化；
		// 侧栏和布局一样同时跟随 SvelteKit 路由与共享 history 桥接。
		expect(sidebar).toContain('subscribeShellHistory');
		expect(sidebar).toContain('afterNavigate');
		expect(sidebar).toContain('syncShellFromLocation');
		expect(sidebar).toContain('$: shellUrl = $page.url;');
		expect(sidebar).toContain('$: isNavActive = navActiveFor(shellUrl);');
		expect(sidebar).toContain("if (href === '/?chat=1') return path === '/' && url.searchParams.get('chat') === '1';");
		// 手机抽屉里打开搜索前先收起抽屉；桌面侧栏不受影响。
		expect(sidebar).toMatch(
			/const openWorkspaceSearch = \(\) => \{[\s\S]*?closeMobileSidebar\(\);[\s\S]*?showSearch\.set\(true\);/
		);
		const searchCalls = sidebar.match(/openWorkspaceSearch\(\)|on:click=\{openWorkspaceSearch\}/g) ?? [];
		expect(searchCalls.length).toBeGreaterThanOrEqual(2);
	});

	it('only bounds tab icon actions and gives the active tab / close / plus explicit paper colours', () => {
		// 旧规则用 button[aria-label] 误伤了带 aria-label 的主对话页签按钮，把标签挤成 6px。
		expect(shellCss).not.toContain('[data-panel-tab-bar] button[aria-label]');
		expect(shellCss).toMatch(
			/\[data-panel-tab-bar\][\s\S]*?> div[\s\S]*?> button:not\(\[role='tab'\]\):not\(\.qy-shell-tab-close\)/
		);
		expect(shellCss).toContain('.qy-shell-tab-action');
		expect(tabs).toContain('class:qy-shell-tab-active={group.activeId === tab.id}');
		expect(shellCss).toContain('.qy-shell-tab-active');
		// 阅读器/外观兼容层也会给页签栏上色：外壳显式用当前纸张令牌覆盖文字、关闭与 +。
		expect(shellCss).toContain('[data-panel-tab-bar].qy-shell-tabbar');
		expect(shellCss).toMatch(
			/\[data-panel-tab-bar\]\.qy-shell-tabbar[\s\S]*?color: var\(--qy-shell-muted\) !important;/
		);
		expect(shellCss).toMatch(
			/\[data-panel-tab-bar\]\.qy-shell-tabbar[\s\S]*?color: var\(--qy-shell-accent\) !important;/
		);
		expect(shellCss).toMatch(
			/\[data-panel-tab-bar\]\.qy-shell-tabbar[\s\S]*?\.qy-shell-tab-close \{[\s\S]*?color: inherit !important;/
		);
	});

	it('dedupes the mobile bar title and raises mobile touch targets modestly', () => {
		expect(shellCss).toMatch(
			/@media \(max-width: 767px\) \{[\s\S]*?\.qy-shell-mobile-title \{[\s\S]*?display: none !important;/
		);
		expect(shellCss).toMatch(
			/@media \(max-width: 767px\) \{[\s\S]*?\.qy-shell-mobile-bar \{[\s\S]*?justify-content: space-between;/
		);
		expect(shellCss).toMatch(
			/@media \(max-width: 767px\) \{[\s\S]*?\.qy-shell-nav-item \{[\s\S]*?min-height: 44px;/
		);
		expect(shellCss).toMatch(
			/@media \(max-width: 767px\) \{[\s\S]*?\.qy-shell-tab-close,[\s\S]*?width: 36px;[\s\S]*?min-height: 36px;/
		);
		expect(shellCss).toContain('--qy-shell-tabbar-height: 40px;');
	});

	it('hides the duplicate Home bottom nav once the desktop sidebar is available', () => {
		expect(home).toMatch(
			/@media \(min-width: 768px\) \{\s*#qy-home \.qy-mobile-nav \{\s*display: none;/
		);
	});
});
