import { WEBUI_API_BASE_URL } from '$lib/constants';
import { v4 as uuidv4 } from 'uuid';
import {
	getKnowledgeImportOperation,
	importKnowledgeFile,
	KnowledgeImportError
} from '$lib/apis/knowledge';
import { computeFileHash } from '$lib/utils/hash';

export type DocumentAttachmentStatus =
	| 'ready'
	| 'missing'
	| 'ambiguous'
	| 'external'
	| 'unavailable';

export type KnowledgeDocumentAttachmentStatus = DocumentAttachmentStatus;

export type KnowledgeDocumentAttachment = {
	ref: string;
	file_id: string | null;
	alt: string;
	status: DocumentAttachmentStatus | string;
};

/** Backwards-compatible alias for the document attachment shape. */
export type DocumentAttachment = KnowledgeDocumentAttachment;

export type DocumentHealthIssue = {
	code: string;
	ref: string;
};

export type DocumentHealthItem = {
	file_id: string;
	filename: string;
	issues: DocumentHealthIssue[];
};

export type DocumentHealthResponse = {
	items: DocumentHealthItem[];
	total: number;
};

export type KnowledgeDocument = {
	file_id: string;
	filename: string;
	content: string;
	/** Opaque server version; never parsed or synthesized on the client. */
	version: string;
	attachments: KnowledgeDocumentAttachment[];
	index_state: string | null;
};

export type KnowledgeDocumentVersionSummary = {
	version: string;
	created_at: string | number | null;
};

export type KnowledgeDocumentVersionsResponse = {
	items: KnowledgeDocumentVersionSummary[];
};

export type KnowledgeDocumentDetail = KnowledgeDocument;

export type UploadedKnowledgeDocumentImage = {
	fileId: string;
	file_id: string;
	url: string;
	ref: string;
	filename: string;
	operationId: string;
};

type RequestOptions = {
	signal?: AbortSignal;
};

type JsonRequestOptions = RequestOptions & {
	method?: string;
	body?: unknown;
};

const VALID_ATTACHMENT_STATUSES = new Set<string>([
	'ready',
	'missing',
	'ambiguous',
	'external',
	'unavailable'
]);

const IMAGE_NAME_PATTERN = /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico|tiff?|heic|heif)$/i;

export class KnowledgeDocumentError extends Error {
	constructor(
		message: string,
		public status = 0,
		public detail: unknown = null
	) {
		super(message);
		this.name = 'KnowledgeDocumentError';
	}
}

export class KnowledgeDocumentConflictError extends KnowledgeDocumentError {
	constructor(
		message: string,
		detail: unknown = null,
		public current: KnowledgeDocument | null = null
	) {
		super(message, 409, detail);
		this.name = 'KnowledgeDocumentConflictError';
	}
}

export class KnowledgeDocumentUnavailableError extends KnowledgeDocumentError {
	constructor(message: string, status = 0, detail: unknown = null) {
		super(message, status, detail);
		this.name = 'KnowledgeDocumentUnavailableError';
	}
}

export const isKnowledgeDocumentConflictError = (
	error: unknown
): error is KnowledgeDocumentConflictError =>
	error instanceof KnowledgeDocumentConflictError ||
	(error instanceof Error &&
		(error.name === 'KnowledgeDocumentConflictError' ||
			(error as { status?: unknown }).status === 409));

/**
 * Errors that mean the document service itself is unavailable and the viewer
 * should fall back to the legacy preview with Markdown writes disabled.
 */
export const isFallbackDocumentError = (error: unknown): boolean => {
	if (error instanceof KnowledgeDocumentUnavailableError) return true;
	if (error instanceof TypeError) return true;
	if (error instanceof KnowledgeDocumentError) {
		return [404, 405, 501, 502, 503].includes(error.status);
	}
	const status = (error as { status?: unknown } | null)?.status;
	return typeof status === 'number' && [404, 405, 501, 502, 503].includes(status);
};

const errorMessage = (error: unknown): string =>
	error instanceof Error ? error.message : String(error ?? '');

