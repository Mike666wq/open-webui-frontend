import JSZip from 'jszip';
import { v4 as uuidv4 } from 'uuid';
import {
	addFileToKnowledgeById,
	batchCreateKnowledgeDirectories,
	createNewKnowledge,
	getKnowledgeImportOperation,
	importKnowledgeFile,
	KnowledgeImportError,
	type KnowledgeImportFile,
	type KnowledgeImportResult
} from '$lib/apis/knowledge';
import { uploadFile } from '$lib/apis/files';
import { computeFileHash } from '$lib/utils/hash';
import { isExternalReference, rewriteImageDestinations } from './markdown-refs';
import { knowledgeImageMarker, rewriteImageRefs } from '$lib/components/notes/markdown-import';
import type { PortableExportManifest } from './portable-export';

export const PORTABLE_RESTORE_MANIFEST_PATH = 'manifest.json';
export const PORTABLE_RESTORE_OFFLINE_INDEX_PATH = 'index.html';

export type PortableRestoreLimits = {
	maxArchiveBytes: number;
	maxManifestBytes: number;
	maxEntries: number;
	maxFileBytes: number;
	maxTotalUncompressedBytes: number;
	maxCompressionRatio: number;
	maxPathLength: number;
	maxSegmentLength: number;
	maxDirectoryDepth: number;
};

export const DEFAULT_PORTABLE_RESTORE_LIMITS: PortableRestoreLimits = {
	maxArchiveBytes: 512 * 1024 * 1024,
	maxManifestBytes: 4 * 1024 * 1024,
	maxEntries: 2500,
	maxFileBytes: 64 * 1024 * 1024,
	maxTotalUncompressedBytes: 512 * 1024 * 1024,
	maxCompressionRatio: 200,
	maxPathLength: 512,
	maxSegmentLength: 200,
	maxDirectoryDepth: 32
};

export type PortableRestoreIssueLevel = 'blocker' | 'warning' | 'skipped' | 'missing' | 'limited';

export type PortableRestoreIssue = {
	level: PortableRestoreIssueLevel;
	code: string;
	path?: string;
	ref?: string;
	detail?: string;
};

export type PortableRestoreEntryKind = 'document' | 'image' | 'file';
export type PortableRestoreEntryOrigin = 'document' | 'file' | 'attachment';

export type PortableRestoreManifestEntry = {
	kind: PortableRestoreEntryKind;
	origin: PortableRestoreEntryOrigin;
	archivePath: string;
	knowledgePath: string;
	filename: string;
	directoryPath: string;
	size: number;
	contentType: string | null;
	available: boolean;
	originalFileId: string;
};

export type PortableRestoreSummary = {
	documents: number;
	images: number;
	otherFiles: number;
	attachments: number;
	directories: number;
	skippedEntries: number;
	missing: number;
	skipped: number;
	limited: number;
	blockers: number;
	totalInputBytes: number;
	totalUncompressedBytes: number;
};

export type PortableArchiveInspection = {
	bytes: Uint8Array;
	limits: PortableRestoreLimits;
	sourceKnowledgeName: string;
	sourceKnowledgeId: string;
	exportedAt: string;
	manifest: PortableExportManifest | null;
	entries: PortableRestoreManifestEntry[];
	directories: string[];
	issues: PortableRestoreIssue[];
	summary: PortableRestoreSummary;
};

export type PortableArchiveInput = Blob | ArrayBuffer | Uint8Array;

type CentralDirectoryEntry = {
	name: string;
	isDirectory: boolean;
	flags: number;
	method: number;
	compressedSize: number;
	uncompressedSize: number;
	localHeaderOffset: number;
};

type ParsedZipDirectory = {
	entries: CentralDirectoryEntry[];
	files: CentralDirectoryEntry[];
	directoryEntries: CentralDirectoryEntry[];
	entryCount: number;
	totalUncompressedBytes: number;
	blockers: PortableRestoreIssue[];
};

export class PortableRestoreBlockedError extends Error {
	constructor(public blockers: PortableRestoreIssue[]) {
		super('The archive has blocking issues and cannot be restored');
		this.name = 'PortableRestoreBlockedError';
	}
}

const utf8Decoder = (): TextDecoder => new TextDecoder('utf-8', { fatal: true });

const isUint8Array = (value: unknown): value is Uint8Array => value instanceof Uint8Array;

const readU16 = (view: DataView, offset: number): number => view.getUint16(offset, true);
const readU32 = (view: DataView, offset: number): number => view.getUint32(offset, true);

const errorMessage = (error: unknown): string => {
	if (error instanceof Error && error.message) return error.message;
	if (typeof error === 'string') return error;
	if (error && typeof error === 'object') {
		const detail = (error as { detail?: unknown; message?: unknown }).detail;
		if (typeof detail === 'string') return detail;
		if (detail && typeof detail === 'object') {
			const message = (detail as { message?: unknown }).message;
			if (typeof message === 'string') return message;
		}
		const message = (error as { message?: unknown }).message;
		if (typeof message === 'string') return message;
	}
	return String(error ?? 'Unknown restore error');
};

const safeDecode = (value: string): string => {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
};

/**
 * Validate a path from a ZIP central directory or manifest. Paths are treated
 * literally: no normalisation may turn a hostile path into a safe-looking one.
 */
export const validatePortableArchivePath = (
	raw: unknown,
	limits: PortableRestoreLimits = DEFAULT_PORTABLE_RESTORE_LIMITS
): { ok: true; path: string; directory: boolean } | { ok: false; reason: string } => {
	if (typeof raw !== 'string' || raw.length === 0) return { ok: false, reason: 'empty_path' };
	if (raw.length > limits.maxPathLength) return { ok: false, reason: 'path_too_long' };
	// eslint-disable-next-line no-control-regex
	if (/[\u0000-\u001f\u007f]/.test(raw)) return { ok: false, reason: 'control_character' };
	if (raw.includes('\\')) return { ok: false, reason: 'backslash_path' };
	if (raw.startsWith('/')) return { ok: false, reason: 'absolute_path' };
	if (/^[A-Za-z]:/.test(raw)) return { ok: false, reason: 'drive_path' };
	const directory = raw.endsWith('/');
	const withoutTrailing = directory ? raw.slice(0, -1) : raw;
	if (!withoutTrailing || withoutTrailing.endsWith('/') || withoutTrailing.includes('//')) {
		return { ok: false, reason: 'empty_segment' };
	}
	const segments = withoutTrailing.split('/');
	if (segments.length > limits.maxDirectoryDepth + 1) {
		return { ok: false, reason: 'too_deep' };
	}
	for (const segment of segments) {
		if (!segment || segment === '.' || segment === '..') {
			return { ok: false, reason: 'dot_segment' };
		}
		if (segment.length > limits.maxSegmentLength) {
			return { ok: false, reason: 'segment_too_long' };
		}
		if (segment.trim() !== segment) {
			return { ok: false, reason: 'unsafe_segment' };
		}
		const decoded = safeDecode(segment);
		if (
			decoded === '.' ||
			decoded === '..' ||
			// eslint-disable-next-line no-control-regex
			/[\u0000-\u001f\u007f/\\]/.test(decoded)
		) {
			return { ok: false, reason: 'encoded_traversal' };
		}
	}
	return { ok: true, path: raw, directory };
};

const normalizedPathKey = (path: string): string => path.normalize('NFC').toLowerCase();

export const isPortableReservedMetadataPath = (path: string): boolean => {
	const normalized = normalizedPathKey(path);
	return (
		normalized === PORTABLE_RESTORE_MANIFEST_PATH ||
		normalized === PORTABLE_RESTORE_OFFLINE_INDEX_PATH
	);
};

const findEndOfCentralDirectory = (view: DataView, length: number): number => {
	if (length < 22) return -1;
	const min = Math.max(0, length - 22 - 0xffff);
	for (let offset = length - 22; offset >= min; offset--) {
		if (readU32(view, offset) !== 0x06054b50) continue;
		const commentLength = readU16(view, offset + 20);
		if (offset + 22 + commentLength === length) return offset;
	}
	return -1;
};

