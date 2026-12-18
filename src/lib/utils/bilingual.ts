export type BilingualCopy = (chinese: string, english: string) => string;

export const isChineseLanguage = (language?: string | null): boolean =>
	String(language ?? '')
		.toLowerCase()
		.startsWith('zh');

/**
 * Inline bilingual helper for fork-specific document surfaces.
 *
 * The upstream locale bundles stay untouched; the copy follows the active i18n
 * language and falls back to English.
 */
export const createBilingual = (language?: string | null): BilingualCopy => {
	const zh = isChineseLanguage(language);
	return (chinese: string, english: string) => (zh ? chinese : english);
};
