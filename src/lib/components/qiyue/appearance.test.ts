import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from 'svelte/compiler';
import { get } from 'svelte/store';
import { afterEach, describe, expect, it } from 'vitest';
import {
	QY_APPEARANCE_DEFAULT,
	QY_APPEARANCE_GUEST,
	QY_APPEARANCE_KEY_PREFIX,
	QY_PAPER_OPTIONS,
	QY_PAPERS,
	QY_SCENE_OPTIONS,
	QY_SCENES,
	QY_SECTIONS,
	appearance,
	appearanceDialog,
	appearanceDialogOwner,
	appearanceHub,
	appearanceStorageKey,
	appearanceUserKey,
	closeAppearanceDialog,
	createAppearanceDialogOwner,
	createAppearanceHub,
	normalizeQyAppearance,
	openAppearanceDialog,
	readStoredQyAppearance,
	serializeQyAppearance,
	writeStoredQyAppearance,
	type QyAppearancePrefs,
	type QyPaper,
	type QyRootLike,
	type QyScene,
	type QyStorageLike
} from './appearance';

/* ------------------------------ helpers ------------------------------ */

function createMemoryStorage(initial: Record<string, string> = {}) {
	const data = new Map<string, string>(Object.entries(initial));
	const storage: QyStorageLike & { data: Map<string, string> } = {
		data,
		getItem(key) {
			return data.has(key) ? (data.get(key) as string) : null;
		},
		setItem(key, value) {
			data.set(key, String(value));
		}
	};
	return storage;
}

function createThrowingStorage(): QyStorageLike {
	return {
		getItem() {
			throw new Error('storage blocked');
		},
		setItem() {
			throw new Error('storage blocked');
		}
	};
}

function createRoot(): QyRootLike & { dataset: Record<string, string | undefined> } {
	return { dataset: {} };
}

function createTestHub(): {
	hub: ReturnType<typeof createAppearanceHub>;
	root: ReturnType<typeof createRoot>;
	storage: ReturnType<typeof createMemoryStorage>;
};
function createTestHub(options: {
	storage?: QyStorageLike | null;
	root?: QyRootLike;
}): {
	hub: ReturnType<typeof createAppearanceHub>;
	root: QyRootLike;
	storage: QyStorageLike | null;
};
function createTestHub(
	options: {
		storage?: QyStorageLike | null;
		root?: QyRootLike;
	} = {}
) {
	const root = options.root ?? createRoot();
	const storage = options.storage === undefined ? createMemoryStorage() : options.storage;
	const hub = createAppearanceHub({
		getStorage: () => storage,
		getRoot: () => root,
		listenStorage: false
	});
	return { hub, root, storage };
}

function readAsset(name: string): string {
	return readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8');
}

const componentSource = readAsset('./Appearance.svelte');
const cssSource = readAsset('./appearance.css');
const hubSource = readAsset('./appearance.ts');
const syncSource = readAsset('./appearanceSync.ts');

function readBlock(css: string, selector: string): string | null {
	const rule = /([^{}]+)\{([^{}]*)\}/g;
	let match: RegExpExecArray | null;
	while ((match = rule.exec(css))) {
		const selectors = match[1]
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.split(',')
			.map((part) => part.trim().replace(/\s+/g, ' '));
		if (selectors.includes(selector)) return match[2];
	}
	return null;
}

function cssVar(block: string, name: string): string | null {
	const match = new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(block);
	return match ? match[1].trim() : null;
}

function luminance(hex: string): number {
	const value = hex.replace('#', '');
	const full =
		value.length === 3
			? value
					.split('')
					.map((c) => c + c)
					.join('')
			: value;
	const channels = [0, 2, 4].map((index) => {
		const raw = parseInt(full.slice(index, index + 2), 16) / 255;
		return raw <= 0.03928 ? raw / 12.92 : Math.pow((raw + 0.055) / 1.055, 2.4);
	});
	return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a: string, b: string): number {
	const l1 = luminance(a);
	const l2 = luminance(b);
	const light = Math.max(l1, l2);
	const dark = Math.min(l1, l2);
	return (light + 0.05) / (dark + 0.05);
}

const REQUIRED_TOKENS = [
	'--qy-paper',
	'--qy-panel',
	'--qy-ink',
	'--qy-muted',
	'--qy-line',
	'--qy-accent'
] as const;

/* ------------------------------ enums ------------------------------ */

