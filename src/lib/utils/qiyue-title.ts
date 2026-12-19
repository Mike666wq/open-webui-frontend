import { isChineseLanguage } from './bilingual';

export const QIYUE_WORKSPACE_NAME_ZH = '栖页';
export const QIYUE_WORKSPACE_NAME_EN = 'Qiyue';
export const QIYUE_SPACE_NAME_ZH = '学习空间';
export const QIYUE_SPACE_NAME_EN = 'Study space';
export const OPEN_WEBUI_ATTRIBUTION = 'Open WebUI';

const TITLE_SEPARATORS = [' / ', ' · ', ' — ', ' - '] as const;

const usesChinese = (language?: string | null): boolean =>
	!language || isChineseLanguage(language);

export function qiyueWorkspaceName(language?: string | null): string {
	return usesChinese(language) ? QIYUE_WORKSPACE_NAME_ZH : QIYUE_WORKSPACE_NAME_EN;
}

export function qiyueSpaceName(language?: string | null): string {
	return usesChinese(language) ? QIYUE_SPACE_NAME_ZH : QIYUE_SPACE_NAME_EN;
}

export function resolveWebuiAttribution(webuiName?: string | null): string {
	const name = typeof webuiName === 'string' ? webuiName.trim() : '';
	return name || OPEN_WEBUI_ATTRIBUTION;
}

/**
 * Builds the shared Qiyue workspace + attribution phrase, e.g.
 * "栖页 · Open WebUI" (or "栖页 · <admin WEBUI_NAME>").
 *
 * The admin-configured WEBUI_NAME (Open WebUI attribution by default) is
 * always kept verbatim. If an administrator already embedded the Qiyue name
 * in WEBUI_NAME, that configured value is returned unchanged.
 */
export function formatQiyueBrand(webuiName?: string | null, language?: string | null): string {
	const attribution = resolveWebuiAttribution(webuiName);
	if (
		attribution.includes(QIYUE_WORKSPACE_NAME_ZH) ||
		attribution.includes(QIYUE_WORKSPACE_NAME_EN)
	) {
		return attribution;
	}
	return `${qiyueWorkspaceName(language)} · ${attribution}`;
}

function brandCandidates(webuiName?: string | null, language?: string | null): string[] {
	const attribution = resolveWebuiAttribution(webuiName);
	const candidates = new Set<string>([
		formatQiyueBrand(webuiName, language),
		formatQiyueBrand(webuiName, 'zh-CN'),
		formatQiyueBrand(webuiName, 'en-US'),
		attribution,
		OPEN_WEBUI_ATTRIBUTION
	]);
	if (typeof webuiName === 'string' && webuiName.trim()) {
		candidates.add(webuiName.trim());
	}
	return [...candidates].filter(Boolean).sort((a, b) => b.length - a.length);
}

function stripTrailingBrand(title: string, brand: string): string | null {
	if (title === brand) return '';
	if (title.toLowerCase() === brand.toLowerCase()) return '';

	const titleLower = title.toLowerCase();
	for (const separator of TITLE_SEPARATORS) {
		const suffix = `${separator}${brand}`;
		if (title.endsWith(suffix)) {
			return title.slice(0, -suffix.length).trim();
		}
		if (titleLower.endsWith(suffix.toLowerCase())) {
			return title.slice(0, -suffix.length).trim();
		}
	}
	return null;
}

/**
 * Removes an existing trailing Open WebUI / admin WEBUI_NAME / Qiyue brand
 * phrase from a page title so callers never end up with duplicated brands.
 */
export function stripQiyueTitleBrand(
	title?: string | null,
	webuiName?: string | null,
	language?: string | null
): string {
	let current = typeof title === 'string' ? title.trim() : '';
	if (!current) return '';

	const candidates = brandCandidates(webuiName, language);
	let changed = true;
	let passes = 0;
	while (changed && current && passes < 4) {
		changed = false;
		passes += 1;
		for (const brand of candidates) {
			const stripped = stripTrailingBrand(current, brand);
			if (stripped !== null) {
				current = stripped;
				changed = current.length > 0;
				break;
			}
		}
	}
	return current;
}

/**
 * Formats a browser title as "<page> / 栖页 · <WEBUI_NAME>" (or just the
 * brand phrase for the workspace root). The configured WEBUI_NAME /
 * Open WebUI attribution always remains visible at the end of the title.
 */
export function formatQiyueTitle(
	title?: string | null,
	webuiName?: string | null,
	language?: string | null
): string {
	const brand = formatQiyueBrand(webuiName, language);
	const base = stripQiyueTitleBrand(title, webuiName, language);
	return base ? `${base} / ${brand}` : brand;
}
