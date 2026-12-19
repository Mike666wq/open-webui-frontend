/**
 * 栖页外观系统（独立于现有 Open WebUI appearance 模块）
 *
 * - 三组枚举：外层背景 scene、资料纸张 material、笔记纸张 note。
 * - 偏好只按用户存到本机 localStorage（仅枚举值，不存正文）；读写失败时退回按用户隔离的内存。
 * - 根元素 data-qy-scene / data-qy-material / data-qy-note 始终同步（含 original），组件卸载不清除。
 * - 本文件不直接依赖 $lib/stores，便于离线单测；账号切换同步见 appearanceSync.ts。
 */
import { readable, type Readable } from 'svelte/store';

export const QY_SCENES = ['original', 'mist', 'dusk', 'plain'] as const;
export type QyScene = (typeof QY_SCENES)[number];

export const QY_PAPERS = ['original', 'white', 'green', 'night'] as const;
export type QyPaper = (typeof QY_PAPERS)[number];

export type QySectionId = 'scene' | 'material' | 'note';
export type QyResetTarget = QySectionId | 'all';

export interface QyAppearancePrefs {
	scene: QyScene;
	material: QyPaper;
	note: QyPaper;
}

export interface QyAppearanceSnapshot extends QyAppearancePrefs {
	/** 规范化后的当前用户键；未登录 / 空 id 为 guest */
	userId: string;
	/** 最近一次读写本机存储是否成功；false 表示当前仅内存生效 */
	storageOk: boolean;
	revision: number;
}

export interface QyAppearanceOption<T extends string> {
	value: T;
	label: string;
	hint: string;
}

export interface QySectionMeta {
	id: QySectionId;
	title: string;
	hint: string;
}

export const QY_APPEARANCE_KEY_PREFIX = 'qiyue.studio.appearance.v1:';
export const QY_APPEARANCE_GUEST = 'guest';

export const QY_APPEARANCE_DEFAULT: Readonly<QyAppearancePrefs> = Object.freeze({
	scene: 'original',
	material: 'original',
	note: 'original'
});

export const QY_SCENE_OPTIONS: readonly QyAppearanceOption<QyScene>[] = [
	{ value: 'original', label: '原版', hint: '保留现状' },
	{ value: 'mist', label: '雾晨', hint: '青白晨雾' },
	{ value: 'dusk', label: '暮夜', hint: '深蓝夜色' },
	{ value: 'plain', label: '纯色', hint: '单一底色' }
];

export const QY_PAPER_OPTIONS: readonly QyAppearanceOption<QyPaper>[] = [
	{ value: 'original', label: '原版', hint: '暖白原纸' },
	{ value: 'white', label: '素白', hint: '清透纸墨' },
	{ value: 'green', label: '浅豆绿', hint: '豆绿松烟' },
	{ value: 'night', label: '深夜', hint: '墨蓝暖字' }
];

export const QY_SECTIONS: readonly QySectionMeta[] = [
	{ id: 'scene', title: '外层背景', hint: '窗口外侧、场景与桌面底色' },
	{ id: 'material', title: '资料纸张', hint: '讲义正文、课程目录、图注与检索' },
	{ id: 'note', title: '笔记纸张', hint: '随文批注、问答面板与本课笔记' }
];

export function isQyScene(value: unknown): value is QyScene {
	return typeof value === 'string' && (QY_SCENES as readonly string[]).includes(value);
}

export function isQyPaper(value: unknown): value is QyPaper {
	return typeof value === 'string' && (QY_PAPERS as readonly string[]).includes(value);
}

/** 仅保留三个合法的枚举字段，缺失或非法值回落到 original，丢弃其它任何字段。 */
export function normalizeQyAppearance(input: unknown): QyAppearancePrefs {
	const record =
		input && typeof input === 'object' && !Array.isArray(input)
			? (input as Record<string, unknown>)
			: {};
	return {
		scene: isQyScene(record.scene) ? record.scene : 'original',
		material: isQyPaper(record.material) ? record.material : 'original',
		note: isQyPaper(record.note) ? record.note : 'original'
	};
}

/** 匿名 / 未登录 / 空字符串统一归到 guest，避免键碰撞。 */
export function appearanceUserKey(userId?: string | null): string {
	if (typeof userId !== 'string') return QY_APPEARANCE_GUEST;
	const trimmed = userId.trim();
	return trimmed ? trimmed : QY_APPEARANCE_GUEST;
}

export function appearanceStorageKey(userId?: string | null): string {
	return `${QY_APPEARANCE_KEY_PREFIX}${appearanceUserKey(userId)}`;
}

export interface QyStorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

export interface QyRootLike {
	dataset: Record<string, string | undefined>;
}

export interface QyStorageReadResult {
	prefs: QyAppearancePrefs;
	ok: boolean;
	found: boolean;
}

/** 只序列化三个枚举字段，不携带任何正文、笔记或时间戳。 */
export function serializeQyAppearance(prefs: QyAppearancePrefs): string {
	const clean = normalizeQyAppearance(prefs);
	return JSON.stringify({ scene: clean.scene, material: clean.material, note: clean.note });
}

