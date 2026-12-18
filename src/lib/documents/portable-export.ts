import {
	extractFileIdFromReference,
	isExternalReference,
	normalizeReferenceKey,
	rewriteImageDestinations
} from './markdown-refs';
import { getFileBlobById } from '$lib/apis/files';
import {
	getKnowledgeDocument,
	listKnowledgeDirectoryFiles
} from '$lib/apis/knowledge/documents';
import {
	PORTABLE_OFFLINE_INDEX_PATH,
	buildPortableOfflineReaderHtml,
	type PortableOfflineEntry
} from './portable-offline-reader';

export type ExportAttachment = {
	ref: string;
	file_id: string | null;
	alt?: string | null;
	status: string;
};

export type ExportDocumentDetail = {
	file_id: string;
	filename?: string;
	content: string;
	version?: string | number | null;
	attachments?: ExportAttachment[] | null;
	index_state?: string | null;
};

export type ExportKnowledgeFile = {
	id: string;
	filename?: string;
	name?: string;
	directory_id?: string | null;
	directory_path?: string;
	meta?: Record<string, unknown>;
	data?: Record<string, unknown>;
};

export type ExportKnowledgeDirectory = {
	id: string;
	name: string;
	parent_id?: string | null;
};

export type ExportDirectoryListing = {
	items: ExportKnowledgeFile[];
	directories: ExportKnowledgeDirectory[];
	total: number;
};

export type PortableExportLimits = {
	maxFiles: number;
	maxTotalBytes: number;
	maxFileBytes: number;
	maxPagesPerDirectory: number;
};

export const DEFAULT_PORTABLE_EXPORT_LIMITS: PortableExportLimits = {
	maxFiles: 2000,
	maxTotalBytes: 512 * 1024 * 1024,
	maxFileBytes: 64 * 1024 * 1024,
	maxPagesPerDirectory: 500
};

export type PortalExportProgress = {
	phase: 'listing' | 'documents' | 'files' | 'packaging';
	completed: number;
	total: number;
	current?: string;
};

export type PortableZipWriter = {
	addBlob: (path: string, blob: Blob, options?: { compress?: boolean }) => void | Promise<void>;
	addText: (path: string, text: string, options?: { compress?: boolean }) => void | Promise<void>;
	generate: (signal?: AbortSignal) => Promise<Blob>;
};

export type PortableExportDeps = {
	listDirectory: (directoryId: string | null, page: number) => Promise<ExportDirectoryListing>;
	fetchDocument: (fileId: string) => Promise<ExportDocumentDetail>;
	fetchBlob: (fileId: string) => Promise<Blob>;
	createZip?: () => PortableZipWriter | Promise<PortableZipWriter>;
	signal?: AbortSignal;
	limits?: Partial<PortableExportLimits>;
	now?: () => Date;
	onProgress?: (progress: PortalExportProgress) => void;
};

export type ExportDocumentEntry = {
	file_id: string;
	filename: string;
	path: string;
	version: string | number | null;
	index_state: string | null;
	attachments: Array<{
		ref: string;
		status: string;
		file_id: string | null;
		path: string | null;
		relative_path: string | null;
	}>;
};

export type ExportFileEntry = {
	file_id: string;
	filename: string;
	path: string;
	size: number;
	content_type: string | null;
};

export type ExportAttachmentEntry = {
	file_id: string;
	path: string;
	size: number;
	content_type: string | null;
};

export type ExportIssue = {
	code: string;
	file_id?: string | null;
	ref?: string | null;
	message?: string;
};

export type PortableExportManifest = {
	format: 'open-webui-document-library';
	version: 1;
	exported_at: string;
	knowledge_base: { id: string; name: string };
	totals: {
		documents: number;
		files: number;
		attachments: number;
		issues: number;
		bytes: number;
	};
	documents: ExportDocumentEntry[];
	files: ExportFileEntry[];
	attachments: ExportAttachmentEntry[];
	issues: ExportIssue[];
};

export type PortableExportResult = {
	blob: Blob;
	filename: string;
	manifest: PortableExportManifest;
};

export type CollectedNode = {
	file: ExportKnowledgeFile;
	filename: string;
	directorySegments: string[];
	relativePath: string;
};

export type CollectedKnowledgeTree = {
	files: CollectedNode[];
	directories: ExportKnowledgeDirectory[];
};

