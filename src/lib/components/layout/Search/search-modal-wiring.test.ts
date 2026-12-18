import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '../../../..');
const read = (path: string) => readFileSync(join(src, path), 'utf8');

describe('workspace global search entry', () => {
	const sidebar = read('lib/components/layout/Sidebar.svelte');

	it('mounts SearchModal and exposes search triggers in expanded and collapsed navigation', () => {
		expect(sidebar).toContain("import SearchModal from './SearchModal.svelte';");
		expect(sidebar).toContain('<SearchModal bind:show={$showSearch} />');
		const triggers = sidebar.match(/data-testid="workspace-search-trigger"/g) ?? [];
		expect(triggers.length).toBeGreaterThanOrEqual(2);
		expect(sidebar).toContain('showSearch.set(true)');
		expect(sidebar).toContain("aria-label={$i18n.t('Search')}");
	});
});
