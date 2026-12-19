import { describe, expect, it } from 'vitest';
import {
	buildSettingsSearchIndex,
	normalizeSettingsSearch,
	searchSettingsTabs,
	type SettingsTab
} from './settings-search';

// A tiny translator stand-in: the real app falls back to the key itself, and
// zh-CN supplies the localized labels used by the search index.
const dictionary: Record<string, string> = {
	'settings.personal.appearance.title': '外观与阅读',
	'settings.personal.appearance.theme.label': '主题',
	'settings.personal.interface.title': '界面',
	'settings.personal.general.title': '通用',
	'settings.admin.modelConnections.title': '模型连接',
	'settings.personal.account.title': '账户',
	'settings.personal.account.password.label': '密码',
	'settings.admin.connections.title': '连接',
	Admin: '管理员',
	Personal: '个人'
};

const translator = {
	t(key: string, options?: { lng?: string; defaultValue?: string }) {
		if (options?.lng === 'en-US') return options.defaultValue ?? key;
		return dictionary[key] ?? options?.defaultValue ?? key;
	}
};

const english: Record<string, string> = {
	'settings.personal.appearance.title': 'Appearance & reading',
	'settings.personal.appearance.theme.label': 'Theme',
	'settings.personal.interface.title': 'Interface',
	'settings.personal.general.title': 'General',
	'settings.admin.modelConnections.title': 'Model connections',
	'settings.personal.account.title': 'Account',
	'settings.personal.account.password.label': 'Password',
	'settings.admin.connections.title': 'Connections'
};

const tabs: SettingsTab[] = [
	{
		id: 'appearance',
		titleKey: 'settings.personal.appearance.title',
		title: '外观与阅读',
		searchPrefixes: ['settings.personal.appearance.'],
		keywords: ['外观', '阅读', '壁纸', '字体']
	},
	{
		id: 'general',
		titleKey: 'settings.personal.general.title',
		title: '通用',
		searchPrefixes: ['settings.personal.general.']
	},
	{
		id: 'connections',
		titleKey: 'settings.admin.modelConnections.title',
		title: '模型连接',
		searchPrefixes: ['settings.admin.connections.'],
		keywords: ['模型连接', '供应商']
	},
	{
		id: 'account',
		titleKey: 'settings.personal.account.title',
		title: '账户',
		searchPrefixes: ['settings.personal.account.']
	},
	{
		id: 'admin:authentication',
		titleKey: 'settings.admin.authentication.title',
		title: '身份验证',
		searchPrefixes: ['settings.admin.authentication.']
	}
];

const context = { user: { role: 'admin' }, config: {} };
const index = buildSettingsSearchIndex(tabs, english, translator as never, context);

describe('settings search index', () => {
	it('keeps the destination order, with reading/appearance first', () => {
		expect(searchSettingsTabs(index, '')).toEqual([
			'appearance',
			'general',
			'connections',
			'account',
			'admin:authentication'
		]);
	});

	it('finds appearance and reading through localized aliases', () => {
		for (const query of ['外观', '阅读', '壁纸', '字体', 'appearance', 'reading']) {
			expect(searchSettingsTabs(index, query)).toContain('appearance');
		}
	});

	it('finds model connections by its panel title and alias', () => {
		expect(searchSettingsTabs(index, '模型连接')).toEqual(['connections']);
		expect(searchSettingsTabs(index, '供应商')).toEqual(['connections']);
		expect(searchSettingsTabs(index, 'model connections')).toEqual(['connections']);
	});

	it('keeps admin destinations searchable and separate', () => {
		expect(searchSettingsTabs(index, '管理员')).toEqual(['admin:authentication']);
		expect(searchSettingsTabs(index, '验证')).toEqual(['admin:authentication']);
	});

	it('still matches individual control labels inside a panel', () => {
		expect(searchSettingsTabs(index, '密码')).toEqual(['account']);
		expect(searchSettingsTabs(index, 'theme')).toEqual(['appearance']);
	});

	it('normalizes accents, case and punctuation', () => {
		expect(normalizeSettingsSearch('  Appearance & READING! ')).toBe('appearance reading');
		expect(normalizeSettingsSearch('Café')).toBe('cafe');
	});
});