export const abortError = (): Error => {
	const error = new Error('Export cancelled');
	error.name = 'AbortError';
	return error;
};

export const throwIfAborted = (signal?: AbortSignal): void => {
	if (signal?.aborted) throw abortError();
};

export const sanitizePathSegment = (raw: string, fallback = 'untitled'): string => {
	let value = String(raw ?? '')
		// eslint-disable-next-line no-control-regex
		.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/^\.+$/, '');
	value = value.trim();
	if (!value || value === '.' || value === '..') return fallback;
	// Keep portable file names bounded; most filesystems limit segments to 255 bytes.
	if (value.length > 180) {
		const dot = value.lastIndexOf('.');
		const ext = dot > 0 && value.length - dot <= 12 ? value.slice(dot) : '';
		value = `${value.slice(0, 180 - ext.length)}${ext}`;
	}
	return value;
};

export const normalizeZipPath = (path: string): string => {
	return String(path ?? '')
		.replace(/\\/g, '/')
		.split('/')
		.filter((part) => part && part !== '.' && part !== '..')
		.map((part) => sanitizePathSegment(part, 'file'))
		.join('/');
};

export const allocateUniqueZipPath = (desired: string, used: Set<string>): string => {
	const clean = normalizeZipPath(desired);
	const fallback = clean || 'file';
	if (!used.has(fallback.toLowerCase())) {
		used.add(fallback.toLowerCase());
		return fallback;
	}
	const slash = fallback.lastIndexOf('/');
	const dir = slash === -1 ? '' : fallback.slice(0, slash + 1);
	const base = slash === -1 ? fallback : fallback.slice(slash + 1);
	const dot = base.lastIndexOf('.');
	const ext = dot > 0 ? base.slice(dot) : '';
	const stem = dot > 0 ? base.slice(0, dot) : base;
	for (let suffix = 2; suffix < 100000; suffix++) {
		const candidate = `${dir}${stem}-${suffix}${ext}`;
		if (!used.has(candidate.toLowerCase())) {
			used.add(candidate.toLowerCase());
			return candidate;
		}
	}
	const finalPath = `${dir}${stem}-${Date.now()}${ext}`;
	used.add(finalPath.toLowerCase());
	return finalPath;
};