const parseZipDirectory = (
	bytes: Uint8Array,
	limits: PortableRestoreLimits
): ParsedZipDirectory => {
	const blockers: PortableRestoreIssue[] = [];
	const entries: CentralDirectoryEntry[] = [];
	const files: CentralDirectoryEntry[] = [];
	const directoryEntries: CentralDirectoryEntry[] = [];
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

	const eocdOffset = findEndOfCentralDirectory(view, bytes.byteLength);
	if (eocdOffset === -1) {
		return {
			entries,
			files,
			directoryEntries,
			entryCount: 0,
			totalUncompressedBytes: 0,
			blockers: [{ level: 'blocker', code: 'invalid_zip' }]
		};
	}

	const diskNumber = readU16(view, eocdOffset + 4);
	const centralDisk = readU16(view, eocdOffset + 6);
	const entriesOnDisk = readU16(view, eocdOffset + 8);
	const entriesTotal = readU16(view, eocdOffset + 10);
	const centralSize = readU32(view, eocdOffset + 12);
	const centralOffset = readU32(view, eocdOffset + 16);

	if (diskNumber !== 0 || centralDisk !== 0 || entriesOnDisk !== entriesTotal) {
		blockers.push({ level: 'blocker', code: 'multi_disk_zip' });
		return { entries, files, directoryEntries, entryCount: 0, totalUncompressedBytes: 0, blockers };
	}
	if (entriesTotal === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
		blockers.push({ level: 'blocker', code: 'zip64_unsupported' });
		return { entries, files, directoryEntries, entryCount: 0, totalUncompressedBytes: 0, blockers };
	}
	if (entriesTotal > limits.maxEntries) {
		blockers.push({ level: 'blocker', code: 'entry_limit_exceeded', detail: String(entriesTotal) });
	}
	if (centralOffset + centralSize > eocdOffset) {
		blockers.push({ level: 'blocker', code: 'invalid_zip' });
		return { entries, files, directoryEntries, entryCount: 0, totalUncompressedBytes: 0, blockers };
	}

	const seenPaths = new Map<string, { isDirectory: boolean; rawName: string }>();
	let cursor = centralOffset;
	let totalUncompressed = 0;
	const centralEnd = centralOffset + centralSize;

	for (let index = 0; index < entriesTotal; index++) {
		if (cursor + 46 > centralEnd || readU32(view, cursor) !== 0x02014b50) {
			blockers.push({ level: 'blocker', code: 'invalid_zip' });
			break;
		}
		const flags = readU16(view, cursor + 8);
		const method = readU16(view, cursor + 10);
		const compressedSize = readU32(view, cursor + 20);
		const uncompressedSize = readU32(view, cursor + 24);
		const nameLength = readU16(view, cursor + 28);
		const extraLength = readU16(view, cursor + 30);
		const commentLength = readU16(view, cursor + 32);
		const startDisk = readU16(view, cursor + 34);
		const localHeaderOffset = readU32(view, cursor + 42);
		const nameStart = cursor + 46;
		const next = nameStart + nameLength + extraLength + commentLength;
		if (nameStart + nameLength > centralEnd || next > centralEnd) {
			blockers.push({ level: 'blocker', code: 'invalid_zip' });
			break;
		}

		if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
			blockers.push({ level: 'blocker', code: 'zip64_unsupported' });
			break;
		}
		if ((flags & 0x0001) !== 0) {
			blockers.push({ level: 'blocker', code: 'encrypted_entry' });
		}
		if (method !== 0 && method !== 8) {
			blockers.push({ level: 'blocker', code: 'unsupported_compression' });
		}
		if (startDisk !== 0) {
			blockers.push({ level: 'blocker', code: 'multi_disk_zip' });
		}

		let name: string;
		try {
			name = utf8Decoder().decode(bytes.subarray(nameStart, nameStart + nameLength));
		} catch {
			blockers.push({ level: 'blocker', code: 'invalid_zip_name', detail: `entry ${index}` });
			cursor = next;
			continue;
		}

		const validated = validatePortableArchivePath(name, limits);
		if (!validated.ok) {
			blockers.push({
				level: 'blocker',
				code: 'unsafe_path',
				path: name.slice(0, 200),
				detail: validated.reason
			});
			cursor = next;
			continue;
		}
		const isDirectory = validated.directory;
		if (isDirectory && (compressedSize !== 0 || uncompressedSize !== 0)) {
			blockers.push({ level: 'blocker', code: 'invalid_zip', path: name.slice(0, 200) });
		}
		if (uncompressedSize > limits.maxFileBytes) {
			blockers.push({
				level: 'blocker',
				code: 'file_size_limit_exceeded',
				path: name.slice(0, 200)
			});
		}
		if (compressedSize === 0 && uncompressedSize > 0) {
			blockers.push({
				level: 'blocker',
				code: 'compression_ratio_exceeded',
				path: name.slice(0, 200)
			});
		} else if (
			compressedSize > 0 &&
			uncompressedSize / compressedSize > limits.maxCompressionRatio
		) {
			blockers.push({
				level: 'blocker',
				code: 'compression_ratio_exceeded',
				path: name.slice(0, 200)
			});
		}
		if (localHeaderOffset + 30 > bytes.byteLength) {
			blockers.push({ level: 'blocker', code: 'invalid_zip', path: name.slice(0, 200) });
		} else if (readU32(view, localHeaderOffset) !== 0x04034b50) {
			blockers.push({ level: 'blocker', code: 'invalid_zip', path: name.slice(0, 200) });
		} else {
			const localNameLength = readU16(view, localHeaderOffset + 26);
			const localExtraLength = readU16(view, localHeaderOffset + 28);
			if (
				localHeaderOffset + 30 + localNameLength + localExtraLength + compressedSize >
				bytes.byteLength
			) {
				blockers.push({ level: 'blocker', code: 'invalid_zip', path: name.slice(0, 200) });
			}
		}

		const key = normalizedPathKey(isDirectory ? validated.path.slice(0, -1) : validated.path);
		const duplicate = seenPaths.get(key);
		if (duplicate) {
			blockers.push({
				level: 'blocker',
				code: 'duplicate_path',
				path: name.slice(0, 200),
				detail: duplicate.rawName !== name ? 'case_or_unicode_collision' : 'duplicate_entry'
			});
		} else {
			seenPaths.set(key, { isDirectory, rawName: name });
		}

		totalUncompressed += uncompressedSize;
		if (totalUncompressed > limits.maxTotalUncompressedBytes) {
			blockers.push({
				level: 'blocker',
				code: 'total_size_limit_exceeded',
				detail: String(totalUncompressed)
			});
			break;
		}

		const entry: CentralDirectoryEntry = {
			name,
			isDirectory,
			flags,
			method,
			compressedSize,
			uncompressedSize,
			localHeaderOffset
		};
		entries.push(entry);
		if (isDirectory) directoryEntries.push(entry);
		else files.push(entry);
		cursor = next;
	}

	for (const [normalized, value] of seenPaths) {
		if (value.isDirectory) continue;
		const parts = normalized.split('/');
		for (let index = 1; index < parts.length; index++) {
			const parent = parts.slice(0, index).join('/');
			const parentEntry = seenPaths.get(parent);
			if (parentEntry && !parentEntry.isDirectory) {
				blockers.push({
					level: 'blocker',
					code: 'path_conflict',
					path: value.rawName.slice(0, 200),
					detail: parentEntry.rawName.slice(0, 200)
				});
				break;
			}
		}
	}

	if (cursor !== centralEnd && blockers.length === 0) {
		// Non-entry bytes in the central directory are not expected from our exporter.
		// Allow no trailing garbage so malformed archives fail before decompression.
		if (cursor > centralEnd) blockers.push({ level: 'blocker', code: 'invalid_zip' });
	}

	// A central-directory entry ending in '/' keeps its trailing slash in JSZip.
	// Keep raw names untouched; only the validated path is used for manifest lookups.
	return {
		entries,
		files,
		directoryEntries,
		entryCount: entriesTotal,
		totalUncompressedBytes: totalUncompressed,
		blockers
	};
};

const summarizeInspection = (
	entries: PortableRestoreManifestEntry[],
	directories: string[],
	issues: PortableRestoreIssue[],
	inputBytes: number,
	totalUncompressedBytes: number
): PortableRestoreSummary => ({
	documents: entries.filter((entry) => entry.kind === 'document' && entry.available).length,
	images: entries.filter((entry) => entry.kind === 'image' && entry.available).length,
	otherFiles: entries.filter((entry) => entry.kind === 'file' && entry.available).length,
	attachments: entries.filter((entry) => entry.origin === 'attachment' && entry.available).length,
	directories: directories.length,
	skippedEntries: issues.filter((issue) => issue.level === 'skipped').length,
	missing: issues.filter((issue) => issue.level === 'missing').length,
	skipped: issues.filter((issue) => issue.level === 'skipped').length,
	limited: issues.filter((issue) => issue.level === 'limited').length,
	blockers: issues.filter((issue) => issue.level === 'blocker').length,
	totalInputBytes: inputBytes,
	totalUncompressedBytes
});

const blockedInspection = (
	bytes: Uint8Array,
	limits: PortableRestoreLimits,
	blockers: PortableRestoreIssue[]
): PortableArchiveInspection => ({
	bytes,
	limits,
	sourceKnowledgeName: '',
	sourceKnowledgeId: '',
	exportedAt: '',
	manifest: null,
	entries: [],
	directories: [],
	issues: blockers,
	summary: summarizeInspection([], [], blockers, bytes.byteLength, 0)
});