describe('qiyue appearance enums & metadata', () => {
	it('uses the agreed scene and paper enums', () => {
		expect([...QY_SCENES]).toEqual(['original', 'mist', 'dusk', 'plain']);
		expect([...QY_PAPERS]).toEqual(['original', 'white', 'green', 'night']);
	});

	it('exposes Chinese labels required by the brief', () => {
		expect(QY_SCENE_OPTIONS.map((o) => [o.value, o.label])).toEqual([
			['original', '原版'],
			['mist', '雾晨'],
			['dusk', '暮夜'],
			['plain', '纯色']
		]);
		expect(QY_PAPER_OPTIONS.map((o) => [o.value, o.label])).toEqual([
			['original', '原版'],
			['white', '素白'],
			['green', '浅豆绿'],
			['night', '深夜']
		]);
		expect(QY_SECTIONS.map((s) => s.id)).toEqual(['scene', 'material', 'note']);
		expect(QY_SECTIONS.map((s) => s.title)).toEqual(['外层背景', '资料纸张', '笔记纸张']);
	});

	it('defaults all three surfaces to original and freezes the default object', () => {
		expect(QY_APPEARANCE_DEFAULT).toEqual({
			scene: 'original',
			material: 'original',
			note: 'original'
		});
		expect(Object.isFrozen(QY_APPEARANCE_DEFAULT)).toBe(true);
	});
});

describe('normalizeQyAppearance', () => {
	it('keeps valid enums and drops any extra fields', () => {
		const normalized = normalizeQyAppearance({
			scene: 'dusk',
			material: 'green',
			note: 'night',
			content: '不该被读取的正文',
			title: '第一章'
		});
		expect(normalized).toEqual({ scene: 'dusk', material: 'green', note: 'night' });
		expect(Object.keys(normalized)).toEqual(['scene', 'material', 'note']);
	});

	it('falls back per field for invalid or missing values', () => {
		expect(normalizeQyAppearance({ scene: 'mountain', material: 'bean', note: 42 })).toEqual({
			scene: 'original',
			material: 'original',
			note: 'original'
		});
		expect(normalizeQyAppearance({ scene: 'mist', material: 'bad', note: 'white' })).toEqual({
			scene: 'mist',
			material: 'original',
			note: 'white'
		});
	});

	it('handles non-object inputs safely', () => {
		for (const input of [null, undefined, 'dusk', 7, true, ['night']]) {
			expect(normalizeQyAppearance(input)).toEqual({
				scene: 'original',
				material: 'original',
				note: 'original'
			});
		}
	});
});

describe('per-user storage helpers', () => {
	it('builds a user-specific key with guest fallback and leaves other keys untouched', () => {
		expect(appearanceUserKey('user-1')).toBe('user-1');
		expect(appearanceUserKey('  user-2  ')).toBe('user-2');
		for (const value of [undefined, null, '', '   ']) {
			expect(appearanceUserKey(value)).toBe(QY_APPEARANCE_GUEST);
		}
		expect(appearanceStorageKey('user-1')).toBe(`${QY_APPEARANCE_KEY_PREFIX}user-1`);
		expect(appearanceStorageKey(undefined)).toBe(`${QY_APPEARANCE_KEY_PREFIX}guest`);
		// 不改动旧原型键与 B 版键
		expect(QY_APPEARANCE_KEY_PREFIX).not.toBe('qiyue.appearance.v1');
		expect(QY_APPEARANCE_KEY_PREFIX).not.toBe('qiyue.studio.appearance.v1');
	});

	it('serializes only the three enum fields', () => {
		const dirty = {
			scene: 'plain',
			material: 'white',
			note: 'green',
			content: '<p>笔记正文</p>',
			updatedAt: 123
		} as unknown as QyAppearancePrefs;
		const raw = serializeQyAppearance(dirty);
		expect(JSON.parse(raw)).toEqual({ scene: 'plain', material: 'white', note: 'green' });
		expect(Object.keys(JSON.parse(raw))).toEqual(['scene', 'material', 'note']);
		expect(raw).not.toContain('笔记正文');
	});

	it('round-trips preferences per user and isolates keys', () => {
		const storage = createMemoryStorage();
		const prefsA: QyAppearancePrefs = { scene: 'dusk', material: 'night', note: 'green' };
		const prefsB: QyAppearancePrefs = { scene: 'mist', material: 'white', note: 'original' };

		expect(writeStoredQyAppearance('alice', prefsA, storage)).toBe(true);
		expect(writeStoredQyAppearance('bob', prefsB, storage)).toBe(true);
		expect([...storage.data.keys()].sort()).toEqual([
			`${QY_APPEARANCE_KEY_PREFIX}alice`,
			`${QY_APPEARANCE_KEY_PREFIX}bob`
		]);

		expect(readStoredQyAppearance('alice', storage)).toEqual({
			prefs: prefsA,
			ok: true,
			found: true
		});
		expect(readStoredQyAppearance('bob', storage)).toEqual({
			prefs: prefsB,
			ok: true,
			found: true
		});
		expect(readStoredQyAppearance('carol', storage)).toEqual({
			prefs: { ...QY_APPEARANCE_DEFAULT },
			ok: true,
			found: false
		});
		expect(readStoredQyAppearance(undefined, storage)).toEqual({
			prefs: { ...QY_APPEARANCE_DEFAULT },
			ok: true,
			found: false
		});
	});

	it('normalizes tampered stored values and survives malformed JSON', () => {
		const storage = createMemoryStorage({
			[appearanceStorageKey('alice')]: JSON.stringify({
				scene: 'nebula',
				material: 'green',
				note: 'night',
				content: 'leak'
			}),
			[appearanceStorageKey('bob')]: '{not json'
		});

		expect(readStoredQyAppearance('alice', storage)).toEqual({
			prefs: { scene: 'original', material: 'green', note: 'night' },
			ok: true,
			found: true
		});
		expect(readStoredQyAppearance('bob', storage)).toEqual({
			prefs: { ...QY_APPEARANCE_DEFAULT },
			ok: true,
			found: true
		});
	});

	it('reports storage failure instead of throwing', () => {
		expect(readStoredQyAppearance('alice', null)).toEqual({
			prefs: { ...QY_APPEARANCE_DEFAULT },
			ok: false,
			found: false
		});
		expect(writeStoredQyAppearance('alice', QY_APPEARANCE_DEFAULT, null)).toBe(false);

		const broken = createThrowingStorage();
		expect(readStoredQyAppearance('alice', broken).ok).toBe(false);
		expect(writeStoredQyAppearance('alice', QY_APPEARANCE_DEFAULT, broken)).toBe(false);
	});
});