const encodeMarkdownRelativePath = (relative: string): string => {
	// Percent-encode only characters that break Markdown/URL destinations;
	// keep readable letters, digits and CJK intact.
	return relative
		.split('/')
		.map((segment) =>
			segment
				.replace(/%/g, '%25')
				.replace(/ /g, '%20')
				.replace(/#/g, '%23')
				.replace(/\?/g, '%3F')
				.replace(/\(/g, '%28')
				.replace(/\)/g, '%29')
				.replace(/</g, '%3C')
				.replace(/>/g, '%3E')
				.replace(/\[/g, '%5B')
				.replace(/\]/g, '%5D')
				.replace(/"/g, '%22')
		)
		.join('/');
};

export const relativeMarkdownPath = (fromZipPath: string, toZipPath: string): string => {
	const from = `/${normalizeZipPath(fromZipPath)}`.split('/');
	const to = `/${normalizeZipPath(toZipPath)}`.split('/');
	from.pop();
	let common = 0;
	while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++;
	const up = from.slice(common).map(() => '..');
	const down = to.slice(common);
	const relative = encodeMarkdownRelativePath([...up, ...down].join('/') || '.');
	return relative.startsWith('../') || relative.startsWith('./') || relative === '.'
		? relative
		: `./${relative}`;
};

export const fileNameOf = (file: ExportKnowledgeFile): string => {
	const metaName =
		file.meta && typeof file.meta.name === 'string' ? (file.meta.name as string) : undefined;
	return String(metaName || file.name || file.filename || file.id || 'untitled');
};

const mimeOf = (file: ExportKnowledgeFile): string | null => {
	const metaContentType =
		file.meta && typeof file.meta.content_type === 'string'
			? (file.meta.content_type as string)
			: undefined;
	return metaContentType || null;
};

export const isTextDocumentFile = (file: ExportKnowledgeFile): boolean => {
	const name = fileNameOf(file).toLowerCase();
	const dot = name.lastIndexOf('.');
	const ext = dot === -1 ? '' : name.slice(dot + 1);
	if (['md', 'markdown', 'mdx'].includes(ext)) return true;
	const mime = (mimeOf(file) || '').toLowerCase();
	return mime.includes('markdown');
};

const extensionForMime = (mime: string): string => {
	const normalized = String(mime || '').split(';')[0].trim().toLowerCase();
	const map: Record<string, string> = {
		'image/png': '.png',
		'image/jpeg': '.jpg',
		'image/gif': '.gif',
		'image/webp': '.webp',
		'image/svg+xml': '.svg',
		'image/avif': '.avif',
		'application/pdf': '.pdf',
		'text/plain': '.txt',
		'text/markdown': '.md',
		'application/json': '.json',
		'application/zip': '.zip'
	};
	return map[normalized] ?? '';
};

const filenameFromAttachmentRef = (
	attachment: ExportAttachment,
	fileId: string,
	blobType: string
): string => {
	let raw = normalizeReferenceKey(attachment.ref || '');
	raw = raw.split('#')[0].split('?')[0];
	const last = raw.split('/').filter(Boolean).pop() || '';
	const cleaned = sanitizePathSegment(last, '');
	if (cleaned) {
		if (cleaned.includes('.')) return cleaned;
		return `${cleaned}${extensionForMime(blobType)}`;
	}
	const alt = sanitizePathSegment(String(attachment.alt ?? ''), '');
	if (alt) return `${alt}${extensionForMime(blobType)}`;
	return `${sanitizePathSegment(fileId, 'attachment')}${extensionForMime(blobType)}`;
};

export const collectKnowledgeTree = async (
	listDirectory: (directoryId: string | null, page: number) => Promise<ExportDirectoryListing>,
	options: { signal?: AbortSignal; maxPagesPerDirectory?: number } = {}
): Promise<CollectedKnowledgeTree> => {
	const maxPages = options.maxPagesPerDirectory ?? DEFAULT_PORTABLE_EXPORT_LIMITS.maxPagesPerDirectory;
	const directoryMap = new Map<string, ExportKnowledgeDirectory>();
	const filesById = new Map<
		string,
		ExportKnowledgeFile & { __listedDirectoryId?: string | null }
	>();
	const queue: Array<{ id: string | null; parentId: string | null }> = [
		{ id: null, parentId: null }
	];
	const processedDirectories = new Set<string>();

	while (queue.length) {
		throwIfAborted(options.signal);
		const current = queue.shift()!;
		const visitedKey = current.id ?? '__root__';
		if (processedDirectories.has(visitedKey)) continue;
		processedDirectories.add(visitedKey);

		let page = 1;
		const seenItemIds = new Set<string>();
		while (page <= maxPages) {
			throwIfAborted(options.signal);
			const listing = await listDirectory(current.id, page);
			const listingDirectories = Array.isArray(listing.directories) ? listing.directories : [];
			const listingItems = Array.isArray(listing.items) ? listing.items : [];

			for (const directory of listingDirectories) {
				if (!directory?.id) continue;
				const existing = directoryMap.get(directory.id);
				const resolvedParent =
					typeof directory.parent_id !== 'undefined' ? directory.parent_id : current.parentId;
				if (!existing) {
					directoryMap.set(directory.id, {
						id: directory.id,
						name: directory.name || directory.id,
						parent_id: resolvedParent ?? null
					});
					if (current.id !== directory.id && !processedDirectories.has(directory.id)) {
						queue.push({ id: directory.id, parentId: resolvedParent ?? current.id });
					}
				} else if (!existing.name && directory.name) {
					existing.name = directory.name;
				}
			}

			for (const item of listingItems) {
				if (!item?.id) continue;
				const dirId = item.directory_id ?? current.id;
				filesById.set(item.id, { ...item, directory_id: dirId, __listedDirectoryId: current.id });
				seenItemIds.add(item.id);
			}

			const rawTotal = Number(listing.total);
			const total = Number.isFinite(rawTotal) ? rawTotal : 0;
			if (listingItems.length === 0) break;
			if (total > 0 && seenItemIds.size >= total) break;
			page++;
		}
	}

	const segmentsCache = new Map<string, string[]>();
	const segmentsForDirectory = (id: string, guard = new Set<string>()): string[] => {
		if (segmentsCache.has(id)) return segmentsCache.get(id)!;
		const directory = directoryMap.get(id);
		if (!directory || guard.has(id)) return [];
		guard.add(id);
		const parentSegments =
			directory.parent_id && directoryMap.has(directory.parent_id)
				? segmentsForDirectory(directory.parent_id, guard)
				: [];
		const segments = [...parentSegments, sanitizePathSegment(directory.name, 'folder')];
		segmentsCache.set(id, segments);
		return segments;
	};

	const files: CollectedNode[] = [...filesById.values()]
		.map((file) => {
			const directorySegments = file.directory_id
				? segmentsForDirectory(file.directory_id)
				: [];
			const filename = sanitizePathSegment(fileNameOf(file), sanitizePathSegment(file.id, 'file'));
			return {
				file,
				filename,
				directorySegments,
				relativePath: [...directorySegments, filename].join('/')
			};
		})
		.sort((a, b) => a.relativePath.localeCompare(b.relativePath) || a.file.id.localeCompare(b.file.id));

	const directories = [...directoryMap.values()].sort(
		(a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
	);
	return { files, directories };
};

const createJSZipWriter = async (): Promise<PortableZipWriter> => {
	const JSZip = (await import('jszip')).default;
	const zip = new JSZip();
	return {
		async addBlob(path, blob, options) {
			// Convert one blob at a time so JSZip never receives an unsupported
			// cross-runtime Blob instance (Tauri WebView / Node / browser).
			const bytes = new Uint8Array(await blob.arrayBuffer());
			zip.file(path, bytes, {
				binary: true,
				compression: options?.compress ? 'DEFLATE' : 'STORE'
			});
		},
		addText(path, text, options) {
			zip.file(path, text, {
				binary: false,
				compression: options?.compress === false ? 'STORE' : 'DEFLATE'
			});
		},
		async generate(signal) {
			const bytes = await zip.generateAsync(
				{
					type: 'uint8array',
					streamFiles: true,
					compression: 'STORE'
				},
				(metadata) => {
					if (signal?.aborted) throw abortError();
					return metadata;
				}
			);
			return new Blob([bytes as unknown as BlobPart], { type: 'application/zip' });
		}
	};
};

const byteLengthOfText = (text: string): number => {
	if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).byteLength;
	return new Blob([text]).size;
};

export const buildPortableKnowledgeZip = async (
	args: {
		knowledgeId: string;
		knowledgeName: string;
		tree?: CollectedKnowledgeTree;
	},
	deps: PortableExportDeps
): Promise<PortableExportResult> => {
	const { knowledgeId, knowledgeName } = args;
	const { signal, onProgress } = deps;
	const limits: PortableExportLimits = {
		...DEFAULT_PORTABLE_EXPORT_LIMITS,
		...deps.limits
	};
	const usedPaths = new Set<string>();
	// Reserve the manifest, offline reader entry and top-level folders to avoid
	// accidental collisions with exported knowledge files.
	usedPaths.add('manifest.json');
	usedPaths.add(PORTABLE_OFFLINE_INDEX_PATH);
	const offlineEntries: PortableOfflineEntry[] = [];

	const issues: ExportIssue[] = [];
	const documentEntries: ExportDocumentEntry[] = [];
	const fileEntries: ExportFileEntry[] = [];
	const attachmentEntries: ExportAttachmentEntry[] = [];
	const attachmentEntryByFileId = new Map<string, ExportAttachmentEntry>();
	let totalBytes = 0;
	let archiveFileCount = 0;
	let oversizedOrLimitReached = false;

	const checkLimits = (size: number, label: string, fileId?: string, ref?: string): boolean => {
		if (size > limits.maxFileBytes) {
			issues.push({
				code: 'file_too_large',
				file_id: fileId ?? null,
				ref: ref ?? null,
				message: `${label} exceeds the single-file export limit`
			});
			return false;
		}
		if (totalBytes + size > limits.maxTotalBytes) {
			oversizedOrLimitReached = true;
			issues.push({
				code: 'export_size_limit',
				file_id: fileId ?? null,
				ref: ref ?? null,
				message: `${label} skipped because the archive size limit was reached`
			});
			return false;
		}
		if (archiveFileCount >= limits.maxFiles) {
			oversizedOrLimitReached = true;
			issues.push({
				code: 'export_file_limit',
				file_id: fileId ?? null,
				ref: ref ?? null,
				message: `${label} skipped because the archive file limit was reached`
			});
			return false;
		}
		return true;
	};

	const tree =
		args.tree ??
		(await collectKnowledgeTree(deps.listDirectory, {
			signal,
			maxPagesPerDirectory: limits.maxPagesPerDirectory
		}));

	const zip = await (deps.createZip ?? createJSZipWriter)();

	const fileIdToZipPath = new Map<string, string>();
	const allocatedFiles: Array<{
		node: CollectedNode;
		zipPath: string;
		textDocument: boolean;
	}> = [];

	for (const node of tree.files) {
		const desired = `documents/${node.relativePath}`;
		const zipPath = allocateUniqueZipPath(desired, usedPaths);
		fileIdToZipPath.set(node.file.id, zipPath);
		allocatedFiles.push({
			node,
			zipPath,
			textDocument: isTextDocumentFile(node.file)
		});
	}

	const resolveAttachmentFileIdPath = (fileId: string): string | null => {
		return attachmentEntryByFileId.get(fileId)?.path ?? fileIdToZipPath.get(fileId) ?? null;
	};

	const fetchAndAddAttachment = async (
		attachment: ExportAttachment,
		filenameHint?: string
	): Promise<{ path: string; entry: ExportAttachmentEntry; reused: boolean } | string> => {
		throwIfAborted(signal);
		const fileId = attachment.file_id;
		if (!fileId) return 'missing_file_id';
		const existingPath = resolveAttachmentFileIdPath(fileId);
		if (existingPath) {
			const entry =
				attachmentEntryByFileId.get(fileId) ??
				({
					file_id: fileId,
					path: existingPath,
					size: 0,
					content_type: null
				} as ExportAttachmentEntry);
			if (!attachmentEntryByFileId.has(fileId)) attachmentEntryByFileId.set(fileId, entry);
			return { path: existingPath, entry, reused: true };
		}
		let blob: Blob;
		try {
			blob = await deps.fetchBlob(fileId);
		} catch {
			if (signal?.aborted) throw abortError();
			return 'download_failed';
		}
		if (!checkLimits(blob.size, filenameHint || attachment.ref || fileId, fileId, attachment.ref)) {
			return 'limit';
		}
		const filename = filenameFromAttachmentRef(
			{ ...attachment, alt: attachment.alt ?? filenameHint },
			fileId,
			blob.type
		);
		const zipPath = allocateUniqueZipPath(`attachments/${filename}`, usedPaths);
		await zip.addBlob(zipPath, blob, { compress: false });
		const entry: ExportAttachmentEntry = {
			file_id: fileId,
			path: zipPath,
			size: blob.size,
			content_type: blob.type || null
		};
		attachmentEntryByFileId.set(fileId, entry);
		attachmentEntries.push(entry);
		const attachmentName = entry.path.split('/').pop() || entry.file_id;
		offlineEntries.push({
			kind: 'attachment',
			file_id: fileId,
			title: attachmentName,
			path: entry.path,
			display_path: `附件/${attachmentName}`,
			size: entry.size,
			content_type: entry.content_type
		});
		totalBytes += blob.size;
		archiveFileCount++;
		return { path: zipPath, entry, reused: false };
	};

	const rewriteDocument = async (
		node: CollectedNode,
		zipPath: string,
		detail: ExportDocumentDetail
	): Promise<ExportDocumentEntry | null> => {
		const attachments = Array.isArray(detail.attachments) ? detail.attachments : [];
		const keyToZipPath = new Map<string, string>();
		const fileIdToReadyPath = new Map<string, string>();
		const attachmentRecords: ExportDocumentEntry['attachments'] = [];

		for (const attachment of attachments) {
			throwIfAborted(signal);
			const rawRef = String(attachment.ref ?? '');
			const status = String(attachment.status ?? '').toLowerCase();
			const externalRef = isExternalReference(rawRef);
			let resolvedPath: string | null = null;

			if (status === 'ready' && attachment.file_id && !externalRef) {
				const fetched = await fetchAndAddAttachment(attachment);
				if (typeof fetched === 'string') {
					issues.push({
						code:
							fetched === 'missing_file_id'
								? 'missing_attachment'
								: fetched === 'download_failed'
									? 'attachment_download_failed'
									: 'attachment_limit',
						file_id: node.file.id,
						ref: rawRef,
						message:
							fetched === 'download_failed'
								? `Unable to download attachment ${attachment.file_id}`
								: fetched === 'missing_file_id'
									? 'Attachment has no file_id'
									: 'Attachment skipped by export limits'
					});
				} else {
					resolvedPath = fetched.path;
					fileIdToReadyPath.set(attachment.file_id, resolvedPath);
					const key = normalizeReferenceKey(rawRef);
					if (key) keyToZipPath.set(key, resolvedPath);
					keyToZipPath.set(rawRef.trim(), resolvedPath);
				}
			} else if (externalRef) {
				issues.push({
					code: 'external_reference',
					file_id: node.file.id,
					ref: rawRef,
					message: `External reference ${rawRef} was left untouched`
				});
			} else {
				const issueCode = status && status !== 'ready' ? status : 'missing_attachment';
				issues.push({
					code: issueCode,
					file_id: node.file.id,
					ref: rawRef,
					message: `Attachment ${rawRef || '(empty)'} is ${status || 'not ready'}`
				});
			}

			attachmentRecords.push({
				ref: rawRef,
				status: attachment.status || 'unknown',
				file_id: attachment.file_id ?? null,
				path: resolvedPath,
				relative_path: resolvedPath ? relativeMarkdownPath(zipPath, resolvedPath) : null
			});
		}

		const rawContent = String(detail.content ?? '');
		const rewritten = rewriteImageDestinations(rawContent, (destination) => {
			if (isExternalReference(destination.rawDest)) return null;
			const embeddedFileId = extractFileIdFromReference(destination.rawDest);
			let targetPath: string | null = null;
			if (embeddedFileId) {
				targetPath =
					fileIdToReadyPath.get(embeddedFileId) ??
					attachmentEntryByFileId.get(embeddedFileId)?.path ??
					fileIdToZipPath.get(embeddedFileId) ??
					null;
			}
			if (!targetPath) {
				const key = normalizeReferenceKey(destination.rawDest);
				targetPath = keyToZipPath.get(key) ?? keyToZipPath.get(destination.rawDest.trim()) ?? null;
			}
			if (!targetPath) return null;
			return relativeMarkdownPath(zipPath, targetPath);
		});

		const contentBytes = byteLengthOfText(rewritten.content);
		if (!checkLimits(contentBytes, node.filename, node.file.id)) {
			return null;
		}
		await zip.addText(zipPath, rewritten.content, { compress: true });
		totalBytes += contentBytes;
		archiveFileCount++;

		const entry: ExportDocumentEntry = {
			file_id: node.file.id,
			filename: detail.filename || node.filename,
			path: zipPath,
			version: detail.version ?? null,
			index_state: detail.index_state ?? null,
			attachments: attachmentRecords
		};
		offlineEntries.push({
			kind: 'document',
			file_id: node.file.id,
			title: entry.filename,
			path: zipPath,
			display_path: zipPath.replace(/^documents\//, '') || entry.filename,
			source: rewritten.content,
			version: entry.version,
			index_state: entry.index_state
		});
		return entry;
	};

	const textNodes = allocatedFiles.filter((item) => item.textDocument);
	const otherNodes = allocatedFiles.filter((item) => !item.textDocument);
	const totalUnits = textNodes.length + otherNodes.length;
	let completedUnits = 0;

	for (const { node, zipPath } of textNodes) {
		throwIfAborted(signal);
		if (archiveFileCount >= limits.maxFiles && oversizedOrLimitReached) {
			issues.push({
				code: 'export_file_limit',
				file_id: node.file.id,
				message: 'Document skipped because archive limits were reached'
			});
			completedUnits++;
			continue;
		}
		onProgress?.({ phase: 'documents', completed: completedUnits, total: totalUnits, current: node.filename });
		try {
			const detail = await deps.fetchDocument(node.file.id);
			const entry = await rewriteDocument(node, zipPath, detail);
			if (entry) documentEntries.push(entry);
		} catch (error) {
			if (signal?.aborted) throw abortError();
			issues.push({
				code: 'document_read_failed',
				file_id: node.file.id,
				message: error instanceof Error ? error.message : String(error)
			});
		}
		completedUnits++;
	}

	for (const { node, zipPath } of otherNodes) {
		throwIfAborted(signal);
		if (oversizedOrLimitReached) {
			issues.push({
				code: 'export_limit',
				file_id: node.file.id,
				message: 'File skipped because archive limits were reached'
			});
			continue;
		}
		onProgress?.({ phase: 'files', completed: completedUnits, total: totalUnits, current: node.filename });
		try {
			const metaSize = Number(
				node.file.meta && typeof node.file.meta.size === 'number' ? node.file.meta.size : NaN
			);
			if (Number.isFinite(metaSize) && metaSize > limits.maxFileBytes) {
				issues.push({
					code: 'file_too_large',
					file_id: node.file.id,
					message: `File ${node.filename} exceeds the single-file export limit`
				});
				completedUnits++;
				continue;
			}
			const blob = await deps.fetchBlob(node.file.id);
			if (!checkLimits(blob.size, node.filename, node.file.id)) {
				completedUnits++;
				continue;
			}
			await zip.addBlob(zipPath, blob, { compress: false });
			totalBytes += blob.size;
			archiveFileCount++;
			const existing = attachmentEntryByFileId.get(node.file.id);
			offlineEntries.push({
				kind: 'file',
				file_id: node.file.id,
				title: node.filename,
				path: zipPath,
				display_path: zipPath.replace(/^documents\//, '') || node.filename,
				size: blob.size,
				content_type: blob.type || mimeOf(node.file)
			});
			if (!existing) {
				const entry: ExportAttachmentEntry = {
					file_id: node.file.id,
					path: zipPath,
					size: blob.size,
					content_type: blob.type || mimeOf(node.file)
				};
				fileEntries.push({
					file_id: node.file.id,
					filename: node.filename,
					path: zipPath,
					size: blob.size,
					content_type: blob.type || mimeOf(node.file)
				});
				attachmentEntryByFileId.set(node.file.id, entry);
			} else {
				fileEntries.push({
					file_id: node.file.id,
					filename: node.filename,
					path: zipPath,
					size: blob.size,
					content_type: blob.type || mimeOf(node.file)
				});
			}
		} catch (error) {
			if (signal?.aborted) throw abortError();
			issues.push({
				code: 'file_read_failed',
				file_id: node.file.id,
				message: error instanceof Error ? error.message : String(error)
			});
		}
		completedUnits++;
	}

	const manifest: PortableExportManifest = {
		format: 'open-webui-document-library',
		version: 1,
		exported_at: (deps.now ?? (() => new Date()))().toISOString(),
		knowledge_base: { id: knowledgeId, name: knowledgeName },
		totals: {
			documents: documentEntries.length,
			files: fileEntries.length,
			attachments: attachmentEntries.length,
			issues: issues.length,
			bytes: totalBytes
		},
		documents: documentEntries,
		files: fileEntries,
		attachments: attachmentEntries,
		issues
	};

	await zip.addText('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`, { compress: true });
	await zip.addText(
		PORTABLE_OFFLINE_INDEX_PATH,
		buildPortableOfflineReaderHtml({
			knowledgeName,
			exportedAt: manifest.exported_at,
			entries: offlineEntries
		}),
		{ compress: true }
	);
	onProgress?.({ phase: 'packaging', completed: completedUnits, total: totalUnits });
	const blob = await zip.generate(signal);
	const archiveName = `${sanitizePathSegment(knowledgeName, 'knowledge')}.zip`;
	return { blob, filename: archiveName, manifest };
};

export type ExportKnowledgeArchiveOptions = {
	token: string;
	knowledgeId: string;
	knowledgeName: string;
	signal?: AbortSignal;
	limits?: Partial<PortableExportLimits>;
	onProgress?: (progress: PortalExportProgress) => void;
	createZip?: () => PortableZipWriter | Promise<PortableZipWriter>;
};

export const fetchPortableKnowledgeArchive = async (
	options: ExportKnowledgeArchiveOptions
): Promise<PortableExportResult> => {
	const { token, knowledgeId, knowledgeName, signal, limits, onProgress, createZip } = options;
	return buildPortableKnowledgeZip(
		{ knowledgeId, knowledgeName },
		{
			listDirectory: (directoryId, page) =>
				listKnowledgeDirectoryFiles(token, knowledgeId, { directoryId, page, signal }),
			fetchDocument: (fileId) => getKnowledgeDocument(token, knowledgeId, fileId, { signal }),
			fetchBlob: (fileId) => getFileBlobById(token, fileId, { attachment: true, signal }),
			createZip,
			signal,
			limits,
			onProgress
		}
	);
};

export const triggerBlobDownload = (blob: Blob, filename: string): void => {
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement('a');
	anchor.href = url;
	anchor.download = filename;
	document.body.appendChild(anchor);
	anchor.click();
	document.body.removeChild(anchor);
	setTimeout(() => URL.revokeObjectURL(url), 1500);
};
