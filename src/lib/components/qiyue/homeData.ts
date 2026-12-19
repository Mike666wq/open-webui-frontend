/**
 * Pure helpers for the Qiyue (栖页) home workspace.
 *
 * Everything here is DOM-free: permission gates mirror the sidebar, API payloads
 * are normalised conservatively (never inventing titles, counts or progress),
 * deep links point at the existing routes, and reading records are parsed from
 * the same per-user localStorage keys the readers already write.
 */

export type HomeUser =
	| {
			id?: string | null;
			name?: string | null;
			email?: string | null;
			role?: string | null;
			permissions?: any;
	  }
	| null
	| undefined;

export type HomeConfig =
	| {
			features?: {
				enable_notes?: boolean;
				enable_recording_documents?: boolean;
				[key: string]: unknown;
			};
	  }
	| null
	| undefined;

export type HomeNote = {
	id: string;
	title: string;
	updatedAt: number;
	writeAccess: boolean;
};

export type HomeKnowledge = {
	id: string;
	name: string;
	description: string;
	fileCount: number | null;
	updatedAt: number;
};

export type HomeRecording = {
	id: string;
	title: string;
	state: string;
	duration: number;
	createdAt: number;
	noteId: string;
};

export type ResumeRecord = {
	kind: 'note' | 'file';
	resourceId: string;
	pageId?: string;
	fileId?: string;
	knowledgeId?: string;
	title: string;
	contextTitle?: string;
	progress: number | null;
	updatedAt: number;
	href: string;
};

export type ReadingCandidate = {
	key: string;
	kind: 'note' | 'knowledge';
	resourceId: string;
	pageId?: string;
	progress: number | null;
	updatedAt: number;
};

export type ResolvedKnowledgeFile = {
	fileId: string;
	knowledgeId: string;
	fileTitle: string;
	knowledgeName?: string;
};

/** The subset of Web Storage used by the readers' position/continuity keys. */
export type HomeStorage = {
	getItem(key: string): string | null;
	setItem?(key: string, value: string): void;
	key?(index: number): string | null;
	length?: number;
};

export type ReadingFileOwner = {
	knowledgeId: string;
	fileName?: string;
	updatedAt: number;
};

export const NEW_CHAT_HREF = '/?chat=1';
export const NOTES_HREF = '/notes';
export const NEW_NOTE_HREF = '/notes/new';
export const KNOWLEDGE_HREF = '/workspace/knowledge';
export const RECORDINGS_HREF = '/notes/recordings';
export const AUTH_HREF = '/auth';

/** Must match `$lib/reading/position.ts` and `$lib/reading/continuity.ts`. */
export const READING_POSITION_PREFIX = 'owui:reading-position:';
export const READING_CONTINUITY_PREFIX = 'owui:reading-continuity:';
/**
 * Per-user tiny index of recently read knowledge files → owning knowledge base.
 * Written once where the reader builds its `knowledge:<user>:<fileId>` key so
 * older files can be resolved by id without scanning the whole library.
 */
export const READING_FILE_OWNER_PREFIX = 'owui:reading-file-owner:';
const READING_FILE_OWNER_LIMIT = 80;

// ---------------------------------------------------------------------------
// Permissions — identical effective gates to the sidebar entries.
// ---------------------------------------------------------------------------

export const isActiveRole = (user: HomeUser): boolean =>
	!!user && (user.role === 'user' || user.role === 'admin');

export const canUseNotes = (config: HomeConfig, user: HomeUser): boolean =>
	isActiveRole(user) &&
	(config?.features?.enable_notes ?? false) &&
	(user?.role === 'admin' || (user?.permissions?.features?.notes ?? true));

export const canUseKnowledge = (user: HomeUser): boolean =>
	isActiveRole(user) &&
	(user?.role === 'admin' || !!user?.permissions?.workspace?.knowledge);

export const canUseRecordings = (config: HomeConfig, user: HomeUser): boolean =>
	canUseNotes(config, user) && (config?.features?.enable_recording_documents ?? false);

