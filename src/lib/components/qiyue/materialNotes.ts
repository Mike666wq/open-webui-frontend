/**
 * 栖页 · 读资料 → 关联笔记 → 返回原资料
 *
 * Pure helpers for the material (knowledge file) → note → material loop.
 *
 * Privacy / permission rules:
 * - URLs carry only knowledge/file ids; the filename is never put in a URL.
 * - A new source note starts with a neutral title; the filename is never copied
 *   into the shared note title or into shared note metadata.
 * - No material locator is written into note meta; the server-owned
 *   note↔knowledge link remains the source of truth.
 * - The exact return location is kept per account in local storage and verified
 *   against the server link API before being presented as a file association.
 * - Returning always navigates to the normal knowledge reader route, where the
 *   route/API permission checks run again.
 */

import { knowledgeFileHref, noteHref, normalizeTimestampMs, type HomeStorage } from './homeData';

export const MATERIAL_RETURN_PARAM_SOURCE = 'qy_from';
export const MATERIAL_RETURN_SOURCE_VALUE = 'material';
export const MATERIAL_RETURN_PARAM_KNOWLEDGE = 'qy_knowledge';
export const MATERIAL_RETURN_PARAM_FILE = 'qy_file';

export const MATERIAL_RETURN_STORAGE_PREFIX = 'owui:material-note-return:v1:';
export const MATERIAL_FILE_NOTE_STORAGE_PREFIX = 'owui:material-file-note:v1:';
export const DEFAULT_SOURCE_NOTE_TITLE = 'New Note';

const MATERIAL_RETURN_LIMIT = 60;
const MATERIAL_FILE_NOTE_LIMIT = 80;
const MAX_FILENAME_LENGTH = 240;
const MAX_TITLE_LENGTH = 240;

export type MaterialRef = {
	knowledgeId: string;
	fileId: string;
	fileName: string;
};

export type MaterialLinkedNote = {
	noteId: string;
	title: string;
	href: string;
	canOpen: boolean;
	updatedAt: number;
	linkedAt: number;
};

export type MaterialLinkedNotesPage = {
	notes: MaterialLinkedNote[];
	total: number;
	hasMore: boolean;
};

export type WritableNoteOption = {
	noteId: string;
	title: string;
	updatedAt: number;
};

export type MaterialSourceNote = {
	noteId: string;
};

export type MaterialFileNoteRecord = {
	knowledgeId: string;
	fileId: string;
	noteId: string;
	updatedAt: number;
};

export type NewSourceNotePayload = {
	title: string;
	data: { content: { json: null; html: string; md: string } };
	meta: null;
	folder_id: null;
	access_grants: [];
};

type MaterialRefInput =
	| {
			knowledgeId?: unknown;
			fileId?: unknown;
			fileName?: unknown;
			knowledge_id?: unknown;
			file_id?: unknown;
			filename?: unknown;
			file_name?: unknown;
	  }
	| null
	| undefined;

const clampText = (value: unknown, max: number): string => {
	if (typeof value !== 'string') return '';
	return value.trim().slice(0, max);
};

export const normalizeMaterialRef = (input: MaterialRefInput): MaterialRef | null => {
	if (!input || typeof input !== 'object') return null;
	const knowledgeId = String(input.knowledgeId ?? input.knowledge_id ?? '').trim();
	const fileId = String(input.fileId ?? input.file_id ?? '').trim();
	if (!knowledgeId || !fileId) return null;
	const fileName = clampText(
		input.fileName ?? input.filename ?? input.file_name ?? '',
		MAX_FILENAME_LENGTH
	);
	return { knowledgeId, fileId, fileName };
};

/**
 * Reads the real source note from a knowledge file's server metadata.
 *
 * Only note snapshots created by the workspace loop carry
 * `{ source: 'note_knowledge', note_id }`; anything else is not a source note
 * and must stay unlinked rather than guessing.
 */