const readInputBytes = async (
	input: PortableArchiveInput,
	limits: PortableRestoreLimits
): Promise<{ bytes: Uint8Array; blocker?: PortableRestoreIssue }> => {
	if (isUint8Array(input)) {
		if (input.byteLength > limits.maxArchiveBytes) {
			return {
				bytes: new Uint8Array(),
				blocker: { level: 'blocker', code: 'archive_too_large', detail: String(input.byteLength) }
			};
		}
		return { bytes: input };
	}
	if (input instanceof ArrayBuffer) {
		if (input.byteLength > limits.maxArchiveBytes) {
			return {
				bytes: new Uint8Array(),
				blocker: { level: 'blocker', code: 'archive_too_large', detail: String(input.byteLength) }
			};
		}
		return { bytes: new Uint8Array(input) };
	}
	if (input && typeof (input as Blob).arrayBuffer === 'function') {
		if (typeof (input as Blob).size === 'number' && (input as Blob).size > limits.maxArchiveBytes) {
			return {
				bytes: new Uint8Array(),
				blocker: {
					level: 'blocker',
					code: 'archive_too_large',
					detail: String((input as Blob).size)
				}
			};
		}
		try {
			const buffer = await (input as Blob).arrayBuffer();
			if (buffer.byteLength > limits.maxArchiveBytes) {
				return {
					bytes: new Uint8Array(),
					blocker: {
						level: 'blocker',
						code: 'archive_too_large',
						detail: String(buffer.byteLength)
					}
				};
			}
			return { bytes: new Uint8Array(buffer) };
		} catch (error) {
			return {
				bytes: new Uint8Array(),
				blocker: { level: 'blocker', code: 'invalid_zip', detail: errorMessage(error) }
			};
		}
	}
	return {
		bytes: new Uint8Array(),
		blocker: { level: 'blocker', code: 'invalid_zip', detail: 'unsupported_input' }
	};
};

const imageExtensions = new Set([
	'png',
	'jpg',
	'jpeg',
	'gif',
	'webp',
	'svg',
	'bmp',
	'avif',
	'ico',
	'tif',
	'tiff',
	'heic',
	'heif'
]);

const extensionOf = (filename: string): string => {
	const dot = filename.lastIndexOf('.');
	return dot === -1 ? '' : filename.slice(dot + 1).toLowerCase();
};

const isImageName = (filename: string, contentType: string | null): boolean => {
	if (contentType && contentType.toLowerCase().startsWith('image/')) return true;
	return imageExtensions.has(extensionOf(filename));
};

const mimeForFilename = (filename: string, contentType: string | null): string => {
	const declared = (contentType || '').split(';')[0].trim().toLowerCase();
	if (declared && declared !== 'application/octet-stream') return declared;
	const map: Record<string, string> = {
		png: 'image/png',
		jpg: 'image/jpeg',
		jpeg: 'image/jpeg',
		gif: 'image/gif',
		webp: 'image/webp',
		svg: 'image/svg+xml',
		bmp: 'image/bmp',
		avif: 'image/avif',
		ico: 'image/x-icon',
		tif: 'image/tiff',
		tiff: 'image/tiff',
		heic: 'image/heic',
		heif: 'image/heif',
		md: 'text/markdown',
		markdown: 'text/markdown',
		txt: 'text/plain',
		pdf: 'application/pdf',
		json: 'application/json'
	};
	return map[extensionOf(filename)] || 'application/octet-stream';
};

const directoryParents = (paths: readonly string[]): string[] => {
	const directories = new Set<string>();
	for (const path of paths) {
		const parts = path.split('/');
		parts.pop();
		for (let index = 1; index <= parts.length; index++) {
			const parent = parts.slice(0, index).join('/');
			if (parent) directories.add(parent);
		}
	}
	return [...directories].sort((a, b) => {
		const depth = a.split('/').length - b.split('/').length;
		return depth || a.localeCompare(b);
	});
};

const addUniqueIssue = (issues: PortableRestoreIssue[], issue: PortableRestoreIssue): void => {
	const key = `${issue.level}\n${issue.code}\n${issue.path || ''}\n${issue.ref || ''}\n${issue.detail || ''}`;
	if (
		!issues.some(
			(item) =>
				`${item.level}\n${item.code}\n${item.path || ''}\n${item.ref || ''}\n${item.detail || ''}` ===
				key
		)
	) {
		issues.push(issue);
	}
};

const allocateUniqueKnowledgePath = (desired: string, usedLower: Set<string>): string => {
	const key = normalizedPathKey(desired);
	if (!usedLower.has(key)) {
		usedLower.add(key);
		return desired;
	}
	const slash = desired.lastIndexOf('/');
	const dir = slash === -1 ? '' : desired.slice(0, slash + 1);
	const base = slash === -1 ? desired : desired.slice(slash + 1);
	const dot = base.lastIndexOf('.');
	const ext = dot > 0 ? base.slice(dot) : '';
	const stem = dot > 0 ? base.slice(0, dot) : base;
	for (let suffix = 2; suffix < 100000; suffix++) {
		const candidate = `${dir}${stem}-${suffix}${ext}`;
		if (!usedLower.has(normalizedPathKey(candidate))) {
			usedLower.add(normalizedPathKey(candidate));
			return candidate;
		}
	}
	const fallback = `${dir}${stem}-${Date.now()}${ext}`;
	usedLower.add(normalizedPathKey(fallback));
	return fallback;
};

/**
 * Parse and validate an exported whole-library ZIP without importing anything.
 * No ZIP member is decompressed beyond the manifest; all checks are local.
 */
