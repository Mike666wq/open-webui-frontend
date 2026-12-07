import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const menu = readFileSync(join(here, 'UserMenu.svelte'), 'utf8');

// Recording-to-document (/notes/recordings) shipped as a page with no navigation
// entry: the only way in was the notes header link, the notes "create" menu and the
// mic inside an open note. Users asked for a page they could not find, so the
// sidebar carries an explicit entry now. These guards fail if it is dropped again.
describe('sidebar recordings entry', () => {
	it('links the sidebar to the recordings page exactly once', () => {
		expect(menu.match(/href="\/notes\/recordings"/g)).toHaveLength(1);
		expect(menu).toContain("goto('/notes/recordings')");
	});

	it('stays behind the recording-documents feature flag and the notes permission', () => {
		expect(menu).toMatch(
			/\{#if \(\$config\?\.features\?\.enable_recording_documents \?\? false\) && [\s\S]{0,200}?permissions\?\.features\?\.notes[\s\S]{0,40}?\}/
		);
	});

	it('opens as an app page tab like the other sidebar destinations', () => {
		expect(menu).toContain('appLayout.openPageTab({');
		expect(menu).toContain("href: '/notes/recordings'");
	});

	it('keeps the locale label it renders', () => {
		for (const locale of ['zh-CN', 'en-US']) {
			const translation = readFileSync(
				join(here, `../../../i18n/locales/${locale}/translation.json`),
				'utf8'
			);
			expect(translation).toContain('"Recording to document"');
		}
	});
});