import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/constants', () => ({ WEBUI_API_BASE_URL: '/api/v1' }));

import { getFunctions } from '$lib/apis/functions';
import { getSkills } from '$lib/apis/skills';
import { getTools } from '$lib/apis/tools';
import { loadChatCollection } from './chatCollectionDefaults';

const here = dirname(fileURLToPath(import.meta.url));
const chat = readFileSync(join(here, 'Chat.svelte'), 'utf8');
const sidebar = readFileSync(join(here, '../layout/Sidebar.svelte'), 'utf8');
const integrations = readFileSync(join(here, 'MessageInput/IntegrationsMenu.svelte'), 'utf8');
const valves = readFileSync(join(here, 'Controls/Valves.svelte'), 'utf8');

afterEach(() => {
	vi.unstubAllGlobals();
});

function notFound() {
	return new Response(JSON.stringify({ detail: 'Not Found' }), {
		status: 404,
		headers: { 'content-type': 'application/json' }
	});
}

describe('minimal backend route guards', () => {
	it('resolves empty collections when the backend omits the route (404)', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockImplementation(async () => notFound())
		);

		await expect(loadChatCollection(getTools, 'token')).resolves.toEqual([]);
		await expect(loadChatCollection(getFunctions, 'token')).resolves.toEqual([]);
		await expect(loadChatCollection(getSkills, 'token')).resolves.toEqual([]);
	});

	it('keeps the real collection when the route is served', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockImplementation(async () => new Response(JSON.stringify([{ id: 'a' }])))
		);

		await expect(loadChatCollection(getTools, 'token')).resolves.toEqual([{ id: 'a' }]);
	});

	it('guards the tools/functions/skills loads that setDefaults awaits', () => {
		expect(chat).toContain("import { loadChatCollection } from '$lib/components/chat/chatCollectionDefaults'");
		expect(chat).toContain('if (!$tools) tools.set((await loadChatCollection(getTools, localStorage.token)) ?? []);');
		expect(chat).toContain(
			'functions.set((await loadChatCollection(getFunctions, localStorage.token)) ?? []);'
		);
		expect(chat).toContain(
			'skills.set((await loadChatCollection(getSkills, localStorage.token)) ?? []);'
		);
		expect(chat).not.toContain('tools.set(await getTools(localStorage.token))');
		expect(chat).not.toContain('functions.set(await getFunctions(localStorage.token))');
		expect(chat).not.toContain('skills.set(await getSkills(localStorage.token))');
	});

	it('guards awaited setDefaults calls so loading is still cleared on failure', () => {
		const awaited = chat.match(/await setDefaults\([^)]*\)/g) ?? [];
		expect(awaited.length).toBeGreaterThan(0);
		for (const call of awaited) {
			expect(chat).toContain(`${call}.catch(`);
		}
	});

	it('survives a missing chat history route in the sidebar refresh', () => {
		expect(sidebar).toContain('const _tags = await getAllTags(localStorage.token).catch(() => []);');
		const start = sidebar.indexOf('const refreshChatRows = async () => {');
		const end = sidebar.indexOf('const loadMoreChats', start);
		const block = sidebar.slice(start, end);
		expect(block).toContain('try {');
		expect(block).toContain('} catch (error) {');
		expect(block).toContain('Failed to refresh chats:');
	});

	it('guards the integration menu and valves lookups', () => {
		expect(integrations).toContain('await _tools.set((await getTools(localStorage.token).catch(() => [])) ?? []);');
		expect(integrations).toContain(
			'await _skills.set((await getSkills(localStorage.token).catch(() => [])) ?? []);'
		);
		expect(valves).toContain('functions.set((await getFunctions(localStorage.token).catch(() => [])) ?? []);');
		expect(valves).toContain('tools.set((await getTools(localStorage.token).catch(() => [])) ?? []);');
	});
});