export const inspectPortableArchive = async (
	input: PortableArchiveInput,
	options: { limits?: Partial<PortableRestoreLimits> } = {}
): Promise<PortableArchiveInspection> => {
	const limits: PortableRestoreLimits = {
		...DEFAULT_PORTABLE_RESTORE_LIMITS,
		...options.limits
	};
	const read = await readInputBytes(input, limits);
	if (read.blocker) return blockedInspection(read.bytes, limits, [read.blocker]);
	const bytes = read.bytes;
	const parsedDirectory = parseZipDirectory(bytes, limits);
	if (parsedDirectory.blockers.length) {
		return blockedInspection(bytes, limits, parsedDirectory.blockers);
	}

	let zip: JSZip;
	try {
		zip = await JSZip.loadAsync(bytes);
	} catch (error) {
		return blockedInspection(bytes, limits, [
			{ level: 'blocker', code: 'invalid_zip', detail: errorMessage(error) }
		]);
	}

	const zipFiles = zip.files;
	for (const entry of parsedDirectory.files) {
		if (!zipFiles[entry.name] || zipFiles[entry.name].dir) {
			return blockedInspection(bytes, limits, [
				{ level: 'blocker', code: 'invalid_zip', path: entry.name.slice(0, 200) }
			]);
		}
	}

	const manifestEntry = parsedDirectory.files.find(
		(entry) => entry.name === PORTABLE_RESTORE_MANIFEST_PATH
	);
	if (!manifestEntry) {
		return blockedInspection(bytes, limits, [
			{ level: 'blocker', code: 'missing_manifest', path: PORTABLE_RESTORE_MANIFEST_PATH }
		]);
	}
	if (manifestEntry.uncompressedSize > limits.maxManifestBytes) {
		return blockedInspection(bytes, limits, [
			{ level: 'blocker', code: 'manifest_too_large', path: PORTABLE_RESTORE_MANIFEST_PATH }
		]);
	}

	let manifestBytes: Uint8Array;
	try {
		manifestBytes = await zipFiles[PORTABLE_RESTORE_MANIFEST_PATH].async('uint8array');
	} catch (error) {
		return blockedInspection(bytes, limits, [
			{ level: 'blocker', code: 'invalid_manifest', detail: errorMessage(error) }
		]);
	}
	if (manifestBytes.byteLength > limits.maxManifestBytes) {
		return blockedInspection(bytes, limits, [
			{ level: 'blocker', code: 'manifest_too_large', path: PORTABLE_RESTORE_MANIFEST_PATH }
		]);
	}

	let manifestRaw: unknown;
	try {
		manifestRaw = JSON.parse(utf8Decoder().decode(manifestBytes));
	} catch (error) {
		return blockedInspection(bytes, limits, [
			{ level: 'blocker', code: 'invalid_manifest', detail: errorMessage(error) }
		]);
	}
	if (!manifestRaw || typeof manifestRaw !== 'object' || Array.isArray(manifestRaw)) {
		return blockedInspection(bytes, limits, [
			{ level: 'blocker', code: 'invalid_manifest', detail: 'manifest_not_object' }
		]);
	}
	const raw = manifestRaw as Partial<PortableExportManifest> & Record<string, unknown>;
	if (raw.format !== 'open-webui-document-library') {
		return blockedInspection(bytes, limits, [
			{ level: 'blocker', code: 'invalid_manifest', detail: 'unsupported_format' }
		]);
	}
	if (raw.version !== 1) {
		return blockedInspection(bytes, limits, [
			{ level: 'blocker', code: 'unsupported_manifest_version', detail: String(raw.version) }
		]);
	}
	if (
		!raw.knowledge_base ||
		typeof raw.knowledge_base !== 'object' ||
		typeof (raw.knowledge_base as { name?: unknown }).name !== 'string'
	) {
		return blockedInspection(bytes, limits, [
			{ level: 'blocker', code: 'invalid_manifest', detail: 'invalid_knowledge_base' }
		]);
	}
	if (
		!Array.isArray(raw.documents) ||
		!Array.isArray(raw.files) ||
		!Array.isArray(raw.attachments)
	) {
		return blockedInspection(bytes, limits, [
			{ level: 'blocker', code: 'invalid_manifest', detail: 'missing_manifest_arrays' }
		]);
	}

	const issues: PortableRestoreIssue[] = [];
	const entries: PortableRestoreManifestEntry[] = [];
	const seenArchiveKeys = new Set<string>();
	const usedTargetKeys = new Set<string>();
	const zipFileByPath = new Map(parsedDirectory.files.map((entry) => [entry.name, entry]));

	const validateManifestPath = (value: unknown, expectedPrefix: string | null): string | null => {
		const checked = validatePortableArchivePath(value, limits);
		if (!checked.ok) {
			addUniqueIssue(issues, {
				level: 'blocker',
				code: 'unsafe_path',
				path: typeof value === 'string' ? value.slice(0, 200) : undefined,
				detail: checked.reason
			});
			return null;
		}
		if (checked.directory) {
			addUniqueIssue(issues, {
				level: 'blocker',
				code: 'invalid_manifest',
				path: checked.path.slice(0, 200),
				detail: 'directory_as_file'
			});
			return null;
		}
		if (isPortableReservedMetadataPath(checked.path)) {
			addUniqueIssue(issues, {
				level: 'blocker',
				code: 'reserved_metadata_as_content',
				path: checked.path.slice(0, 200)
			});
			return null;
		}
		if (expectedPrefix && !checked.path.startsWith(expectedPrefix)) {
			addUniqueIssue(issues, {
				level: 'blocker',
				code: 'manifest_path_outside_scope',
				path: checked.path.slice(0, 200),
				detail: expectedPrefix
			});
			return null;
		}
		const key = normalizedPathKey(checked.path);
		if (seenArchiveKeys.has(key)) {
			addUniqueIssue(issues, {
				level: 'blocker',
				code: 'duplicate_manifest_path',
				path: checked.path.slice(0, 200)
			});
			return null;
		}
		seenArchiveKeys.add(key);
		return checked.path;
	};

	const checkEntryPresent = (archivePath: string): boolean => {
		const found = zipFileByPath.get(archivePath);
		if (!found) {
			addUniqueIssue(issues, {
				level: 'missing',
				code: 'missing_manifest_entry',
				path: archivePath
			});
			return false;
		}
		return true;
	};

	const validateRecordBase = (
		value: unknown,
		category: 'document' | 'file' | 'attachment'
	): Record<string, unknown> | null => {
		if (!value || typeof value !== 'object' || Array.isArray(value)) {
			addUniqueIssue(issues, {
				level: 'blocker',
				code: 'invalid_manifest',
				detail: `${category}_record_not_object`
			});
			return null;
		}
		const record = value as Record<string, unknown>;
		if (typeof record.file_id !== 'string' || !record.file_id) {
			addUniqueIssue(issues, {
				level: 'blocker',
				code: 'invalid_manifest',
				detail: `${category}_missing_file_id`
			});
			return null;
		}
		if (typeof record.path !== 'string' || !record.path) {
			addUniqueIssue(issues, {
				level: 'blocker',
				code: 'invalid_manifest',
				detail: `${category}_missing_path`
			});
			return null;
		}
		if (category !== 'attachment' && typeof record.filename !== 'string') {
			addUniqueIssue(issues, {
				level: 'blocker',
				code: 'invalid_manifest',
				detail: `${category}_missing_filename`
			});
			return null;
		}
		return record;
	};

	// Documents first: these are the Markdown source-of-truth entries.
	for (const value of raw.documents as unknown[]) {
		const record = validateRecordBase(value, 'document');
		if (!record) continue;
		const archivePath = validateManifestPath(record.path, 'documents/');
		if (!archivePath) continue;
		const knowledgePath = archivePath.slice('documents/'.length);
		const filename = knowledgePath.split('/').pop() || '';
		if (!filename) {
			addUniqueIssue(issues, {
				level: 'blocker',
				code: 'invalid_manifest',
				path: archivePath.slice(0, 200),
				detail: 'empty_document_path'
			});
			continue;
		}
		const targetKey = normalizedPathKey(knowledgePath);
		if (usedTargetKeys.has(targetKey)) {
			addUniqueIssue(issues, {
				level: 'blocker',
				code: 'duplicate_knowledge_path',
				path: knowledgePath.slice(0, 200)
			});
			continue;
		}
		usedTargetKeys.add(targetKey);
		const available = checkEntryPresent(archivePath);
		const directoryPath = knowledgePath.split('/').slice(0, -1).join('/');
		const entry: PortableRestoreManifestEntry = {
			kind: 'document',
			origin: 'document',
			archivePath,
			knowledgePath,
			filename,
			directoryPath,
			size: zipFileByPath.get(archivePath)?.uncompressedSize ?? 0,
			contentType: 'text/markdown',
			available,
			originalFileId: String(record.file_id)
		};
		entries.push(entry);

		if (record.attachments !== undefined) {
			if (!Array.isArray(record.attachments)) {
				addUniqueIssue(issues, {
					level: 'blocker',
					code: 'invalid_manifest',
					path: archivePath.slice(0, 200),
					detail: 'document_attachments_not_array'
				});
			} else {
				for (const attachmentValue of record.attachments as unknown[]) {
					if (!attachmentValue || typeof attachmentValue !== 'object') {
						addUniqueIssue(issues, {
							level: 'blocker',
							code: 'invalid_manifest',
							path: archivePath.slice(0, 200),
							detail: 'invalid_attachment_record'
						});
						continue;
					}
					const attachment = attachmentValue as Record<string, unknown>;
					if (typeof attachment.ref !== 'string') {
						addUniqueIssue(issues, {
							level: 'blocker',
							code: 'invalid_manifest',
							path: archivePath.slice(0, 200),
							detail: 'attachment_missing_ref'
						});
						continue;
					}
					const ref = attachment.ref;
					const status = String(attachment.status || '').toLowerCase();
					const rawPath =
						typeof attachment.path === 'string' && attachment.path ? attachment.path : null;
					if (isExternalReference(ref) || status === 'external') {
						addUniqueIssue(issues, {
							level: 'limited',
							code: 'external_reference',
							path: archivePath,
							ref
						});
						continue;
					}
					if (status && status !== 'ready') {
						addUniqueIssue(issues, {
							level: status === 'missing' ? 'missing' : 'limited',
							code: `attachment_${status}`,
							path: archivePath,
							ref
						});
						continue;
					}
					if (!rawPath) {
						addUniqueIssue(issues, {
							level: 'limited',
							code: 'attachment_path_missing',
							path: archivePath,
							ref
						});
						continue;
					}
					const checkedPath = validatePortableArchivePath(rawPath, limits);
					if (!checkedPath.ok || checkedPath.directory) {
						addUniqueIssue(issues, {
							level: 'blocker',
							code: 'unsafe_path',
							path: rawPath.slice(0, 200),
							detail: checkedPath.ok ? 'directory_as_file' : checkedPath.reason
						});
						continue;
					}
					if (isPortableReservedMetadataPath(checkedPath.path)) {
						addUniqueIssue(issues, {
							level: 'blocker',
							code: 'reserved_metadata_as_content',
							path: checkedPath.path.slice(0, 200)
						});
						continue;
					}
					if (!zipFileByPath.has(checkedPath.path)) {
						addUniqueIssue(issues, {
							level: 'missing',
							code: 'missing_manifest_entry',
							path: checkedPath.path,
							ref
						});
					}
				}
			}
		}
	}

	for (const value of raw.files as unknown[]) {
		const record = validateRecordBase(value, 'file');
		if (!record) continue;
		const archivePath = validateManifestPath(record.path, 'documents/');
		if (!archivePath) continue;
		const knowledgePath = archivePath.slice('documents/'.length);
		const filename = knowledgePath.split('/').pop() || '';
		if (!filename) {
			addUniqueIssue(issues, {
				level: 'blocker',
				code: 'invalid_manifest',
				path: archivePath.slice(0, 200),
				detail: 'empty_file_path'
			});
			continue;
		}
		const targetKey = normalizedPathKey(knowledgePath);
		if (usedTargetKeys.has(targetKey)) {
			addUniqueIssue(issues, {
				level: 'blocker',
				code: 'duplicate_knowledge_path',
				path: knowledgePath.slice(0, 200)
			});
			continue;
		}
		usedTargetKeys.add(targetKey);
		const available = checkEntryPresent(archivePath);
		const contentType =
			typeof record.content_type === 'string' && record.content_type ? record.content_type : null;
		const kind: PortableRestoreEntryKind = isImageName(filename, contentType) ? 'image' : 'file';
		entries.push({
			kind,
			origin: 'file',
			archivePath,
			knowledgePath,
			filename,
			directoryPath: knowledgePath.split('/').slice(0, -1).join('/'),
			size: zipFileByPath.get(archivePath)?.uncompressedSize ?? 0,
			contentType: contentType || mimeForFilename(filename, null),
			available,
			originalFileId: String(record.file_id)
		});
	}

	for (const value of raw.attachments as unknown[]) {
		const record = validateRecordBase(value, 'attachment');
		if (!record) continue;
		const archivePath = validateManifestPath(record.path, 'attachments/');
		if (!archivePath) continue;
		const filename = archivePath.split('/').pop() || '';
		if (!filename) {
			addUniqueIssue(issues, {
				level: 'blocker',
				code: 'invalid_manifest',
				path: archivePath.slice(0, 200),
				detail: 'empty_attachment_path'
			});
			continue;
		}
		const expression = archivePath;
		const available = checkEntryPresent(archivePath);
		const contentType =
			typeof record.content_type === 'string' && record.content_type ? record.content_type : null;
		const kind: PortableRestoreEntryKind = isImageName(filename, contentType) ? 'image' : 'file';
		let knowledgePath = archivePath;
		if (usedTargetKeys.has(normalizedPathKey(knowledgePath))) {
			const adjusted = allocateUniqueKnowledgePath(knowledgePath, usedTargetKeys);
			addUniqueIssue(issues, {
				level: 'warning',
				code: 'attachment_path_adjusted',
				path: adjusted,
				ref: archivePath
			});
			knowledgePath = adjusted;
		} else {
			usedTargetKeys.add(normalizedPathKey(knowledgePath));
		}
		entries.push({
			kind,
			origin: 'attachment',
			archivePath: expression,
			knowledgePath,
			filename: knowledgePath.split('/').pop() || filename,
			directoryPath: knowledgePath.split('/').slice(0, -1).join('/'),
			size: zipFileByPath.get(archivePath)?.uncompressedSize ?? 0,
			contentType: contentType || mimeForFilename(filename, null),
			available,
			originalFileId: String(record.file_id)
		});
	}

	if (Array.isArray(raw.issues)) {
		for (const issue of raw.issues) {
			if (!issue || typeof issue !== 'object') continue;
			const record = issue as Record<string, unknown>;
			addUniqueIssue(issues, {
				level: 'warning',
				code: 'manifest_export_issue',
				path: typeof record.ref === 'string' ? record.ref : undefined,
				detail: [record.code, record.message]
					.filter((item) => typeof item === 'string' && item)
					.join(': ')
			});
		}
	}

	const referencedPaths = new Set(seenArchiveKeys);
	for (const entry of parsedDirectory.files) {
		const key = normalizedPathKey(entry.name);
		if (entry.name === PORTABLE_RESTORE_MANIFEST_PATH) {
			addUniqueIssue(issues, {
				level: 'skipped',
				code: 'manifest_metadata_skipped',
				path: entry.name
			});
			continue;
		}
		if (entry.name === PORTABLE_RESTORE_OFFLINE_INDEX_PATH) {
			addUniqueIssue(issues, {
				level: 'skipped',
				code: 'offline_reader_skipped',
				path: entry.name
			});
			continue;
		}
		if (!referencedPaths.has(key)) {
			addUniqueIssue(issues, {
				level: 'skipped',
				code: 'unreferenced_zip_entry',
				path: entry.name
			});
		}
	}

	const availableEntries = entries.filter((entry) => entry.available);
	const directories = directoryParents(availableEntries.map((entry) => entry.knowledgePath));
	const summary = summarizeInspection(
		entries,
		directories,
		issues,
		bytes.byteLength,
		parsedDirectory.totalUncompressedBytes
	);

	return {
		bytes,
		limits,
		sourceKnowledgeName:
			typeof raw.knowledge_base?.name === 'string' ? raw.knowledge_base.name : '',
		sourceKnowledgeId: typeof raw.knowledge_base?.id === 'string' ? raw.knowledge_base.id : '',
		exportedAt: typeof raw.exported_at === 'string' ? raw.exported_at : '',
		manifest: manifestRaw as PortableExportManifest,
		entries,
		directories,
		issues,
		summary
	};
};

