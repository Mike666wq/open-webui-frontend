import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const menu = readFileSync(join(here, 'UserMenu.svelte'), 'utf8');
// The row users actually see when the sidebar is open comes from the pinned
// menu list in Sidebar.svelte, not from the avatar dropdown.
const sidebar = readFileSync(join(here, '..', 'Sidebar.svelte'), 'utf8');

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

	it('pins the row directly under notes in the expanded sidebar', () => {
		expect(sidebar).toMatch(/DEFAULT_PINNED_ITEMS = \['notes', 'recordings', 'workspace'\]/);
	});

	it('maps the sidebar row to the recordings page and its own icon', () => {
		expect(sidebar).toMatch(
			/recordings: \{[\s\S]{0,120}?label: \$i18n\.t\('Recording to document'\),[\s\S]{0,60}?href: '\/notes\/recordings'/
		);
		expect(sidebar).toContain("import MicIcon from '../icons/Mic.svelte';");
		// both icon switches (rail + expanded sidebar) must know the new id
		expect(sidebar.match(/itemId === 'recordings'/g)).toHaveLength(2);
	});

	it('gates the sidebar row exactly like the notes page', () => {
		const branch = sidebar.match(/case 'recordings':[\s\S]{0,400}?\n\t*\);/);
		expect(branch).not.toBeNull();
		const source = branch![0];
		expect(source).toContain('enable_recording_documents');
		expect(source).toContain('enable_notes');
		expect(source).toContain('permissions?.features?.notes');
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