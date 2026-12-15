import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const modal = readFileSync(join(here, '../../chat/SettingsModal.svelte'), 'utf8');
const component = readFileSync(join(here, 'ServiceDispatchSettings.svelte'), 'utf8');
const monitor = readFileSync(join(here, 'serviceDispatch.ts'), 'utf8');
const api = readFileSync(join(here, '../../../apis/services/index.ts'), 'utf8');
const audio = readFileSync(join(here, 'Audio.svelte'), 'utf8');

describe('service dispatch settings surface', () => {
	it('mounts the page from a dedicated admin tab', () => {
		expect(modal.match(/import ServiceDispatchSettings from/g)).toHaveLength(1);
		expect(modal.match(/<ServiceDispatchSettings \/>/g)).toHaveLength(1);
		expect(modal).toContain("id: 'admin:services',");
		expect(modal).toContain("selectedTab === 'admin:services'");
		expect(modal).toContain("'admin:services': $i18n.t('Tools'),");
	});

	it('keeps the page admin-only through the settings modal admin list', () => {
		expect(modal).toContain("$user?.role === 'admin' ? [...personalSettings, ...administratorTabs]");
	});

	it('renders status, controls and configuration fields', () => {
		expect(component).toContain("data-testid=\"service-dispatch-settings\"");
		expect(component).toContain('createServiceDispatchMonitor');
		expect(component).toContain("runAction(service.id, 'start')");
		expect(component).toContain("runAction(service.id, 'stop')");
		expect(component).toContain("runAction(service.id, 'restart')");
		expect(component).toContain('saveService(service)');
		expect(component).toContain('saveMcp');
	});

	it('polls status and exposes the API endpoints', () => {
		expect(monitor).toContain('getServicesStatus');
		expect(monitor).toContain('getServicesConfig');
		expect(monitor).toContain('10_000');
		expect(api).toContain("request<ServicesStatusResponse>(token, 'status'");
		expect(api).toContain("request<ServicesConfigResponse>(token, 'config'");
		expect(api).toContain('${serviceId}/config');
		expect(api).toContain('${serviceId}/${action}');
	});

	it('keeps the legacy macmini ASR card mounted untouched', () => {
		expect(audio.match(/import\('\.\/AsrStatusCard\.svelte'\)/g)).toHaveLength(1);
		expect(audio.match(/<AsrStatusCard \/>/g)).toHaveLength(1);
	});

	it('keeps the services locale keys the page renders', () => {
		for (const locale of ['zh-CN', 'en-US']) {
			const translation = readFileSync(
				join(here, `../../../i18n/locales/${locale}/translation.json`),
				'utf8'
			);
			for (const key of [
				'settings.admin.services.title',
				'settings.admin.services.saved',
				'settings.admin.services.mcp.title',
				'settings.admin.services.mcp.url',
				'settings.admin.services.mcp.token',
				'settings.admin.services.mcp.unreachable',
				'settings.admin.services.status.online',
				'settings.admin.services.status.starting',
				'settings.admin.services.status.offline',
				'settings.admin.services.status.unknown',
				'settings.admin.services.status.idleRemaining',
				'settings.admin.services.service.start',
				'settings.admin.services.service.stop',
				'settings.admin.services.service.restart',
				'settings.admin.services.service.save',
				'settings.admin.services.kind.embedding',
				'settings.admin.services.kind.asr'
			]) {
				expect(translation).toContain(`"${key}"`);
			}
		}
	});
});