// ── Restore planning and execution ──────────────────────────────────────────

export type PortableRestoreConflictStrategy = 'skip' | 'copy';

export type PortableRestoreOperation = {
	key: string;
	kind: PortableRestoreEntryKind;
	origin: PortableRestoreEntryOrigin;
	archivePath: string;
	targetPath: string;
	directoryPath: string;
	filename: string;
	contentType: string | null;
	originalFileId: string;
	renamedFrom?: string;
};

export type PortableRestoreSkippedOperation = {
	key: string;
	kind: PortableRestoreEntryKind;
	archivePath: string;
	targetPath: string;
	reason: string;
};

export type PortableRestorePlan = {
	inspection: PortableArchiveInspection;
	operations: PortableRestoreOperation[];
	skippedOperations: PortableRestoreSkippedOperation[];
	directories: string[];
	reuseUrls: Record<string, string>;
	issues: PortableRestoreIssue[];
	blockers: PortableRestoreIssue[];
	strategy: PortableRestoreConflictStrategy;
	summary: PortableRestoreSummary;
};

export const samePortablePath = (a: string, b: string): boolean =>
	normalizedPathKey(a) === normalizedPathKey(b);

const allocateCopiedKnowledgePath = (path: string, usedLower: Set<string>): string => {
	const slash = path.lastIndexOf('/');
	const dir = slash === -1 ? '' : path.slice(0, slash + 1);
	const base = slash === -1 ? path : path.slice(slash + 1);
	const dot = base.lastIndexOf('.');
	const ext = dot > 0 ? base.slice(dot) : '';
	const stem = dot > 0 ? base.slice(0, dot) : base;
	for (let suffix = 1; suffix < 100000; suffix++) {
		const candidate = `${dir}${stem}${suffix === 1 ? ' (copy)' : ` (copy ${suffix})`}${ext}`;
		if (!usedLower.has(normalizedPathKey(candidate))) {
			usedLower.add(normalizedPathKey(candidate));
			return candidate;
		}
	}
	const fallback = `${dir}${stem} (copy ${Date.now()})${ext}`;
	usedLower.add(normalizedPathKey(fallback));
	return fallback;
};