/** Stable key that triggers a reload when the account or its permissions change. */
export const buildHomeLoadKey = (user: HomeUser, config: HomeConfig): string => {
	if (!isActiveRole(user)) return `inactive:${String(user?.id ?? '')}:${String(user?.role ?? '')}`;
	return [
		'active',
		String(user?.id ?? ''),
		canUseNotes(config, user) ? 'n1' : 'n0',
		canUseKnowledge(user) ? 'k1' : 'k0',
		canUseRecordings(config, user) ? 'r1' : 'r0'
	].join(':');
};

export const displayNameOf = (user: HomeUser): string => {
	if (!user) return '';
	return String(user.name ?? '').trim() || String(user.email ?? '').trim();
};

// ---------------------------------------------------------------------------
// Deep links to existing routes.
// ---------------------------------------------------------------------------

const idPart = (value: unknown): string => encodeURIComponent(String(value ?? '').trim());

export const noteHref = (noteId: unknown, pageId?: unknown): string => {
	const page = String(pageId ?? '').trim();
	const base = `/notes/${idPart(noteId)}`;
	return page ? `${base}?page=${idPart(page)}` : base;
};

export const noteEditHref = (noteId: unknown): string => `/notes/${idPart(noteId)}?edit=1`;

export const knowledgeHref = (knowledgeId: unknown): string =>
	`/workspace/knowledge/${idPart(knowledgeId)}`;

export const knowledgeFileHref = (knowledgeId: unknown, fileId: unknown): string =>
	`/workspace/knowledge/${idPart(knowledgeId)}?file=${idPart(fileId)}`;

export const recordingHref = (jobId?: unknown): string => {
	const id = String(jobId ?? '').trim();
	return id ? `/notes/recordings?id=${idPart(id)}` : RECORDINGS_HREF;
};

// ---------------------------------------------------------------------------
// Formatting.
// ---------------------------------------------------------------------------

const isZh = (language: string | null | undefined): boolean =>
	String(language ?? '')
		.toLowerCase()
		.startsWith('zh');

/**
 * Notes/continuity store microseconds, backend notes store nanoseconds,
 * knowledge stores seconds and the readers store milliseconds. Normalise all
 * of them to milliseconds.
 */
export const normalizeTimestampMs = (value: unknown): number => {
	const n = Number(value);
	if (!Number.isFinite(n) || n <= 0) return 0;
	// Nanoseconds (~1.8e18): `notes.py` uses `time.time_ns()`.
	if (n >= 1e17) return Math.round(n / 1e6);
	// Microseconds (~1.8e15)
	if (n >= 1e14) return Math.round(n / 1e3);
	// Milliseconds (~1.8e12)
	if (n >= 1e11) return Math.round(n);
	// Seconds (~1.8e9)
	return Math.round(n * 1000);
};

export const formatRelativeTime = (
	timestampMs: number,
	language: string | null | undefined,
	now: number = Date.now()
): string => {
	if (!Number.isFinite(timestampMs) || timestampMs <= 0) return '';
	const zh = isZh(language);
	const diff = Math.max(0, now - timestampMs);
	const minute = 60_000;
	const hour = 3_600_000;
	const day = 86_400_000;
	if (diff < minute) return zh ? '刚刚' : 'just now';
	if (diff < hour) {
		const n = Math.floor(diff / minute);
		return zh ? `${n} 分钟前` : `${n} min ago`;
	}
	if (diff < day) {
		const n = Math.floor(diff / hour);
		return zh ? `${n} 小时前` : `${n}h ago`;
	}
	if (diff < 2 * day) return zh ? '昨天' : 'yesterday';
	if (diff < 7 * day) {
		const n = Math.floor(diff / day);
		return zh ? `${n} 天前` : `${n}d ago`;
	}
	const date = new Date(timestampMs);
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const dayOfMonth = String(date.getDate()).padStart(2, '0');
	return zh ? `${month} 月 ${dayOfMonth} 日` : `${month}/${dayOfMonth}`;
};

