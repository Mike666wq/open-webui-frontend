import { describe, expect, it } from 'vitest';
import {
	formatQiyueBrand,
	formatQiyueTitle,
	qiyueSpaceName,
	qiyueWorkspaceName,
	stripQiyueTitleBrand
} from './qiyue-title';

describe('qiyue title helper', () => {
	it('keeps Open WebUI attribution and adds the Chinese Qiyue workspace brand by default', () => {
		expect(formatQiyueBrand('Open WebUI')).toBe('栖页 · Open WebUI');
		expect(formatQiyueBrand('Open WebUI', 'zh-CN')).toBe('栖页 · Open WebUI');
		expect(formatQiyueTitle('', 'Open WebUI')).toBe('栖页 · Open WebUI');
		expect(formatQiyueTitle('Notes / Open WebUI', 'Open WebUI', 'zh-CN')).toBe(
			'Notes / 栖页 · Open WebUI'
		);
	});

	it('follows the active UI language for the Qiyue workspace name', () => {
		expect(qiyueWorkspaceName('en-US')).toBe('Qiyue');
		expect(qiyueSpaceName('en-US')).toBe('Study space');
		expect(formatQiyueBrand('Open WebUI', 'en-US')).toBe('Qiyue · Open WebUI');
		expect(formatQiyueTitle('Notes / Open WebUI', 'Open WebUI', 'en-US')).toBe(
			'Notes / Qiyue · Open WebUI'
		);
	});

	it('preserves admin-configured WEBUI_NAME branding without duplicating Qiyue', () => {
		expect(formatQiyueBrand('Acme (Open WebUI)', 'zh-CN')).toBe('栖页 · Acme (Open WebUI)');
		expect(formatQiyueBrand('栖页 · Open WebUI', 'zh-CN')).toBe('栖页 · Open WebUI');
		expect(formatQiyueBrand('栖页 · Acme', 'zh-CN')).toBe('栖页 · Acme');
		expect(formatQiyueTitle('Notes / Acme', 'Acme', 'zh-CN')).toBe('Notes / 栖页 · Acme');
	});

	it('strips existing brand identifiers so titles never duplicate them', () => {
		expect(stripQiyueTitleBrand('Notes / Open WebUI', 'Open WebUI', 'zh-CN')).toBe('Notes');
		expect(stripQiyueTitleBrand('Knowledge / 栖页 · Open WebUI', 'Open WebUI', 'zh-CN')).toBe(
			'Knowledge'
		);
		expect(stripQiyueTitleBrand('Chat · Open WebUI', 'Open WebUI', 'zh-CN')).toBe('Chat');
		expect(stripQiyueTitleBrand('Qiyue · Open WebUI', 'Open WebUI', 'en-US')).toBe('');
		expect(formatQiyueTitle('栖页 · Open WebUI', 'Open WebUI', 'zh-CN')).toBe('栖页 · Open WebUI');
		expect(formatQiyueTitle('Notes / 栖页 · Open WebUI', 'Open WebUI', 'zh-CN')).toBe(
			'Notes / 栖页 · Open WebUI'
		);
	});

	it('falls back to the original Open WebUI identifier when WEBUI_NAME is empty', () => {
		expect(formatQiyueBrand('', 'zh-CN')).toBe('栖页 · Open WebUI');
		expect(formatQiyueTitle(null, null, 'zh-CN')).toBe('栖页 · Open WebUI');
	});
});
