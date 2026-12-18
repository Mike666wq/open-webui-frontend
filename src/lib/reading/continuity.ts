import {
	normalizeReadingProgress,
	normalizeReadingUpdatedAt,
	isValidReadingProgressTarget,
	readingProgressApi,
	type ReadingProgressApiResult,
	type ReadingProgressTarget
} from '$lib/apis/reading-progress';
import { fallbackScrollTarget, type ReadingKeeper } from './anchor';
import { loadReadingAnchor, type ReadingStorage } from './position';

export type ReadingResumePrompt = {
	progress: number;
	updated_at: number;
	percent: number;
	conflict?: boolean;
};

export type ReadingContinuityMeta = {
	progress: number;
	updated_at: number;
};

export type ReadingContinuityApi = {
	get: (
		token: string,
		target: ReadingProgressTarget,
		options?: { signal?: AbortSignal }
	) => Promise<ReadingProgressApiResult>;
	put: (
		token: string,
		target: ReadingProgressTarget,
		payload: { progress: number; expected_updated_at: number },
		options?: { signal?: AbortSignal }
	) => Promise<ReadingProgressApiResult>;
};

export type ReadingContinuityOptions = {
	getContainer: () => HTMLElement | null | undefined;
	getKeeper: () => ReadingKeeper | null | undefined;
	getKey: () => string;
	getTarget: () => ReadingProgressTarget | null;
	getToken: () => string;
	getStorage?: () => ReadingStorage | null | undefined;
	isActive?: () => boolean;
	onPrompt?: (prompt: ReadingResumePrompt | null) => void;
	api?: ReadingContinuityApi;
	throttleMs?: number;
	promptThreshold?: number;
	now?: () => number;
};

export interface ReadingContinuity {
	connect(): void;
	sync(): void;
	acceptPrompt(): void;
	dismissPrompt(): void;
	getPrompt(): ReadingResumePrompt | null;
	dispose(): void;
}

export const CONTINUITY_META_PREFIX = 'owui:reading-continuity:';
const DEFAULT_THROTTLE_MS = 1500;
const DEFAULT_PROMPT_THRESHOLD = 0.02;
const SCROLL_IDLE_MS = 350;
const SCROLL_KEYS = new Set([
	'PageDown',
	'PageUp',
	'ArrowDown',
	'ArrowUp',
	'Home',
	'End',
	' '
]);

const clampProgress = (value: number): number =>
	Math.max(0, Math.min(1, Math.round(value * 10000) / 10000));

export const progressPercent = (progress: number): number =>
	Math.round(Math.max(0, Math.min(1, progress)) * 100);

export const continuityMetaKey = (readingKey: string): string =>
	`${CONTINUITY_META_PREFIX}${readingKey}`;

export const loadContinuityMeta = (
	storage: ReadingStorage | null | undefined,
	readingKey: string
): ReadingContinuityMeta | null => {
	if (!storage || !readingKey) return null;
	try {
		const raw = storage.getItem(continuityMetaKey(readingKey));
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Record<string, unknown> | null;
		const progress = normalizeReadingProgress(parsed?.progress);
		const updatedAt = normalizeReadingUpdatedAt(parsed?.updated_at);
		if (progress === null || updatedAt <= 0) return null;
		return { progress, updated_at: updatedAt };
	} catch {
		return null;
	}
};

export const saveContinuityMeta = (
	storage: ReadingStorage | null | undefined,
	readingKey: string,
	meta: ReadingContinuityMeta
): void => {
	if (!storage || !readingKey) return;
	const progress = normalizeReadingProgress(meta.progress);
	const updatedAt = normalizeReadingUpdatedAt(meta.updated_at);
	if (progress === null || updatedAt <= 0) return;
	try {
		storage.setItem(
			continuityMetaKey(readingKey),
			JSON.stringify({ progress, updated_at: updatedAt })
		);
	} catch {
		// Storage may be unavailable in private mode; continuity still degrades quietly.
	}
};