export function readStoredQyAppearance(
	userId: string | null | undefined,
	storage: QyStorageLike | null
): QyStorageReadResult {
	const fallback = { ...QY_APPEARANCE_DEFAULT };
	if (!storage) return { prefs: fallback, ok: false, found: false };

	let raw: string | null;
	try {
		raw = storage.getItem(appearanceStorageKey(userId));
	} catch {
		return { prefs: fallback, ok: false, found: false };
	}

	if (raw === null || raw === undefined) return { prefs: fallback, ok: true, found: false };

	try {
		return { prefs: normalizeQyAppearance(JSON.parse(raw)), ok: true, found: true };
	} catch {
		// 值损坏时回到默认值，存储本身仍可用；下次写入会覆盖。
		return { prefs: fallback, ok: true, found: true };
	}
}

export function writeStoredQyAppearance(
	userId: string | null | undefined,
	prefs: QyAppearancePrefs,
	storage: QyStorageLike | null
): boolean {
	if (!storage) return false;
	try {
		storage.setItem(appearanceStorageKey(userId), serializeQyAppearance(prefs));
		return true;
	} catch {
		return false;
	}
}

function defaultGetStorage(): QyStorageLike | null {
	try {
		return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
	} catch {
		return null;
	}
}

function defaultGetRoot(): QyRootLike | null {
	try {
		return typeof document !== 'undefined' && document.documentElement
			? (document.documentElement as unknown as QyRootLike)
			: null;
	} catch {
		return null;
	}
}

export interface QyAppearanceHubOptions {
	getStorage?: () => QyStorageLike | null;
	getRoot?: () => QyRootLike | null;
	/** 是否监听跨标签页 storage 事件（浏览器默认开启，单测可关闭） */
	listenStorage?: boolean;
}

export interface QyAppearanceHub {
	getSnapshot(): QyAppearanceSnapshot;
	subscribe(run: (snapshot: QyAppearanceSnapshot) => void): () => void;
	/** 切换当前用户；不同用户的偏好互不串用，未登录回落 guest。 */
	setUser(userId?: string | null): QyAppearanceSnapshot;
	set(partial: Partial<QyAppearancePrefs>): QyAppearanceSnapshot;
	/** 重置单个分区或全部（all）。 */
	reset(target: QyResetTarget): QyAppearanceSnapshot;
	/** 把当前偏好写入根元素 dataset（含 original），不依赖组件挂载状态。 */
	applyRoot(): void;
	/** 从本机存储重新读取当前用户偏好（storage 事件或手动刷新）。 */
	refreshFromStorage(): void;
	dispose(): void;
}

interface UserEntry {
	prefs: QyAppearancePrefs;
	storageOk: boolean;
}