export const sourceNoteOfFile = (
	file: { meta?: Record<string, any> | null } | null | undefined
): MaterialSourceNote | null => {
	const meta = file && typeof file === 'object' ? file.meta : null;
	if (!meta || typeof meta !== 'object') return null;
	if (meta.source !== 'note_knowledge') return null;
	const noteId = typeof meta.note_id === 'string' ? meta.note_id.trim() : '';
	return noteId ? { noteId } : null;
};

/**
 * URL return context carries ids only. Never add the filename here: URLs are
 * shared/copied easily and would expose a source name to another account.
 */
export const materialReturnParams = (
	ref: MaterialRef | MaterialRefInput
): URLSearchParams | null => {
	const normalized = normalizeMaterialRef(ref as MaterialRefInput);
	if (!normalized) return null;
	const params = new URLSearchParams();
	params.set(MATERIAL_RETURN_PARAM_SOURCE, MATERIAL_RETURN_SOURCE_VALUE);
	params.set(MATERIAL_RETURN_PARAM_KNOWLEDGE, normalized.knowledgeId);
	params.set(MATERIAL_RETURN_PARAM_FILE, normalized.fileId);
	return params;
};

const toSearchParams = (
	input: URLSearchParams | string | null | undefined
): URLSearchParams | null => {
	if (!input) return null;
	if (input instanceof URLSearchParams) return input;
	if (typeof input === 'string') {
		const value = input.startsWith('?') ? input.slice(1) : input;
		return new URLSearchParams(value);
	}
	return null;
};

/**
 * Parses only the ids. Legacy/hand-written `qy_file_name` is ignored on
 * purpose so another account cannot inject a source filename through a URL.
 */
export const parseMaterialReturnParams = (
	input: URLSearchParams | string | null | undefined
): MaterialRef | null => {
	const params = toSearchParams(input);
	if (!params) return null;
	if (params.get(MATERIAL_RETURN_PARAM_SOURCE) !== MATERIAL_RETURN_SOURCE_VALUE) return null;
	return normalizeMaterialRef({
		knowledgeId: params.get(MATERIAL_RETURN_PARAM_KNOWLEDGE),
		fileId: params.get(MATERIAL_RETURN_PARAM_FILE),
		fileName: ''
	});
};

/**
 * Deep link to the exact knowledge file. This matches `Browser.svelte`'s
 * `?file=` deep link and the existing `knowledge:<user>:<fileId>` reading key,
 * so returning restores the reader's existing reading position. Opening the
 * route runs the normal knowledge/document permission checks again.
 */
export const materialReturnHref = (ref: MaterialRef | MaterialRefInput): string | null => {
	const normalized = normalizeMaterialRef(ref as MaterialRefInput);
	if (!normalized) return null;
	return knowledgeFileHref(normalized.knowledgeId, normalized.fileId);
};

/** Opens an existing note route while carrying only the exact material ids. */
export const noteHrefWithReturn = (
	noteId: unknown,
	ref: MaterialRef | MaterialRefInput,
	pageId?: unknown
): string => {
	const base = noteHref(noteId, pageId);
	const params = materialReturnParams(ref);
	if (!params) return base;
	return `${base}${base.includes('?') ? '&' : '?'}${params.toString()}`;
};

/**
 * Payload for explicitly creating a blank source note.
 *
 * The body is always empty: creating a source note never copies or sends the
 * material text. The title is either the user-entered title or a neutral
 * default — never the material filename — and no material metadata is put in
 * shared note meta. Linking happens afterwards through the existing
 * note↔knowledge link endpoint.
 */
