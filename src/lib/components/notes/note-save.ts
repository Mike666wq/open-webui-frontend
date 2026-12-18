import { canonicalNoteTitle } from './note-knowledge';

export const pageContentSnapshot = (page: any) => String(page?.content?.md ?? '');

export const rememberPageSnapshots = (pages: any[] = []) =>
	Object.fromEntries(pages.map((page: any) => [page.id, pageContentSnapshot(page)]));

export const hasUnsavedPageContent = (
	pages: any[] = [],
	savedSnapshots: Record<string, string> = {}
) => pages.some((page) => savedSnapshots[page.id] !== pageContentSnapshot(page));

export const hasUnsavedNoteChanges = (input: {
	noteTitle: string | null | undefined;
	savedTitle: string;
	pages: any[];
	savedSnapshots: Record<string, string>;
}) =>
	canonicalNoteTitle(input.noteTitle) !== input.savedTitle ||
	hasUnsavedPageContent(input.pages, input.savedSnapshots);

export type NoteSaveOperation = {
	title: string;
	titleChanged: boolean;
	changed: boolean;
	snapshot: string;
	revision: number;
	page: any;
};

export function buildNoteSaveOperation(input: {
	page: any;
	pageId: string;
	savedSnapshots: Record<string, string>;
	noteTitle: string | null | undefined;
	savedTitle: string;
}): NoteSaveOperation | null {
	if (!input.page) return null;
	const title = canonicalNoteTitle(input.noteTitle);
	const snapshot = pageContentSnapshot(input.page);
	const changed = snapshot !== input.savedSnapshots[input.pageId];
	const titleChanged = title !== input.savedTitle;
	if (!changed && !titleChanged) return null;
	return {
		title,
		titleChanged,
		changed,
		snapshot,
		revision: Number(input.page.revision ?? 0),
		page: input.page
	};
}

export type SaveErrorKind = 'conflict' | 'network' | 'auth' | 'validation' | 'unknown';

function flattenError(value: unknown, depth = 0): string {
	if (value == null || depth > 4) return '';
	if (typeof value === 'string') return value;
	if (value instanceof Error) return `${value.name}: ${value.message}`;
	if (typeof value === 'object') {
		const record = value as Record<string, unknown>;
		return ['code', 'status', 'statusCode', 'message', 'detail', 'error', 'reason']
			.map((key) => flattenError(record[key], depth + 1))
			.filter(Boolean)
			.join(' ');
	}
	return String(value);
}

function errorStatus(error: unknown): number | null {
	if (!error || typeof error !== 'object') return null;
	const record = error as Record<string, unknown>;
	for (const key of ['status', 'statusCode']) {
		const value = record[key];
		if (typeof value === 'number') return value;
	}
	if (typeof record.code === 'number') return record.code;
	if (record.detail && typeof record.detail === 'object') return errorStatus(record.detail);
	return null;
}

export function classifySaveError(error: unknown): SaveErrorKind {
	const text = flattenError(error);
	const status = errorStatus(error);
	if (
		status === 409 ||
		/changed while saving|page content changed|page changed|pages changed|reload before editing|page no longer exists|conflict/i.test(
			text
		)
	) {
		return 'conflict';
	}
	if (
		status === 401 ||
		status === 403 ||
		/unauthorized|forbidden|session expired|access denied/i.test(text)
	) {
		return 'auth';
	}
	if (
		/failed to fetch|fetch failed|networkerror|network error|load failed|network request failed|offline|timed? ?out|timeout|econn|socket hang up|internet disconn/i.test(
			text
		)
	) {
		return 'network';
	}
	if (status === 400 || status === 422 || /required|must contain|invalid|validation/i.test(text)) {
		return 'validation';
	}
	return 'unknown';
}

export function isRetryableSaveError(kind: SaveErrorKind): boolean {
	return kind === 'network' || kind === 'unknown';
}

export const NOTE_DRAFT_PREFIX = 'owui:note-draft:v1:';

const encodeKeyPart = (value: unknown) => encodeURIComponent(String(value ?? ''));

export function noteDraftKey(userId: string, noteId: string, pageId: string): string {
	return `${NOTE_DRAFT_PREFIX}${encodeKeyPart(userId)}:${encodeKeyPart(noteId)}:${encodeKeyPart(pageId)}`;
}

