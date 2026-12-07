import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const audio = readFileSync(join(here, 'Audio.svelte'), 'utf8');
const modal = readFileSync(join(here, '../../chat/SettingsModal.svelte'), 'utf8');
const api = readFileSync(join(here, '../../../apis/asr/index.ts'), 'utf8');

// The 0.13.5 rebase dropped the Macmini ASR gateway card from the Audio settings
// page and left AsrStatusCard.svelte/asrStatus.ts orphaned: the files still shipped
// but nothing imported them, so the card was tree-shaken out of the production
// bundle. These guards fail if the mount is lost again.
describe('macmini asr settings surface', () => {
	it('mounts AsrStatusCard from the admin audio page', () => {
		expect(audio.match(/import\('\.\/AsrStatusCard\.svelte'\)/g)).toHaveLength(1);
		expect(audio.match(/<AsrStatusCard \/>/g)).toHaveLength(1);
	});

	it('keeps the card admin-only', () => {
		expect(audio).toContain("$user?.role === 'admin'");
		expect(audio).toContain("import { config, user } from '$lib/stores'");
	});

	it('keeps the admin audio tab reachable', () => {
		expect(modal).toContain("id: 'admin:audio',");
		expect(modal).toContain("{:else if selectedTab === 'admin:audio'}");
	});

	it('targets the /api/v1 asr gateway endpoints', () => {
		expect(api).toContain('${WEBUI_API_BASE_URL}/asr/${endpoint}');
		for (const action of ["request(token, 'status'", "request(token, 'start'", "request(token, 'stop'"]) {
			expect(api).toContain(action);
		}
	});

	it('keeps the asr locale keys the card renders', () => {
		for (const locale of ['zh-CN', 'en-US']) {
			const translation = readFileSync(
				join(here, `../../../i18n/locales/${locale}/translation.json`),
				'utf8'
			);
			for (const key of [
				'settings.admin.audio.asr.title',
				'settings.admin.audio.asr.running',
				'settings.admin.audio.asr.stopped',
				'settings.admin.audio.asr.statusError',
				'settings.admin.audio.asr.actionError'
			]) {
				expect(translation).toContain(`"${key}"`);
			}
		}
	});
});