export const buildNewSourceNotePayload = (input: {
	ref: MaterialRef | MaterialRefInput;
	title?: string | null;
}): NewSourceNotePayload | null => {
	const ref = normalizeMaterialRef(input?.ref);
	if (!ref) return null;
	const requested = typeof input?.title === 'string' ? input.title.trim() : '';
	const title = (requested || DEFAULT_SOURCE_NOTE_TITLE).slice(0, MAX_TITLE_LENGTH);
	return {
		title,
		data: { content: { json: null, html: '', md: '' } },
		meta: null,
		folder_id: null,
		access_grants: []
	};
};

const safeNoteHref = (value: unknown, noteId: string): string => {
	if (
		typeof value === 'string' &&
		value.startsWith('/notes/') &&
		!value.startsWith('//') &&
		!value.includes('\\')
	) {
		return value;
	}
	return noteHref(noteId);
};

export const normalizeLinkedNotesPayload = (response: any): MaterialLinkedNotesPage => {
	const rawItems = Array.isArray(response?.items) ? response.items : [];
	const seen = new Set<string>();
	const notes: MaterialLinkedNote[] = [];
	for (const item of rawItems) {
		if (!item || typeof item !== 'object') continue;
		const noteId = String(item.note_id ?? item.id ?? '').trim();
		if (!noteId || seen.has(noteId)) continue;
		seen.add(noteId);
		notes.push({
			noteId,
			title: typeof item.title === 'string' ? item.title.trim() : '',
			href: safeNoteHref(item.href, noteId),
			canOpen: item.can_open !== false,
			updatedAt: normalizeTimestampMs(item.updated_at),
			linkedAt: normalizeTimestampMs(item.linked_at)
		});
	}
	const reported =
		typeof response?.total === 'number' && Number.isFinite(response.total)
			? Math.max(response.total, notes.length)
			: notes.length;
	const hasMore =
		typeof response?.has_more === 'boolean' ? response.has_more : notes.length < reported;
	return { notes, total: reported, hasMore };
};

/**
 * Normalises note search results for the picker. Linking requires write access
 * on the note (`linkNoteKnowledge` checks note write + KB read), so notes
 * without explicit `write_access: true` are not offered.
 */
export const normalizeNotePickerPayload = (response: any): WritableNoteOption[] => {
	const rawItems = Array.isArray(response?.items)
		? response.items
		: Array.isArray(response)
			? response
			: [];
	const seen = new Set<string>();
	const notes: WritableNoteOption[] = [];
	for (const item of rawItems) {
		if (!item || typeof item !== 'object') continue;
		const noteId = String(item.id ?? item.note_id ?? '').trim();
		if (!noteId || seen.has(noteId)) continue;
		if (item.write_access !== true) continue;
		seen.add(noteId);
		notes.push({
			noteId,
			title: typeof item.title === 'string' ? item.title.trim() : '',
			updatedAt: normalizeTimestampMs(item.updated_at)
		});
	}
	return notes;
};

/**
 * Verifies a server `getNoteKnowledgeLinks` response still contains an
 * openable link to this knowledge base. A permission-mismatch/unavailable link
 * is not treated as a current-file association.
 */
export const isNoteLinkedToKnowledge = (response: any, knowledgeId: unknown): boolean => {
	const kb = String(knowledgeId ?? '').trim();
	if (!kb) return false;
	const links = Array.isArray(response?.links) ? response.links : [];
	for (const link of links) {
		if (!link || typeof link !== 'object') continue;
		if (String(link.knowledge_id ?? '').trim() !== kb) continue;
		if (link.exists === false || link.can_open === false) continue;
		const state = typeof link.state === 'string' ? link.state.trim() : '';
		if (state) {
			if (state === 'linked') return true;
			continue;
		}
		if (link.can_open === true) return true;
	}
	return false;
};

// ---------------------------------------------------------------------------
// Per-account local return / file association fallback (never shared).
// ---------------------------------------------------------------------------

type StoredMaterialReturn = {
	knowledgeId: string;
	fileId: string;
	fileName: string;
	updatedAt: number;
};