export function createAppearanceHub(options: QyAppearanceHubOptions = {}): QyAppearanceHub {
	const getStorage = options.getStorage ?? defaultGetStorage;
	const getRoot = options.getRoot ?? defaultGetRoot;
	const entries = new Map<string, UserEntry>();
	const subscribers = new Set<(snapshot: QyAppearanceSnapshot) => void>();

	let currentUser = QY_APPEARANCE_GUEST;
	let prefs: QyAppearancePrefs = { ...QY_APPEARANCE_DEFAULT };
	let storageOk = false;
	let revision = 0;
	let disposed = false;

	function snapshot(): QyAppearanceSnapshot {
		return { ...prefs, userId: currentUser, storageOk, revision };
	}

	function safeStorage(): QyStorageLike | null {
		try {
			return getStorage();
		} catch {
			return null;
		}
	}

	function notify(): void {
		const next = snapshot();
		for (const run of [...subscribers]) {
			try {
				run(next);
			} catch (error) {
				console.error('[qiyue appearance] subscriber failed', error);
			}
		}
	}

	function applyRoot(): void {
		let root: QyRootLike | null = null;
		try {
			root = getRoot();
		} catch {
			root = null;
		}
		if (!root || !root.dataset) return;
		root.dataset.qyScene = prefs.scene;
		root.dataset.qyMaterial = prefs.material;
		root.dataset.qyNote = prefs.note;
	}

	function remember(): void {
		entries.set(currentUser, { prefs: { ...prefs }, storageOk });
	}

	function setUser(userId?: string | null): QyAppearanceSnapshot {
		const key = appearanceUserKey(userId);
		// 同一用户重复调用（例如多个实例挂载）保持幂等，不重复广播。
		if (key === currentUser && entries.has(key)) return snapshot();

		const existing = entries.get(key);
		const storage = safeStorage();

		if (existing && !existing.storageOk) {
			// 上次存储不可用：直接沿用该用户本次会话的内存偏好。
			currentUser = key;
			prefs = { ...existing.prefs };
			storageOk = false;
		} else {
			const result = readStoredQyAppearance(key, storage);
			if (result.ok) {
				currentUser = key;
				prefs = result.prefs;
				storageOk = true;
				remember();
			} else if (existing) {
				currentUser = key;
				prefs = { ...existing.prefs };
				storageOk = false;
				remember();
			} else {
				currentUser = key;
				prefs = { ...QY_APPEARANCE_DEFAULT };
				storageOk = false;
				remember();
			}
		}

		applyRoot();
		revision += 1;
		notify();
		return snapshot();
	}

	function set(partial: Partial<QyAppearancePrefs>): QyAppearanceSnapshot {
		const next: QyAppearancePrefs = {
			scene:
				partial && partial.scene !== undefined && isQyScene(partial.scene)
					? partial.scene
					: prefs.scene,
			material:
				partial && partial.material !== undefined && isQyPaper(partial.material)
					? partial.material
					: prefs.material,
			note:
				partial && partial.note !== undefined && isQyPaper(partial.note) ? partial.note : prefs.note
		};

		if (
			next.scene === prefs.scene &&
			next.material === prefs.material &&
			next.note === prefs.note
		) {
			return snapshot();
		}

		prefs = next;
		storageOk = writeStoredQyAppearance(currentUser, prefs, safeStorage());
		remember();
		applyRoot();
		revision += 1;
		notify();
		return snapshot();
	}

	function reset(target: QyResetTarget): QyAppearanceSnapshot {
		if (target === 'all') {
			return set({ scene: 'original', material: 'original', note: 'original' });
		}
		if (target === 'scene') return set({ scene: 'original' });
		if (target === 'material') return set({ material: 'original' });
		if (target === 'note') return set({ note: 'original' });
		return snapshot();
	}

	function refreshFromStorage(): void {
		const storage = safeStorage();
		if (!storage) {
			if (storageOk) {
				storageOk = false;
				remember();
				revision += 1;
				notify();
			}
			return;
		}
		const result = readStoredQyAppearance(currentUser, storage);
		const next = result.ok ? result.prefs : prefs;
		const changed =
			next.scene !== prefs.scene ||
			next.material !== prefs.material ||
			next.note !== prefs.note ||
			result.ok !== storageOk;
		prefs = { ...next };
		storageOk = result.ok;
		remember();
		if (changed) {
			applyRoot();
			revision += 1;
			notify();
		}
	}

	function handleStorageEvent(event: StorageEvent): void {
		if (event.key === null || event.key === appearanceStorageKey(currentUser)) {
			refreshFromStorage();
		}
	}

	const listening =
		options.listenStorage !== false &&
		typeof window !== 'undefined' &&
		typeof window.addEventListener === 'function';
	if (listening) window.addEventListener('storage', handleStorageEvent);

	// 初始化时载入当前（guest）偏好并立即把三组根属性写到 documentElement。
	setUser(undefined);

	return {
		getSnapshot: snapshot,
		subscribe(run) {
			subscribers.add(run);
			run(snapshot());
			return () => {
				subscribers.delete(run);
			};
		},
		setUser,
		set,
		reset,
		applyRoot,
		refreshFromStorage,
		dispose() {
			if (disposed) return;
			disposed = true;
			subscribers.clear();
			if (listening) window.removeEventListener('storage', handleStorageEvent);
		}
	};
}

/** 应用内单例；模块加载即应用根属性，不随组件卸载清除。 */
export const appearanceHub: QyAppearanceHub = createAppearanceHub();

export const appearance: Readable<QyAppearanceSnapshot> = readable(
	appearanceHub.getSnapshot(),
	(set) => appearanceHub.subscribe(set)
);

/* ------------------------------------------------------------------ */
/* 多实例共享的弹层归属：同一时刻只允许一个 Appearance 实例打开弹层。     */
/* ------------------------------------------------------------------ */

export interface QyAppearanceDialogOwner {
	get(): string | null;
	open(id: string): void;
	close(id?: string): void;
	subscribe(run: (owner: string | null) => void): () => void;
}

export function createAppearanceDialogOwner(): QyAppearanceDialogOwner {
	let owner: string | null = null;
	const subscribers = new Set<(owner: string | null) => void>();

	function emit(): void {
		for (const run of [...subscribers]) safeRun(run);
	}

	function safeRun(run: (owner: string | null) => void): void {
		try {
			run(owner);
		} catch (error) {
			console.error('[qiyue appearance] dialog subscriber failed', error);
		}
	}

	return {
		get: () => owner,
		open(id: string) {
			const next = typeof id === 'string' && id ? id : null;
			if (next === owner) return;
			owner = next;
			emit();
		},
		close(id?: string) {
			if (id !== undefined && owner !== id) return;
			if (owner === null) return;
			owner = null;
			emit();
		},
		subscribe(run) {
			subscribers.add(run);
			safeRun(run);
			return () => {
				subscribers.delete(run);
			};
		}
	};
}

export const appearanceDialogOwner: QyAppearanceDialogOwner = createAppearanceDialogOwner();

export const appearanceDialog: Readable<string | null> = readable(
	appearanceDialogOwner.get(),
	(set) => appearanceDialogOwner.subscribe(set)
);

export function openAppearanceDialog(id: string): void {
	appearanceDialogOwner.open(id);
}

export function closeAppearanceDialog(id?: string): void {
	appearanceDialogOwner.close(id);
}
