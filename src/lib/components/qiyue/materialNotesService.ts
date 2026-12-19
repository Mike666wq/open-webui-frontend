/**
 * 栖页 · 资料与笔记联动 API 编排
 *
 * Uses only existing note / knowledge / file endpoints:
 * - linking: `POST /notes/{noteId}/knowledge/{knowledgeId}/link`
 * - reverse list: `GET /notes/knowledge/{knowledgeId}/linked-notes`
 * - link verification: `GET /notes/{noteId}/knowledge/links`
 * - notes: existing create/search endpoints
 * - file meta probe: `GET /files/{id}` (permission-checked)
 *
 * It deliberately does NOT call snapshot sync, upload, or note body/meta
 * updates: creating a source note sends an empty body and no metadata, and
 * linking an existing note only calls the server link endpoint. The exact file
 * return location is kept per account in local storage; a file→note
 * association is only shown after the server confirms the note is still linked.
 */

import { getFileById } from '$lib/apis/files';
import {
	createNewNote,
	getKnowledgeLinkedNotes,
	getNoteKnowledgeLinks,
	linkNoteKnowledge,
	searchNotes
} from '$lib/apis/notes';
import { describeApiError } from '$lib/utils/api-error';
import type { HomeStorage } from './homeData';
import {
	buildNewSourceNotePayload,
	isNoteLinkedToKnowledge,
	normalizeLinkedNotesPayload,
	normalizeMaterialRef,
	normalizeNotePickerPayload,
	readMaterialFileNote,
	rememberMaterialFileNote,
	rememberMaterialReturn,
	type MaterialLinkedNotesPage,
	type MaterialRef,
	type WritableNoteOption
} from './materialNotes';

export type CreateSourceNoteResult =
	| { status: 'linked'; noteId: string; title: string }
	| { status: 'created-unlinked'; noteId: string; title: string; linkError: string }
	| { status: 'error'; stage: 'validation' | 'create'; error: string };

export type LinkExistingNoteResult =
	| { ok: true; noteId: string; title: string }
	| { ok: false; stage: 'validation' | 'link'; error: string };

export type VerifiedFileNote = { noteId: string };

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * Explicitly creates a blank source note for the current material and links it
 * to the knowledge base through the existing link endpoint.
 *
 * If linking fails after the note was created, the note is never reported as
 * linked and no file→note association is remembered; callers get
 * `created-unlinked` with the real error so they can tell the user honestly.
 */
export async function createSourceNoteForMaterial(params: {
	token: string;
	userId?: string | null;
	ref: MaterialRef;
	title?: string | null;
	now?: number;
	storage?: HomeStorage | null;
}): Promise<CreateSourceNoteResult> {
	const token = text(params?.token);
	const ref = normalizeMaterialRef(params?.ref);
	if (!token || !ref) {
		return { status: 'error', stage: 'validation', error: 'Missing material location or token.' };
	}
	const payload = buildNewSourceNotePayload({
		ref,
		title: params?.title
	});
	if (!payload) {
		return { status: 'error', stage: 'validation', error: 'Missing material location.' };
	}

	let created: any;
	try {
		created = await createNewNote(token, payload);
	} catch (error) {
		return { status: 'error', stage: 'create', error: describeApiError(error) };
	}
	const noteId = text(created?.id);
	if (!noteId) {
		return {
			status: 'error',
			stage: 'create',
			error: describeApiError(created, 'Could not create the note.')
		};
	}
	const title = text(created?.title) || payload.title;

	let linked = false;
	let linkError = '';
	try {
		const response = await linkNoteKnowledge(token, noteId, ref.knowledgeId);
		if (response && response.ok === true) linked = true;
		else linkError = describeApiError(response);
	} catch (error) {
		linkError = describeApiError(error);
	}

	rememberMaterialReturn(params.storage, params.userId, noteId, ref, params.now);
	if (!linked) {
		return {
			status: 'created-unlinked',
			noteId,
			title,
			linkError: linkError || 'Could not link the note to this knowledge base.'
		};
	}
	rememberMaterialFileNote(params.storage, params.userId, noteId, ref, params.now);
	return { status: 'linked', noteId, title };
}