/* ------------------------------ hub ------------------------------ */

describe('createAppearanceHub', () => {
	it('writes all three root attributes on creation, including original', () => {
		const { hub, root } = createTestHub();
		expect(root.dataset).toEqual({
			qyScene: 'original',
			qyMaterial: 'original',
			qyNote: 'original'
		});
		expect(hub.getSnapshot()).toMatchObject({
			scene: 'original',
			material: 'original',
			note: 'original',
			userId: 'guest',
			storageOk: true
		});
	});

	it('updates root data attributes and snapshot immediately on set', () => {
		const { hub, root, storage } = createTestHub();
		const before = hub.getSnapshot().revision;

		const snap = hub.set({ scene: 'dusk' });
		expect(snap).toMatchObject({ scene: 'dusk', material: 'original', note: 'original' });
		expect(snap.revision).toBeGreaterThan(before);
		expect(root.dataset).toEqual({
			qyScene: 'dusk',
			qyMaterial: 'original',
			qyNote: 'original'
		});

		hub.set({ material: 'green', note: 'night' });
		expect(root.dataset).toEqual({
			qyScene: 'dusk',
			qyMaterial: 'green',
			qyNote: 'night'
		});

		const raw = storage.data.get(appearanceStorageKey(undefined)) as string;
		expect(JSON.parse(raw)).toEqual({ scene: 'dusk', material: 'green', note: 'night' });
	});

	it('ignores invalid runtime partial values without clobbering other fields', () => {
		const { hub, root } = createTestHub();
		hub.set({ scene: 'mist', material: 'green', note: 'night' });
		const revision = hub.getSnapshot().revision;

		const snap = hub.set({
			scene: 'unknown',
			material: 123
		} as unknown as Partial<QyAppearancePrefs>);
		expect(snap).toMatchObject({ scene: 'mist', material: 'green', note: 'night' });
		expect(snap.revision).toBe(revision);
		expect(root.dataset).toEqual({
			qyScene: 'mist',
			qyMaterial: 'green',
			qyNote: 'night'
		});
	});

	it('syncs multiple subscribers and supports unsubscribe', () => {
		const { hub } = createTestHub();
		const a: QyScene[] = [];
		const b: QyScene[] = [];
		const stopA = hub.subscribe((snap) => a.push(snap.scene));
		const stopB = hub.subscribe((snap) => b.push(snap.scene));

		hub.set({ scene: 'plain' });
		hub.set({ scene: 'dusk' });

		expect(a).toEqual(['original', 'plain', 'dusk']);
		expect(b).toEqual(['original', 'plain', 'dusk']);

		stopA();
		hub.set({ scene: 'mist' });
		expect(a).toEqual(['original', 'plain', 'dusk']);
		expect(b).toEqual(['original', 'plain', 'dusk', 'mist']);
		stopB();
	});

	it('keeps separate preferences per user and does not leak on logout / switch', () => {
		const { hub, root, storage } = createTestHub();

		// guest sets note night
		hub.set({ note: 'night' });
		expect(root.dataset.qyNote).toBe('night');

		hub.setUser('alice');
		expect(hub.getSnapshot()).toMatchObject({
			userId: 'alice',
			scene: 'original',
			material: 'original',
			note: 'original'
		});
		expect(root.dataset).toEqual({
			qyScene: 'original',
			qyMaterial: 'original',
			qyNote: 'original'
		});

		hub.set({ scene: 'dusk', material: 'green', note: 'night' });
		expect(JSON.parse(storage.data.get(appearanceStorageKey('alice')) as string)).toEqual({
			scene: 'dusk',
			material: 'green',
			note: 'night'
		});

		hub.setUser('bob');
		expect(hub.getSnapshot()).toMatchObject({
			userId: 'bob',
			scene: 'original',
			material: 'original',
			note: 'original'
		});
		expect(root.dataset).toEqual({
			qyScene: 'original',
			qyMaterial: 'original',
			qyNote: 'original'
		});
		hub.set({ scene: 'mist', material: 'white' });

		// back to alice restores her stored values
		hub.setUser('alice');
		expect(hub.getSnapshot()).toMatchObject({ scene: 'dusk', material: 'green', note: 'night' });
		expect(root.dataset).toEqual({ qyScene: 'dusk', qyMaterial: 'green', qyNote: 'night' });

		// logout -> guest, not alice
		hub.setUser(undefined);
		expect(hub.getSnapshot()).toMatchObject({
			userId: 'guest',
			scene: 'original',
			material: 'original',
			note: 'night'
		});
		expect(root.dataset).toEqual({ qyScene: 'original', qyMaterial: 'original', qyNote: 'night' });

		// new hub on the same storage rehydrates alice from disk
		const secondRoot = createRoot();
		const second = createAppearanceHub({
			getStorage: () => storage,
			getRoot: () => secondRoot,
			listenStorage: false
		});
		second.setUser('alice');
		expect(second.getSnapshot()).toMatchObject({ scene: 'dusk', material: 'green', note: 'night' });
		expect(secondRoot.dataset).toEqual({ qyScene: 'dusk', qyMaterial: 'green', qyNote: 'night' });

		// same-user setUser is idempotent (no extra revision bump)
		const revision = second.getSnapshot().revision;
		second.setUser('alice');
		expect(second.getSnapshot().revision).toBe(revision);
	});

	it('falls back to per-user memory when storage throws, and persists again once recovered', () => {
		let fail = true;
		const data = new Map<string, string>();
		const flaky: QyStorageLike = {
			getItem(key) {
				if (fail) throw new Error('blocked');
				return data.has(key) ? (data.get(key) as string) : null;
			},
			setItem(key, value) {
				if (fail) throw new Error('blocked');
				data.set(key, value);
			}
		};

		const { hub, root } = createTestHub({ storage: flaky });
		expect(hub.getSnapshot().storageOk).toBe(false);
		expect(root.dataset).toEqual({
			qyScene: 'original',
			qyMaterial: 'original',
			qyNote: 'original'
		});

		// guest in memory
		hub.set({ note: 'night' });
		expect(hub.getSnapshot()).toMatchObject({ note: 'night', storageOk: false });
		expect(root.dataset.qyNote).toBe('night');

		hub.setUser('u1');
		expect(hub.getSnapshot()).toMatchObject({
			userId: 'u1',
			scene: 'original',
			material: 'original',
			note: 'original',
			storageOk: false
		});
		expect(root.dataset).toEqual({
			qyScene: 'original',
			qyMaterial: 'original',
			qyNote: 'original'
		});
		hub.set({ scene: 'mist' });

		hub.setUser('u2');
		expect(hub.getSnapshot()).toMatchObject({
			userId: 'u2',
			scene: 'original',
			material: 'original',
			note: 'original',
			storageOk: false
		});
		hub.set({ material: 'green' });

		// memory isolation between users
		hub.setUser('u1');
		expect(hub.getSnapshot()).toMatchObject({
			scene: 'mist',
			material: 'original',
			note: 'original',
			storageOk: false
		});
		expect(root.dataset).toEqual({ qyScene: 'mist', qyMaterial: 'original', qyNote: 'original' });

		hub.setUser(undefined);
		expect(hub.getSnapshot()).toMatchObject({
			scene: 'original',
			material: 'original',
			note: 'night',
			storageOk: false
		});
		expect(root.dataset).toEqual({ qyScene: 'original', qyMaterial: 'original', qyNote: 'night' });

		// storage recovers: next change persists current in-memory state
		fail = false;
		hub.set({ scene: 'plain' });
		expect(hub.getSnapshot()).toMatchObject({ scene: 'plain', note: 'night', storageOk: true });
		expect(JSON.parse(data.get(appearanceStorageKey(undefined)) as string)).toEqual({
			scene: 'plain',
			material: 'original',
			note: 'night'
		});
	});

	it('treats a null storage provider as in-memory fallback without throwing', () => {
		const root = createRoot();
		const hub = createAppearanceHub({
			getStorage: () => null,
			getRoot: () => root,
			listenStorage: false
		});
		hub.set({ material: 'white' });
		expect(hub.getSnapshot()).toMatchObject({ material: 'white', storageOk: false });
		expect(root.dataset.qyMaterial).toBe('white');
	});

	it('resets a single section or all sections and updates storage/root', () => {
		const { hub, root, storage } = createTestHub();
		hub.set({ scene: 'dusk', material: 'green', note: 'night' });

		const materialOnly = hub.reset('material');
		expect(materialOnly).toMatchObject({ scene: 'dusk', material: 'original', note: 'night' });
		expect(root.dataset).toEqual({ qyScene: 'dusk', qyMaterial: 'original', qyNote: 'night' });

		const noteOnly = hub.reset('note');
		expect(noteOnly).toMatchObject({ scene: 'dusk', material: 'original', note: 'original' });

		const sceneOnly = hub.reset('scene');
		expect(sceneOnly).toMatchObject({ scene: 'original', material: 'original', note: 'original' });
		expect(root.dataset).toEqual({
			qyScene: 'original',
			qyMaterial: 'original',
			qyNote: 'original'
		});
		// resetting again is a no-op
		const revision = sceneOnly.revision;
		expect(hub.reset('scene').revision).toBe(revision);

		hub.set({ scene: 'mist', material: 'white', note: 'green' });
		const all = hub.reset('all');
		expect(all).toMatchObject({ scene: 'original', material: 'original', note: 'original' });
		expect(root.dataset).toEqual({
			qyScene: 'original',
			qyMaterial: 'original',
			qyNote: 'original'
		});
		expect(JSON.parse(storage.data.get(appearanceStorageKey(undefined)) as string)).toEqual({
			scene: 'original',
			material: 'original',
			note: 'original'
		});
	});

	it('refreshes from storage when another tab changes the same user key', () => {
		const storage = createMemoryStorage();
		const { hub, root } = createTestHub({ storage });
		const seen: QyAppearancePrefs[] = [];
		hub.subscribe((snap) =>
			seen.push({ scene: snap.scene, material: snap.material, note: snap.note })
		);

		storage.data.set(
			appearanceStorageKey(undefined),
			JSON.stringify({ scene: 'dusk', material: 'night', note: 'green' })
		);
		hub.refreshFromStorage();

		expect(hub.getSnapshot()).toMatchObject({ scene: 'dusk', material: 'night', note: 'green' });
		expect(root.dataset).toEqual({ qyScene: 'dusk', qyMaterial: 'night', qyNote: 'green' });
		expect(seen.at(-1)).toEqual({ scene: 'dusk', material: 'night', note: 'green' });

		// no change -> no extra emission
		const count = seen.length;
		hub.refreshFromStorage();
		expect(seen.length).toBe(count);
	});

	it('stops notifying subscribers after dispose', () => {
		const { hub } = createTestHub();
		let calls = 0;
		hub.subscribe(() => {
			calls += 1;
		});
		expect(calls).toBe(1);
		hub.dispose();
		hub.dispose();
		hub.set({ scene: 'mist' });
		expect(calls).toBe(1);
	});
});