export const planPortableRestore = (
	inspection: PortableArchiveInspection,
	options: {
		existingPaths?: Iterable<string>;
		existingFiles?: ReadonlyMap<string, { id?: string | null; has_original?: boolean }>;
		strategy?: PortableRestoreConflictStrategy;
	} = {}
): PortableRestorePlan => {
	const strategy = options.strategy === 'copy' ? 'copy' : 'skip';
	const existingByLower = new Map<string, { id?: string | null; has_original?: boolean }>();
	const usedLower = new Set<string>();
	for (const path of options.existingPaths ?? []) {
		usedLower.add(normalizedPathKey(path));
	}
	if (options.existingFiles) {
		for (const [path, file] of options.existingFiles) {
			usedLower.add(normalizedPathKey(path));
			existingByLower.set(normalizedPathKey(path), file);
		}
	}
	const issues: PortableRestoreIssue[] = [...inspection.issues];
	const blockers = issues.filter((issue) => issue.level === 'blocker');
	const operations: PortableRestoreOperation[] = [];
	const skippedOperations: PortableRestoreSkippedOperation[] = [];
	const reuseUrls: Record<string, string> = {};

	for (const entry of inspection.entries) {
		if (!entry.available) continue;
		const targetKey = normalizedPathKey(entry.knowledgePath);
		const existing = usedLower.has(targetKey) ? existingByLower.get(targetKey) : undefined;
		const conflict = usedLower.has(targetKey);
		let targetPath = entry.knowledgePath;
		if (conflict && strategy === 'skip') {
			skippedOperations.push({
				key: entry.archivePath,
				kind: entry.kind,
				archivePath: entry.archivePath,
				targetPath,
				reason: 'existing_conflict'
			});
			addUniqueIssue(issues, {
				level: 'skipped',
				code: 'existing_conflict_skipped',
				path: targetPath,
				ref: entry.archivePath
			});
			if (existing?.id && existing.has_original !== false && existing.id === entry.originalFileId) {
				reuseUrls[entry.archivePath] = `/api/v1/files/${existing.id}/content`;
			}
			continue;
		}
		if (conflict && strategy === 'copy') {
			targetPath = allocateCopiedKnowledgePath(entry.knowledgePath, usedLower);
			addUniqueIssue(issues, {
				level: 'warning',
				code: 'existing_conflict_copied',
				path: targetPath,
				ref: entry.knowledgePath
			});
		} else {
			usedLower.add(normalizedPathKey(targetPath));
		}
		const filename = targetPath.split('/').pop() || entry.filename;
		const directoryPath = targetPath.split('/').slice(0, -1).join('/');
		operations.push({
			key: entry.archivePath,
			kind: entry.kind,
			origin: entry.origin,
			archivePath: entry.archivePath,
			targetPath,
			directoryPath,
			filename,
			contentType: entry.contentType,
			originalFileId: entry.originalFileId,
			...(targetPath !== entry.knowledgePath ? { renamedFrom: entry.knowledgePath } : {})
		});
	}

	const order: Record<PortableRestoreEntryKind, number> = { image: 0, file: 1, document: 2 };
	operations.sort(
		(a, b) =>
			order[a.kind] - order[b.kind] ||
			a.targetPath.localeCompare(b.targetPath) ||
			a.archivePath.localeCompare(b.archivePath)
	);
	const directories = directoryParents(operations.map((operation) => operation.targetPath));
	const summary = summarizeInspection(
		inspection.entries,
		directories,
		issues,
		inspection.summary.totalInputBytes,
		inspection.summary.totalUncompressedBytes
	);
	return {
		inspection,
		operations,
		skippedOperations,
		directories,
		reuseUrls,
		issues,
		blockers,
		strategy,
		summary
	};
};

export type PortableRestoreDeps = {
	createKnowledgeBase: (
		name: string,
		description: string
	) => Promise<{ id: string; name?: string }>;
	createDirectories: (
		knowledgeId: string,
		directories: string[]
	) => Promise<Record<string, string>>;
	importFile: (knowledgeId: string, input: KnowledgeImportFile) => Promise<KnowledgeImportResult>;
	confirmOperation: (knowledgeId: string, operationId: string) => Promise<KnowledgeImportResult>;
	uploadOriginalFile: (
		knowledgeId: string,
		file: File,
		directoryId: string | null
	) => Promise<{ id: string }>;
	computeFileHash: (file: File) => Promise<string>;
};

export const createPortableRestoreDeps = (token: string): PortableRestoreDeps => ({
	createKnowledgeBase: async (name, description) => {
		const result = await createNewKnowledge(token, name, description, []);
		if (!result || typeof result.id !== 'string' || !result.id) {
			throw new Error('Knowledge base creation was not confirmed');
		}
		return { id: result.id, name: typeof result.name === 'string' ? result.name : name };
	},
	createDirectories: async (knowledgeId, directories) => {
		if (!directories.length) return {};
		const result = await batchCreateKnowledgeDirectories(token, knowledgeId, directories);
		if (!result || typeof result !== 'object') {
			throw new Error('Knowledge directories were not confirmed');
		}
		return result as Record<string, string>;
	},
	importFile: (knowledgeId, input) => importKnowledgeFile(token, knowledgeId, input),
	confirmOperation: (knowledgeId, operationId) =>
		getKnowledgeImportOperation(token, knowledgeId, operationId),
	uploadOriginalFile: async (knowledgeId, file, directoryId) => {
		// Upload as an original attachment (no text extraction/vectorization), then
		// link explicitly. Relying on upload metadata auto-linking runs after
		// processing, so an unsupported or failed extractor leaves the file
		// uploaded but detached from the library.
		const uploaded = await uploadFile(
			token,
			file,
			{
				knowledge_id: knowledgeId,
				directory_id: directoryId
			},
			false,
			false
		);
		if (!uploaded || typeof uploaded.id !== 'string' || !uploaded.id || uploaded.error) {
			throw new Error(
				typeof uploaded?.error === 'string' ? uploaded.error : 'File upload was not confirmed'
			);
		}
		const linked = await addFileToKnowledgeById(
			token,
			knowledgeId,
			uploaded.id,
			directoryId,
			false
		);
		if (!linked) {
			throw new Error('File upload was not linked to the knowledge base');
		}
		return { id: uploaded.id };
	},
	computeFileHash
});

export type PortableRestoreTarget =
	| { mode: 'new'; name: string; description?: string }
	| { mode: 'existing'; knowledgeId: string; name?: string };

export type PortableRestoreCompletedEntry = {
	key: string;
	kind: PortableRestoreEntryKind;
	archivePath: string;
	targetPath: string;
	fileId: string;
	url: string;
	operationId?: string;
};

export type PortableRestoreFailedEntry = {
	key: string;
	kind: PortableRestoreEntryKind;
	archivePath: string;
	targetPath: string;
	stage: string;
	reason: string;
	retryable: boolean;
	operationId?: string;
	pendingOperationId?: string;
};

export type PortableRestoreResume = {
	knowledgeId: string;
	knowledgeName: string;
	completed: Record<string, PortableRestoreCompletedEntry>;
	pendingOperations: Record<string, string>;
};

export type PortableRestoreProgress = {
	phase: 'preparing' | 'directories' | 'images' | 'files' | 'documents' | 'completed';
	processed: number;
	total: number;
	current?: string;
};

export type PortableRestoreReport = {
	status: 'completed' | 'completed_with_errors' | 'failed' | 'cancelled';
	knowledgeId: string | null;
	knowledgeName: string;
	targetMode: 'new' | 'existing' | 'resume';
	createdKnowledgeBase: boolean;
	directoriesPrepared: number;
	succeeded: PortableRestoreCompletedEntry[];
	skipped: PortableRestoreSkippedOperation[];
	failed: PortableRestoreFailedEntry[];
	pending: string[];
	issues: PortableRestoreIssue[];
	fatalError: string | null;
	fatalStage: string | null;
	resume: PortableRestoreResume | null;
	startedAt: number;
	finishedAt: number;
};

export type PortableRestoreArgs = {
	plan: PortableRestorePlan;
	target: PortableRestoreTarget;
	deps: PortableRestoreDeps;
	resume?: PortableRestoreResume | null;
	shouldCancel?: () => boolean;
	onProgress?: (progress: PortableRestoreProgress) => void;
};

const bytesToBlobPart = (bytes: Uint8Array): ArrayBuffer => {
	const copy = new Uint8Array(bytes.byteLength);
	copy.set(bytes);
	return copy.buffer;
};

const isUnconfirmedImportError = (error: unknown): boolean =>
	error instanceof KnowledgeImportError
		? error.unconfirmed
		: !!(error && typeof error === 'object' && (error as { unconfirmed?: unknown }).unconfirmed);

const importErrorStage = (error: unknown, fallback = 'upload'): string => {
	if (error instanceof KnowledgeImportError && error.stage) return error.stage;
	if (error && typeof error === 'object') {
		const stage = (error as { stage?: unknown }).stage;
		if (typeof stage === 'string' && stage) return stage;
	}
	return fallback;
};

const resultMatchesImport = (
	result: KnowledgeImportResult | null | undefined,
	input: KnowledgeImportFile
): result is KnowledgeImportResult =>
	!!result &&
	result.status === 'completed' &&
	result.operation_id === input.operationId &&
	result.source_path === input.sourcePath &&
	result.directory_id === input.directoryId &&
	result.indexed === (input.kind === 'markdown') &&
	typeof result.file_id === 'string' &&
	!!result.file_id;

const readZipEntryBytes = async (
	zip: JSZip,
	archivePath: string,
	limits: PortableRestoreLimits,
	readBudget: { total: number }
): Promise<Uint8Array> => {
	const zipEntry = zip.file(archivePath);
	if (!zipEntry) throw new Error(`ZIP entry is missing: ${archivePath}`);
	const bytes = await zipEntry.async('uint8array');
	if (bytes.byteLength > limits.maxFileBytes) {
		throw new Error(`ZIP entry exceeds the file size limit: ${archivePath}`);
	}
	readBudget.total += bytes.byteLength;
	if (readBudget.total > limits.maxTotalUncompressedBytes) {
		throw new Error('ZIP contents exceed the uncompressed size limit');
	}
	return bytes;
};

export type RewrittenRestoredMarkdown = {
	content: string;
	unresolved: Array<{ ref: string; path: string | null; code: string }>;
	external: string[];
};