export function noteDraftPrefixForNote(userId: string, noteId: string): string {
	return `${NOTE_DRAFT_PREFIX}${encodeKeyPart(userId)}:${encodeKeyPart(noteId)}:`;
}

export type NoteDraft = {
	version: 1;
	userId: string;
	noteId: string;
	pageId: string;
	title: string;
	content: { md: string };
	baseRevision: number;
	baseGeneration: number;
	baseSavedSnapshot: string;
	updatedAt: number;
};

export type DraftStorage = {
	getItem: (key: string) => string | null;
	setItem: (key: string, value: string) => void;
	removeItem: (key: string) => void;
	length?: number;
	key?: (index: number) => string | null;
};

export function readNoteDraft(
	storage: DraftStorage | null | undefined,
	userId: string,
	noteId: string,
	pageId: string
): NoteDraft | null {
	if (!storage) return null;
	try {
		const raw = storage.getItem(noteDraftKey(userId, noteId, pageId));
		if (!raw) return null;
		const parsed = JSON.parse(raw);
		if (
			!parsed ||
			parsed.version !== 1 ||
			parsed.userId !== userId ||
			parsed.noteId !== noteId ||
			parsed.pageId !== pageId ||
			typeof parsed.title !== 'string' ||
			typeof parsed.content?.md !== 'string'
		) {
			return null;
		}
		return {
			...parsed,
			baseRevision: Number(parsed.baseRevision ?? 0),
			baseGeneration: Number(parsed.baseGeneration ?? 0),
			baseSavedSnapshot: String(parsed.baseSavedSnapshot ?? ''),
			updatedAt: Number(parsed.updatedAt ?? 0)
		} as NoteDraft;
	} catch {
		return null;
	}
}

export function writeNoteDraft(storage: DraftStorage | null | undefined, draft: NoteDraft): boolean {
	if (!storage) return false;
	try {
		storage.setItem(noteDraftKey(draft.userId, draft.noteId, draft.pageId), JSON.stringify(draft));
		return true;
	} catch {
		return false;
	}
}

export function discardNoteDraft(
	storage: DraftStorage | null | undefined,
	userId: string,
	noteId: string,
	pageId: string
): boolean {
	if (!storage) return false;
	try {
		storage.removeItem(noteDraftKey(userId, noteId, pageId));
		return true;
	} catch {
		return false;
	}
}

export function clearNoteDrafts(
	storage: DraftStorage | null | undefined,
	userId: string,
	noteId: string
): number {
	if (!storage || typeof storage.key !== 'function') return 0;
	const prefix = noteDraftPrefixForNote(userId, noteId);
	const keys: string[] = [];
	try {
		for (let index = 0; index < (storage.length ?? 0); index += 1) {
			const key = storage.key(index);
			if (key?.startsWith(prefix)) keys.push(key);
		}
		for (const key of keys) storage.removeItem(key);
		return keys.length;
	} catch {
		return 0;
	}
}

export function clearConfirmedNoteDraft(
	storage: DraftStorage | null | undefined,
	userId: string,
	noteId: string,
	pageId: string,
	confirmed: { title: string; contentMd: string }
): boolean {
	const draft = readNoteDraft(storage, userId, noteId, pageId);
	if (!draft) return true;
	if (draft.title === confirmed.title && draft.content.md === confirmed.contentMd) {
		discardNoteDraft(storage, userId, noteId, pageId);
		return true;
	}
	// Newer local edits (e.g. typed while the request was in flight) remain.
	return false;
}

export function draftNeedsRecovery(
	draft: NoteDraft | null | undefined,
	server: { title: string; contentMd: string }
): boolean {
	return Boolean(
		draft && (draft.title !== server.title || draft.content.md !== server.contentMd)
	);
}

export function draftDocumentText(title: string | null | undefined, contentMd: string | null | undefined): string {
	const heading = String(title ?? '').trim();
	const body = String(contentMd ?? '');
	return heading ? `${heading}\n\n${body}` : body;
}

export type RemotePageConflict = {
	local: any;
	remote: any;
	reason: 'dirty' | 'same-generation';
};