/* ------------------------------ shared stores & dialog owner ------------------------------ */

describe('shared appearance store and dialog ownership', () => {
	afterEach(() => {
		// 恢复单例默认状态，避免影响其它用例
		appearanceHub.setUser(undefined);
		appearanceHub.reset('all');
		closeAppearanceDialog();
	});

	it('exposes the singleton hub through a readable store', () => {
		expect(get(appearance)).toMatchObject({
			scene: 'original',
			material: 'original',
			note: 'original'
		});
		const values: QyScene[] = [];
		const unsubscribe = appearance.subscribe((snap) => values.push(snap.scene));
		appearanceHub.set({ scene: 'plain' });
		expect(values.at(-1)).toBe('plain');
		unsubscribe();
	});

	it('allows only one dialog owner at a time', () => {
		const owner = createAppearanceDialogOwner();
		const seen: (string | null)[] = [];
		owner.subscribe((value) => seen.push(value));
		expect(seen).toEqual([null]);

		owner.open('dialog-a');
		expect(owner.get()).toBe('dialog-a');
		owner.open('dialog-a');
		owner.open('dialog-b');
		expect(owner.get()).toBe('dialog-b');

		// stale instance cannot close the newer dialog
		owner.close('dialog-a');
		expect(owner.get()).toBe('dialog-b');
		owner.close('dialog-b');
		expect(owner.get()).toBe(null);
		owner.close('dialog-a');
		expect(seen).toEqual([null, 'dialog-a', 'dialog-b', null]);
	});

	it('wires the shared dialog readable store and helpers', () => {
		expect(get(appearanceDialog)).toBe(null);
		const seen: (string | null)[] = [];
		const unsubscribe = appearanceDialog.subscribe((value) => seen.push(value));

		openAppearanceDialog('hero');
		expect(get(appearanceDialog)).toBe('hero');
		openAppearanceDialog('nav');
		expect(get(appearanceDialog)).toBe('nav');
		closeAppearanceDialog('hero');
		expect(get(appearanceDialog)).toBe('nav');
		closeAppearanceDialog('nav');
		expect(get(appearanceDialog)).toBe(null);
		expect(seen).toEqual([null, 'hero', 'nav', null]);
		unsubscribe();
	});

	it('keeps dialog owner subscriber failures isolated', () => {
		const owner = appearanceDialogOwner;
		const good: (string | null)[] = [];
		const originalError = console.error;
		console.error = () => {};
		let stopGood: (() => void) | undefined;
		let bad: (() => void) | undefined;
		try {
			// 注册时与广播时抛错都不应影响其它订阅者
			bad = owner.subscribe(() => {
				throw new Error('boom');
			});
			stopGood = owner.subscribe((value) => good.push(value));
			openAppearanceDialog('x');
		} finally {
			console.error = originalError;
		}
		expect(good.at(-1)).toBe('x');
		stopGood?.();
		bad?.();
		closeAppearanceDialog();
	});
});