const isAbortError = (error: unknown, signal?: AbortSignal): boolean =>
	!!signal?.aborted ||
	(error instanceof DOMException && error.name === 'AbortError') ||
	(error instanceof Error && error.name === 'AbortError');

const normalizeAttachment = (raw: unknown): KnowledgeDocumentAttachment | null => {
	if (!raw || typeof raw !== 'object') return null;
	const item = raw as Record<string, unknown>;
	if (typeof item.ref !== 'string') return null;
	const status =
		typeof item.status === 'string' && VALID_ATTACHMENT_STATUSES.has(item.status)
			? item.status
			: 'unavailable';
	return {
		ref: item.ref,
		file_id: typeof item.file_id === 'string' && item.file_id ? item.file_id : null,
		alt: typeof item.alt === 'string' ? item.alt : '',
		status
	};
};

export const normalizeKnowledgeDocument = (
	raw: unknown,
	fallback: { file_id?: string; filename?: string } = {}
): KnowledgeDocument => {
	const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
	const attachments = Array.isArray(source.attachments)
		? source.attachments
				.map(normalizeAttachment)
				.filter((item): item is KnowledgeDocumentAttachment => item !== null)
		: [];
	const version =
		source.version === null || source.version === undefined ? '' : String(source.version);
	return {
		file_id:
			typeof source.file_id === 'string' && source.file_id
				? source.file_id
				: (fallback.file_id ?? ''),
		filename:
			typeof source.filename === 'string' && source.filename
				? source.filename
				: (fallback.filename ?? ''),
		content: typeof source.content === 'string' ? source.content : '',
		version,
		attachments,
		index_state:
			typeof source.index_state === 'string'
				? source.index_state
				: source.index_state === null || source.index_state === undefined
					? null
					: String(source.index_state)
	};
};

const extractErrorPayload = async (
	response: Response
): Promise<{ body: unknown; detail: unknown }> => {
	const body = await response.json().catch(() => null);
	if (!body || typeof body !== 'object') return { body, detail: body };
	const record = body as Record<string, unknown>;
	return {
		body,
		detail: record.detail ?? record.message ?? record.error ?? body
	};
};

const detailMessage = (detail: unknown, status: number): string => {
	if (typeof detail === 'string' && detail.trim()) return detail;
	if (detail && typeof detail === 'object') {
		const record = detail as Record<string, unknown>;
		const text = record.message ?? record.msg ?? record.error ?? record.detail;
		if (typeof text === 'string' && text.trim()) return text;
	}
	return `Request failed (${status})`;
};

const conflictCurrentDocument = (
	detail: unknown,
	body: unknown,
	fallback: { file_id?: string; filename?: string }
): KnowledgeDocument | null => {
	const candidates: unknown[] = [];
	for (const source of [detail, body]) {
		if (!source || typeof source !== 'object') continue;
		const record = source as Record<string, unknown>;
		candidates.push(
			record.current_document,
			record.currentDocument,
			record.document,
			record.current
		);
	}
	for (const candidate of candidates) {
		if (candidate && typeof candidate === 'object') {
			const record = candidate as Record<string, unknown>;
			if (typeof record.content === 'string' || typeof record.version === 'string') {
				return normalizeKnowledgeDocument(candidate, fallback);
			}
		}
	}
	return null;
};

const requestJson = async <T>(
	url: string,
	token: string,
	{ method = 'GET', body, signal }: JsonRequestOptions = {}
): Promise<T> => {
	const headers: Record<string, string> = {
		Accept: 'application/json',
		authorization: `Bearer ${token}`
	};
	if (body !== undefined) headers['Content-Type'] = 'application/json';

	let response: Response;
	try {
		response = await fetch(url, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body),
			signal
		});
	} catch (error) {
		if (isAbortError(error, signal)) throw error;
		throw new KnowledgeDocumentUnavailableError(
			errorMessage(error) || 'Document service unavailable'
		);
	}

	if (!response.ok) {
		const { body: payload, detail } = await extractErrorPayload(response);
		const message = detailMessage(detail, response.status);
		if (response.status === 409) {
			throw new KnowledgeDocumentConflictError(
				message,
				detail,
				conflictCurrentDocument(detail, payload, {})
			);
		}
		if ([404, 405, 501, 502, 503].includes(response.status)) {
			throw new KnowledgeDocumentUnavailableError(message, response.status, detail);
		}
		throw new KnowledgeDocumentError(message, response.status, detail);
	}

	try {
		return (await response.json()) as T;
	} catch {
		throw new KnowledgeDocumentError('Invalid response from document service', response.status);
	}
};

