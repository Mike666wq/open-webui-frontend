import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { applyAppearanceCss } from '../appearance/css-vars';
import {
	contrastRatio,
	READER_PAPER_BACKGROUNDS,
	READER_GLASS_ALPHA_FLOOR,
	readerColorTokens,
	readerGlassAlpha,
	readerGlassColorTokens,
	readerGlassSurface,
	themeColorTokens
} from '../appearance/color';
import { DEFAULT_APPEARANCE, PRESET_PALETTES } from '../appearance/schema';
import {
	contrastShikiStyle,
	highlightCodeBlock,
	readerCodeContrastTransformer
} from '../utils/codeHighlight';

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
	vi.unstubAllGlobals();
});

describe('reader-local paper contrast', () => {
	const presets = Object.keys(PRESET_PALETTES) as Array<keyof typeof PRESET_PALETTES>;

	it('derives readable ink, muted, link and selection colours from each local background', () => {
		for (const preset of presets) {
			for (const mode of ['light', 'dark'] as const) {
				const colors = PRESET_PALETTES[preset][mode];
				const tokens = readerColorTokens(mode, colors.accent, colors.borderStrength);
				for (const [prefix, background] of [
					['--owui-paper', tokens['--owui-paper-bg']],
					['--owui-paper-soft', tokens['--owui-paper-bg-soft']],
					['--owui-paper-toolbar', tokens['--owui-paper-toolbar']],
					['--owui-code', tokens['--owui-code-bg']],
					['--owui-code-header', tokens['--owui-code-header-bg']]
				] as const) {
					for (const role of ['ink', 'muted', 'link', 'link-hover']) {
						const ratio = contrastRatio(tokens[`${prefix}-${role}`], background);
						expect(
							ratio,
							`${preset}/${mode} ${prefix}-${role} ${tokens[`${prefix}-${role}`]} on ${background}`
						).toBeGreaterThanOrEqual(4.5);
					}
					expect(
						contrastRatio(tokens[`${prefix}-selection-ink`], tokens[`${prefix}-selection-bg`]),
						`${preset}/${mode} ${prefix} selection`
					).toBeGreaterThanOrEqual(4.5);
				}
				for (const [name, value] of Object.entries(tokens)) {
					if (!name.startsWith('--owui-code-syntax-')) continue;
					expect(
						contrastRatio(value, tokens['--owui-code-bg']),
						`${preset}/${mode} ${name}`
					).toBeGreaterThanOrEqual(4.5);
				}
			}
		}
	});

	it('does not follow wallpaper-derived ink when the local paper has the opposite brightness', () => {
		// Dark theme + bright wallpaper (opacity 40, mask 0): global ink turns dark,
		// but the dark paper still needs light ink.
		const darkColors = PRESET_PALETTES['mist-blue'].dark;
		const brightWallpaper = themeColorTokens(darkColors, {
			glassAlpha: 0.4,
			scrim: 0,
			wallpaperLuminance: 1
		});
		const darkReader = readerColorTokens('dark', darkColors.accent, darkColors.borderStrength);
		expect(brightWallpaper.ink).not.toBe(darkReader['--owui-paper-ink']);
		expect(
			contrastRatio(darkReader['--owui-paper-ink'], READER_PAPER_BACKGROUNDS.dark.paper)
		).toBeGreaterThanOrEqual(4.5);
		expect(
			contrastRatio(
				darkReader['--owui-paper-toolbar-ink'],
				READER_PAPER_BACKGROUNDS.dark.toolbar
			)
		).toBeGreaterThanOrEqual(4.5);

		// Light theme + black wallpaper: global ink turns light, but warm paper needs dark ink.
		const lightColors = PRESET_PALETTES['mist-blue'].light;
		const blackWallpaper = themeColorTokens(lightColors, {
			glassAlpha: 0.4,
			scrim: 0,
			wallpaperLuminance: 0
		});
		const lightReader = readerColorTokens('light', lightColors.accent, lightColors.borderStrength);
		expect(blackWallpaper.ink).not.toBe(lightReader['--owui-paper-ink']);
		expect(
			contrastRatio(lightReader['--owui-paper-ink'], READER_PAPER_BACKGROUNDS.light.paper)
		).toBeGreaterThanOrEqual(4.5);
	});

	it('publishes the same reader tokens regardless of wallpaper luminance, opacity or mask', () => {
		vi.stubGlobal('document', {});
		const settings = structuredClone(DEFAULT_APPEARANCE);
		settings.theme = 'dark';
		settings.glass.opacity = 40;
		settings.modes.dark.background.mask = 0;
		const root = fakeRoot();
		applyAppearanceCss(settings, root as unknown as HTMLElement, 'dark');
		const darkTokens = new Map(root.values);

		const rootBright = fakeRoot();
		applyAppearanceCss(settings, rootBright as unknown as HTMLElement, 'dark');
		for (const [name, value] of darkTokens) {
			if (name.startsWith('--owui-')) expect(rootBright.values.get(name)).toBe(value);
		}
		expect(
			contrastRatio(
				darkTokens.get('--owui-paper-ink')!,
				darkTokens.get('--owui-paper-bg')!
			)
		).toBeGreaterThanOrEqual(4.5);
	});

	it('derives frosted reading colours that clear 4.5:1 over every preset and reading opacity', () => {
		for (const preset of presets) {
			for (const mode of ['light', 'dark'] as const) {
				const colors = PRESET_PALETTES[preset][mode];
				const surface = readerGlassSurface(mode, colors);
				expect(surface).not.toBe(READER_PAPER_BACKGROUNDS[mode].paper);
				for (const opacity of [40, 50, 72, 100]) {
					const tokens = readerGlassColorTokens(
						mode,
						colors,
						colors.borderStrength,
						opacity,
						18
					);
					const alpha = Number(tokens['--owui-reader-glass-alpha']);
					expect(alpha).toBeGreaterThanOrEqual(READER_GLASS_ALPHA_FLOOR);
					expect(alpha).toBeLessThanOrEqual(1);
					if (opacity === 100) expect(alpha).toBe(1);
					const fallback = tokens['--owui-reader-fallback-bg'];
					for (const role of ['ink', 'muted', 'link', 'link-hover']) {
						const value = tokens[`--owui-reader-${role}`];
						expect(
							contrastRatio(value, fallback),
							`${preset}/${mode}/${opacity} ${role} ${value} on ${fallback}`
						).toBeGreaterThanOrEqual(4.5);
					}
					expect(
						contrastRatio(
							tokens['--owui-reader-selection-ink'],
							tokens['--owui-reader-selection-bg']
						)
					).toBeGreaterThanOrEqual(4.5);
					// Glass ink/link are also reused inside solid table/code wrappers.
					const solid = readerColorTokens(mode, colors.accent, colors.borderStrength);
					for (const bg of [
						solid['--owui-paper-bg-soft'],
						solid['--owui-paper-toolbar'],
						solid['--owui-code-bg'],
						solid['--owui-code-header-bg']
					]) {
						expect(
							contrastRatio(tokens['--owui-reader-ink'], bg),
							`${preset}/${mode}/${opacity} ink on solid ${bg}`
						).toBeGreaterThanOrEqual(4.5);
					}
					for (const bg of [solid['--owui-paper-bg-soft']]) {
						expect(
							contrastRatio(tokens['--owui-reader-link'], bg),
							`${preset}/${mode}/${opacity} link on solid ${bg}`
						).toBeGreaterThanOrEqual(4.5);
					}
				}
			}
		}
		expect(readerGlassAlpha(40)).toBe(READER_GLASS_ALPHA_FLOOR);
		expect(readerGlassAlpha(100)).toBe(1);
		expect(readerGlassAlpha(72)).toBeGreaterThan(readerGlassAlpha(50));
	});

	it('publishes glass reader variables, respects reading settings and preserves pure paper', () => {
		vi.stubGlobal('document', {});
		const settings = structuredClone(DEFAULT_APPEARANCE);
		settings.theme = 'light';
		settings.glass.opacity = 40;
		settings.modes.light.background = {
			kind: 'local-image',
			assetId: 'builtin-welcome',
			focus: { portrait: 0.5, landscape: 0.5 },
			mask: 0,
			blur: 0
		};
		const root = fakeRoot();
		applyAppearanceCss(settings, root as unknown as HTMLElement, 'light');
		expect(root.dataset.owuiReaderSurface).toBe('glass');
		expect(root.values.get('--owui-reader-glass-alpha')).toBe(String(READER_GLASS_ALPHA_FLOOR));
		expect(root.values.get('--owui-reader-glass-blur')).toBe('18px');

		const custom = structuredClone(settings);
		custom.components = { reading: { opacity: 72, blur: 10 } };
		const customRoot = fakeRoot();
		applyAppearanceCss(custom, customRoot as unknown as HTMLElement, 'light');
		expect(customRoot.dataset.owuiReaderSurface).toBe('glass');
		expect(Number(customRoot.values.get('--owui-reader-glass-alpha'))).toBeGreaterThan(
			Number(root.values.get('--owui-reader-glass-alpha'))
		);
		expect(customRoot.values.get('--owui-reader-glass-blur')).toBe('10px');
		expect(customRoot.values.get('--owui-reader-ink')).toBe(
			readerGlassColorTokens('light', custom.modes.light.colors, 24, 72, 10)['--owui-reader-ink']
		);

		const pure = structuredClone(custom);
		pure.components = { reading: { opacity: 100, blur: 10 } };
		const pureRoot = fakeRoot();
		applyAppearanceCss(pure, pureRoot as unknown as HTMLElement, 'light');
		expect(pureRoot.dataset.owuiReaderSurface).toBe('paper');

		const gradient = structuredClone(custom);
		gradient.modes.light.background = {
			kind: 'gradient',
			gradient: 'mist-blue',
			mask: 22,
			blur: 8
		};
		const gradientRoot = fakeRoot();
		applyAppearanceCss(gradient, gradientRoot as unknown as HTMLElement, 'light');
		expect(gradientRoot.dataset.owuiReaderSurface).toBe('paper');
	});
});