export const noteReadingProgressTarget = (
	noteId: string | null | undefined,
	pageId: string | null | undefined
): ReadingProgressTarget | null => {
	const resourceId = String(noteId ?? '').trim();
	const page = String(pageId ?? '').trim();
	if (!resourceId || !page) return null;
	return { kind: 'note', resourceId, pageId: page };
};

/** Extracts a `file` target from the existing `knowledge:<user>:<fileId>` key. */
export const knowledgeReadingProgressTarget = (
	readingKey: string | null | undefined
): ReadingProgressTarget | null => {
	const key = String(readingKey ?? '');
	if (!key.startsWith('knowledge:')) return null;
	const firstColon = key.indexOf(':');
	const secondColon = key.indexOf(':', firstColon + 1);
	if (firstColon === -1 || secondColon === -1) return null;
	const resourceId = key.slice(secondColon + 1).trim();
	if (!resourceId) return null;
	return { kind: 'file', resourceId };
};

const sameTarget = (
	a: ReadingProgressTarget | null | undefined,
	b: ReadingProgressTarget | null | undefined
): boolean =>
	!!a &&
	!!b &&
	a.kind === b.kind &&
	a.resourceId === b.resourceId &&
	(a.kind === 'file' || (a.pageId ?? '') === (b.pageId ?? ''));

export const progressFromScroll = (
	container: HTMLElement | null | undefined
): number | null => {
	if (!container) return null;
	const scrollTop = Number(container.scrollTop);
	const maxScrollTop = Number(container.scrollHeight) - Number(container.clientHeight);
	if (!Number.isFinite(scrollTop) || !Number.isFinite(maxScrollTop) || maxScrollTop <= 0) {
		return null;
	}
	return clampProgress(scrollTop / maxScrollTop);
};

export type RemoteResumeDecision = {
	remoteProgress: number | null;
	remoteUpdatedAt: number;
	localProgress: number | null | undefined;
	localMeta: ReadingContinuityMeta | null;
	userScrolled: boolean;
	threshold?: number;
};

export const shouldOfferRemoteResume = (input: RemoteResumeDecision): boolean => {
	const remote = normalizeReadingProgress(input.remoteProgress);
	if (remote === null || remote <= 0 || !(input.remoteUpdatedAt > 0)) return false;
	if (input.userScrolled) return false;
	const local = normalizeReadingProgress(input.localProgress) ?? 0;
	const threshold = Math.max(0.001, input.threshold ?? DEFAULT_PROMPT_THRESHOLD);
	if (Math.abs(remote - local) < threshold) return false;
	if (input.localMeta && input.remoteUpdatedAt <= input.localMeta.updated_at) return false;
	return true;
};

type Session = {
	key: string;
	target: ReadingProgressTarget;
	token: string;
	controller: AbortController;
	ready: boolean;
	disabled: boolean;
	expectedUpdatedAt: number;
	lastUploadedProgress: number | null;
	lastUploadAt: number;
	dirty: boolean;
	inFlightPut: boolean;
	resolvingConflict: boolean;
	userScrolled: boolean;
	prompt: ReadingResumePrompt | null;
	uploadTimer: ReturnType<typeof setTimeout> | null;
	scrollIdleTimer: ReturnType<typeof setTimeout> | null;
	userScrolling: boolean;
};

const isEditableTarget = (target: EventTarget | null): boolean => {
	const element = target as HTMLElement | null;
	if (!element) return false;
	return (
		element.isContentEditable ||
		/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(element.tagName) ||
		!!element.closest?.(
			'[contenteditable="true"], button, a, input, textarea, select, [role="button"]'
		)
	);
};