const documentUrl = (knowledgeId: string, fileId: string, suffix = ''): string =>
	`${WEBUI_API_BASE_URL}/knowledge/${encodeURIComponent(knowledgeId)}/documents/${encodeURIComponent(fileId)}${suffix}`;

export const getKnowledgeDocumentsHealth = async (
	token: string,
	knowledgeId: string,
	{ limit = 50, offset = 0, signal }: RequestOptions & { limit?: number; offset?: number } = {}
): Promise<DocumentHealthResponse> => {
	const params = new URLSearchParams();
	params.set('limit', String(Math.max(1, Math.min(200, Math.trunc(limit) || 50))));
	params.set('offset', String(Math.max(0, Math.trunc(offset) || 0)));

	return requestJson<DocumentHealthResponse>(
		`${WEBUI_API_BASE_URL}/knowledge/${encodeURIComponent(knowledgeId)}/documents/health?${params.toString()}`,
		token,
		{ signal }
	);
};

export const getKnowledgeDocument = async (
	token: string,
	knowledgeId: string,
	fileId: string,
	{ signal }: RequestOptions = {}
): Promise<KnowledgeDocument> => {
	const raw = await requestJson<unknown>(documentUrl(knowledgeId, fileId), token, { signal });
	return normalizeKnowledgeDocument(raw, { file_id: fileId });
};

export const saveKnowledgeDocument = async (
	token: string,
	knowledgeId: string,
	fileId: string,
	payload: {
		content: string;
		expectedVersion: string;
		requestId: string;
		signal?: AbortSignal;
	}
): Promise<KnowledgeDocument> => {
	const raw = await requestJson<unknown>(documentUrl(knowledgeId, fileId), token, {
		method: 'PUT',
		body: {
			content: payload.content,
			expected_version: payload.expectedVersion,
			request_id: payload.requestId
		},
		signal: payload.signal
	});
	return normalizeKnowledgeDocument(raw, { file_id: fileId });
};

export const listKnowledgeDocumentVersions = async (
	token: string,
	knowledgeId: string,
	fileId: string,
	{ signal }: RequestOptions = {}
): Promise<KnowledgeDocumentVersionsResponse> => {
	const raw = await requestJson<unknown>(documentUrl(knowledgeId, fileId, '/versions'), token, {
		signal
	});
	const items =
		raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)
			? ((raw as { items: unknown[] }).items ?? [])
			: [];
	const normalized: KnowledgeDocumentVersionSummary[] = [];
	for (const item of items) {
		if (!item || typeof item !== 'object') continue;
		const record = item as Record<string, unknown>;
		if (record.version === null || record.version === undefined) continue;
		const version = String(record.version);
		if (!version) continue;
		const createdAt = record.created_at;
		normalized.push({
			version,
			created_at: typeof createdAt === 'string' || typeof createdAt === 'number' ? createdAt : null
		});
	}
	return { items: normalized };
};

export const getKnowledgeDocumentVersion = async (
	token: string,
	knowledgeId: string,
	fileId: string,
	version: string,
	{ signal }: RequestOptions = {}
): Promise<KnowledgeDocument> => {
	const raw = await requestJson<unknown>(
		documentUrl(knowledgeId, fileId, `/versions/${encodeURIComponent(version)}`),
		token,
		{ signal }
	);
	return normalizeKnowledgeDocument(raw, { file_id: fileId });
};

/** Same-origin URL for an uploaded image; callers must fetch/display it with auth. */
export const knowledgeFileContentUrl = (fileId: string): string =>
	`${WEBUI_API_BASE_URL}/files/${encodeURIComponent(fileId)}/content`;