const isExternalDestination = (rawDest: string): boolean => {
	const raw = String(rawDest ?? '')
		.trim()
		.replace(/^<|>$/g, '')
		.trim();
	if (!raw) return false;
	if (isExternalReference(raw)) return true;
	const decoded = safeDecode(raw);
	if (isExternalReference(decoded)) return true;
	return (
		/^(?:data|blob|javascript|file):/i.test(raw.trim()) ||
		/^(?:data|blob|javascript|file):/i.test(decoded.trim())
	);
};

const resolvePackageReference = (docArchivePath: string, rawDest: string): string | null => {
	let value = String(rawDest ?? '').trim();
	if (value.startsWith('<') && value.endsWith('>')) value = value.slice(1, -1).trim();
	value = value.replace(/\\([\\()<> ])/g, '$1');
	const cut = value.search(/[?#]/);
	if (cut !== -1) value = value.slice(0, cut);
	value = safeDecode(value).replace(/\\/g, '/');
	if (
		!value ||
		value.startsWith('/') ||
		// eslint-disable-next-line no-control-regex
		/[\u0000-\u001f\u007f]/.test(value) ||
		isExternalReference(value)
	) {
		return null;
	}
	const baseParts = docArchivePath.split('/');
	baseParts.pop();
	const parts = baseParts.concat(value.split('/'));
	const resolved: string[] = [];
	for (const part of parts) {
		if (!part || part === '.') continue;
		if (part === '..') {
			if (!resolved.length) return null;
			resolved.pop();
			continue;
		}
		resolved.push(part);
	}
	return resolved.join('/');
};

/**
 * Rewrite only package-internal image destinations to their newly uploaded
 * file URLs. External URLs, data/blob URLs, code blocks and unresolved refs
 * stay byte-for-byte untouched; nothing is fetched by this function.
 */
export const rewriteRestoredMarkdown = (
	content: string,
	docArchivePath: string,
	urlByArchivePath: ReadonlyMap<string, string>,
	knownArchivePaths: ReadonlySet<string> = new Set()
): RewrittenRestoredMarkdown => {
	const unresolved: RewrittenRestoredMarkdown['unresolved'] = [];
	const external: string[] = [];
	const rewritten = rewriteImageDestinations(content, (destination) => {
		const rawDest = destination.rawDest;
		if (isExternalDestination(rawDest)) {
			external.push(rawDest);
			return null;
		}
		const resolved = resolvePackageReference(docArchivePath, rawDest);
		if (!resolved) {
			unresolved.push({ ref: rawDest, path: null, code: 'unsafe_image_reference' });
			return null;
		}
		const url = urlByArchivePath.get(resolved);
		if (url) return url;
		if (isPortableReservedMetadataPath(resolved)) {
			unresolved.push({ ref: rawDest, path: resolved, code: 'reserved_metadata_reference' });
			return null;
		}
		unresolved.push({
			ref: rawDest,
			path: resolved,
			code: knownArchivePaths.has(resolved) ? 'image_not_restored' : 'missing_image_file'
		});
		return null;
	});
	return { content: rewritten.content, unresolved, external };
};

const buildRestoreIndexText = (content: string, targetDirectory: string): string =>
	rewriteImageRefs(
		content,
		(ref, path) => ({
			form: 'text' as const,
			text:
				ref.alt?.trim() && !/(?:https?:|data:|\/api\/v1\/files\/|[/\\])/i.test(ref.alt)
					? ref.alt.trim().slice(0, 120)
					: knowledgeImageMarker(path || 'image')
		}),
		{ mdDir: targetDirectory }
	).content;

const newOperationId = (): string => {
	const fromCrypto = globalThis.crypto?.randomUUID?.();
	return typeof fromCrypto === 'string' && fromCrypto ? fromCrypto : uuidv4();
};

export const restorePortableArchive = async (
	args: PortableRestoreArgs
): Promise<PortableRestoreReport> => {
	const { plan, target, deps, shouldCancel, onProgress } = args;
	const startedAt = Date.now();
	const inspection = plan.inspection;
	if (plan.blockers.length) throw new PortableRestoreBlockedError(plan.blockers);

	const baseReport = (): PortableRestoreReport => ({
		status: 'failed',
		knowledgeId: null,
		knowledgeName: '',
		targetMode: args.resume ? 'resume' : target.mode,
		createdKnowledgeBase: false,
		directoriesPrepared: 0,
		succeeded: [],
		skipped: [...plan.skippedOperations],
		failed: [],
		pending: [],
		issues: [...plan.issues],
		fatalError: null,
		fatalStage: null,
		resume: null,
		startedAt,
		finishedAt: startedAt
	});
	const report = baseReport();
	const completed: Record<string, PortableRestoreCompletedEntry> = {};
	const pendingOperations: Record<string, string> = {};
	const urlByArchivePath = new Map<string, string>();
	const issues = report.issues;
	const addIssue = (issue: PortableRestoreIssue) => addUniqueIssue(issues, issue);

	if (args.resume) {
		for (const [key, entry] of Object.entries(args.resume.completed)) {
			completed[key] = entry;
			if (entry.url) urlByArchivePath.set(entry.archivePath, entry.url);
		}
		for (const [key, operationId] of Object.entries(args.resume.pendingOperations)) {
			pendingOperations[key] = operationId;
		}
	}
	for (const [archivePath, url] of Object.entries(plan.reuseUrls)) {
		if (!urlByArchivePath.has(archivePath)) urlByArchivePath.set(archivePath, url);
	}

	let knowledgeId: string | null = args.resume?.knowledgeId || null;
	let knowledgeName = args.resume?.knowledgeName || '';
	let createdKnowledgeBase = false;

	const finish = (): PortableRestoreReport => {
		report.knowledgeId = knowledgeId;
		report.knowledgeName = knowledgeName;
		report.createdKnowledgeBase = createdKnowledgeBase;
		report.succeeded = Object.values(completed).sort(
			(a, b) =>
				a.targetPath.localeCompare(b.targetPath) || a.archivePath.localeCompare(b.archivePath)
		);
		report.resume =
			knowledgeId !== null
				? {
						knowledgeId,
						knowledgeName,
						completed: { ...completed },
						pendingOperations: { ...pendingOperations }
					}
				: null;
		report.finishedAt = Date.now();
		return report;
	};

	try {
		if (!knowledgeId) {
			if (target.mode === 'new') {
				const name = target.name.trim() || '已还原知识库';
				const created = await deps.createKnowledgeBase(name, target.description ?? '');
				if (!created || typeof created.id !== 'string' || !created.id) {
					throw new Error('Knowledge base creation was not confirmed');
				}
				knowledgeId = created.id;
				knowledgeName = created.name || name;
				createdKnowledgeBase = true;
			} else if (target.mode === 'existing') {
				knowledgeId = target.knowledgeId;
				knowledgeName = target.name || target.knowledgeId;
			} else {
				throw new Error('A restore target is required');
			}
		} else if (!knowledgeName) {
			knowledgeName =
				(target.mode === 'existing' && target.name) ||
				(target.mode === 'new' && target.name) ||
				knowledgeId;
		}
	} catch (error) {
		report.status = 'failed';
		report.fatalStage = 'target';
		report.fatalError = errorMessage(error);
		return finish();
	}

	const totalOperations = plan.operations.length;
	let processed = 0;
	const emitProgress = (phase: PortableRestoreProgress['phase'], current?: string) => {
		onProgress?.({ phase, processed, total: totalOperations, current });
	};
	emitProgress('preparing');

	let directoryIds: Record<string, string>;
	try {
		emitProgress('directories');
		directoryIds = plan.directories.length
			? await deps.createDirectories(knowledgeId, plan.directories)
			: {};
		if (!directoryIds || typeof directoryIds !== 'object') {
			throw new Error('Knowledge directories were not confirmed');
		}
		report.directoriesPrepared = plan.directories.length;
	} catch (error) {
		report.status = 'failed';
		report.fatalStage = 'directories';
		report.fatalError = errorMessage(error);
		report.pending = plan.operations.filter((op) => !completed[op.key]).map((op) => op.archivePath);
		return finish();
	}

	let zip: JSZip;
	try {
		zip = await JSZip.loadAsync(inspection.bytes);
	} catch (error) {
		report.status = 'failed';
		report.fatalStage = 'archive';
		report.fatalError = errorMessage(error);
		report.pending = plan.operations.filter((op) => !completed[op.key]).map((op) => op.archivePath);
		return finish();
	}

	const knownArchivePaths = new Set(inspection.entries.map((entry) => entry.archivePath));
	const skippedByArchivePath = new Map(
		plan.skippedOperations.map((operation) => [operation.archivePath, operation])
	);
	const readBudget = { total: 0 };
	const resolveDirectoryId = (directoryPath: string): string | null => {
		if (!directoryPath) return null;
		const id = directoryIds[directoryPath];
		if (!id) throw new Error(`Directory was not confirmed: ${directoryPath}`);
		return id;
	};

	const submitImport = async (
		input: KnowledgeImportFile,
		options: { pendingOperationId?: string } = {}
	): Promise<string> => {
		const operationId = options.pendingOperationId || input.operationId;
		if (options.pendingOperationId) {
			let confirmed: KnowledgeImportResult;
			try {
				confirmed = await deps.confirmOperation(knowledgeId!, operationId);
			} catch (confirmError) {
				throw Object.assign(
					confirmError instanceof Error ? confirmError : new Error(errorMessage(confirmError)),
					{ stage: 'confirmation', operationId, pendingOperationId: operationId }
				);
			}
			if (!resultMatchesImport(confirmed, { ...input, operationId })) {
				throw Object.assign(new Error('Import operation could not be confirmed'), {
					stage: 'confirmation',
					operationId,
					pendingOperationId: operationId
				});
			}
			return confirmed.file_id;
		}
		const request: KnowledgeImportFile = { ...input, operationId };
		let result: KnowledgeImportResult;
		try {
			result = await deps.importFile(knowledgeId!, request);
		} catch (error) {
			if (!isUnconfirmedImportError(error)) throw error;
			try {
				result = await deps.confirmOperation(knowledgeId!, operationId);
			} catch (confirmError) {
				throw Object.assign(
					confirmError instanceof Error ? confirmError : new Error(errorMessage(confirmError)),
					{
						stage: 'confirmation',
						operationId: request.operationId,
						pendingOperationId: request.operationId
					}
				);
			}
		}
		if (!resultMatchesImport(result, request)) {
			throw Object.assign(new Error('Import result was not confirmed'), {
				stage: 'confirmation',
				operationId: request.operationId,
				pendingOperationId: request.operationId
			});
		}
		return result.file_id;
	};

	const processOperation = async (operation: PortableRestoreOperation): Promise<void> => {
		if (completed[operation.key]) return;
		const bytes = await readZipEntryBytes(
			zip,
			operation.archivePath,
			inspection.limits,
			readBudget
		);
		const directoryId = resolveDirectoryId(operation.directoryPath);
		const contentType = operation.contentType || mimeForFilename(operation.filename, null);

		if (operation.kind === 'document') {
			let source: string;
			try {
				source = utf8Decoder().decode(bytes);
			} catch {
				throw Object.assign(new Error('Markdown document is not valid UTF-8'), {
					stage: 'read'
				});
			}
			const rewritten = rewriteRestoredMarkdown(
				source,
				operation.archivePath,
				urlByArchivePath,
				knownArchivePaths
			);
			for (const unresolved of rewritten.unresolved) {
				addIssue({
					level: 'missing',
					code: unresolved.code,
					path: operation.archivePath,
					ref: unresolved.ref
				});
			}
			for (const external of [...new Set(rewritten.external)]) {
				addIssue({
					level: 'limited',
					code: 'external_reference',
					path: operation.archivePath,
					ref: external
				});
			}
			const conflictingRefs = rewritten.unresolved.filter(
				(unresolved) =>
					unresolved.code === 'image_not_restored' &&
					!!unresolved.path &&
					skippedByArchivePath.has(unresolved.path)
			);
			if (conflictingRefs.length > 0) {
				// A same-name existing file with different content was skipped. Importing
				// this document with the package-relative path would let the existing
				// library file resolve as its image, pairing the text with wrong bytes.
				const reasons = conflictingRefs.map(
					(unresolved) =>
						`${unresolved.ref} -> ${skippedByArchivePath.get(unresolved.path!)?.targetPath}`
				);
				report.skipped.push({
					key: operation.key,
					kind: operation.kind,
					archivePath: operation.archivePath,
					targetPath: operation.targetPath,
					reason: 'conflicting_image_dependency'
				});
				for (const unresolved of conflictingRefs) {
					addIssue({
						level: 'skipped',
						code: 'conflicting_image_dependency',
						path: operation.archivePath,
						ref: unresolved.ref,
						detail: reasons.join('; ')
					});
				}
				return;
			}
			const file = new File([rewritten.content], operation.filename, { type: 'text/markdown' });
			const indexText =
				buildRestoreIndexText(rewritten.content, operation.directoryPath).trim() ||
				operation.filename;
			const input: KnowledgeImportFile = {
				file,
				kind: 'markdown',
				directoryId,
				sourcePath: operation.targetPath,
				sourceHash: await deps.computeFileHash(file),
				operationId: pendingOperations[operation.key] || newOperationId(),
				indexText
			};
			const pendingOperationId = pendingOperations[operation.key];
			const fileId = await submitImport(input, {
				...(pendingOperationId ? { pendingOperationId } : {})
			});
			const url = `/api/v1/files/${fileId}/content`;
			completed[operation.key] = {
				key: operation.key,
				kind: operation.kind,
				archivePath: operation.archivePath,
				targetPath: operation.targetPath,
				fileId,
				url,
				operationId: input.operationId
			};
			urlByArchivePath.set(operation.archivePath, url);
			delete pendingOperations[operation.key];
			return;
		}

		const file = new File([bytesToBlobPart(bytes)], operation.filename, { type: contentType });
		if (operation.kind === 'image') {
			const input: KnowledgeImportFile = {
				file,
				kind: 'image',
				directoryId,
				sourcePath: operation.targetPath,
				sourceHash: await deps.computeFileHash(file),
				operationId: pendingOperations[operation.key] || newOperationId()
			};
			const pendingOperationId = pendingOperations[operation.key];
			const fileId = await submitImport(input, {
				...(pendingOperationId ? { pendingOperationId } : {})
			});
			const url = `/api/v1/files/${fileId}/content`;
			completed[operation.key] = {
				key: operation.key,
				kind: operation.kind,
				archivePath: operation.archivePath,
				targetPath: operation.targetPath,
				fileId,
				url,
				operationId: input.operationId
			};
			urlByArchivePath.set(operation.archivePath, url);
			delete pendingOperations[operation.key];
			return;
		}

		const uploaded = await deps.uploadOriginalFile(knowledgeId!, file, directoryId);
		if (!uploaded || typeof uploaded.id !== 'string' || !uploaded.id) {
			throw Object.assign(new Error('File upload was not confirmed'), { stage: 'upload' });
		}
		const url = `/api/v1/files/${uploaded.id}/content`;
		completed[operation.key] = {
			key: operation.key,
			kind: operation.kind,
			archivePath: operation.archivePath,
			targetPath: operation.targetPath,
			fileId: uploaded.id,
			url
		};
		urlByArchivePath.set(operation.archivePath, url);
	};

	let cancelled = false;
	for (const operation of plan.operations) {
		if (completed[operation.key]) continue;
		if (shouldCancel?.()) {
			cancelled = true;
			report.pending = plan.operations
				.filter((item) => !completed[item.key])
				.map((item) => item.archivePath);
			break;
		}
		const phase: PortableRestoreProgress['phase'] =
			operation.kind === 'image' ? 'images' : operation.kind === 'file' ? 'files' : 'documents';
		emitProgress(phase, operation.targetPath);
		try {
			await processOperation(operation);
		} catch (error) {
			const pendingOperationId =
				error && typeof error === 'object'
					? (error as { pendingOperationId?: unknown }).pendingOperationId
					: undefined;
			const operationId =
				error && typeof error === 'object'
					? (error as { operationId?: unknown }).operationId
					: undefined;
			const pendingId = typeof pendingOperationId === 'string' ? pendingOperationId : undefined;
			const entry: PortableRestoreFailedEntry = {
				key: operation.key,
				kind: operation.kind,
				archivePath: operation.archivePath,
				targetPath: operation.targetPath,
				stage: importErrorStage(error, operation.kind === 'file' ? 'upload' : 'operation'),
				reason: errorMessage(error),
				retryable: true,
				...(typeof operationId === 'string' ? { operationId } : {}),
				...(pendingId ? { pendingOperationId: pendingId } : {})
			};
			report.failed.push(entry);
			if (pendingId) pendingOperations[operation.key] = pendingId;
			else delete pendingOperations[operation.key];
		}
		processed++;
		emitProgress(phase, operation.targetPath);
	}

	emitProgress('completed');
	const hasBlockingUnresolved = issues.some(
		(issue) => issue.level === 'missing' || issue.level === 'limited'
	);
	const hasSkippedDependencies = report.skipped.some(
		(operation) => operation.reason === 'conflicting_image_dependency'
	);
	if (cancelled) {
		report.status = 'cancelled';
	} else if (report.fatalError) {
		report.status = 'failed';
	} else if (report.failed.length > 0) {
		report.status = Object.keys(completed).length > 0 ? 'completed_with_errors' : 'failed';
	} else if (hasBlockingUnresolved || hasSkippedDependencies) {
		report.status = 'completed_with_errors';
	} else {
		report.status = 'completed';
	}
	return finish();
};