export function createReadingContinuity(
	options: ReadingContinuityOptions
): ReadingContinuity {
	const api = options.api ?? readingProgressApi;
	const throttleMs = Math.max(0, options.throttleMs ?? DEFAULT_THROTTLE_MS);
	const promptThreshold = Math.max(0.001, options.promptThreshold ?? DEFAULT_PROMPT_THRESHOLD);
	const now = options.now ?? (() => Date.now());

	let disposed = false;
	let session: Session | null = null;
	let attachedContainer: HTMLElement | null = null;
	let windowListening = false;

	const resolveStorage = (): ReadingStorage | null => {
		try {
			if (options.getStorage) return options.getStorage() ?? null;
			return typeof window !== 'undefined' ? window.localStorage : null;
		} catch {
			return null;
		}
	};

	const isCurrent = (candidate: Session | null): candidate is Session => {
		if (
			disposed ||
			!candidate ||
			session !== candidate ||
			candidate.controller.signal.aborted
		) {
			return false;
		}
		const key = String(options.getKey() ?? '').trim();
		const token = String(options.getToken() ?? '').trim();
		const target = options.getTarget?.() ?? null;
		if (key !== candidate.key || token !== candidate.token || !sameTarget(target, candidate.target)) {
			return false;
		}
		if (options.isActive && !options.isActive()) return false;
		return true;
	};

	const emitPrompt = (s: Session, prompt: ReadingResumePrompt | null) => {
		s.prompt = prompt;
		try {
			options.onPrompt?.(prompt);
		} catch {
			// UI prompt is optional; reading must continue if the callback fails.
		}
	};

	const clearTimer = (timer: ReturnType<typeof setTimeout> | null) => {
		if (timer !== null) clearTimeout(timer);
	};

	const clearSessionTimers = (s: Session) => {
		clearTimer(s.uploadTimer);
		s.uploadTimer = null;
		clearTimer(s.scrollIdleTimer);
		s.scrollIdleTimer = null;
		s.userScrolling = false;
	};

	const resetSession = () => {
		if (!session) return;
		const previous = session;
		session = null;
		previous.controller.abort();
		clearSessionTimers(previous);
		if (previous.prompt) {
			previous.prompt = null;
			try {
				options.onPrompt?.(null);
			} catch {
				/* ignore */
			}
		}
	};

	const currentLocalProgress = (s: Session): number => {
		const keeper = options.getKeeper?.();
		const container = options.getContainer?.();
		const storage = resolveStorage();
		const anchor = keeper?.lastAnchor?.() ?? null;
		if (keeper?.isRestoring?.()) {
			const saved = loadReadingAnchor(storage, s.key);
			if (saved) return clampProgress(saved.progress);
			if (anchor && Number.isFinite(anchor.progress)) return clampProgress(anchor.progress);
		}
		const ratio = progressFromScroll(container);
		if (ratio !== null) return ratio;
		if (anchor && Number.isFinite(anchor.progress)) return clampProgress(anchor.progress);
		const saved = loadReadingAnchor(storage, s.key);
		return saved ? clampProgress(saved.progress) : 0;
	};

	const clearPrompt = (s: Session, markSeen: boolean) => {
		if (!s.prompt) return;
		const prompt = s.prompt;
		if (markSeen) {
			saveContinuityMeta(resolveStorage(), s.key, {
				progress: currentLocalProgress(s),
				updated_at: prompt.updated_at
			});
		}
		emitPrompt(s, null);
	};

	const scheduleUpload = (s: Session) => {
		if (disposed || session !== s || s.controller.signal.aborted) return;
		if (s.disabled || !s.ready || s.resolvingConflict || s.uploadTimer !== null) return;
		const elapsed = now() - s.lastUploadAt;
		const delay = elapsed >= throttleMs ? 0 : throttleMs - elapsed;
		s.uploadTimer = setTimeout(() => {
			s.uploadTimer = null;
			void flushUpload(s);
		}, delay);
	};

	const flushUpload = async (s: Session) => {
		if (disposed || session !== s || s.controller.signal.aborted) return;
		if (s.resolvingConflict) {
			s.dirty = false;
			return;
		}
		if (s.disabled || !s.ready || s.inFlightPut) {
			if (s.inFlightPut) s.dirty = true;
			return;
		}
		const keeper = options.getKeeper?.();
		if (keeper?.isRestoring?.()) return;
		if (s.dirty === false && s.lastUploadedProgress !== null) return;
		s.dirty = false;
		if (s.prompt) clearPrompt(s, true);

		const container = options.getContainer?.();
		const anchor = keeper?.capture?.() ?? keeper?.lastAnchor?.() ?? null;
		let progress = progressFromScroll(container);
		if (progress === null) progress = anchor ? clampProgress(anchor.progress) : null;
		if (progress === null) return;
		progress = clampProgress(progress);
		if (
			s.lastUploadedProgress !== null &&
			Math.abs(progress - s.lastUploadedProgress) < 0.0005
		) {
			return;
		}

		const token = String(options.getToken() ?? '');
		if (!token || token !== s.token) {
			sync();
			return;
		}
		const expectedUpdatedAt = s.expectedUpdatedAt;
		s.lastUploadAt = now();
		s.inFlightPut = true;
		let result: ReadingProgressApiResult;
		try {
			result = await api.put(
				token,
				s.target,
				{ progress, expected_updated_at: expectedUpdatedAt },
				{ signal: s.controller.signal }
			);
		} catch {
			if (isCurrent(s)) s.inFlightPut = false;
			return;
		}
		if (!isCurrent(s) || String(options.getToken() ?? '') !== s.token) {
			if (isCurrent(s)) s.inFlightPut = false;
			return;
		}
		s.inFlightPut = false;

		if (result.status === 'unavailable') {
			s.disabled = true;
			return;
		}
		if (result.status === 'conflict') {
			s.dirty = false;
			clearTimer(s.uploadTimer);
			s.uploadTimer = null;
			void resolveConflict(s);
			return;
		}
		if (result.status === 'ok') {
			const progressValue = normalizeReadingProgress(result.progress) ?? progress;
			const updatedAt = normalizeReadingUpdatedAt(result.updated_at);
			s.expectedUpdatedAt = updatedAt;
			s.lastUploadedProgress = progressValue;
			saveContinuityMeta(resolveStorage(), s.key, {
				progress: progressValue,
				updated_at: updatedAt
			});
			if (s.dirty) scheduleUpload(s);
		}
	};

	const resolveConflict = async (s: Session) => {
		if (!isCurrent(s) || s.resolvingConflict) return;
		s.resolvingConflict = true;
		try {
			const result = await api.get(s.token, s.target, { signal: s.controller.signal });
			if (!isCurrent(s) || String(options.getToken() ?? '') !== s.token) return;
			if (result.status === 'unavailable') {
				s.disabled = true;
				return;
			}
			if (result.status !== 'ok') return;
			const remoteProgress = normalizeReadingProgress(result.progress);
			const remoteUpdatedAt = normalizeReadingUpdatedAt(result.updated_at);
			s.expectedUpdatedAt = remoteUpdatedAt;
			s.dirty = false;
			clearTimer(s.uploadTimer);
			s.uploadTimer = null;
			const localProgress = currentLocalProgress(s);
			if (
				remoteProgress !== null &&
				remoteProgress > 0 &&
				remoteUpdatedAt > 0 &&
				Math.abs(remoteProgress - localProgress) >= 0.0005
			) {
				emitPrompt(s, {
					progress: remoteProgress,
					updated_at: remoteUpdatedAt,
					percent: progressPercent(remoteProgress),
					conflict: true
				});
			} else {
				saveContinuityMeta(resolveStorage(), s.key, {
					progress: remoteProgress ?? localProgress,
					updated_at: remoteUpdatedAt
				});
			}
		} catch {
			// Conflict resolution never forces an upload; next user scroll can retry with fresh state.
		} finally {
			if (isCurrent(s)) s.resolvingConflict = false;
		}
	};

	const handleGet = (s: Session, result: ReadingProgressApiResult) => {
		if (!isCurrent(s) || String(options.getToken() ?? '') !== s.token) return;
		if (result.status === 'unavailable' || result.status === 'conflict') {
			s.disabled = true;
			s.ready = false;
			return;
		}
		s.ready = true;
		const remoteProgress = normalizeReadingProgress(result.progress);
		const remoteUpdatedAt = normalizeReadingUpdatedAt(result.updated_at);
		s.expectedUpdatedAt = remoteUpdatedAt;
		const storage = resolveStorage();
		const localMeta = loadContinuityMeta(storage, s.key);
		const localProgress = currentLocalProgress(s);

		if (
			shouldOfferRemoteResume({
				remoteProgress,
				remoteUpdatedAt,
				localProgress,
				localMeta,
				userScrolled: s.userScrolled,
				threshold: promptThreshold
			})
		) {
			emitPrompt(s, {
				progress: remoteProgress as number,
				updated_at: remoteUpdatedAt,
				percent: progressPercent(remoteProgress as number),
				conflict: false
			});
		} else if (
			remoteProgress !== null &&
			remoteUpdatedAt > 0 &&
			(!localMeta || remoteUpdatedAt > localMeta.updated_at) &&
			Math.abs(remoteProgress - localProgress) < promptThreshold
		) {
			saveContinuityMeta(storage, s.key, {
				progress: remoteProgress,
				updated_at: remoteUpdatedAt
			});
		}

		if (s.dirty && !s.disabled) scheduleUpload(s);
	};

	const markUserScroll = (s: Session) => {
		if (!isCurrent(s)) return;
		s.userScrolled = true;
		s.userScrolling = true;
		clearTimer(s.scrollIdleTimer);
		s.scrollIdleTimer = setTimeout(() => {
			s.scrollIdleTimer = null;
			s.userScrolling = false;
		}, SCROLL_IDLE_MS);
		if (s.prompt && !s.prompt.conflict) clearPrompt(s, true);
	};

	const handleContainerScroll = (s: Session) => {
		if (!isCurrent(s) || !s.userScrolling) return;
		const keeper = options.getKeeper?.();
		if (keeper?.isRestoring?.()) return;
		s.userScrolled = true;
		clearTimer(s.scrollIdleTimer);
		s.scrollIdleTimer = setTimeout(() => {
			s.scrollIdleTimer = null;
			s.userScrolling = false;
		}, SCROLL_IDLE_MS);
		// A 409 conflict asks the user to choose; don't silently overwrite the
		// other device's progress while momentum scroll continues.
		if (s.prompt?.conflict || s.resolvingConflict) return;
		if (s.prompt) clearPrompt(s, true);
		if (s.disabled) return;
		s.dirty = true;
		if (s.ready) scheduleUpload(s);
	};

	const onContainerInput = () => {
		const s = session;
		if (!isCurrent(s)) return;
		markUserScroll(s);
	};

	const onContainerScrollEvent = () => {
		const s = session;
		if (!isCurrent(s)) return;
		handleContainerScroll(s);
	};

	const onWindowKeyDown = (event: KeyboardEvent) => {
		if (!SCROLL_KEYS.has(event.key)) return;
		if (isEditableTarget(event.target)) return;
		const s = session;
		if (!isCurrent(s)) return;
		markUserScroll(s);
	};

	const onWindowStorage = () => {
		if (disposed) return;
		const currentToken = String(options.getToken() ?? '');
		if (session && session.token !== currentToken) sync();
	};

	const attach = () => {
		const container = options.getContainer?.() ?? null;
		if (container !== attachedContainer) {
			if (attachedContainer) {
				attachedContainer.removeEventListener('scroll', onContainerScrollEvent);
				attachedContainer.removeEventListener('wheel', onContainerInput);
				attachedContainer.removeEventListener('touchstart', onContainerInput);
				attachedContainer.removeEventListener('touchmove', onContainerInput);
				attachedContainer.removeEventListener('pointerdown', onContainerInput);
			}
			attachedContainer = container;
			if (container) {
				container.addEventListener('scroll', onContainerScrollEvent, { passive: true });
				container.addEventListener('wheel', onContainerInput, { passive: true });
				container.addEventListener('touchstart', onContainerInput, { passive: true });
				container.addEventListener('touchmove', onContainerInput, { passive: true });
				container.addEventListener('pointerdown', onContainerInput, { passive: true });
			}
		}
		if (!windowListening && typeof window !== 'undefined') {
			window.addEventListener('keydown', onWindowKeyDown);
			window.addEventListener('storage', onWindowStorage);
			windowListening = true;
		}
	};

	const detach = () => {
		if (attachedContainer) {
			attachedContainer.removeEventListener('scroll', onContainerScrollEvent);
			attachedContainer.removeEventListener('wheel', onContainerInput);
			attachedContainer.removeEventListener('touchstart', onContainerInput);
			attachedContainer.removeEventListener('touchmove', onContainerInput);
			attachedContainer.removeEventListener('pointerdown', onContainerInput);
			attachedContainer = null;
		}
		if (windowListening && typeof window !== 'undefined') {
			window.removeEventListener('keydown', onWindowKeyDown);
			window.removeEventListener('storage', onWindowStorage);
			windowListening = false;
		}
	};

	const createSession = (
		key: string,
		target: ReadingProgressTarget,
		token: string
	): Session => {
		const next: Session = {
			key,
			target,
			token,
			controller: new AbortController(),
			ready: false,
			disabled: false,
			expectedUpdatedAt: 0,
			lastUploadedProgress: null,
			lastUploadAt: 0,
			dirty: false,
			inFlightPut: false,
			resolvingConflict: false,
			userScrolled: false,
			prompt: null,
			uploadTimer: null,
			scrollIdleTimer: null,
			userScrolling: false
		};
		session = next;
		const signal = next.controller.signal;
		void Promise.resolve(api.get(token, target, { signal }))
			.then((result) => handleGet(next, result))
			.catch(() => {
				/* Quiet degradation: old service or network failure keeps local reading. */
			});
		return next;
	};

	function sync() {
		if (disposed) return;
		const key = String(options.getKey() ?? '').trim();
		const target = options.getTarget?.() ?? null;
		const token = String(options.getToken() ?? '').trim();
		const active = options.isActive ? options.isActive() : true;
		const valid = active && !!key && !!token && isValidReadingProgressTarget(target);
		if (!valid) {
			resetSession();
			return;
		}
		if (
			session &&
			!session.controller.signal.aborted &&
			session.key === key &&
			sameTarget(session.target, target) &&
			session.token === token
		) {
			return;
		}
		resetSession();
		createSession(key, target as ReadingProgressTarget, token);
	}

	function connect() {
		if (disposed) return;
		attach();
		sync();
	}

	function acceptPrompt() {
		const s = session;
		if (!isCurrent(s) || !s.prompt) return;
		const prompt = s.prompt;
		emitPrompt(s, null);
		s.expectedUpdatedAt = Math.max(s.expectedUpdatedAt, prompt.updated_at);
		s.lastUploadedProgress = prompt.progress;
		saveContinuityMeta(resolveStorage(), s.key, {
			progress: prompt.progress,
			updated_at: prompt.updated_at
		});
		const container = options.getContainer?.();
		const keeper = options.getKeeper?.();
		if (!container || !keeper) return;
		keeper.cancel?.();
		const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
		const targetTop = fallbackScrollTarget(
			{ quote: '', prefix: '', offset: 0, progress: prompt.progress, scrollTop: 0 },
			maxScrollTop
		);
		container.scrollTop = Math.max(0, Math.min(maxScrollTop, targetTop));
		const anchor = keeper.capture?.() ?? null;
		keeper.restore?.(anchor, targetTop);
	}

	function dismissPrompt() {
		const s = session;
		if (!isCurrent(s) || !s.prompt) return;
		const prompt = s.prompt;
		saveContinuityMeta(resolveStorage(), s.key, {
			progress: currentLocalProgress(s),
			updated_at: prompt.updated_at
		});
		emitPrompt(s, null);
	}

	function getPrompt() {
		return session?.prompt ?? null;
	}

	function dispose() {
		if (disposed) return;
		disposed = true;
		resetSession();
		detach();
	}

	return { connect, sync, acceptPrompt, dismissPrompt, getPrompt, dispose };
}