export const formatDateLabel = (
	date: Date,
	language: string | null | undefined
): string => {
	const safe = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
	if (isZh(language)) return `${safe.getMonth() + 1} 月 ${safe.getDate()} 日`;
	try {
		return safe.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
	} catch {
		return `${safe.getMonth() + 1}/${safe.getDate()}`;
	}
};

export const greetingForHour = (hour: number, language: string | null | undefined): string => {
	const zh = isZh(language);
	const h = Number.isFinite(hour) ? Math.max(0, Math.min(23, Math.floor(hour))) : 9;
	if (h >= 5 && h < 11) return zh ? '早上好' : 'Good morning';
	if (h >= 11 && h < 14) return zh ? '中午好' : 'Good afternoon';
	if (h >= 14 && h < 18) return zh ? '下午好' : 'Good afternoon';
	if (h >= 18 && h < 23) return zh ? '晚上好' : 'Good evening';
	return zh ? '夜深了' : 'Still up';
};

export const formatDuration = (seconds: number): string => {
	const n = Number(seconds);
	if (!Number.isFinite(n) || n <= 0) return '';
	const total = Math.floor(n);
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
	return `${m}:${String(s).padStart(2, '0')}`;
};

export const recordingStateLabel = (
	state: string | null | undefined,
	language: string | null | undefined
): string => {
	const zh = isZh(language);
	switch (String(state ?? '').trim().toLowerCase()) {
		case 'queued':
			return zh ? '排队中' : 'Queued';
		case 'preparing':
			return zh ? '准备中' : 'Preparing';
		case 'transcribing':
			return zh ? '转写中' : 'Transcribing';
		case 'saving':
			return zh ? '保存中' : 'Saving';
		case 'completed':
			return zh ? '已完成' : 'Done';
		case 'failed':
			return zh ? '转写失败' : 'Failed';
		case 'interrupted':
			return zh ? '已中断' : 'Interrupted';
		case 'cancelled':
			return zh ? '已取消' : 'Cancelled';
		default:
			return String(state ?? '').trim();
	}
};

// ---------------------------------------------------------------------------
// API payload normalisers.
// ---------------------------------------------------------------------------

const asRecord = (value: unknown): Record<string, any> | null =>
	value && typeof value === 'object' ? (value as Record<string, any>) : null;

const extractItems = (raw: unknown): unknown[] => {
	if (Array.isArray(raw)) return raw;
	const record = asRecord(raw);
	return Array.isArray(record?.items) ? record.items : [];
};

export const normalizeNotes = (raw: unknown): HomeNote[] => {
	const seen = new Set<string>();
	const notes: HomeNote[] = [];
	for (const entry of extractItems(raw)) {
		const item = asRecord(entry);
		if (!item) continue;
		const id = String(item.id ?? '').trim();
		if (!id || seen.has(id)) continue;
		seen.add(id);
		notes.push({
			id,
			title: typeof item.title === 'string' ? item.title.trim() : '',
			updatedAt: normalizeTimestampMs(item.updated_at ?? item.updatedAt),
			writeAccess: item.write_access !== false
		});
	}
	return notes.sort((a, b) => b.updatedAt - a.updatedAt);
};

export const normalizeKnowledge = (raw: unknown): HomeKnowledge[] => {
	const seen = new Set<string>();
	const bases: HomeKnowledge[] = [];
	for (const entry of extractItems(raw)) {
		const item = asRecord(entry);
		if (!item) continue;
		const id = String(item.id ?? '').trim();
		if (!id || seen.has(id)) continue;
		seen.add(id);
		let fileCount: number | null = null;
		for (const candidate of [
			item.file_count,
			Array.isArray(item.files) ? item.files.length : undefined,
			Array.isArray(item.data?.file_ids) ? item.data.file_ids.length : undefined
		]) {
			if (candidate === undefined || candidate === null) continue;
			const count = Number(candidate);
			if (Number.isFinite(count) && count >= 0) {
				fileCount = Math.floor(count);
				break;
			}
		}
		bases.push({
			id,
			name: typeof item.name === 'string' ? item.name.trim() : '',
			description: typeof item.description === 'string' ? item.description.trim() : '',
			fileCount,
			updatedAt: normalizeTimestampMs(item.updated_at ?? item.updatedAt ?? item.created_at)
		});
	}
	return bases.sort((a, b) => b.updatedAt - a.updatedAt);
};

