import { WEBUI_API_BASE_URL } from '$lib/constants';
import { getTimeRange } from '$lib/utils';

type NoteItem = {
	title: string;
	data: object;
	meta?: null | object;
	folder_id?: string | null;
	access_grants?: object[];
};

export type NoteContent = { json: any; html: string; md: string };
export type NotePage = {
	id: string;
	parent_id?: string | null;
	inherit_note_title?: boolean;
	title: string;
	content: NoteContent;
	versions: NoteContent[];
	revision: number;
	generation: number;
};
export type NotePageOperation = {
	action: 'create' | 'rename' | 'duplicate' | 'reorder' | 'move' | 'delete';
	revision: number;
	page_id?: string;
	new_id?: string;
	parent_id?: string | null;
	before_id?: string | null;
	title?: string;
	order?: string[];
};

export const updateNotePages = async (token: string, id: string, operation: NotePageOperation) => {
	const response = await fetch(`${WEBUI_API_BASE_URL}/notes/${id}/pages/update`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
		body: JSON.stringify(operation)
	});
	const result = await response.json();
	if (!response.ok) throw new Error(result.detail || 'Failed to update pages');
	return result;
};

export const createNewNote = async (token: string, note: NoteItem) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/create`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		},
		body: JSON.stringify({
			...note
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getNotes = async (token: string = '', raw: boolean = false) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/`, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch((err) => {
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	if (raw) {
		return res; // Return raw response if requested
	}

	if (!Array.isArray(res)) {
		return {}; // or throw new Error("Notes response is not an array")
	}

	// Build the grouped object
	const grouped: Record<string, any[]> = {};
	for (const note of res) {
		const timeRange = getTimeRange(note.updated_at / 1000000000);
		if (!grouped[timeRange]) {
			grouped[timeRange] = [];
		}
		grouped[timeRange].push({
			...note,
			timeRange
		});
	}

	return grouped;
};

export const searchNotes = async (
	token: string = '',
	query: string | null = null,
	viewOption: string | null = null,
	permission: string | null = null,
	sortKey: string | null = null,
	page: number | null = null,
	direction: string | null = null,
	tagIds: string[] = [],
	signal?: AbortSignal
) => {
	let error = null;
	const searchParams = new URLSearchParams();

	if (query !== null) {
		searchParams.append('query', query);
	}

	for (const tag of tagIds) searchParams.append('tag_ids', tag);

	if (viewOption !== null) {
		searchParams.append('view_option', viewOption);
	}

	if (permission !== null) {
		searchParams.append('permission', permission);
	}

	if (sortKey !== null) {
		searchParams.append('order_by', sortKey);
	}

	if (direction !== null) {
		searchParams.append('direction', direction);
	}

	if (page !== null) {
		searchParams.append('page', `${page}`);
	}

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/search?${searchParams.toString()}`, {
		method: 'GET',
		signal,
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch((err) => {
			if (signal?.aborted) return null;
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getNoteList = async (token: string = '', page: number | null = null) => {
	let error = null;
	const searchParams = new URLSearchParams();

	if (page !== null) {
		searchParams.append('page', `${page}`);
	}

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/?${searchParams.toString()}`, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch((err) => {
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getNoteById = async (token: string, id: string) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/${id}`, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch((err) => {
			error = err.detail;

			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getNoteChatById = async (token: string, id: string) => {
	let error = null;
	const url = `${WEBUI_API_BASE_URL}/notes/${id}/chat`;

	console.info('[note-chat] fetching linked chat', { noteId: id, url });

	const res = await fetch(url, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			console.info('[note-chat] linked chat response', {
				noteId: id,
				status: res.status,
				ok: res.ok
			});
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err.detail;
			console.error('[note-chat] linked chat request failed', { noteId: id, error: err });
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getNoteChatsById = async (token: string, id: string) => {
	let error = null;
	const url = `${WEBUI_API_BASE_URL}/notes/${id}/chats`;

	const res = await fetch(url, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const createNoteChatById = async (token: string, id: string) => {
	let error = null;
	const url = `${WEBUI_API_BASE_URL}/notes/${id}/chat`;

	const res = await fetch(url, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const updateNoteById = async (
	token: string,
	id: string,
	note: Partial<Omit<NoteItem, 'access_grants'>> & { page_id?: string; page_revision?: number }
) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/${id}/update`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		},
		body: JSON.stringify({
			...note,
			access_grants: undefined
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch((err) => {
			error = err.detail;

			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const updateNoteAccessGrants = async (token: string, id: string, accessGrants: any[]) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/${id}/access/update`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		},
		body: JSON.stringify({ access_grants: accessGrants })
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const deleteNoteById = async (token: string, id: string) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/${id}/delete`, {
		method: 'DELETE',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch((err) => {
			error = err.detail;

			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getPinnedNoteList = async (token: string = '') => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/pinned`, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch((err) => {
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res ?? [];
};

// Tags on the notes the list shows, with how many notes carry each.
export const getNoteTags = async (token: string, permission: string | null = null) => {
	let error = null;
	const searchParams = new URLSearchParams();

	if (permission !== null) {
		searchParams.append('permission', permission);
	}

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/tags?${searchParams.toString()}`, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch((err) => {
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getNoteTagsById = async (token: string, id: string) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/${id}/tags`, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch((err) => {
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const addNoteTagById = async (token: string, id: string, tagName: string) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/${id}/tags`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		},
		body: JSON.stringify({
			name: tagName
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch((err) => {
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const updateNoteTagColorById = async (
	token: string,
	id: string,
	tagName: string,
	color: string
) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/${id}/tags`, {
		method: 'PATCH',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		},
		body: JSON.stringify({
			name: tagName,
			color
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch((err) => {
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const deleteNoteTagById = async (token: string, id: string, tagName: string) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/${id}/tags`, {
		method: 'DELETE',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		},
		body: JSON.stringify({
			name: tagName
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch((err) => {
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const updateNoteFolderIdById = async (
	token: string,
	id: string,
	folderId: string | null
) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/${id}/folder`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		},
		body: JSON.stringify({
			folder_id: folderId
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch((err) => {
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const toggleNotePinnedStatusById = async (token: string, id: string) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/${id}/pin`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.then((json) => {
			return json;
		})
		.catch((err) => {
			error = err.detail;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

/**
 * The workspace loop is coordinated by the server: the frontend only reads the
 * readiness it publishes and asks the server to perform the write.
 *
 * Every wrapper below follows the convention used by the rest of this file —
 * `err.detail` is rethrown verbatim (the structured detail the backend sends
 * is what `describeApiError` turns into a readable sentence) and nothing is
 * swallowed.
 */

export type KnowledgeBaseSummary = {
	id: string;
	name?: string | null;
	write_access?: boolean | null;
	external?: boolean | null;
	meta?: Record<string, any> | null;
};

export type WorkspaceLoopReadiness = {
	ready: boolean;
	reason_code: string | null;
	user?: Record<string, any> | null;
	embedding?: Record<string, any> | null;
	knowledge_bases?: KnowledgeBaseSummary[] | null;
	features?: Record<string, any> | null;
};

export type NoteKnowledgeSnapshotEntry = {
	knowledge_id: string;
	name?: string | null;
	file_id?: string | null;
	fingerprint?: string | null;
	updated_at?: number | null;
	state?: string | null;
	index_state?: string | null;
	index_error?: string | null;
	can_write?: boolean | null;
	exists?: boolean | null;
	external?: boolean | null;
	mode?: 'snapshot' | string | null;
	legacy_protocol?: boolean | null;
	legacy_namespace?: string | null;
	cross_domain?: boolean | null;
	requires_copy_confirmation?: boolean | null;
	confirmed_copy?: boolean | null;
	file_hash?: string | null;
	provenance?: string | null;
	conflict?: boolean | null;
	manifest?: Record<string, any> | null;
	last_sync_error?: Record<string, any> | null;
	last_sync_at?: number | null;
	last_sync_success_at?: number | null;
};

export type NoteKnowledgeLinkEntry = {
	knowledge_id: string;
	name?: string | null;
	mode?: 'linked' | string | null;
	state?: 'linked' | 'unavailable' | 'permission-mismatch' | string | null;
	update_policy?: string | null;
	opens_source_note?: boolean | null;
	auto_sync?: boolean | null;
	content_copied?: boolean | null;
	note_id?: string | null;
	href?: string | null;
	can_open?: boolean | null;
	exists?: boolean | null;
	external?: boolean | null;
	can_write?: boolean | null;
	permission_matches?: boolean | null;
	cross_domain?: boolean | null;
	linked_at?: number | null;
	linked_by?: string | null;
	updated_at?: number | null;
};

export type NoteKnowledgeLinksResponse = {
	note_id: string;
	links: NoteKnowledgeLinkEntry[];
	mode: 'linked' | string;
	update_policy?: string | null;
	auto_sync?: boolean | null;
	content_copied?: boolean | null;
};

export type NoteKnowledgeLinkResult = {
	ok: boolean;
	action?: 'linked' | 'updated' | 'noop' | string;
	note_id: string;
	knowledge_id: string;
	mode: 'linked' | string;
	state?: string;
	update_policy?: string | null;
	opens_source_note?: boolean | null;
	auto_sync?: boolean | null;
	content_copied?: boolean | null;
	link?: NoteKnowledgeLinkEntry | null;
};

export type NoteKnowledgeUnlinkResult = {
	ok: boolean;
	removed_link: boolean;
	note_id: string;
	knowledge_id: string;
	mode?: 'linked' | string;
};

export type KnowledgeLinkedNoteItem = {
	note_id: string;
	id?: string;
	title?: string | null;
	href?: string | null;
	linked_at?: number | null;
	updated_at?: number | null;
	source?: string | null;
	recording_id?: string | null;
	recording_kind?: string | null;
	mode?: 'linked' | string | null;
	can_open?: boolean | null;
};

export type KnowledgeLinkedNotesResponse = {
	knowledge_id: string;
	items: KnowledgeLinkedNoteItem[];
	total?: number;
	limit?: number;
	offset?: number;
	has_more?: boolean;
	mode?: 'linked' | string;
	update_policy?: string | null;
	opens_source_note?: boolean | null;
	auto_sync?: boolean | null;
	content_copied?: boolean | null;
};

export type NoteKnowledgeReadiness = {
	ready: boolean;
	reason_code: string | null;
	note?: {
		id: string;
		title?: string | null;
		write_access?: boolean | null;
		recording_id?: string | null;
		recording_kind?: string | null;
		source_note_id?: string | null;
		source?: string | null;
	} | null;
	current_fingerprint?: string | null;
	embedding?: Record<string, any> | null;
	knowledge_bases?: KnowledgeBaseSummary[] | null;
	snapshots?: NoteKnowledgeSnapshotEntry[] | null;
	links?: NoteKnowledgeLinkEntry[] | null;
	modes?: Record<string, string> | null;
};

export type NoteKnowledgeSyncResult = {
	ok: boolean;
	action?: 'noop' | 'created' | 'updated' | 'repaired' | string;
	mode?: 'snapshot' | string;
	state?: 'synced' | 'indexing' | 'failed' | 'conflict' | string;
	note_id?: string;
	knowledge_id?: string;
	file_id?: string | null;
	fingerprint?: string | null;
	updated_at?: number | null;
	index_state?: string | null;
	index_error?: string | null;
	cleanup_status?: string | null;
	cross_domain?: boolean | null;
	confirmed_copy?: boolean | null;
	file_hash?: string | null;
	manifest?: Record<string, any> | null;
	preserved_file_id?: string | null;
	message?: string | null;
};

export type NoteKnowledgeSnapshotRemoval = {
	ok: boolean;
	removed_mapping?: boolean;
	removed_file?: boolean;
	file_id?: string | null;
};

export type CreateNoteFromChatPayload = {
	chat_id: string;
	message_id: string;
	title?: string;
	knowledge_id?: string;
};

export const getWorkspaceLoopReadiness = async (token: string = '') => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/loop/readiness`, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err?.detail ?? err;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res as WorkspaceLoopReadiness;
};

export const getNoteKnowledgeReadiness = async (token: string = '', noteId: string) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/${noteId}/knowledge/readiness`, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err?.detail ?? err;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res as NoteKnowledgeReadiness;
};

export const syncNoteKnowledge = async (
	token: string = '',
	noteId: string,
	knowledgeId: string,
	force: boolean = false,
	confirmCopy: boolean = false
) => {
	let error = null;

	const res = await fetch(
		`${WEBUI_API_BASE_URL}/notes/${noteId}/knowledge/${knowledgeId}/sync`,
		{
			method: 'POST',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				authorization: `Bearer ${token}`
			},
			body: JSON.stringify({
				force,
				...(confirmCopy ? { confirm_copy: true } : {})
			})
		}
	)
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err?.detail ?? err;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res as NoteKnowledgeSyncResult;
};

export const getNoteKnowledgeLinks = async (token: string = '', noteId: string) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/${noteId}/knowledge/links`, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err?.detail ?? err;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res as NoteKnowledgeLinksResponse;
};

export const linkNoteKnowledge = async (
	token: string = '',
	noteId: string,
	knowledgeId: string
) => {
	let error = null;

	const res = await fetch(
		`${WEBUI_API_BASE_URL}/notes/${noteId}/knowledge/${knowledgeId}/link`,
		{
			method: 'POST',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				authorization: `Bearer ${token}`
			}
		}
	)
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err?.detail ?? err;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res as NoteKnowledgeLinkResult;
};

export const unlinkNoteKnowledge = async (
	token: string = '',
	noteId: string,
	knowledgeId: string
) => {
	let error = null;

	const res = await fetch(
		`${WEBUI_API_BASE_URL}/notes/${noteId}/knowledge/${knowledgeId}/link`,
		{
			method: 'DELETE',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				authorization: `Bearer ${token}`
			}
		}
	)
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err?.detail ?? err;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res as NoteKnowledgeUnlinkResult;
};

export const getKnowledgeLinkedNotes = async (
	token: string = '',
	knowledgeId: string,
	options: { limit?: number; offset?: number } = {}
) => {
	let error = null;

	const params = new URLSearchParams();
	if (typeof options?.limit === 'number') params.append('limit', `${options.limit}`);
	if (typeof options?.offset === 'number') params.append('offset', `${options.offset}`);
	const query = params.toString();

	const res = await fetch(
		`${WEBUI_API_BASE_URL}/notes/knowledge/${encodeURIComponent(knowledgeId)}/linked-notes${query ? `?${query}` : ''}`,
		{
			method: 'GET',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				authorization: `Bearer ${token}`
			}
		}
	)
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err?.detail ?? err;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res as KnowledgeLinkedNotesResponse;
};

export const removeNoteKnowledgeSnapshot = async (
	token: string = '',
	noteId: string,
	knowledgeId: string,
	removeFile: boolean = false
) => {
	let error = null;

	const res = await fetch(
		`${WEBUI_API_BASE_URL}/notes/${noteId}/knowledge/${knowledgeId}/snapshot?remove_file=${removeFile}`,
		{
			method: 'DELETE',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				authorization: `Bearer ${token}`
			}
		}
	)
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err?.detail ?? err;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res as NoteKnowledgeSnapshotRemoval;
};

export const createNoteFromChat = async (
	token: string = '',
	payload: CreateNoteFromChatPayload
) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/notes/from-chat`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			authorization: `Bearer ${token}`
		},
		body: JSON.stringify({
			chat_id: payload?.chat_id,
			message_id: payload?.message_id,
			...(payload?.title ? { title: payload.title } : {}),
			...(payload?.knowledge_id ? { knowledge_id: payload.knowledge_id } : {})
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			error = err?.detail ?? err;
			console.error(err);
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};