export const materialReturnStorageKey = (userId: string | null | undefined): string => {
	const uid = String(userId ?? '').trim();
	return uid ? `${MATERIAL_RETURN_STORAGE_PREFIX}${encodeURIComponent(uid)}` : '';
};

export const readMaterialReturnMap = (
	storage: HomeStorage | null | undefined,
	userId: string | null | undefined
): Record<string, StoredMaterialReturn> => {
	const key = materialReturnStorageKey(userId);
	if (!storage || typeof storage.getItem !== 'function' || !key) return {};
	try {
		const raw = storage.getItem(key);
		if (!raw) return {};
		const parsed = JSON.parse(raw);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
		const output: Record<string, StoredMaterialReturn> = {};
		for (const [noteId, value] of Object.entries(parsed)) {
			const id = String(noteId ?? '').trim();
			if (!id || !value || typeof value !== 'object') continue;
			const entry = value as Record<string, unknown>;
			const ref = normalizeMaterialRef({
				knowledgeId: entry.knowledgeId ?? entry.knowledge_id,
				fileId: entry.fileId ?? entry.file_id,
				fileName: entry.fileName ?? entry.filename
			});
			if (!ref) continue;
			output[id] = {
				knowledgeId: ref.knowledgeId,
				fileId: ref.fileId,
				fileName: ref.fileName,
				updatedAt: normalizeTimestampMs(entry.updatedAt ?? entry.updated_at)
			};
		}
		return output;
	} catch {
		return {};
	}
};

export const rememberMaterialReturn = (
	storage: HomeStorage | null | undefined,
	userId: string | null | undefined,
	noteId: string | null | undefined,
	ref: MaterialRef | MaterialRefInput,
	now: number = Date.now()
): void => {
	const key = materialReturnStorageKey(userId);
	const id = String(noteId ?? '').trim();
	const normalized = normalizeMaterialRef(ref);
	if (!storage || typeof storage.setItem !== 'function' || !key || !id || !normalized) return;
	const entries = readMaterialReturnMap(storage, userId);
	entries[id] = {
		knowledgeId: normalized.knowledgeId,
		fileId: normalized.fileId,
		fileName: normalized.fileName,
		updatedAt: normalizeTimestampMs(now) || Date.now()
	};
	const trimmed = Object.entries(entries)
		.sort((a, b) => b[1].updatedAt - a[1].updatedAt)
		.slice(0, MATERIAL_RETURN_LIMIT);
	try {
		storage.setItem(key, JSON.stringify(Object.fromEntries(trimmed)));
	} catch {
		// Private mode / quota: linking still works without the local fallback.
	}
};

export const readMaterialReturnForNote = (
	storage: HomeStorage | null | undefined,
	userId: string | null | undefined,
	noteId: string | null | undefined
): MaterialRef | null => {
	const id = String(noteId ?? '').trim();
	if (!id) return null;
	const entry = readMaterialReturnMap(storage, userId)[id];
	if (!entry) return null;
	return normalizeMaterialRef({
		knowledgeId: entry.knowledgeId,
		fileId: entry.fileId,
		fileName: entry.fileName
	});
};

export const materialFileNoteStorageKey = (userId: string | null | undefined): string => {
	const uid = String(userId ?? '').trim();
	return uid ? `${MATERIAL_FILE_NOTE_STORAGE_PREFIX}${encodeURIComponent(uid)}` : '';
};

const materialFileNoteEntryKey = (knowledgeId: string, fileId: string): string =>
	`${encodeURIComponent(knowledgeId)}:${encodeURIComponent(fileId)}`;