/* ------------------------------ CSS tokens ------------------------------ */

describe('appearance.css', () => {
	it('declares --qy-scene-bg for every scene, including original', () => {
		const values = new Map<string, string>();
		for (const scene of QY_SCENES) {
			const block = readBlock(cssSource, `:root[data-qy-scene='${scene}']`);
			expect(block, `missing scene rule for ${scene}`).not.toBeNull();
			const bg = cssVar(block as string, '--qy-scene-bg');
			expect(bg, `missing --qy-scene-bg for ${scene}`).toMatch(/^#[0-9a-f]{6}$/i);
			values.set(scene, bg as string);
		}
		// 四种场景均有区分
		expect(new Set(values.values()).size).toBe(4);
	});

	it('defines all six paper tokens for material and note across every paper theme', () => {
		for (const surface of ['material', 'note'] as const) {
			const baseBlock = readBlock(cssSource, `[data-qy-paper='${surface}']`);
			expect(baseBlock, `missing base rule for ${surface}`).not.toBeNull();
			for (const token of REQUIRED_TOKENS) {
				expect(cssVar(baseBlock as string, token), `base ${surface} ${token}`).not.toBeNull();
			}

			for (const paper of QY_PAPERS) {
				const selector = `:root[data-qy-${surface}='${paper}'] [data-qy-paper='${surface}']`;
				const block = readBlock(cssSource, selector);
				expect(block, `missing rule ${selector}`).not.toBeNull();
				for (const token of REQUIRED_TOKENS) {
					expect(cssVar(block as string, token), `${selector} ${token}`).not.toBeNull();
				}
			}
		}
	});

	it('keeps original paper light by default and dark under html.dark', () => {
		for (const surface of ['material', 'note'] as const) {
			const light = readBlock(
				cssSource,
				`:root[data-qy-${surface}='original'] [data-qy-paper='${surface}']`
			) as string;
			const dark = readBlock(
				cssSource,
				`:root.dark[data-qy-${surface}='original'] [data-qy-paper='${surface}']`
			) as string;
			expect(dark, `missing dark original rule for ${surface}`).not.toBeNull();
			expect(luminance(cssVar(light, '--qy-paper') as string)).toBeGreaterThan(0.7);
			expect(luminance(cssVar(dark, '--qy-paper') as string)).toBeLessThan(0.1);
			expect(
				contrast(cssVar(light, '--qy-ink') as string, cssVar(light, '--qy-paper') as string)
			).toBeGreaterThan(4.5);
			expect(
				contrast(cssVar(dark, '--qy-ink') as string, cssVar(dark, '--qy-paper') as string)
			).toBeGreaterThan(4.5);
		}
	});

	it('provides readable contrast (>= 4.5) for ink, muted and accent on paper and panel', () => {
		const cases: { surface: 'material' | 'note'; theme: string; block: string }[] = [];
		for (const surface of ['material', 'note'] as const) {
			for (const paper of QY_PAPERS) {
				const selector = `:root[data-qy-${surface}='${paper}'] [data-qy-paper='${surface}']`;
				cases.push({ surface, theme: paper, block: readBlock(cssSource, selector) as string });
			}
			cases.push({
				surface,
				theme: 'original-dark',
				block: readBlock(
					cssSource,
					`:root.dark[data-qy-${surface}='original'] [data-qy-paper='${surface}']`
				) as string
			});
		}

		for (const item of cases) {
			const paper = cssVar(item.block, '--qy-paper') as string;
			const panel = cssVar(item.block, '--qy-panel') as string;
			for (const fg of ['--qy-ink', '--qy-muted', '--qy-accent'] as const) {
				const color = cssVar(item.block, fg) as string;
				const onPaper = contrast(color, paper);
				const onPanel = contrast(color, panel);
				expect(onPaper, `${item.surface}/${item.theme} ${fg} on paper`).toBeGreaterThanOrEqual(4.5);
				expect(onPanel, `${item.surface}/${item.theme} ${fg} on panel`).toBeGreaterThanOrEqual(4.5);
			}
			expect(
				contrast(
					cssVar(item.block, '--qy-panel') as string,
					cssVar(item.block, '--qy-paper') as string
				),
				`${item.surface}/${item.theme} panel vs paper`
			).toBeGreaterThanOrEqual(1.05);
		}
	});

	it('does not pollute global styles, chat variables or wallpapers', () => {
		const css = cssSource.replace(/\/\*[\s\S]*?\*\//g, '');
		expect(css).not.toMatch(/--owui-/);
		expect(css).not.toMatch(/!important/);
		expect(css).not.toMatch(/(^|[,{}\s])body(\s*[,{.:#\[]|\s*$)/m);
		expect(css).not.toMatch(/(^|[,{}\s])html(\s*[,{.:#\[]|\s*$)/m);
		expect(css).not.toMatch(/background(-color|-image)?\s*:/);
		expect(css).not.toMatch(/\*\s*\{/);
		// 纸张规则必须以根元素属性或 [data-qy-paper] 为作用域
		const selectors = [...css.matchAll(/([^{}]+)\{/g)]
			.map((m) => m[1].trim())
			.flatMap((group) => group.split(',').map((s) => s.trim()))
			.filter(Boolean);
		expect(selectors.length).toBeGreaterThan(10);
		for (const selector of selectors) {
			expect(selector, `unexpected global selector: ${selector}`).toMatch(
				/^(:root|\[data-qy-paper=)/
			);
		}
	});
});

/* ------------------------------ component & sync source ------------------------------ */

describe('Appearance.svelte', () => {
	it('compiles with Svelte 5 without errors or a11y warnings', () => {
		const result = compile(componentSource, {
			filename: 'Appearance.svelte',
			generate: 'client'
		});
		expect(result.js.code.length).toBeGreaterThan(1000);
		expect(result.warnings).toEqual([]);
		expect(result.css?.code).toContain('.qy-ap-layer');
	});

	it('is a no-argument component importing css and user sync', () => {
		expect(componentSource).toContain("import './appearance.css'");
		expect(componentSource).toContain("import './appearanceSync'");
		expect(componentSource).not.toMatch(/export\s+let\s+/);
		expect(componentSource).not.toMatch(/\$props\s*\(\s*\)/);
		expect(componentSource).toContain('$props.id()');
		expect(componentSource).not.toMatch(/localStorage/);
		expect(componentSource).not.toMatch(/\{#key/);
		expect(componentSource).not.toMatch(/\.innerHTML\s*=/);
	});

	it('renders an always-visible palette + 外观 trigger for desktop and mobile', () => {
		expect(componentSource).toContain('data-qy-appearance-trigger');
		expect(componentSource).toContain('<svg class="qy-ap-trigger-icon"');
		expect(componentSource).toMatch(/<span class="qy-ap-trigger-label">外观<\/span>/);
		expect(componentSource).toContain('aria-haspopup="dialog"');
		expect(componentSource).toContain('aria-expanded={isOpen}');
		// 手机端不隐藏文字标签
		expect(componentSource).not.toMatch(/\.qy-ap-trigger-label\s*\{[^}]*display\s*:\s*none/);
	});

	it('teleports a fixed dialog out of ancestor clipping and wires semantics', () => {
		expect(componentSource).toContain('document.body.appendChild(node)');
		expect(componentSource).toContain('use:portal');
		expect(componentSource).toContain('role="dialog"');
		expect(componentSource).toContain('aria-modal="true"');
		expect(componentSource).toContain('aria-labelledby={titleId}');
		expect(componentSource).toContain('role="radiogroup"');
		expect(componentSource).toContain('role="radio"');
		expect(componentSource).toContain('aria-checked={active}');
		expect(componentSource).toContain('aria-live="polite"');
		expect(componentSource).toContain('data-qy-storage-status');
		expect(componentSource).toMatch(/\.qy-ap-layer\s*\{[\s\S]*?position:\s*fixed;/);
		expect(componentSource).toMatch(/\.qy-ap-scrim\s*\{[\s\S]*?position:\s*absolute;/);
	});

	it('supports keyboard navigation, focus trapping, Escape and backdrop close', () => {
		expect(componentSource).toContain("event.key === 'Escape'");
		expect(componentSource).toContain("event.key !== 'Tab'");
		expect(componentSource).toContain("event.key === 'ArrowRight'");
		expect(componentSource).toContain("event.key === 'ArrowLeft'");
		expect(componentSource).toContain("event.key === 'Home'");
		expect(componentSource).toContain('event.preventDefault()');
		expect(componentSource).toMatch(/tabindex=\{active \? 0 : -1\}/);
		expect(componentSource).toContain('class="qy-ap-scrim"');
		expect(componentSource).toContain('triggerEl?.focus({ preventScroll: true })');
		expect(componentSource).toContain('data-qy-close');
	});

	it('closes only the topmost appearance dialog on Escape before parent capture listeners', () => {
		const moduleStart = componentSource.indexOf('<script module lang="ts">');
		const instanceStart = componentSource.indexOf('<script lang="ts">');
		expect(moduleStart).toBeGreaterThanOrEqual(0);
		expect(instanceStart).toBeGreaterThan(moduleStart);
		const moduleBlock = componentSource.slice(moduleStart, instanceStart);
		expect(moduleBlock).toContain("window.addEventListener('keydown', handleAppearanceEscape, true)");
		expect(moduleBlock).toContain('appearanceDialogOwner.get()');
		expect(moduleBlock).toContain('if (!owner) return;');
		expect(moduleBlock).toContain('escapeClosers.get(owner)');
		expect(moduleBlock).toContain('event.preventDefault()');
		expect(moduleBlock).toContain('event.stopPropagation()');
		expect(moduleBlock).toContain('event.stopImmediatePropagation()');
		expect(moduleBlock).toContain('close()');
		expect(componentSource).toContain("typeof window !== 'undefined'");
		expect(componentSource).toContain(
			'registerAppearanceEscapeCloser(uid, () => closeDialog(true))'
		);
	});

	it('moves focus into the panel on open (including touch) and restores it on close', () => {
		expect(componentSource).toContain('flushSync();');
		expect(componentSource).toContain('if (panelEl) ensurePanelFocus(panelEl)');
		expect(componentSource).toContain('use:focusDialogPanel');
		expect(componentSource).toContain('restoreFocusEl');
		expect(componentSource).toMatch(/restoreFocusEl\?\.isConnected/);
		expect(componentSource).toContain('triggerEl?.focus({ preventScroll: true })');
		expect(componentSource).toContain(
			'if (!node.contains(document.activeElement)) node.focus({ preventScroll: true });'
		);
		// 面板关闭（含 Esc/遮罩/关闭按钮）时恢复焦点
		expect(componentSource).toMatch(/closeDialog\(true\)/);
	});

	it('keeps 40-44px touch targets on appearance controls', () => {
		const style = componentSource.slice(componentSource.indexOf('<style>'));
		expect(style).toMatch(/\.qy-ap-trigger\s*\{[^}]*min-height:\s*40px/);
		expect(style).toMatch(/\.qy-ap-close\s*\{[^}]*width:\s*40px;[^}]*height:\s*40px/);
		expect(style).toMatch(/\.qy-ap-reset\s*\{[^}]*min-height:\s*40px/);
		expect(style).toMatch(/\.qy-ap-all-reset\s*\{[^}]*min-height:\s*40px/);
		const coarse = style.slice(style.indexOf('@media (pointer: coarse)'));
		expect(coarse).toMatch(/\.qy-ap-trigger\s*\{[^}]*min-height:\s*44px/);
		expect(coarse).toMatch(/\.qy-ap-close\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px/);
		expect(coarse).toMatch(/\.qy-ap-reset\s*\{[^}]*min-height:\s*44px/);
		expect(coarse).toMatch(/\.qy-ap-all-reset\s*\{[^}]*min-height:\s*44px/);
	});

	it('switches instantly through the shared hub and offers section/all resets', () => {
		expect(componentSource).toContain('appearanceHub.set(');
		expect(componentSource).toContain('appearanceHub.reset(target)');
		expect(componentSource).toContain("disabled={current === 'original'}");
		expect(componentSource).toContain('data-qy-reset={section.id}');
		expect(componentSource).toContain('data-qy-reset="all"');
		expect(componentSource).toContain('disabled={allDefault}');
		expect(componentSource).toContain("reset('all')");
		expect(componentSource).toContain('data-qy-group={section.id}');
		expect(componentSource).toContain('data-qy-value={option.value}');
	});

	it('adapts the modal and previews to dark mode, coarse pointers and 375px phones', () => {
		expect(componentSource).toContain(':global(html.dark) .qy-ap-layer');
		expect(componentSource).toContain(':global(html.dark) .qy-ap-swatch-paper');
		expect(componentSource).toContain('@media (pointer: coarse)');
		expect(componentSource).toContain('@media (max-width: 640px)');
		expect(componentSource).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
		expect(componentSource).toContain('max-height: 92dvh');
		expect(componentSource).toContain('env(safe-area-inset-bottom');
		expect(componentSource).toContain('prefers-reduced-motion');
	});
});

describe('appearanceSync.ts and module boundaries', () => {
	it('keeps appearance.ts free of $lib imports so it is offline-testable', () => {
		expect(hubSource).not.toMatch(/from\s+'\$lib\//);
		const code = hubSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
		// 只通过 window.localStorage 访问（且包在 try/catch 中），没有裸 localStorage 引用
		expect(code).not.toMatch(/(?<!window\.)\blocalStorage\b/);
		expect(code).toContain('window.localStorage');
		expect(code).toContain("typeof document !== 'undefined'");
	});

	it('subscribes to the user store outside any component so logout updates root attrs', () => {
		expect(syncSource).toContain("from '$lib/stores'");
		expect(syncSource).toContain('user.subscribe');
		expect(syncSource).toContain('appearanceHub.setUser(current?.id)');
		expect(syncSource).toMatch(/^startAppearanceUserSync\(\);/m);
	});
});
