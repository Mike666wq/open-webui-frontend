import type { ModeColors, ResolvedAppearanceTheme } from './schema';

export type Rgb = {
	r: number;
	g: number;
	b: number;
};

export function parseHex(value: string): Rgb | null {
	const match = /^#([0-9a-f]{6})$/i.exec(value);
	if (!match) return null;
	const numeric = Number.parseInt(match[1], 16);
	return {
		r: (numeric >> 16) & 255,
		g: (numeric >> 8) & 255,
		b: numeric & 255
	};
}

const channelToLinear = (channel: number) => {
	const value = channel / 255;
	return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

export function relativeLuminance(color: string): number {
	const rgb = parseHex(color);
	if (!rgb) return 0;
	return (
		0.2126 * channelToLinear(rgb.r) +
		0.7152 * channelToLinear(rgb.g) +
		0.0722 * channelToLinear(rgb.b)
	);
}

export function contrastRatio(first: string, second: string): number {
	const a = relativeLuminance(first);
	const b = relativeLuminance(second);
	const lighter = Math.max(a, b);
	const darker = Math.min(a, b);
	return (lighter + 0.05) / (darker + 0.05);
}

export function mixHex(first: string, second: string, amountOfSecond: number): string {
	const a = parseHex(first);
	const b = parseHex(second);
	if (!a || !b) return first;
	const amount = Math.min(1, Math.max(0, amountOfSecond));
	const mix = (left: number, right: number) =>
		Math.round(left + (right - left) * amount)
			.toString(16)
			.padStart(2, '0');
	return `#${mix(a.r, b.r)}${mix(a.g, b.g)}${mix(a.b, b.b)}`;
}

export function rgbaFromHex(value: string, alpha: number): string {
	const rgb = parseHex(value);
	if (!rgb) return `rgb(0 0 0 / ${alpha})`;
	return `rgb(${rgb.r} ${rgb.g} ${rgb.b} / ${Math.min(1, Math.max(0, alpha))})`;
}

export function rgbTriplet(value: string): string {
	const rgb = parseHex(value);
	return rgb ? `${rgb.r} ${rgb.g} ${rgb.b}` : '0 0 0';
}

export function readableForeground(background: string): string {
	const dark = '#0b1118';
	const light = '#f8fafc';
	return contrastRatio(dark, background) >= contrastRatio(light, background) ? dark : light;
}

export function ensureContrast(foreground: string, background: string, target = 4.5): string {
	if (contrastRatio(foreground, background) >= target) return foreground;
	const dark = '#000000';
	const light = '#ffffff';
	const direction =
		contrastRatio(dark, background) >= contrastRatio(light, background) ? dark : light;
	for (let amount = 0.1; amount <= 1.0001; amount += 0.05) {
		const candidate = mixHex(foreground, direction, amount);
		if (contrastRatio(candidate, background) >= target) return candidate;
	}
	return direction;
}

// Muted text is used on both the reading surface and the bare theme canvas
// (sidebar / home lists sit on the mist canvas via translucent glass). Require
// the token to clear 4.5:1 against every backdrop the theme defines, so the
// guarantee comes from the theme palette rather than per-component colours.
function mutedForeground(ink: string, backgrounds: string[]): string {
	const anchor = backgrounds[0];
	let best = ink;
	for (let amount = 0.22; amount <= 0.7; amount += 0.04) {
		const candidate = mixHex(ink, anchor, amount);
		if (!backgrounds.every((background) => contrastRatio(candidate, background) >= 4.5)) {
			break;
		}
		best = candidate;
	}
	return best;
}

const linearToChannel = (linear: number) => {
	const value = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
	return Math.round(Math.min(1, Math.max(0, value)) * 255);
};

export function luminanceToGray(luminance: number): string {
	const linear = Math.min(1, Math.max(0, luminance));
	const channel = linearToChannel(linear);
	const hex = channel.toString(16).padStart(2, '0');
	return `#${hex}${hex}${hex}`;
}

/**
 * Effective solid-equivalent surface color behind reading content when a
 * wallpaper is active. Blurs, translucency and the scrim are composited into
 * one opaque color so text contrast can be checked against what the user
 * actually sees. When no wallpaper luminance is supplied, returns the theme
 * surface unchanged (same behavior as before wallpapers existed).
 */
export function effectiveSurface(
	colors: ModeColors,
	context: {
		glassAlpha: number;
		scrim: number;
		wallpaperLuminance: number | null;
		scrimColor?: string;
	}
): string {
	if (context.wallpaperLuminance == null) return colors.surface;
	const wallpaperGray = luminanceToGray(context.wallpaperLuminance);
	const scrimmed = mixHex(
		wallpaperGray,
		context.scrimColor ?? '#070b14',
		Math.min(1, Math.max(0, context.scrim))
	);
	return mixHex(scrimmed, colors.surface, Math.min(1, Math.max(0, context.glassAlpha)));
}

export function ensureReadableText(
	ink: string,
	muted: string,
	background: string,
	target = 4.5
): { ink: string; muted: string } {
	return {
		ink: ensureContrast(ink, background, target),
		muted: ensureContrast(muted, background, target)
	};
}

export function themeColorTokens(
	colors: ModeColors,
	wallpaper?: {
		glassAlpha: number;
		scrim: number;
		wallpaperLuminance: number | null;
		scrimColor?: string;
	}
) {
	const surface = wallpaper ? effectiveSurface(colors, wallpaper) : colors.surface;
	const ink = readableForeground(surface);
	const muted = mutedForeground(ink, [surface, colors.canvas]);
	const accentForSurface = ensureContrast(colors.accent, surface, 4.5);
	const accentContrast = readableForeground(colors.accent);
	const borderAlpha = Math.min(0.5, Math.max(0.06, colors.borderStrength / 100));
	const inkIsDark = relativeLuminance(ink) < 0.5;

	return {
		ink,
		muted,
		accent: colors.accent,
		accentStrong: ensureContrast(colors.accent, surface, 5.5),
		accentText: accentForSurface,
		accentContrast,
		effectiveSurfaceRgb: rgbTriplet(surface),
		surfaceRgb: rgbTriplet(colors.surface),
		readingRgb: rgbTriplet(mixHex(surface, ink, 0.018)),
		canvasRgb: rgbTriplet(colors.canvas),
		border: rgbaFromHex(ink, borderAlpha),
		strongBorder: rgbaFromHex(ink, Math.min(0.62, borderAlpha + 0.16)),
		highlight: rgbaFromHex('#ffffff', inkIsDark ? 0.5 : 0.15),
		shadow: rgbaFromHex('#000000', inkIsDark ? 0.12 : 0.28)
	};
}

export function themeIsDark(theme: ResolvedAppearanceTheme): boolean {
	return theme === 'dark';
}

/**
 * Local paper/chrome backgrounds used by notes and knowledge Markdown readers.
 * These stay fixed per light/dark theme, so their foreground colours must be
 * derived from these actual local backgrounds instead of the wallpaper-aware
 * global --mist-ink (which can flip with wallpaper luminance).
 */
export const READER_PAPER_BACKGROUNDS: Record<
	ResolvedAppearanceTheme,
	{
		paper: string;
		soft: string;
		toolbar: string;
		code: string;
		codeHeader: string;
	}
> = {
	light: {
		paper: '#f8f1e6',
		soft: '#fcf7ef',
		toolbar: '#f1e9db',
		code: '#f3ede3',
		codeHeader: '#eae1d2'
	},
	dark: {
		paper: '#18191d',
		soft: '#1d1f24',
		toolbar: '#202227',
		code: '#111317',
		codeHeader: '#1d2026'
	}
};

const LIGHT_CODE_SYNTAX: Record<string, string> = {
	comment: '#6e7781',
	keyword: '#cf222e',
	string: '#0a3069',
	number: '#0550ae',
	title: '#8250df',
	builtin: '#953800',
	attr: '#116329',
	tag: '#116329',
	selector: '#6639ba',
	type: '#953800',
	variable: '#953800'
};

const DARK_CODE_SYNTAX: Record<string, string> = {
	comment: '#8b949e',
	keyword: '#ff7b72',
	string: '#a5d6ff',
	number: '#79c0ff',
	title: '#d2a8ff',
	builtin: '#ffa657',
	attr: '#7ee787',
	tag: '#7ee787',
	selector: '#d2a8ff',
	type: '#ffa657',
	variable: '#ffa657'
};

function readerSurfaceTokens(background: string, accent: string, borderAlpha: number) {
	const ink = ensureContrast(readableForeground(background), background, 4.5);
	const muted = mutedForeground(ink, [background]);
	const link = ensureContrast(accent, background, 4.5);
	const linkHover = ensureContrast(accent, background, 5.5);
	const selectionBg = mixHex(background, accent, 0.26);
	const selectionInk = ensureContrast(ink, selectionBg, 4.5);
	return {
		ink,
		muted,
		link,
		linkHover,
		border: rgbaFromHex(ink, borderAlpha),
		borderStrong: rgbaFromHex(ink, Math.min(0.62, borderAlpha + 0.16)),
		selectionBg,
		selectionInk
	};
}

export function readerColorTokens(
	theme: ResolvedAppearanceTheme,
	accent: string,
	borderStrength = 24
): Record<string, string> {
	const surfaces = READER_PAPER_BACKGROUNDS[theme];
	const borderAlpha = Math.min(0.32, Math.max(0.12, borderStrength / 100));
	const paper = readerSurfaceTokens(surfaces.paper, accent, borderAlpha);
	const soft = readerSurfaceTokens(surfaces.soft, accent, borderAlpha);
	const toolbar = readerSurfaceTokens(surfaces.toolbar, accent, borderAlpha);
	const code = readerSurfaceTokens(surfaces.code, accent, borderAlpha);
	const codeHeader = readerSurfaceTokens(surfaces.codeHeader, accent, borderAlpha);
	const syntax = theme === 'dark' ? DARK_CODE_SYNTAX : LIGHT_CODE_SYNTAX;
	const inkIsDark = relativeLuminance(paper.ink) < 0.5;

	const tokens: Record<string, string> = {
		'--owui-paper-bg': surfaces.paper,
		'--owui-paper-bg-soft': surfaces.soft,
		'--owui-paper-toolbar': surfaces.toolbar,
		'--owui-code-bg': surfaces.code,
		'--owui-code-header-bg': surfaces.codeHeader,
		'--owui-paper-shadow': rgbaFromHex('#000000', inkIsDark ? 0.12 : 0.28),
		'--owui-paper-highlight': rgbaFromHex('#ffffff', inkIsDark ? 0.5 : 0.15)
	};

	for (const [prefix, surface] of [
		['--owui-paper', paper],
		['--owui-paper-soft', soft],
		['--owui-paper-toolbar', toolbar],
		['--owui-code', code],
		['--owui-code-header', codeHeader]
	] as const) {
		tokens[`${prefix}-ink`] = surface.ink;
		tokens[`${prefix}-muted`] = surface.muted;
		tokens[`${prefix}-link`] = surface.link;
		tokens[`${prefix}-link-hover`] = surface.linkHover;
		tokens[`${prefix}-border`] = surface.border;
		tokens[`${prefix}-border-strong`] = surface.borderStrong;
		tokens[`${prefix}-selection-bg`] = surface.selectionBg;
		tokens[`${prefix}-selection-ink`] = surface.selectionInk;
	}

	for (const [name, color] of Object.entries(syntax)) {
		tokens[`--owui-code-syntax-${name}`] = ensureContrast(color, surfaces.code, 4.5);
	}

	return tokens;
}

/**
 * Minimum effective opacity of the frosted reader pane over a wallpaper.
 * The configured Reading opacity slider (40-100) is mapped above this floor:
 * 40% -> 0.88 and 100% -> 1 (pure solid paper, no glass). This keeps the
 * setting responsive while guaranteeing long-form contrast against the worst
 * wallpaper underlay (pure black in light mode, pure white in dark mode).
 */
export const READER_GLASS_ALPHA_FLOOR = 0.88;

export function readerGlassAlpha(configuredOpacity: number): number {
	const value = Number.isFinite(configuredOpacity) ? configuredOpacity : 50;
	const configured = Math.min(1, Math.max(0.4, value / 100));
	if (configured >= 1) return 1;
	const span = (configured - 0.4) / 0.6;
	return Number(
		Math.min(1, READER_GLASS_ALPHA_FLOOR + (1 - READER_GLASS_ALPHA_FLOOR) * Math.max(0, span)).toFixed(3)
	);
}

/**
 * Softened reader tint over a wallpaper: mostly the active theme surface with
 * a little of the paper warmth, so notes/knowledge no longer show a fixed
 * cream rectangle next to a blue/cool wallpaper.
 */
export function readerGlassSurface(theme: ResolvedAppearanceTheme, colors: ModeColors): string {
	const paper = READER_PAPER_BACKGROUNDS[theme].paper;
	return mixHex(paper, colors.surface, theme === 'light' ? 0.62 : 0.72);
}

export function readerGlassColorTokens(
	theme: ResolvedAppearanceTheme,
	colors: ModeColors,
	borderStrength = 24,
	configuredOpacity = 50,
	configuredBlur = 18
): Record<string, string> {
	const base = readerGlassSurface(theme, colors);
	const alpha = readerGlassAlpha(configuredOpacity);
	const worstUnderlay = theme === 'dark' ? '#ffffff' : '#000000';
	const worstBackground = mixHex(worstUnderlay, base, alpha);
	const ink = ensureContrast(readableForeground(worstBackground), worstBackground, 4.5);
	const muted = ensureContrast(mutedForeground(ink, [base, worstBackground]), worstBackground, 4.5);
	const link = ensureContrast(colors.accent, worstBackground, 4.5);
	const linkHover = ensureContrast(colors.accent, worstBackground, 5.5);
	const selectionBg = mixHex(worstBackground, colors.accent, 0.26);
	const selectionInk = ensureContrast(ink, selectionBg, 4.5);
	const borderAlpha = Math.min(0.32, Math.max(0.12, borderStrength / 100));
	const inkIsDark = relativeLuminance(ink) < 0.5;
	const blur = Math.min(30, Math.max(0, Number.isFinite(configuredBlur) ? configuredBlur : 18));

	return {
		'--owui-reader-glass-rgb': rgbTriplet(base),
		'--owui-reader-glass-alpha': String(alpha),
		'--owui-reader-glass-blur': `${blur}px`,
		'--owui-reader-fallback-bg': worstBackground,
		'--owui-reader-ink': ink,
		'--owui-reader-muted': muted,
		'--owui-reader-link': link,
		'--owui-reader-link-hover': linkHover,
		'--owui-reader-border': rgbaFromHex(ink, borderAlpha),
		'--owui-reader-border-strong': rgbaFromHex(ink, Math.min(0.62, borderAlpha + 0.16)),
		'--owui-reader-selection-bg': selectionBg,
		'--owui-reader-selection-ink': selectionInk,
		'--owui-reader-shadow': rgbaFromHex('#000000', inkIsDark ? 0.12 : 0.28),
		'--owui-reader-highlight': rgbaFromHex('#ffffff', inkIsDark ? 0.5 : 0.15)
	};
}

/**
 * Local backing alpha floor for shared navigation, home and composer plates
 * while a wallpaper is active. At this alpha the theme surface limits the
 * worst-case composite (over pure black in light mode / pure white in dark
 * mode) enough that shell ink, muted text and links still clear 4.5:1.
 */
export const SHELL_BACKING_ALPHA = 0.8;

/**
 * Shared shell tokens for the home page, sidebar, top bar, page tabs, composer
 * and list navigation. Unlike the legacy wallpaper-average token path, these
 * derive the foreground from the actual local theme plate and the local alpha
 * floor, so the chrome never flips with an image's average brightness.
 */
export function shellColorTokens(
	theme: ResolvedAppearanceTheme,
	colors: ModeColors,
	borderStrength = 24
): Record<string, string> {
	const worstUnderlay = theme === 'dark' ? '#ffffff' : '#000000';
	const worstBackground = mixHex(worstUnderlay, colors.surface, SHELL_BACKING_ALPHA);
	const baseInk = readableForeground(colors.surface);
	const ink = ensureContrast(baseInk, worstBackground, 4.5);
	const muted = ensureContrast(
		mutedForeground(ink, [colors.surface, worstBackground]),
		worstBackground,
		4.5
	);
	const link = ensureContrast(colors.accent, worstBackground, 4.5);
	const linkHover = ensureContrast(colors.accent, worstBackground, 5.5);
	const selectionBg = mixHex(colors.surface, colors.accent, 0.26);
	const selectionInk = ensureContrast(ink, selectionBg, 4.5);
	const borderAlpha = Math.min(0.4, Math.max(0.12, borderStrength / 100));
	const inkIsDark = relativeLuminance(ink) < 0.5;

	return {
		'--owui-shell-surface-rgb': rgbTriplet(colors.surface),
		'--owui-shell-canvas-rgb': rgbTriplet(colors.canvas),
		'--owui-shell-ink': ink,
		'--owui-shell-muted': muted,
		'--owui-shell-link': link,
		'--owui-shell-link-hover': linkHover,
		'--owui-shell-border': rgbaFromHex(ink, borderAlpha),
		'--owui-shell-border-strong': rgbaFromHex(ink, Math.min(0.62, borderAlpha + 0.16)),
		'--owui-shell-highlight': rgbaFromHex('#ffffff', inkIsDark ? 0.5 : 0.15),
		'--owui-shell-shadow': rgbaFromHex('#000000', inkIsDark ? 0.12 : 0.28),
		'--owui-shell-selection-bg': selectionBg,
		'--owui-shell-selection-ink': selectionInk,
		'--owui-shell-backing-alpha': String(SHELL_BACKING_ALPHA)
	};
}

export function sanitizeCssColor(value: string, fallback: string): string {
	return parseHex(value) ? value : fallback;
}
