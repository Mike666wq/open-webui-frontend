import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contrastRatio, mixHex, shellColorTokens, SHELL_BACKING_ALPHA } from './color';
import { applyAppearanceCss, setWallpaperLuminance } from './css-vars';
import { DEFAULT_APPEARANCE, PRESET_PALETTES, type ResolvedAppearanceTheme } from './schema';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '../..');
const read = (path: string) => readFileSync(join(src, path), 'utf8');

const fakeRoot = () => {
	const values = new Map<string, string>();
	const classes = new Set<string>();
	return {
		dataset: {} as Record<string, string>,
		classList: {
			toggle: (name: string, active: boolean) => {
				if (active) classes.add(name);
				else classes.delete(name);
			}
		},
		style: { setProperty: (name: string, value: string) => values.set(name, value) },
		values,
		classes
	};
};

afterEach(() => {
	setWallpaperLuminance(null);
	vi.unstubAllGlobals();
});

describe('shared shell local plate contrast', () => {
	const presets = Object.keys(PRESET_PALETTES) as Array<keyof typeof PRESET_PALETTES>;

	it('derives ink, muted and links that clear 4.5:1 over the local plate and every wallpaper brightness', () => {
		for (const preset of presets) {
			for (const theme of ['light', 'dark'] as ResolvedAppearanceTheme[]) {
				const colors = PRESET_PALETTES[preset][theme];
				const tokens = shellColorTokens(theme, colors, colors.borderStrength);
				const surface = colors.surface;
				const worst = mixHex(
					theme === 'dark' ? '#ffffff' : '#000000',
					surface,
					SHELL_BACKING_ALPHA
				);
				const midWallpaper = mixHex('#808080', surface, SHELL_BACKING_ALPHA);
				for (const role of ['ink', 'muted', 'link', 'link-hover']) {
					const value = tokens[`--owui-shell-${role}`];
					for (const [name, background] of [
						['surface', surface],
						['worst wallpaper', worst],
						['mid wallpaper', midWallpaper]
					]) {
						expect(
							contrastRatio(value, background),
							`${preset}/${theme} ${role} on ${name}`
						).toBeGreaterThanOrEqual(4.5);
					}
				}
				expect(
					contrastRatio(tokens['--owui-shell-selection-ink'], tokens['--owui-shell-selection-bg'])
				).toBeGreaterThanOrEqual(4.5);
				expect(tokens['--owui-shell-backing-alpha']).toBe(String(SHELL_BACKING_ALPHA));
			}
		}
	});

	it('keeps shell and legacy foregrounds independent of wallpaper average luminance', () => {
		vi.stubGlobal('document', {});
		const settings = structuredClone(DEFAULT_APPEARANCE);
		settings.theme = 'dark';
		settings.glass.opacity = 40;
		settings.modes.dark.background = {
			kind: 'local-image',
			assetId: 'builtin',
			focus: { portrait: 0.5, landscape: 0.5 },
			mask: 0,
			blur: 0
		};
		const darkRoot = fakeRoot();
		setWallpaperLuminance(0.02);
		applyAppearanceCss(settings, darkRoot as unknown as HTMLElement, 'dark');
		const brightRoot = fakeRoot();
		setWallpaperLuminance(0.98);
		applyAppearanceCss(settings, brightRoot as unknown as HTMLElement, 'dark');

		expect(darkRoot.values.get('--mist-ink')).toBe('#f8fafc');
		expect(brightRoot.values.get('--mist-ink')).toBe('#f8fafc');
		for (const [name, value] of darkRoot.values) {
			if (name.startsWith('--owui-shell-')) {
				expect(brightRoot.values.get(name), `${name} changed with wallpaper luminance`).toBe(value);
			}
		}
		expect(darkRoot.values.get('--owui-shell-navigation-alpha')).toBe(String(SHELL_BACKING_ALPHA));
		expect(darkRoot.values.get('--mist-navigation-alpha')).toBe('0.4');
	});

	it('preserves the configured transparency when no wallpaper is active', () => {
		vi.stubGlobal('document', {});
		const settings = structuredClone(DEFAULT_APPEARANCE);
		settings.theme = 'light';
		settings.glass.opacity = 40;
		const root = fakeRoot();
		applyAppearanceCss(settings, root as unknown as HTMLElement, 'light');
		expect(root.dataset.owuiWallpaper).toBe('gradient');
		expect(root.values.get('--owui-shell-navigation-alpha')).toBe('0.4');
		expect(root.values.get('--owui-shell-composer-alpha')).toBe('0.4');
		expect(root.values.get('--owui-shell-home-alpha')).toBe('0.4');
		expect(root.values.get('--mist-reading-floor')).toBe('0');
	});

	it('scopes local wallpaper plates to actual home, sidebar, topbar, tab, composer and list hooks', () => {
		const css = read('lib/styles/mist-app.css');
		const shell = css.slice(
			css.indexOf('Shared-shell wallpaper plates'),
			css.indexOf('No-wallpaper gradient foregrounds')
		);
		expect(shell).toContain("[data-owui-wallpaper='local-image']");
		expect(shell).toContain("[data-owui-wallpaper='official-video']");
		for (const selector of [
			'#sidebar',
			'nav.drag-region',
			'[data-panel-tab-bar]',
			'.owui-home-hero',
			'.owui-home-suggestions',
			'.owui-home-notice',
			'#message-input-container',
			'#controls-container',
			'> button[aria-label]',
			':where(input, textarea)::placeholder',
			'#workspace-container',
			"[class~='bg-gray-50/60']"
		]) {
			expect(shell, `missing local shell hook ${selector}`).toContain(selector);
		}
		// Mobile page content renders in a body-level portal outside .owui-mist-app,
		// so shared-shell rules must include the portal as well as the desktop shell.
		const flatShell = shell.replace(/\s+/g, ' ');
		expect(flatShell).toContain(':is(.owui-mist-app #main-content, #controls-container, .modal)');
		expect(shell).toContain('var(--owui-shell-ink');
		expect(shell).toContain('var(--owui-shell-muted');
		expect(shell).toContain('var(--owui-shell-nav-plate)');
		expect(shell).toContain('var(--owui-shell-home-plate)');
		expect(shell).toContain('var(--owui-shell-composer-plate)');
		expect(shell).toContain('var(--owui-shell-reading-plate)');
		expect(read('lib/components/chat/Placeholder.svelte')).toContain('owui-home-hero');
		expect(read('lib/components/chat/Placeholder.svelte')).toContain('owui-home-suggestions');
		expect(read('lib/components/chat/ChatPlaceholder.svelte')).toContain('owui-home-hero');
		expect(read('lib/components/chat/ChatPlaceholder.svelte')).toContain('owui-home-suggestions');
		expect(css).toContain('text-shadow: var(--mist-document-shadow);');
		expect(css).toContain('--mist-document-shadow: 0 1px 1px rgb(255 255 255 / 0.95)');
		expect(css).toContain('--mist-document-shadow: 0 1px 2px rgb(0 0 0 / 0.95)');
	});

	it('keeps no-wallpaper gradient fixes foreground-only and scoped away from wallpapers', () => {
		const css = read('lib/styles/mist-app.css');
		const gradient = css.slice(
			css.indexOf('No-wallpaper gradient foregrounds'),
			css.indexOf('Workspace local chrome protection')
		);
		expect(gradient).toContain(':not([data-owui-wallpaper])');
		for (const selector of [
			'#sidebar',
			'nav.drag-region',
			'[data-panel-tab-bar]',
			'.owui-home-notice',
			'.owui-home-suggestions',
			'#controls-container',
			'p.is-editor-empty:first-child::before',
			':where(input, textarea)::placeholder'
		]) {
			expect(gradient, `missing gradient foreground hook ${selector}`).toContain(selector);
		}
		expect(gradient).toContain('var(--owui-shell-ink');
		expect(gradient).toContain('var(--owui-shell-muted');
		// Gradients must stay visible: no plate, backdrop filter or hidden content.
		expect(gradient).not.toMatch(/\bbackground(?:-color|-image)?\s*:/);
		expect(gradient).not.toContain('backdrop-filter');
		expect(gradient).not.toMatch(/\b(?:display|visibility)\s*:/);
	});

	it('keeps the workspace container transparent with local plates and shadow protection', () => {
		const css = read('lib/styles/mist-app.css');
		const workspace = css
			.slice(css.indexOf('Workspace local chrome protection'))
			.replace(/\s+/g, ' ');
		const rootRules = [
			...css.matchAll(/html\[data-owui-appearance='on'\] #workspace-container\s*\{([^}]*)\}/g)
		].map((match) => match[1]);
		expect(rootRules).toHaveLength(1);
		expect(rootRules[0]).toContain('text-shadow: var(--mist-document-shadow)');
		expect(rootRules[0]).not.toMatch(/background|backdrop/i);
		expect(css).not.toMatch(/#workspace-container\s*\{[^}]*(?:background-color|backdrop-filter)/s);
		expect(workspace).toContain(
			'#collection-container > .flex.min-h-7.shrink-0.items-center.justify-between'
		);
		const plateRule = [
			...css.matchAll(
				/html\[data-owui-appearance='on'\][^{]*#workspace-container\s*:is\(([\s\S]*?)\)\s*\{([^}]*)\}/g
			)
		].find((match) => match[2].includes('var(--owui-shell-reading-plate)'));
		expect(plateRule, 'missing workspace local plate rule').toBeTruthy();
		const plateSelectors = plateRule![1];
		for (const selector of [
			"#collection-container > .shrink-0.px-1[class~='pb-2.5']",
			"[role='presentation']:not([data-knowledge-row])",
			'.space-y-0 > div.flex.h-8.w-full.items-center.gap-2',
			".space-y-0 [class~='min-h-6'].grid.items-center",
			".space-y-0 .w-full.flex.justify-center"
		]) {
			expect(plateSelectors, `missing local workspace hook ${selector}`).toContain(selector);
		}
		// The old generic selectors that painted every file-tree row/header must not
		// remain in the base plate rule; the tree owns its continuous glass panel.
		for (const oldHook of [
			"div.flex.shrink-0.items-center[class~='p-1.5']",
			'p.mist-text-muted',
			'[data-files-scroll] > div:first-child',
			"[role='presentation'],"
		]) {
			expect(plateSelectors, `old tree plate hook still present ${oldHook}`).not.toContain(
				oldHook
			);
		}
		expect(workspace).toContain("[class~='bg-gray-50/60']");
		expect(workspace).toContain('background-color: transparent !important;');
		expect(workspace).toContain('var(--owui-shell-reading-plate)');
	});

	it('keeps the workspace container transparent while the file tree uses one glass panel', () => {
		const css = read('lib/styles/mist-app.css');
		const rootRules = [
			...css.matchAll(/html\[data-owui-appearance='on'\] #workspace-container\s*\{([^}]*)\}/g)
		].map((match) => match[1]);
		expect(rootRules).toHaveLength(1);
		expect(rootRules[0]).not.toMatch(/background|backdrop/i);
		expect(css).not.toMatch(/#workspace-container#workspace-container/);
		const tree = css
			.slice(css.indexOf('Knowledge file tree: one continuous'))
			.replace(/\s+/g, ' ');
		expect(tree).not.toMatch(/#workspace-container\s*#workspace-container/);
		expect(tree).toContain('#workspace-container [data-knowledge-browser-shell]');
		expect(tree).toContain('#workspace-container [data-knowledge-browser] {');
		expect(tree).toContain('#workspace-container [data-knowledge-browser] [data-knowledge-row]');
		expect(tree).toContain('#workspace-container [data-knowledge-browser] input');
		expect(css).toContain('background-color: transparent !important;');
		expect(css).toContain("[data-knowledge-row][data-active='true']");
	});
});
