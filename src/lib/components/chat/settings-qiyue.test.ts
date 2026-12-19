import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const modal = readFileSync(join(here, 'SettingsModal.svelte'), 'utf8');
const css = readFileSync(join(here, 'Settings/qiyue-settings.css'), 'utf8');
const rail = readFileSync(join(here, 'SettingsTabRail.svelte'), 'utf8');

describe('Qiyue settings navigation', () => {
	it('leads with the reading and appearance settings', () => {
		const order = [
			'id: \'appearance\'',
			'id: \'interface\'',
			'id: \'general\'',
			'id: \'connections\'',
			'id: \'notifications\''
		].map((marker) => modal.indexOf(marker));
		expect(order.every((index) => index > -1)).toBe(true);
		expect([...order].sort((a, b) => a - b)).toEqual(order);
	});

	it('exposes every personal destination with a stable test id', () => {
		for (const tab of [
			'appearance',
			'interface',
			'general',
			'connections',
			'notifications',
			'shortcuts',
			'personalization',
			'audio',
			'data_controls',
			'usage',
			'archived_chats',
			'account',
			'about'
		]) {
			expect(modal).toContain(`data-testid="settings-tab-${tab}"`);
		}
	});

	it('keeps admin tabs, permissions and legacy handling untouched', () => {
		expect(modal).toContain("id: 'admin:connections',");
		expect(modal).toContain("'admin:services': $i18n.t('Tools'),");
		expect(modal).toContain(
			"$user?.role === 'admin' ? [...personalSettings, ...administratorTabs]"
		);
		expect(modal).toContain('legacyAdminTabs');
		expect(modal).toContain('legacyTabsOpen');
		expect(modal).toContain("tab.id === 'archived_chats'");
		expect(modal).toContain('supportsChatArchive');
	});

	it('groups destinations by intent instead of upstream ordering', () => {
		for (const group of ['Experience', 'Services', 'Preferences', 'Data', 'Profile']) {
			expect(modal).toContain(`$i18n.t('${group}')`);
		}
		expect(modal).toContain('settingGroupTitle');
		expect(modal).toContain('shouldShowSettingGroup');
	});

	it('searches aliases such as reading and wallpaper', () => {
		expect(modal).toContain('keywords:');
		for (const keyword of ['阅读', '壁纸', '字体', '模型连接', '供应商']) {
			expect(modal).toContain(`'${keyword}'`);
		}
	});

	it('uses the rail and the Qiyue shell surface', () => {
		expect(modal).toContain("import SettingsTabRail from './SettingsTabRail.svelte';");
		expect(modal).toContain('<SettingsTabRail');
		expect(modal).toContain('use:qyShellTheme');
		expect(modal).toContain('class="qy-settings-panel"');
		expect(modal).toContain('data-testid="settings-content"');
		expect(modal).toContain('data-testid="settings-back"');
		for (const token of [
			'--qy-shell-bg',
			'--qy-shell-ink',
			'--qy-shell-muted',
			'--qy-shell-line',
			'--qy-shell-accent'
		]) {
			expect(css).toContain(`var(${token}`);
		}
	});

	it('keeps the rail keyboard and touch friendly', () => {
		expect(rail).toContain('previousLabel');
		expect(rail).toContain('nextLabel');
		expect(rail).toContain('scrollableX');
		expect(css).toContain('min-height: 2.25rem');
		expect(css).toMatch(/@media \(max-width: 767px\)/);
	});

	it('opens on appearance and closes through one shared path', () => {
		expect(modal).toContain("const DEFAULT_TAB = 'appearance';");
		expect(modal).toContain('let selectedTab = DEFAULT_TAB;');
		expect(modal).toContain('<SettingsTabRail');
		expect(modal).toContain('selectedId={selectedTab}');
		expect(modal).toContain('onRequestClose={closeSettings}');
		expect(modal).toMatch(/data-testid="settings-back"[\s\S]*?on:click=\{closeSettings\}/);
		expect(modal).not.toContain('scrollIntoView');
	});

	it('reveals the active tab by scrolling only the rail track', () => {
		expect(rail).toContain('export let selectedId');
		expect(rail).toContain('function revealSelected');
		expect(rail).toContain('track.scrollLeft');
		expect(rail).not.toMatch(/\.scrollIntoView\(/);
		expect(rail).toContain('min-width:44px');
		expect(css).toContain('min-height: 2.75rem');
	});
});