const isImageUpload = (file: File): boolean =>
	file.type.startsWith('image/') || IMAGE_NAME_PATTERN.test(file.name || '');

const safeImageFilename = (file: File): string => {
	const cleaned = String(file.name || '')
		.replace(/\\/g, '/')
		.split('/')
		.pop()!
		.replace(/[\u0000-\u001f]/g, '')
		.trim();
	return cleaned || 'image.png';
};

const documentStem = (filename: string): string => {
	const base = String(filename || '')
		.replace(/\\/g, '/')
		.split('/')
		.pop()!
		.trim();
	const withoutExt = base.replace(/\.[^./]+$/, '');
	return withoutExt.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'document';
};

const makeOperationId = (): string => {
	const fromCrypto = globalThis.crypto?.randomUUID?.();
	return typeof fromCrypto === 'string' && fromCrypto ? fromCrypto : uuidv4();
};

/**
 * Upload a new document image through the existing v2 knowledge import API.
 * The returned `url` is the authenticated `/api/v1/files/{id}/content`
 * reference stored as Markdown; reading displays it via an authorized blob URL.
 */
export const uploadKnowledgeDocumentImage = async (options: {
	token: string;
	knowledgeId: string;
	file: File;
	documentFilename?: string;
	directoryId?: string | null;
	signal?: AbortSignal;
}): Promise<UploadedKnowledgeDocumentImage> => {
	const { token, knowledgeId, file, documentFilename = '', directoryId = null, signal } = options;
	if (!knowledgeId) throw new Error('Knowledge base id is required');
	if (!file || !isImageUpload(file)) throw new Error('Only image files can be uploaded');

	const safeName = safeImageFilename(file);
	const operationId = makeOperationId();
	const sourcePath = `__document_images__/${documentStem(documentFilename)}/${operationId}-${safeName}`;
	const sourceHash = await computeFileHash(file);
	if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

	let result;
	try {
		result = await importKnowledgeFile(token, knowledgeId, {
			file,
			directoryId: directoryId ?? null,
			sourcePath,
			sourceHash,
			operationId,
			kind: 'image'
		});
	} catch (error) {
		if (error instanceof KnowledgeImportError && error.unconfirmed) {
			try {
				result = await getKnowledgeImportOperation(token, knowledgeId, operationId);
			} catch {
				throw error;
			}
		} else {
			throw error;
		}
	}

	if (
		!result ||
		result.status !== 'completed' ||
		result.operation_id !== operationId ||
		!result.file_id ||
		result.indexed !== false
	) {
		throw new KnowledgeDocumentError(
			'Image upload could not be confirmed',
			result && result.status === 'unconfirmed' ? 503 : 0,
			result ?? null
		);
	}

	const url = knowledgeFileContentUrl(result.file_id);
	return {
		fileId: result.file_id,
		file_id: result.file_id,
		url,
		ref: url,
		filename: safeName,
		operationId
	};
};

export type KnowledgeDirectoryListing = {
	items: Array<{
		id: string;
		filename?: string;
		name?: string;
		directory_id?: string | null;
		directory_path?: string;
		meta?: Record<string, unknown>;
		data?: Record<string, unknown>;
	}>;
	directories: Array<{ id: string; name: string; parent_id?: string | null }>;
	total: number;
};

export const listKnowledgeDirectoryFiles = async (
	token: string,
	knowledgeId: string,
	{
		directoryId = null,
		page = 1,
		signal
	}: RequestOptions & { directoryId?: string | null; page?: number } = {}
): Promise<KnowledgeDirectoryListing> => {
	const params = new URLSearchParams();
	params.set('page', String(Math.max(1, Math.trunc(page) || 1)));
	params.set('directory_id', directoryId ?? '');
	params.set('order_by', 'name');
	params.set('direction', 'asc');

	return requestJson<KnowledgeDirectoryListing>(
		`${WEBUI_API_BASE_URL}/knowledge/${encodeURIComponent(knowledgeId)}/files?${params.toString()}`,
		token,
		{ signal }
	);
};