export const normalizeRecordings = (raw: unknown): HomeRecording[] => {
	const seen = new Set<string>();
	const rows: Array<HomeRecording & { order: number }> = [];
	extractItems(raw).forEach((entry, index) => {
		const item = asRecord(entry);
		if (!item) return;
		const id = String(item.id ?? '').trim();
		if (!id || seen.has(id)) return;
		seen.add(id);
		const duration = Number(item.duration);
		rows.push({
			id,
			title: typeof item.title === 'string' ? item.title.trim() : '',
			state: String(item.state ?? '').trim(),
			duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
			createdAt: normalizeTimestampMs(item.created_at ?? item.createdAt ?? item.updated_at),
			noteId: String(item.note_id ?? '').trim(),
			order: index
		});
	});
	return rows
		.sort((a, b) => b.createdAt - a.createdAt || a.order - b.order)
		.map(({ order: _order, ...recording }) => recording);
};

export const progressPercent = (progress: number | null | undefined): number | null => {
	if (progress === null || progress === undefined) return null;
	const n = Number(progress);
	if (!Number.isFinite(n)) return null;
	return Math.round(Math.max(0, Math.min(1, n)) * 100);
};

/** First real line of the user's draft, used as the new note's title. */
export const quickNoteTitle = (content: string, fallback = 'Quick note'): string => {
	const line =
		String(content ?? '')
			.split(/\r?\n/)
			.map((part) => part.trim())
			.find(Boolean) ?? '';
	const cleaned = line
		.replace(/^#{1,6}\s*/, '')
		.replace(/^[-*+]\s+/, '')
		.replace(/^>\s*/, '')
		.trim();
	const source = cleaned || fallback;
	const chars = Array.from(source);
	return chars.length > 48 ? `${chars.slice(0, 48).join('').trimEnd()}…` : source;
};

// ---------------------------------------------------------------------------
// Reading-record discovery (localStorage keys written by the readers).
// ---------------------------------------------------------------------------

export const parseReadingKey = (
	readingKey: string
):
	| { kind: 'note'; userId: string; resourceId: string; pageId: string }
	| { kind: 'knowledge'; userId: string; resourceId: string }
	| null => {
	const key = String(readingKey ?? '');
	if (key.startsWith('note:')) {
		const rest = key.slice('note:'.length);
		const ownerEnd = rest.indexOf(':');
		if (ownerEnd <= 0) return null;
		const userId = rest.slice(0, ownerEnd);
		const remainder = rest.slice(ownerEnd + 1);
		const resourceEnd = remainder.indexOf(':');
		if (resourceEnd <= 0) return null;
		const resourceId = remainder.slice(0, resourceEnd);
		const pageId = remainder.slice(resourceEnd + 1);
		if (!userId || !resourceId || !pageId) return null;
		return { kind: 'note', userId, resourceId, pageId };
	}
	if (key.startsWith('knowledge:')) {
		const rest = key.slice('knowledge:'.length);
		const ownerEnd = rest.indexOf(':');
		if (ownerEnd <= 0) return null;
		const userId = rest.slice(0, ownerEnd);
		const resourceId = rest.slice(ownerEnd + 1);
		if (!userId || !resourceId) return null;
		return { kind: 'knowledge', userId, resourceId };
	}
	return null;
};

const storageKeys = (storage: HomeStorage | null | undefined): string[] => {
	if (!storage) return [];
	try {
		const length = Number(storage.length ?? 0);
		if (typeof storage.key !== 'function' || !Number.isFinite(length) || length <= 0) return [];
		const keys: string[] = [];
		for (let index = 0; index < length; index++) {
			const key = storage.key(index);
			if (typeof key === 'string') keys.push(key);
		}
		return keys;
	} catch {
		return [];
	}
};

const clampUnit = (value: unknown): number | null => {
	if (value === null || value === undefined) return null;
	const n = Number(value);
	if (!Number.isFinite(n)) return null;
	return Math.max(0, Math.min(1, n));
};

/**
 * Reads the current user's real reading position/continuity keys and returns
 * candidates newest-first. A position is only counted when it reflects actual
 * reading (non-zero scroll or a saved anchor).
 */
export const collectReadingCandidates = (
	storage: HomeStorage | null | undefined,
	userId: string | null | undefined
): ReadingCandidate[] => {
	const uid = String(userId ?? '').trim();
	if (!storage || !uid) return [];
	const candidates = new Map<string, ReadingCandidate & { order: number }>();
	let order = 0;

	for (const storageKey of storageKeys(storage)) {
		const isContinuity = storageKey.startsWith(READING_CONTINUITY_PREFIX);
		const isPosition = storageKey.startsWith(READING_POSITION_PREFIX);
		if (!isContinuity && !isPosition) continue;
		const prefix = isContinuity ? READING_CONTINUITY_PREFIX : READING_POSITION_PREFIX;
		const readingKey = storageKey.slice(prefix.length);
		const parsed = parseReadingKey(readingKey);
		if (!parsed || parsed.userId !== uid) continue;

		let value: Record<string, any> | null = null;
		try {
			const raw = storage.getItem(storageKey);
			value = raw ? asRecord(JSON.parse(raw)) : null;
		} catch {
			value = null;
		}
		if (!value) continue;

		if (isContinuity) {
			const updatedAt = normalizeTimestampMs(value.updated_at);
			if (updatedAt <= 0) continue;
			const progress = clampUnit(value.progress);
			const existing = candidates.get(readingKey);
			if (!existing || updatedAt >= existing.updatedAt) {
				candidates.set(readingKey, {
					key: readingKey,
					kind: parsed.kind,
					resourceId: parsed.resourceId,
					...(parsed.kind === 'note' ? { pageId: parsed.pageId } : {}),
					progress: progress ?? existing?.progress ?? null,
					updatedAt,
					order: existing ? existing.order : order++
				});
			}
			continue;
		}

		const scrollTop = Number(value.scrollTop);
		const anchor = asRecord(value.anchor);
		const anchorProgress = anchor ? clampUnit(anchor.progress) : null;
		const hasReadablePosition = (Number.isFinite(scrollTop) && scrollTop > 0) || anchorProgress !== null;
		if (!hasReadablePosition) continue;

		const existing = candidates.get(readingKey);
		if (existing) {
			if (existing.progress === null && anchorProgress !== null) existing.progress = anchorProgress;
			continue;
		}
		candidates.set(readingKey, {
			key: readingKey,
			kind: parsed.kind,
			resourceId: parsed.resourceId,
			...(parsed.kind === 'note' ? { pageId: parsed.pageId } : {}),
			progress: anchorProgress,
			updatedAt: 0,
			order: order++
		});
	}

	return [...candidates.values()]
		.sort(
			(a, b) =>
				b.updatedAt - a.updatedAt ||
				(b.progress ?? -1) - (a.progress ?? -1) ||
				a.key.localeCompare(b.key)
		)
		.map((candidate) => ({
			key: candidate.key,
			kind: candidate.kind,
			resourceId: candidate.resourceId,
			...(candidate.pageId ? { pageId: candidate.pageId } : {}),
			progress: candidate.progress,
			updatedAt: candidate.updatedAt
		}));
};

export const readingFileOwnerStorageKey = (userId: string): string =>
	`${READING_FILE_OWNER_PREFIX}${String(userId ?? '').trim()}`;

/**
 * Reads the per-user `fileId → knowledgeId` index written by the reader.
 * Entries are isolated by user id and only ever carry ids/titles, never text.
 */
export const readReadingFileOwners = (
	storage: HomeStorage | null | undefined,
	userId: string | null | undefined
): Record<string, ReadingFileOwner> => {
	const uid = String(userId ?? '').trim();
	if (!storage || !uid) return {};
	try {
		const raw = storage.getItem(readingFileOwnerStorageKey(uid));
		const record = raw ? asRecord(JSON.parse(raw)) : null;
		if (!record) return {};
		const owners: Record<string, ReadingFileOwner> = {};
		for (const [fileId, value] of Object.entries(record)) {
			const id = String(fileId ?? '').trim();
			const entry = asRecord(value);
			const knowledgeId = String(entry?.knowledgeId ?? entry?.knowledge_id ?? '').trim();
			if (!id || !knowledgeId) continue;
			const fileName = typeof entry?.fileName === 'string' ? entry.fileName.trim() : '';
			owners[id] = {
				knowledgeId,
				...(fileName ? { fileName } : {}),
				updatedAt: normalizeTimestampMs(entry?.updatedAt ?? entry?.updated_at)
			};
		}
		return owners;
	} catch {
		return {};
	}
};

/** Records the owning knowledge base for a read file (capped, newest first). */
export const rememberReadingFileOwner = (
	storage: HomeStorage | null | undefined,
	userId: string | null | undefined,
	fileId: string | null | undefined,
	knowledgeId: string | null | undefined,
	fileName?: string | null,
	now: number = Date.now()
): void => {
	const uid = String(userId ?? '').trim();
	const resourceId = String(fileId ?? '').trim();
	const baseId = String(knowledgeId ?? '').trim();
	if (!storage || typeof storage.setItem !== 'function' || !uid || !resourceId || !baseId) return;
	const owners = readReadingFileOwners(storage, uid);
	const title = String(fileName ?? '').trim();
	owners[resourceId] = {
		knowledgeId: baseId,
		...(title ? { fileName: title } : {}),
		updatedAt: normalizeTimestampMs(now) || Date.now()
	};
	const trimmed = Object.entries(owners)
		.sort((a, b) => b[1].updatedAt - a[1].updatedAt)
		.slice(0, READING_FILE_OWNER_LIMIT);
	try {
		storage.setItem(readingFileOwnerStorageKey(uid), JSON.stringify(Object.fromEntries(trimmed)));
	} catch {
		// Private mode / quota: reading keeps working without the index.
	}
};

export const buildNoteResume = (input: {
	noteId: string;
	pageId?: string | null;
	progress: number | null;
	updatedAt: number;
	note: any;
	untitledLabel: string;
}): ResumeRecord | null => {
	const noteId = String(input.noteId ?? '').trim();
	const note = asRecord(input.note);
	if (!noteId || !note) return null;
	const actualId = String(note.id ?? noteId).trim();
	if (actualId !== noteId) return null;

	const resolvedTitle =
		(typeof note.title === 'string' && note.title.trim()) || String(input.untitledLabel ?? '').trim();
	if (!resolvedTitle) return null;

	const pageId = String(input.pageId ?? '').trim();
	let contextTitle = '';
	if (pageId && Array.isArray(note.pages)) {
		const page = note.pages.find((entry: any) => asRecord(entry)?.id === pageId);
		const pageTitle = typeof page?.title === 'string' ? page.title.trim() : '';
		if (pageTitle) contextTitle = pageTitle;
	}

	return {
		kind: 'note',
		resourceId: noteId,
		...(pageId ? { pageId } : {}),
		title: resolvedTitle,
		...(contextTitle ? { contextTitle } : {}),
		progress: clampUnit(input.progress),
		updatedAt: normalizeTimestampMs(input.updatedAt),
		href: noteHref(noteId, pageId || undefined)
	};
};

export const buildFileResume = (input: {
	fileId: string;
	knowledgeId: string;
	fileTitle: string;
	knowledgeName?: string | null;
	progress: number | null;
	updatedAt: number;
}): ResumeRecord | null => {
	const fileId = String(input.fileId ?? '').trim();
	const knowledgeId = String(input.knowledgeId ?? '').trim();
	const fileTitle = String(input.fileTitle ?? '').trim();
	if (!fileId || !knowledgeId || !fileTitle) return null;
	const knowledgeName = String(input.knowledgeName ?? '').trim();
	return {
		kind: 'file',
		resourceId: fileId,
		fileId,
		knowledgeId,
		title: fileTitle,
		...(knowledgeName ? { contextTitle: knowledgeName } : {}),
		progress: clampUnit(input.progress),
		updatedAt: normalizeTimestampMs(input.updatedAt),
		href: knowledgeFileHref(knowledgeId, fileId)
	};
};

// ---------------------------------------------------------------------------
// Knowledge-file lookup helpers (used to resolve a `knowledge:<user>:<fileId>`
// reading key back to a real knowledge base + file name).
// ---------------------------------------------------------------------------

export const knowledgeNameFromList = (
	bases: Array<{ id: string; name?: string | null }> | null | undefined,
	knowledgeId: unknown
): string => {
	const id = String(knowledgeId ?? '').trim();
	if (!id || !Array.isArray(bases)) return '';
	const match = bases.find((base) => String(base?.id ?? '') === id);
	return String(match?.name ?? '').trim();
};

export const matchKnowledgeFile = (
	rawItems: unknown,
	fileId: string,
	options: { fallbackKnowledgeId?: string; knowledgeName?: string } = {}
): ResolvedKnowledgeFile | null => {
	const target = String(fileId ?? '').trim();
	if (!target) return null;
	const items = extractItems(rawItems);
	const fallbackKnowledgeId = String(options.fallbackKnowledgeId ?? '').trim();

	const readId = (item: Record<string, any>): string =>
		String(item.id ?? item.file_id ?? item.fileId ?? '').trim();
	const readName = (item: Record<string, any>): string =>
		String(item.filename ?? item.meta?.name ?? item.name ?? item.title ?? '').trim();
	const readKnowledgeId = (item: Record<string, any>): string => {
		const direct = String(
			item.knowledge_id ??
				item.knowledgeId ??
				item.collection?.id ??
				item.collection?.knowledge_id ??
				item.collection?.knowledgeId ??
				item.knowledge?.id ??
				item.meta?.knowledge_id ??
				item.meta?.knowledgeId ??
				item.meta?.data?.knowledge_id ??
				item.meta?.data?.knowledgeId ??
				''
		).trim();
		if (direct) return direct;
		const url = typeof item.url === 'string' ? item.url : '';
		if (url) {
			try {
				const match = new URL(url, 'http://localhost').pathname.match(
					/^\/workspace\/knowledge\/([^/]+)/
				);
				if (match?.[1]) return decodeURIComponent(match[1]);
			} catch {
				/* ignore malformed urls */
			}
		}
		return fallbackKnowledgeId;
	};

	const byId = items.find((entry) => {
		const item = asRecord(entry);
		return !!item && readId(item) === target;
	});
	const matched =
		byId ??
		items.find((entry) => {
			const item = asRecord(entry);
			return !!item && readName(item) === target;
		});
	const item = asRecord(matched);
	if (!item) return null;
	const knowledgeId = readKnowledgeId(item);
	const fileTitle = readName(item);
	if (!knowledgeId || !fileTitle) return null;
	const collectionName =
		String(item.collection?.name ?? item.knowledge?.name ?? '').trim() || options.knowledgeName?.trim() || '';
	const resolvedFileId = readId(item) || target;
	return {
		fileId: resolvedFileId,
		knowledgeId,
		fileTitle,
		...(collectionName ? { knowledgeName: collectionName } : {})
	};
};

/** Extracts the owning knowledge base id from a `/files/{id}` record, if present. */
export const knowledgeIdFromFileRecord = (raw: unknown): string => {
	const item = asRecord(raw);
	if (!item) return '';
	return String(
		item.meta?.data?.knowledge_id ??
			item.meta?.data?.knowledgeId ??
			item.meta?.knowledge_id ??
			item.meta?.knowledgeId ??
			item.knowledge_id ??
			item.knowledgeId ??
			item.collection?.id ??
			item.collection?.knowledge_id ??
			item.knowledge?.id ??
			''
	).trim();
};
