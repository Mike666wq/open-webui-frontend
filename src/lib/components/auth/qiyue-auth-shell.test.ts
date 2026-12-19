import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

function collectSelectors(css: string): string[] {
	const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
	const out: string[] = [];

	const parse = (text: string) => {
		let i = 0;
		while (i < text.length) {
			while (i < text.length && /\s/.test(text[i])) i++;
			if (i >= text.length) break;
			const open = text.indexOf('{', i);
			if (open === -1) break;
			const prelude = text.slice(i, open).trim();
			let depth = 1;
			let j = open + 1;
			while (j < text.length && depth > 0) {
				if (text[j] === '{') depth++;
				else if (text[j] === '}') depth--;
				j++;
			}
			const body = text.slice(open + 1, j - 1);
			if (prelude.startsWith('@keyframes')) {
				// keyframe stops are not selectors
			} else if (prelude.startsWith('@media')) {
				parse(body);
			} else if (!prelude.startsWith('@')) {
				out.push(prelude);
			}
			i = j;
		}
	};

	parse(clean);
	return out;
}

function flatSelectors(css: string): string[] {
	return collectSelectors(css).flatMap((group) =>
		group
			.split(',')
			.map((selector) => selector.replace(/\s+/g, ' ').trim())
			.filter(Boolean)
	);
}

describe('qiyue auth and admin perimeter shell', () => {
	it('keeps auth logic, logos, footer and OAuth handlers intact while adding Qiyue visuals', () => {
		const auth = read('../../../routes/auth/+page.svelte');

		// original identifiers, branding hooks and functional paths remain
		expect(auth).toContain('id="auth-page"');
		expect(auth).toContain('id="auth-login-card"');
		expect(auth).toContain('src="{WEBUI_BASE_URL}/static/favicon.png"');
		expect(auth).toContain("$config?.metadata?.auth_logo_position === 'center'");
		expect(auth).toContain("$config?.metadata?.auth_logo_position === 'top-right'");
		expect(auth).toContain('$config?.metadata?.login_footer');
		expect(auth).toContain('DOMPurify.sanitize(marked($config?.metadata?.login_footer))');
		expect(auth).toContain('formatQiyueTitle($i18n.t(\'Sign in\'), $WEBUI_NAME, $i18n?.language)');
		expect(auth).toContain('class="qy-auth-attribution">{$WEBUI_NAME}</p>');

		expect(auth).toContain('<QiyueAuthScene />');
		expect(auth).toContain("import '$lib/styles/qiyue-auth.css'");
		expect(auth).toContain('qy-auth-stage');
		expect(auth).toContain('qy-auth-panel');
		expect(auth).toContain('createBilingual');

		// several LICENSE annotations must remain (title + login logo + corner logo)
		expect((auth.match(/https:\/\/docs\.openwebui\.com\/license/g) ?? []).length).toBeGreaterThanOrEqual(
			3
		);

		// auth/OAuth/redirect logic untouched
		for (const snippet of [
			'submitHandler();',
			'signInHandler',
			'signUpHandler',
			'ldapSignInHandler',
			'oauthCallbackHandler',
			'await goto(redirectPath);',
			'$config?.oauth?.auto_redirect',
			'window.location.href = `${WEBUI_BASE_URL}/oauth/google/login`',
			'window.location.href = `${WEBUI_BASE_URL}/oauth/microsoft/login`',
			'window.location.href = `${WEBUI_BASE_URL}/oauth/github/login`',
			'window.location.href = `${WEBUI_BASE_URL}/oauth/oidc/login`',
			'window.location.href = `${WEBUI_BASE_URL}/oauth/feishu/login`',
			"window.location.href = '/auth?state=logout&form=signin'",
			'<MfaChallengeForm',
			'<SensitiveInput'
		]) {
			expect(auth).toContain(snippet);
		}
	});

	it('scopes every auth CSS selector under #auth-page', () => {
		const css = read('../../styles/qiyue-auth.css');
		const selectors = flatSelectors(css);
		expect(selectors.length).toBeGreaterThan(20);
		for (const selector of selectors) {
			expect(selector).toContain('#auth-page');
			expect(selector.startsWith(':root')).toBe(false);
			expect(selector === 'body' || selector === 'html').toBe(false);
		}
	});

	it('scopes every admin CSS selector under .qy-admin-shell without touching SettingsModal', () => {
		const css = read('../../styles/qiyue-admin.css');
		const selectors = flatSelectors(css);
		expect(selectors.length).toBeGreaterThan(5);
		for (const selector of selectors) {
			expect(selector).toContain('.qy-admin-shell');
			expect(selector.startsWith(':root')).toBe(false);
			expect(selector === 'body' || selector === 'html').toBe(false);
		}
	});

	it('keeps the login password eye at 40-44px touch targets', () => {
		const css = read('../../styles/qiyue-auth.css');
		const selector = '#auth-page .qy-auth-fields div.relative.flex.flex-1 button';
		const eyeRule = /#auth-page \.qy-auth-fields div\.relative\.flex\.flex-1 button\s*\{([^}]*)\}/.exec(
			css
		)?.[1];
		expect(eyeRule).toBeTruthy();
		expect(eyeRule).toContain('min-width: 2.5rem');
		expect(eyeRule).toContain('width: 2.5rem');
		expect(eyeRule).toContain('min-height: 2.5rem');
		expect(eyeRule).toContain('height: 2.5rem');
		expect(css).toContain(selector);
		const coarseIndex = css.indexOf('@media (pointer: coarse)');
		expect(coarseIndex).toBeGreaterThanOrEqual(0);
		const coarseRule =
			/#auth-page \.qy-auth-fields div\.relative\.flex\.flex-1 button\s*\{([^}]*)\}/.exec(
				css.slice(coarseIndex)
			)?.[1];
		expect(coarseRule).toContain('min-width: 2.75rem');
		expect(coarseRule).toContain('width: 2.75rem');
		expect(coarseRule).toContain('height: 2.75rem');
	});

	it('wires Qiyue titles into PageTitle, workspace root and admin layout while keeping attribution', () => {
		const pageTitle = read('../common/PageTitle.svelte');
		expect(pageTitle).toContain('stripQiyueTitleBrand');
		expect(pageTitle).toContain('formatQiyueTitle');
		expect(pageTitle).toContain('tab?.setTitle(baseTitle)');

		const rootPage = read('../../../routes/(app)/+page.svelte');
		expect(rootPage).toContain("formatQiyueTitle('', $WEBUI_NAME, $i18n?.language)");
		expect(rootPage).toContain('<Home />');
		expect(rootPage).toContain('https://docs.openwebui.com/license');

		const adminLayout = read('../../../routes/(app)/admin/+layout.svelte');
		expect(adminLayout).toContain(
			"formatQiyueTitle($i18n.t('Admin Panel'), $WEBUI_NAME, $i18n?.language)"
		);
		expect(adminLayout).toContain("import '$lib/styles/qiyue-admin.css'");
		expect(adminLayout).toContain('qy-admin-shell');
		expect(adminLayout).toContain('qy-admin-nav');
		expect(adminLayout).toContain('qy-admin-content');
		expect(adminLayout).toContain('https://docs.openwebui.com/license');
		// unchanged navigation behavior
		expect(adminLayout).toContain('showSettings.set(\'admin:connections\')');
		expect(adminLayout).toContain('href="/admin"');
		expect(adminLayout).toContain('href="/admin/settings"');
	});
});