export const readMaterialFileNoteMap = (
	storage: HomeStorage | null | undefined,
	userId: string | null | undefined
): Record<string, MaterialFileNoteRecord> => {
	const key = materialFileNoteStorageKey(userId);
	if (!storage || typeof storage.getItem !== 'function' || !key) return {};
	try {
		const raw = storage.getItem(key);
		if (!raw) return {};
		const parsed = JSON.parse(raw);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
		const output: Record<string, MaterialFileNoteRecord> = {};
		for (const value of Object.values(parsed)) {
			if (!value || typeof value !== 'object') continue;
			const entry = value as Record<string, unknown>;
			const ref = normalizeMaterialRef({
				knowledgeId: entry.knowledgeId ?? entry.knowledge_id,
				fileId: entry.fileId ?? entry.file_id
			});
			const noteId = String(entry.noteId ?? entry.note_id ?? '').trim();
			if (!ref || !noteId) continue;
			output[materialFileNoteEntryKey(ref.knowledgeId, ref.fileId)] = {
				knowledgeId: ref.knowledgeId,
				fileId: ref.fileId,
				noteId,
				updatedAt: normalizeTimestampMs(entry.updatedAt ?? entry.updated_at)
			};
		}
		return output;
	} catch {
		return {};
	}
};

export const rememberMaterialFileNote = (
	storage: HomeStorage | null | undefined,
	userId: string | null | undefined,
	noteId: string | null | undefined,
	ref: MaterialRef | MaterialRefInput,
	now: number = Date.now()
): void => {
	const key = materialFileNoteStorageKey(userId);
	const id = String(noteId ?? '').trim();
	const normalized = normalizeMaterialRef(ref);
	if (!storage || typeof storage.setItem !== 'function' || !key || !id || !normalized) return;
	const entries = readMaterialFileNoteMap(storage, userId);
	entries[materialFileNoteEntryKey(normalized.knowledgeId, normalized.fileId)] = {
		knowledgeId: normalized.knowledgeId,
		fileId: normalized.fileId,
		noteId: id,
		updatedAt: normalizeTimestampMs(now) || Date.now()
	};
	const trimmed = Object.entries(entries)
		.sort((a, b) => b[1].updatedAt - a[1].updatedAt)
		.slice(0, MATERIAL_FILE_NOTE_LIMIT);
	try {
		storage.setItem(key, JSON.stringify(Object.fromEntries(trimmed)));
	} catch {
		// Private mode / quota: association still works in the open tab.
	}
};

export const readMaterialFileNote = (
	storage: HomeStorage | null | undefined,
	userId: string | null | undefined,
	knowledgeId: string | null | undefined,
	fileId: string | null | undefined
): MaterialFileNoteRecord | null => {
	const kb = String(knowledgeId ?? '').trim();
	const file = String(fileId ?? '').trim();
	if (!kb || !file) return null;
	const entry = readMaterialFileNoteMap(storage, userId)[materialFileNoteEntryKey(kb, file)];
	if (!entry || entry.knowledgeId !== kb || entry.fileId !== file) return null;
	return entry;
};

export type MaterialReturnResolutionInput = {
	searchParams?: URLSearchParams | string | null;
	storage?: HomeStorage | null;
	userId?: string | null;
	noteId?: string | null;
};

/**
 * Resolves the material a note should return to.
 *
 * Only two sources are trusted:
 * 1) explicit URL ids (permission checks run again when the route opens);
 * 2) this account's local return record.
 *
 * Filenames are never read from URL params or shared note metadata; a query
 * context may only borrow a display name from this account's local record when
 * it points to the same id pair.
 */
export const resolveMaterialReturn = (input: MaterialReturnResolutionInput): MaterialRef | null => {
	const fromQuery = parseMaterialReturnParams(input?.searchParams);
	if (fromQuery) {
		const local = readMaterialReturnForNote(input?.storage, input?.userId, input?.noteId);
		if (
			local &&
			local.knowledgeId === fromQuery.knowledgeId &&
			local.fileId === fromQuery.fileId &&
			local.fileName
		) {
			return { ...fromQuery, fileName: local.fileName };
		}
		return fromQuery;
	}
	return readMaterialReturnForNote(input?.storage, input?.userId, input?.noteId);
};