export type ReconcilePageResult = {
	page: any;
	acceptedRemote: boolean;
	preservedLocal: boolean;
	conflict: RemotePageConflict | null;
};

export type MergeContext = {
	activePageId: string;
	editMode: boolean;
	writeAccess: boolean;
	saving: boolean;
	pageBusy: boolean;
	savedSnapshots: Record<string, string>;
};

function clonePage<T>(page: T): T {
	if (typeof structuredClone === 'function') {
		try {
			return structuredClone(page);
		} catch {
			/* fall through to JSON clone */
		}
	}
	return JSON.parse(JSON.stringify(page));
}

export function reconcileRemotePage(
	local: any | undefined,
	remote: any,
	context: MergeContext
): ReconcilePageResult {
	if (!local) {
		return { page: remote, acceptedRemote: true, preservedLocal: false, conflict: null };
	}
	const localGeneration = Number(local.generation ?? 0);
	const remoteGeneration = Number(remote.generation ?? 0);
	const localRevision = Number(local.revision ?? 0);
	const remoteRevision = Number(remote.revision ?? 0);
	if (
		localGeneration > remoteGeneration ||
		(localGeneration === remoteGeneration && localRevision > remoteRevision)
	) {
		return {
			page: {
				...local,
				title: remote.title,
				inherit_note_title: remote.inherit_note_title,
				parent_id: remote.parent_id
			},
			acceptedRemote: false,
			preservedLocal: true,
			conflict: null
		};
	}

	const isActive = remote.id === context.activePageId;
	const localDirty = context.savedSnapshots[local.id] !== pageContentSnapshot(local);
	const contentDiffers = pageContentSnapshot(local) !== pageContentSnapshot(remote);
	const remoteMatchesSaved = context.savedSnapshots[remote.id] === pageContentSnapshot(remote);

	if (isActive && context.editMode && context.writeAccess) {
		if (context.saving || localDirty) {
			return {
				page: local,
				acceptedRemote: false,
				preservedLocal: true,
				conflict:
					!context.saving && contentDiffers && !remoteMatchesSaved
						? { local: clonePage(local), remote: clonePage(remote), reason: 'dirty' }
						: null
			};
		}
		if (localGeneration === remoteGeneration && contentDiffers) {
			return {
				page: { ...remote, content: local.content, versions: local.versions },
				acceptedRemote: false,
				preservedLocal: true,
				conflict: {
					local: clonePage(local),
					remote: clonePage(remote),
					reason: 'same-generation'
				}
			};
		}
	}

	return { page: remote, acceptedRemote: true, preservedLocal: false, conflict: null };
}

export type MergePagesResult = {
	pages: any[];
	acceptedRemoteIds: string[];
	preservedActive: boolean;
	backupPage: any | null;
	conflict: RemotePageConflict | null;
};

export function mergeRemotePages(
	localPages: any[] = [],
	incoming: any[] = [],
	context: MergeContext
): MergePagesResult {
	const oldActive = localPages.find((page) => page.id === context.activePageId);
	const nextActive = incoming.find((page) => page.id === context.activePageId);

	let preservedActive = false;
	let conflict: RemotePageConflict | null = null;
	let activeAccepted = false;
	const acceptedRemoteIds: string[] = [];
	const pages = incoming.map((remote) => {
		const local = localPages.find((page) => page.id === remote.id);
		const result = reconcileRemotePage(local, remote, context);
		if (result.acceptedRemote) {
			acceptedRemoteIds.push(remote.id);
			if (remote.id === context.activePageId) activeAccepted = true;
		}
		if (result.preservedLocal && remote.id === context.activePageId) preservedActive = true;
		if (result.conflict && !conflict) conflict = result.conflict;
		return result.page;
	});

	const backupPage =
		!context.pageBusy &&
		context.writeAccess &&
		oldActive?.content?.md &&
		(!nextActive ||
			(activeAccepted &&
				Number(nextActive.generation ?? 0) > Number(oldActive.generation ?? 0) &&
				pageContentSnapshot(nextActive) !== pageContentSnapshot(oldActive)))
			? clonePage(oldActive)
			: null;

	return { pages, acceptedRemoteIds, preservedActive, backupPage, conflict };
}
