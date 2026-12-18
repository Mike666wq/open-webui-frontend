import JSZip from 'jszip';
import { rewriteImageRefs, type ResolvedImageTarget } from '$lib/components/notes/markdown-import';
import type { KnowledgeDocumentAttachment } from '$lib/apis/knowledge/documents';
import { attachmentRefKeys } from './document-library';

const MIME_EXTENSION: Record<string, string> = {
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/gif': 'gif',
	'image/webp': 'webp',
	'image/svg+xml': 'svg',
	'image/avif': 'avif',
	'image/bmp': 'bmp',
	'image/x-icon': 'ico',
	'image/tiff': 'tiff'
};

const safeMarkdownFilename = (filename: string): string => {
	const base = String(filename || 'document.md')
		.split(/[\\/]/)
		.pop()
		?.replace(/[\u0000-\u001f]/g, '')
		.trim();
	return base || 'document.md';
};

const extensionFromRef = (ref: string): string => {
	const path = String(ref || '').split(/[?#]/)[0];
	const name = path.slice(path.lastIndexOf('/') + 1);
	const dot = name.lastIndexOf('.');
	const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
	return /^[a-z0-9]{2,5}$/.test(ext) ? ext : '';
};

const extensionForAttachment = (attachment: KnowledgeDocumentAttachment, blob: Blob): string => {
	const fromRef = extensionFromRef(attachment.ref);
	if (fromRef) return fromRef;
	const mime = (blob.type || '').split(';')[0].trim().toLowerCase();
	return MIME_EXTENSION[mime] ?? 'png';
};

const matchesParsedRef = (
	attachment: KnowledgeDocumentAttachment,
	ref: { dest: string; decodedPath: string }
): boolean => {
	const attachmentKeys = new Set(attachmentRefKeys(attachment.ref));
	if (attachmentKeys.has(ref.dest) || attachmentKeys.has(ref.decodedPath)) return true;
	if (
		attachment.file_id &&
		(ref.dest.includes(attachment.file_id) || ref.decodedPath.includes(attachment.file_id))
	)
		return true;
	return false;
};

export type OfflineDocumentZipResult = {
	bytes: Uint8Array;
	markdownFilename: string;
	assets: { fileId: string; path: string }[];
	missing: string[];
};

/**
 * Build a self-contained zip with the Markdown document and authorized images.
 * Ready attachments are rewritten to relative `assets/<fileId>.<ext>` paths in
 * the zip copy only; missing/external references are left untouched.
 */
export const buildOfflineKnowledgeDocumentZip = async (options: {
	filename: string;
	content: string;
	attachments: KnowledgeDocumentAttachment[];
	loadBlob: (fileId: string) => Promise<Blob | null | undefined>;
}): Promise<OfflineDocumentZipResult> => {
	const { filename, content, attachments, loadBlob } = options;
	const markdownFilename = safeMarkdownFilename(filename);
	const assets = new Map<string, string>();
	const blobs = new Map<string, Blob>();
	const missing: string[] = [];

	for (const attachment of attachments) {
		if (attachment.status === 'external') continue;
		if (!attachment.file_id || attachment.status !== 'ready') {
			if (
				attachment.status === 'missing' ||
				attachment.status === 'unavailable' ||
				attachment.status === 'ambiguous'
			) {
				if (!missing.includes(attachment.ref)) missing.push(attachment.ref);
			}
			continue;
		}
		if (assets.has(attachment.file_id)) continue;
		let blob: Blob | null | undefined = null;
		try {
			blob = await loadBlob(attachment.file_id);
		} catch {
			blob = null;
		}
		if (!blob) {
			if (!missing.includes(attachment.ref)) missing.push(attachment.ref);
			continue;
		}
		const ext = extensionForAttachment(attachment, blob);
		const safeId = attachment.file_id.replace(/[^A-Za-z0-9_-]+/g, '_') || 'asset';
		assets.set(attachment.file_id, `assets/${safeId}.${ext}`);
		blobs.set(attachment.file_id, blob);
	}

	const rewritten = rewriteImageRefs(content, (ref) => {
		const attachment = attachments.find((item) => matchesParsedRef(item, ref));
		if (!attachment) return null;
		if (attachment.status === 'external') return null;
		if (attachment.file_id && assets.has(attachment.file_id)) {
			return {
				form: 'url',
				url: `./${assets.get(attachment.file_id)!}`
			} satisfies ResolvedImageTarget;
		}
		return null;
	}).content;

	const zip = new JSZip();
	zip.file(markdownFilename, rewritten);
	for (const [fileId, path] of assets) {
		const blob = blobs.get(fileId);
		if (blob) zip.file(path, new Uint8Array(await blob.arrayBuffer()));
	}
	const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
	return {
		bytes,
		markdownFilename,
		assets: [...assets.entries()].map(([fileId, path]) => ({ fileId, path })),
		missing
	};
};
