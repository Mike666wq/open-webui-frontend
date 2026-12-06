import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const modal = readFileSync(join(here, 'SettingsModal.svelte'), 'utf8');
// Upstream 0.13.5 removed the per-chat Connections page; provider services are
// rendered by ProviderConnections and the admin surface by AdminConnections.
const connections = readFileSync(join(here, '../ProviderConnections.svelte'), 'utf8');

describe('provider settings navigation', () => {
	it('keeps a single admin connections entry', () => {
		expect(modal.match(/id: 'admin:connections',/g)).toHaveLength(1);
		expect(modal).toContain("searchPrefixes: ['settings.admin.connections.']");
	});

	it('mounts the admin connections surface once', () => {
		expect(modal.match(/<AdminConnections/g)).toHaveLength(1);
	});

	it('renders the provider list through one component', () => {
		expect(connections).toContain('<ProviderServices {mode} />');
	});
});
