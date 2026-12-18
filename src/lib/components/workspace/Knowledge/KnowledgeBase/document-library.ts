import {
	parseImageRefs,
	rewriteImageRefs,
	type ParsedImageRef,
	type ResolvedImageTarget
} from '$lib/components/notes/markdown-import';
import type {
	KnowledgeDocumentAttachment,
	KnowledgeDocumentAttachmentStatus
} from '$lib/apis/knowledge/documents';

export type EffectiveAttachmentStatus = KnowledgeDocumentAttachmentStatus | 'loading';

export type AttachmentPlaceholderLabels = {
	missing: string;
	ambiguous: string;
	unavailable: string;
	loading: string;
};

const DEFAULT_PLACEHOLDER_LABELS: AttachmentPlaceholderLabels = {
	missing: 'Image missing',
	ambiguous: 'Multiple image matches',
	unavailable: 'Image unavailable',
	loading: 'Loading image...'
};

const MARKDOWN_DOCUMENT_NAME = /\.(md|markdown|mdx)$/i;

export const isMarkdownDocumentName = (name: string | null | undefined): boolean =>
	MARKDOWN_DOCUMENT_NAME.test(String(name ?? '').trim());

const stripFragment = (value: string): string => value.split(/[?#]/)[0];
const trimAngle = (value: string): string => {
	const trimmed = value.trim();
	return trimmed.startsWith('<') && trimmed.endsWith('>') ? trimmed.slice(1, -1) : trimmed;
};

const decodeLoose = (value: string): string => {
	if (!value.includes('%')) return value;
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
};

/** All equivalent spellings we accept when matching a server attachment to Markdown. */
export const attachmentRefKeys = (ref: string): string[] => {
	const keys = new Set<string>();
	const raw = trimAngle(String(ref ?? ''));
	if (!raw) return [];
	keys.add(raw);
	keys.add(stripFragment(raw));
	const decoded = decodeLoose(raw);
	keys.add(decoded);
	keys.add(stripFragment(decoded));
	keys.add(trimAngle(decoded));
	return [...keys].filter(Boolean);
};

const refKeysForParsed = (ref: ParsedImageRef): string[] => {
	const keys = new Set<string>([
		...attachmentRefKeys(ref.dest),
		...attachmentRefKeys(ref.decodedPath)
	]);
	keys.add(stripFragment(ref.decodedPath));
	return [...keys].filter(Boolean);
};

const attachmentMatchesRef = (
	attachment: KnowledgeDocumentAttachment,
	keys: Iterable<string>
): boolean => {
	const attachmentKeys = new Set(attachmentRefKeys(attachment.ref));
	for (const key of keys) {
		if (attachmentKeys.has(key)) return true;
	}
	if (attachment.file_id) {
		for (const key of keys) if (key.includes(attachment.file_id)) return true;
	}
	return false;
};

const attachmentMatchesContent = (attachment: KnowledgeDocumentAttachment, content: string) => {
	if (!content) return false;
	for (const key of attachmentRefKeys(attachment.ref)) {
		if (content.includes(key)) return true;
	}
	if (attachment.file_id && content.includes(`/files/${attachment.file_id}/content`)) return true;
	return false;
};

export const normalizeDocumentAttachments = (
	attachments: KnowledgeDocumentAttachment[] | null | undefined
): KnowledgeDocumentAttachment[] =>
	Array.isArray(attachments)
		? attachments
				.filter(
					(item): item is KnowledgeDocumentAttachment => !!item && typeof item.ref === 'string'
				)
				.map((item) => ({
					ref: item.ref,
					file_id: typeof item.file_id === 'string' && item.file_id ? item.file_id : null,
					alt: typeof item.alt === 'string' ? item.alt : '',
					status: item.status
				}))
		: [];

export const effectiveAttachmentStatus = (
	attachment: KnowledgeDocumentAttachment,
	attachmentUrls: Record<string, string>,
	failedRefs: Record<string, boolean>
): EffectiveAttachmentStatus => {
	if (attachment.status !== 'ready') return attachment.status as EffectiveAttachmentStatus;
	if (attachmentUrls[attachment.ref]) return 'ready';
	if (failedRefs[attachment.ref]) return 'unavailable';
	if (!attachment.file_id) return 'unavailable';
	return 'loading';
};

const escapeXml = (value: string): string =>
	String(value ?? '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');

/** Inline placeholder used so missing/loading images never block reading or hit the app route. */
export const attachmentPlaceholderDataUrl = (
	status: EffectiveAttachmentStatus,
	alt: string,
	labels: Partial<AttachmentPlaceholderLabels> = {}
): string => {
	const merged = { ...DEFAULT_PLACEHOLDER_LABELS, ...labels };
	const message =
		status === 'loading'
			? merged.loading
			: status === 'missing'
				? merged.missing
				: status === 'ambiguous'
					? merged.ambiguous
					: merged.unavailable;
	const safeAlt = String(alt ?? '')
		.trim()
		.slice(0, 64);
	const svg = [
		'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="150" viewBox="0 0 480 150" role="img">',
		'<rect x="4" y="4" width="472" height="142" rx="12" fill="#f4efe6" stroke="#b9ad9a" stroke-dasharray="8 6" stroke-width="2"/>',
		`<text x="240" y="66" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#3f3a32">${escapeXml(message)}</text>`,
		safeAlt
			? `<text x="240" y="98" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#6b6256">${escapeXml(safeAlt)}</text>`
			: '',
		'</svg>'
	].join('');
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg).replace(/\(/g, '%28').replace(/\)/g, '%29')}`;
};

export const resolveRenderedDocumentMarkdown = (options: {
	content: string;
	attachments: KnowledgeDocumentAttachment[];
	attachmentUrls?: Record<string, string>;
	failedRefs?: Record<string, boolean>;
	labels?: Partial<AttachmentPlaceholderLabels>;
}): string => {
	const { content, attachments, attachmentUrls = {}, failedRefs = {}, labels = {} } = options;
	if (!content || !attachments.length) return content;
	const { content: rendered } = rewriteImageRefs(content, (ref) => {
		const keys = refKeysForParsed(ref);
		const attachment = attachments.find((item) => attachmentMatchesRef(item, keys));
		if (!attachment) return null;
		if (attachment.status === 'external') return null;
		const status = effectiveAttachmentStatus(attachment, attachmentUrls, failedRefs);
		if (status === 'ready') {
			const url = attachmentUrls[attachment.ref];
			if (url) return { form: 'url', url } satisfies ResolvedImageTarget;
		}
		const placeholder = attachmentPlaceholderDataUrl(
			status === 'ready' ? 'loading' : status,
			attachment.alt || ref.alt,
			labels
		);
		return { form: 'url', url: placeholder } satisfies ResolvedImageTarget;
	});
	return rendered;
};

const escapeMarkdownAlt = (value: string): string =>
	String(value ?? '')
		.replace(/\\/g, '\\\\')
		.replace(/\[/g, '\\[')
		.replace(/\]/g, '\\]')
		.replace(/\r?\n/g, ' ')
		.trim();

const markdownUrl = (url: string): string => {
	const value = String(url ?? '').trim();
	if (!value) return '';
	if (/[\s<>]/.test(value)) return `<${value.replace(/>/g, '%3E')}>`;
	return value.replace(/\(/g, '%28').replace(/\)/g, '%29');
};

export const insertMarkdownImage = (
	content: string,
	selectionStart: number,
	selectionEnd: number,
	alt: string,
	url: string
): { content: string; selectionStart: number; selectionEnd: number; insertion: string } => {
	const source = String(content ?? '');
	const start = Math.max(
		0,
		Math.min(source.length, Number.isFinite(selectionStart) ? selectionStart : source.length)
	);
	const end = Math.max(
		start,
		Math.min(source.length, Number.isFinite(selectionEnd) ? selectionEnd : start)
	);
	const label = escapeMarkdownAlt(alt) || 'image';
	const insertion = `![${label}](${markdownUrl(url)})`;
	const next = `${source.slice(0, start)}${insertion}${source.slice(end)}`;
	const cursor = start + insertion.length;
	return { content: next, selectionStart: cursor, selectionEnd: cursor, insertion };
};

/** Replace every reference matching the attachment (Markdown or inline HTML) with a new URL. */
export const replaceAttachmentReference = (
	content: string,
	attachment: KnowledgeDocumentAttachment,
	newUrl: string
): string =>
	rewriteImageRefs(content, (ref) => {
		if (!attachmentMatchesRef(attachment, refKeysForParsed(ref))) return null;
		return { form: 'url', url: newUrl };
	}).content;

/**
 * Merge server attachments with locally uploaded attachments while preserving a
 * conflict draft. Server entries not referenced by the draft are dropped so the
 * panel reflects the content the user is actually looking at.
 */
export const reconcileDocumentAttachments = (
	content: string,
	serverAttachments: KnowledgeDocumentAttachment[] | null | undefined,
	localAttachments: KnowledgeDocumentAttachment[] | null | undefined
): KnowledgeDocumentAttachment[] => {
	const result: KnowledgeDocumentAttachment[] = [];
	const add = (attachment: KnowledgeDocumentAttachment) => {
		if (
			result.some(
				(item) =>
					item.ref === attachment.ref ||
					(!!item.file_id && !!attachment.file_id && item.file_id === attachment.file_id)
			)
		)
			return;
		result.push(attachment);
	};
	for (const item of normalizeDocumentAttachments(serverAttachments)) {
		if (attachmentMatchesContent(item, content)) add(item);
	}
	for (const item of normalizeDocumentAttachments(localAttachments)) {
		if (attachmentMatchesContent(item, content)) add(item);
	}
	return result;
};

export const attachmentStatusLabel = (
	status: EffectiveAttachmentStatus,
	copy: (chinese: string, english: string) => string
): string => {
	switch (status) {
		case 'ready':
			return copy('就绪', 'Ready');
		case 'missing':
			return copy('缺图', 'Missing');
		case 'ambiguous':
			return copy('匹配不唯一', 'Ambiguous');
		case 'external':
			return copy('外部链接', 'External');
		case 'loading':
			return copy('加载中', 'Loading');
		default:
			return copy('不可用', 'Unavailable');
	}
};

export const countUnresolvedAttachments = (
	attachments: KnowledgeDocumentAttachment[],
	attachmentUrls: Record<string, string>,
	failedRefs: Record<string, boolean>
): number =>
	attachments.filter((attachment) => {
		const status = effectiveAttachmentStatus(attachment, attachmentUrls, failedRefs);
		return status !== 'ready' && status !== 'external';
	}).length;