/**
 * Links an existing writable note to the current knowledge base. No note
 * title/body/meta is sent; both the note→material return record and the
 * file→note candidate are stored per account locally.
 */
export async function linkExistingNoteToMaterial(params: {
	token: string;
	userId?: string | null;
	noteId: string;
	ref: MaterialRef;
	noteTitle?: string | null;
	now?: number;
	storage?: HomeStorage | null;
}): Promise<LinkExistingNoteResult> {
	const token = text(params?.token);
	const noteId = text(params?.noteId);
	const ref = normalizeMaterialRef(params?.ref);
	if (!token || !noteId || !ref) {
		return { ok: false, stage: 'validation', error: 'Missing note or material location.' };
	}

	try {
		const response = await linkNoteKnowledge(token, noteId, ref.knowledgeId);
		if (!response || response.ok !== true) {
			return { ok: false, stage: 'link', error: describeApiError(response) };
		}
	} catch (error) {
		return { ok: false, stage: 'link', error: describeApiError(error) };
	}

	rememberMaterialReturn(params.storage, params.userId, noteId, ref, params.now);
	rememberMaterialFileNote(params.storage, params.userId, noteId, ref, params.now);

	return {
		ok: true,
		noteId,
		title: text(params?.noteTitle)
	};
}

/**
 * Reads the current account's local file→note candidate and confirms with the
 * server that the note is still linked to this knowledge base and openable.
 * Returns null when there is no candidate, the link is gone, or the note is
 * no longer readable (permission checks are performed by the server endpoint).
 */
export async function loadVerifiedFileNote(params: {
	token: string;
	userId?: string | null;
	ref: MaterialRef;
	storage?: HomeStorage | null;
}): Promise<VerifiedFileNote | null> {
	const token = text(params?.token);
	const ref = normalizeMaterialRef(params?.ref);
	if (!token || !ref) return null;
	const candidate = readMaterialFileNote(
		params.storage,
		params.userId,
		ref.knowledgeId,
		ref.fileId
	);
	if (!candidate) return null;
	try {
		const response = await getNoteKnowledgeLinks(token, candidate.noteId);
		if (!isNoteLinkedToKnowledge(response, ref.knowledgeId)) return null;
		return { noteId: candidate.noteId };
	} catch {
		return null;
	}
}

export async function loadMaterialLinkedNotes(
	token: string,
	knowledgeId: string,
	options: { limit?: number; offset?: number } = {}
): Promise<MaterialLinkedNotesPage> {
	const authToken = text(token);
	const kb = text(knowledgeId);
	if (!authToken || !kb) return { notes: [], total: 0, hasMore: false };
	const response = await getKnowledgeLinkedNotes(authToken, kb, {
		limit: options.limit ?? 20,
		offset: options.offset ?? 0
	});
	return normalizeLinkedNotesPayload(response);
}

export async function searchWritableNotes(
	token: string,
	query: string,
	signal?: AbortSignal
): Promise<WritableNoteOption[]> {
	const authToken = text(token);
	if (!authToken) return [];
	const trimmed = text(query);
	const response = await searchNotes(
		authToken,
		trimmed || null,
		null,
		'read',
		'updated_at',
		1,
		'desc',
		[],
		signal
	);
	return normalizeNotePickerPayload(response);
}

/**
 * Best-effort read of the server file metadata when the reader was opened from
 * a deep link without `file.meta`. Failures degrade quietly to `null` so a
 * missing probe never forges a source note. Only called when the reader opens
 * the notes panel, never automatically on page load.
 */
export async function probeMaterialFileMeta(
	token: string,
	fileId: string
): Promise<Record<string, any> | null> {
	const authToken = text(token);
	const id = text(fileId);
	if (!authToken || !id) return null;
	try {
		const file = await getFileById(authToken, id);
		const meta = file && typeof file === 'object' ? (file as Record<string, any>).meta : null;
		return meta && typeof meta === 'object' && !Array.isArray(meta) ? meta : null;
	} catch {
		return null;
	}
}
