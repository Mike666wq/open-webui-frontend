import type { BilingualCopy } from '$lib/utils/bilingual';
import { decodeReference } from './markdown-refs';

export type SourceAnchor = {
	start: number;
	end: number;
	line: number;
	preview: string;
};

export type HighlightSegment = {
	text: string;
	highlight: boolean;
};

export type HealthDocumentLike = {
	file_id: string;
	filename: string;
	content: string;
	version?: string | number | null;
	attachments?: Array<{
		ref: string;
		file_id: string | null;
		alt?: string | null;
		status: string;
	}>;
	index_state?: string | null;
};

const candidateRefs = (raw: string): string[] => {
	const value = String(raw ?? '').trim();
	if (!value) return [];
	const candidates = new Set<string>([value]);
	const decoded = decodeReference(value);
	if (decoded) {
		candidates.add(decoded);
		candidates.add(decoded.replace(/^\.\//, ''));
		const withoutQuery = decoded.split(/[?#]/)[0];
		if (withoutQuery) {
			candidates.add(withoutQuery);
			const parts = withoutQuery.split('/').filter(Boolean);
			if (parts.length > 1) candidates.add(parts[parts.length - 1]);
		}
	}
	try {
		const encoded = encodeURI(value);
		if (encoded) candidates.add(encoded);
	} catch {
		/* ignore unencodable values */
	}
	try {
		const uriDecoded = decodeURIComponent(value);
		if (uriDecoded) {
			candidates.add(uriDecoded);
			try {
				candidates.add(encodeURI(uriDecoded));
			} catch {
				/* ignore */
			}
		}
	} catch {
		/* ignore malformed percent escapes */
	}
	return [...candidates].sort((a, b) => b.length - a.length);
};

const lineNumberAt = (content: string, index: number): number => {
	let line = 1;
	for (let i = 0; i < index && i < content.length; i++) {
		if (content[i] === '\n') line++;
	}
	return line;
};

/**
 * Locate the first usable occurrence of a health issue reference inside a
 * document. Exact matches win; decoded/relative/basename variants are fallbacks.
 */
export const findSourceAnchor = (content: string, ref: string): SourceAnchor | null => {
	if (!content || !ref) return null;
	for (const candidate of candidateRefs(ref)) {
		let from = 0;
		while (from <= content.length) {
			const index = content.indexOf(candidate, from);
			if (index === -1) break;
			// Prefer an occurrence that is not a tiny baseline fragment.
			if (candidate.length >= 2 || candidate === ref) {
				const lineStart = content.lastIndexOf('\n', index - 1) + 1;
				const lineEndRaw = content.indexOf('\n', index + candidate.length);
				const lineEnd = lineEndRaw === -1 ? content.length : lineEndRaw;
				const preview = content.slice(lineStart, Math.min(lineEnd, lineStart + 180)).trim();
				return {
					start: index,
					end: index + candidate.length,
					line: lineNumberAt(content, index),
					preview
				};
			}
			from = index + 1;
		}
	}
	return null;
};

export const splitHighlightedContent = (
	content: string,
	ref: string
): { segments: HighlightSegment[]; anchor: SourceAnchor | null } => {
	const anchor = findSourceAnchor(content, ref);
	if (!anchor) return { segments: [{ text: content, highlight: false }], anchor: null };
	const segments: HighlightSegment[] = [];
	if (anchor.start > 0) segments.push({ text: content.slice(0, anchor.start), highlight: false });
	segments.push({ text: content.slice(anchor.start, anchor.end), highlight: true });
	if (anchor.end < content.length) {
		segments.push({ text: content.slice(anchor.end), highlight: false });
	}
	return { segments, anchor };
};

const ISSUE_LABELS: Record<string, [string, string]> = {
	original_missing: ['原始文件缺失', 'Original file missing'],
	attachment_missing: ['附件缺失', 'Missing attachment'],
	attachment_ambiguous: ['找到多个同名附件', 'Multiple attachment matches'],
	attachment_unavailable: ['附件暂不可用', 'Attachment unavailable'],
	missing: ['附件缺失', 'Missing attachment'],
	missing_attachment: ['附件缺失', 'Missing attachment'],
	missing_file: ['附件文件缺失', 'Missing file'],
	ambiguous: ['附件引用不明确', 'Ambiguous attachment'],
	ambiguous_attachment: ['附件引用不明确', 'Ambiguous attachment'],
	external: ['外部引用（不打包）', 'External reference (not packaged)'],
	external_reference: ['外部引用（不打包）', 'External reference (not packaged)'],
	unavailable: ['附件暂不可用', 'Attachment unavailable'],
	unavailable_attachment: ['附件暂不可用', 'Attachment unavailable'],
	unsupported: ['不支持的引用格式', 'Unsupported reference'],
	reference_style: ['参考式图片未改写', 'Reference-style image not rewritten'],
	broken_link: ['引用可能已失效', 'Possible broken reference']
};

export const issueLabel = (code: string, copy: BilingualCopy): string => {
	const normalized = String(code ?? '').trim().toLowerCase();
	if (!normalized) return copy('文档问题', 'Document issue');
	const known = ISSUE_LABELS[normalized];
	if (known) return copy(known[0], known[1]);
	return normalized.replace(/[_-]+/g, ' ');
};

export const attachmentStatusLabel = (status: string, copy: BilingualCopy): string => {
	switch (String(status ?? '').toLowerCase()) {
		case 'ready':
			return copy('可用', 'Ready');
		case 'missing':
			return copy('缺失', 'Missing');
		case 'ambiguous':
			return copy('不明确', 'Ambiguous');
		case 'external':
			return copy('外部', 'External');
		case 'unavailable':
			return copy('不可用', 'Unavailable');
		default:
			return status || copy('未知', 'Unknown');
	}
};

export const indexStateLabel = (state: string | null | undefined, copy: BilingualCopy): string => {
	switch (String(state ?? '').toLowerCase()) {
		case 'completed':
		case 'indexed':
			return copy('已索引', 'Indexed');
		case 'pending':
		case 'processing':
		case 'indexing':
			return copy('索引中', 'Indexing');
		case 'failed':
			return copy('索引失败', 'Index failed');
		case 'skipped':
			return copy('无需索引', 'Not indexed');
		case '':
		case 'unknown':
			return copy('索引状态未知', 'Index state unknown');
		default:
			return state ?? '';
	}
};

export const issueCount = (doc: HealthDocumentLike): number => doc.attachments?.length ?? 0;