describe('reader surfaces remove wallpaper bleed and use local tokens', () => {
	const appCss = read('lib/styles/mist-app.css');
	const readingCss = read('lib/styles/mist-reading.css');

	it('removes the desktop .ProseMirror extra overlay only for the note reader', () => {
		expect(appCss).toMatch(/\.owui-mist-app #main-content \.ProseMirror,/);
		expect(readingCss).toContain('.note-reading .ProseMirror');
		expect(readingCss).toContain('.owui-mist-app #main-content .note-reading .ProseMirror');
		expect(readingCss).toContain('background-color: transparent !important');
	});

	it('scopes reading colours, selection, code and menus to local backgrounds', () => {
		expect(readingCss).toContain('--mist-ink: var(--owui-paper-ink)');
		expect(readingCss).toContain('--mist-document-ink: var(--owui-paper-ink)');
		expect(readingCss).toContain('var(--owui-paper-selection-bg)');
		expect(readingCss).toContain('var(--owui-paper-toolbar-selection-bg)');
		expect(readingCss).toContain('var(--owui-code-syntax-keyword)');
		expect(readingCss).toContain('.reader-menu');
		expect(readingCss).toContain('.reader-formatting-toolbar');
		expect(readingCss).toContain('var(--owui-paper-bg-soft');
	});

	it('frosts reader panes over wallpapers with transparent inner panes and solid fallbacks', () => {
		const readingCss = read('lib/styles/mist-reading.css');
		expect(readingCss).toContain("[data-owui-reader-surface='glass']");
		expect(readingCss).toContain('rgb(var(--owui-reader-glass-rgb');
		expect(readingCss).toContain('backdrop-filter: blur(var(--owui-reader-glass-blur, 18px))');
		expect(readingCss).toContain(':is(.note-root .note-reading, .file-reader .document-reader__main)');
		expect(readingCss).toContain('backdrop-filter: none !important');
		expect(readingCss).toContain('@media (prefers-reduced-transparency: reduce)');
		expect(readingCss).toContain(
			'@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))'
		);
		expect(readingCss).toContain('var(--owui-reader-fallback-bg');
	});

	it('contrasts only Shiki span styles, preserving literal text, backgrounds and dark colours', () => {
		const literal = { type: 'text', value: 'color:#d73a49' };
		const keyword = {
			type: 'element',
			tagName: 'span',
			properties: { style: 'color:#D73A49;--shiki-dark:#F97583' },
			children: [{ type: 'text', value: 'const' }]
		};
		const comment = {
			type: 'element',
			tagName: 'span',
			properties: {
				style: 'background-color:#fff;color:#6A737D;--shiki-dark-bg:#0d1117;--shiki-dark:#6A737D'
			},
			children: [{ type: 'text', value: '// note' }]
		};
		const transformer = readerCodeContrastTransformer();
		transformer.span(keyword);
		transformer.span(comment);

		// Literal source text containing a colour string is never rewritten.
		expect(literal.value).toBe('color:#d73a49');
		const keywordColor = /(?:^|;)color:(#[0-9a-fA-F]{6})/.exec(keyword.properties.style)![1];
		const commentColor = /(?:^|;)color:(#[0-9a-fA-F]{6})/.exec(comment.properties.style)![1];
		expect(contrastRatio(keywordColor, '#f3ede3')).toBeGreaterThanOrEqual(4.5);
		expect(contrastRatio(commentColor, '#f3ede3')).toBeGreaterThanOrEqual(4.5);
		expect(keywordColor).not.toBe(commentColor);
		// Dark-theme and background declarations stay intact.
		expect(keyword.properties.style).toContain('--shiki-dark:#F97583');
		expect(comment.properties.style).toContain('background-color:#fff');
		expect(comment.properties.style).toContain('--shiki-dark-bg:#0d1117');
		expect(comment.properties.style).toContain('--shiki-dark:#6A737D');
		expect(contrastShikiStyle('color:#D73A49;--shiki-dark:#F97583')).not.toContain(
			'color:#D73A49'
		);
	});

	it('keeps generic highlightCodeBlock unchanged and only contrasts the reader document path', async () => {
		const source = 'const x = 1; // color:#d73a49';
		const raw = await highlightCodeBlock(source, 'ts');
		const adjusted = await highlightCodeBlock(source, 'ts', {
			contrastBackground: READER_PAPER_BACKGROUNDS.light.code
		});
		expect(raw).toContain('color:#D73A49');
		expect(raw).toContain('color:#d73a49');
		expect(adjusted).toContain('color:#d73a49');
		expect(adjusted).not.toContain('color:#D73A49');
		const spanColors = [...adjusted.matchAll(/<span style="color:(#[0-9a-fA-F]{6})/g)].map(
			(match) => match[1]
		);
		expect(spanColors.length).toBeGreaterThan(0);
		for (const color of spanColors) {
			expect(contrastRatio(color, '#f3ede3')).toBeGreaterThanOrEqual(4.5);
		}
		expect(adjusted).toContain('--shiki-dark:#F97583');
		expect(read('lib/utils/codeHighlight.ts')).toContain(
			"return highlightCodeBlock(code, languageForFilePath(filePath) ?? 'text');"
		);
		expect(read('lib/components/chat/Messages/CodeBlock.svelte')).toContain(
			'contrastBackground: READER_PAPER_BACKGROUNDS.light.code'
		);
	});

	it('gives only the visible reading page tab bar and narrow rail a translucent readable backing', () => {
		expect(readingCss).toContain("html[data-owui-appearance='on']:has([data-reader-active='true']:not(.hidden *)) [data-panel-tab-bar]");
		expect(readingCss).toContain("html[data-owui-appearance='on']:has([data-reader-active='true']:not(.hidden *)) .owui-reader-rail");
		expect(readingCss).toContain('color-mix(in srgb, var(--owui-paper-toolbar) 78%, transparent)');
		const noteEditor = read('lib/components/notes/NoteEditor.svelte');
		expect(noteEditor).toContain('active: pageActive');
		expect(noteEditor).toContain("data-reader-active={$pageActive ? 'true' : 'false'}");
		const document = read('lib/components/chat/FileNav/MarkdownDocument.svelte');
		expect(document).toContain('active: pageActive');
		expect(document).toContain("data-reader-active={$pageActive ? 'true' : 'false'}");
		expect(read('lib/components/layout/Sidebar.svelte')).toContain('owui-reader-rail');
	});

	it('wires reader menus, outline popovers and formatting toolbars to the local palette', () => {
		const noteEditor = read('lib/components/notes/NoteEditor.svelte');
		expect(noteEditor).toContain('menuClass="reader-menu"');
		expect(noteEditor).toContain('readerSurface={true}');
		expect(noteEditor).toContain('var(--owui-paper-ink');
		const noteOutline = read('lib/components/notes/NoteOutline.svelte');
		expect(noteOutline).toContain('var(--owui-paper-bg-soft');
		expect(noteOutline).toContain('var(--owui-paper-soft-ink');
		const document = read('lib/components/chat/FileNav/MarkdownDocument.svelte');
		expect(document).toContain('var(--owui-paper-bg-soft');
		expect(document).toContain('var(--owui-paper-soft-ink');
		const viewer = read('lib/components/workspace/Knowledge/KnowledgeBase/FileViewer.svelte');
		expect(viewer).toContain('reader-menu');
		expect(viewer).toContain('var(--owui-paper-toolbar-ink');
	});
});
