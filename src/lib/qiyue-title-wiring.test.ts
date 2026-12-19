import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (relative: string) => readFileSync(join(here, relative), 'utf8');

const tabs = read('./components/chat/Tabs.svelte');
const rootLayout = read('../routes/+layout.svelte');
const notesLayout = read('../routes/(app)/notes/+layout.svelte');
const errorPage = read('../routes/+error.svelte');
const backendErrorPage = read('../routes/error/+page.svelte');
const authSessionPage = read('../routes/auth/sessions/[id]/+page.svelte');
const functionsPage = read('./components/admin/Functions.svelte');

describe('Qiyue browser-title wiring', () => {
	it('formats the Tabs active page/chat document title without touching tab labels', () => {
		expect(tabs).toContain("import { formatQiyueTitle } from '$lib/utils/qiyue-title'");
		expect(tabs).toContain('$: activeDocumentTitle =');
		expect(tabs).toContain('activeTab.label');
		expect(tabs).toContain(
			'$: documentTitle = formatQiyueTitle(activeDocumentTitle, $WEBUI_NAME, $i18n?.language);'
		);
		expect(tabs).toContain('<title>{documentTitle}</title>');
		// Tab labels still come from the active tab and chat title untouched.
		expect(tabs).toContain('label: request.label || $i18n.t(chat ? \'Chat\' : \'Loading...\')');
		expect(tabs).toContain('LICENSE covers this Open WebUI browser-title identifier');
	});

	it('wires the root layout, notes layout and remaining browser titles through formatQiyueTitle', () => {
		expect(rootLayout).toContain("import { formatQiyueTitle } from '$lib/utils/qiyue-title'");
		expect(rootLayout).toContain(
			"<title>{formatQiyueTitle('', $WEBUI_NAME, $i18n?.language)}</title>"
		);
		expect(rootLayout).toContain('LICENSE covers this Open WebUI branding surface');

		expect(notesLayout).toContain("import { formatQiyueTitle } from '$lib/utils/qiyue-title'");
		expect(notesLayout).toContain(
			"{formatQiyueTitle($i18n.t('Notes'), $WEBUI_NAME, $i18n?.language)}"
		);
		expect(notesLayout).toContain('LICENSE covers this Open WebUI browser-title identifier');

		expect(errorPage).toContain(
			"{formatQiyueTitle(String($page.status), $WEBUI_NAME, $i18n?.language)}"
		);
		expect(authSessionPage).toContain(
			"error ? $i18n.t('Could not complete sign-in') : $i18n.t('Completing sign-in…')"
		);
		expect(authSessionPage).toContain('$WEBUI_NAME');
		expect(authSessionPage).toContain('$i18n?.language');
		expect(authSessionPage).toContain('LICENSE covers this Open WebUI browser-title identifier');
		expect(functionsPage).toContain(
			"{formatQiyueTitle($i18n.t('Functions'), $WEBUI_NAME, $i18n?.language)}"
		);
	});

	it('dedupes the embedded backend-required page label before appending the brand', () => {
		expect(backendErrorPage).toContain("formatQiyueTitle(backendRequiredBase, $WEBUI_NAME, $i18n?.language)");
		expect(backendErrorPage).toContain(
			"backendRequiredTitle.split(rawName).join('').replace(/\\s+/g, ' ').trim()"
		);
		expect(backendErrorPage).toContain(
			"$i18n.t('{{webUIName}} Backend Required', { webUIName: $WEBUI_NAME })"
		);
		// The visible page heading keeps its original attribution wording.
		expect(backendErrorPage).toContain('{$i18n.t(\'{{webUIName}} Backend Required\', { webUIName: $WEBUI_NAME })}');
	});
});
