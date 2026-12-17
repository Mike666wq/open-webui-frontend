import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isSlimBackend, supportsChatArchive } from './slim';

const here = dirname(fileURLToPath(import.meta.url));
const lib = join(here, '..');
const src = join(here, '../..');
const read = (path: string) => readFileSync(join(lib, path), 'utf8');
const readSrc = (path: string) => readFileSync(join(src, path), 'utf8');

describe('minimal backend capability detection', () => {
	it('uses the router flag independently of the Docker dependency profile', () => {
		expect(isSlimBackend({ features: { minimal: true, slim: false } })).toBe(true);
		expect(supportsChatArchive({ features: { minimal: true, slim: false } })).toBe(false);
		expect(isSlimBackend({ features: { minimal: false, slim: true } })).toBe(false);
	});

	it('retains compatibility with servers that only advertise slim', () => {
		expect(isSlimBackend({ features: { slim: true } })).toBe(true);
		expect(isSlimBackend({ features: { slim: false } })).toBe(false);
		expect(isSlimBackend({ features: {} })).toBe(false);
		expect(isSlimBackend(undefined)).toBe(false);
		expect(isSlimBackend(null)).toBe(false);
	});

	it('hides archive affordances only on the slim backend', () => {
		expect(supportsChatArchive({ features: { slim: true } })).toBe(false);
		expect(supportsChatArchive({ features: { slim: false } })).toBe(true);
		expect(supportsChatArchive(undefined)).toBe(true);
	});
});

describe('optional collection requests skip only when slim is explicit', () => {
	it('routes chat, layout, integrations and valves through the slim check', () => {
		const layout = readSrc('routes/(app)/+layout.svelte');
		const chat = read('components/chat/Chat.svelte');
		const integrations = read('components/chat/MessageInput/IntegrationsMenu.svelte');
		const valves = read('components/chat/Controls/Valves.svelte');
		const modelEditor = read('components/workspace/Models/ModelEditor.svelte');
		for (const source of [layout, chat, integrations, valves, modelEditor]) {
			expect(source).toContain('isSlimBackend');
		}
	});

	it('keeps full deployments requesting tools, functions and skills', () => {
		const layout = readSrc('routes/(app)/+layout.svelte');
		expect(layout).toContain('getFunctions(localStorage.token)');
		expect(layout).toContain('getSkills(localStorage.token)');
		const chat = read('components/chat/Chat.svelte');
		expect(chat).toContain('loadChatCollection(getTools, localStorage.token)');
		expect(chat).toContain('loadChatCollection(getFunctions, localStorage.token)');
		expect(chat).toContain('loadChatCollection(getSkills, localStorage.token)');
	});

	it('keeps the archive entry for full deployments and hides it in slim settings', () => {
		const settings = read('components/chat/SettingsModal.svelte');
		expect(settings).toContain("tab.id === 'archived_chats'");
		expect(settings).toContain('supportsChatArchive');
		const sidebar = read('components/layout/Sidebar.svelte');
		expect(sidebar).toContain('supportsChatArchive');
	});
});
