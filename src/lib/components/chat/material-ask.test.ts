import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import {
	MATERIAL_ASK_HASH_PREFIX,
	MATERIAL_ASK_STAGE_TTL_MS,
	buildMaterialAskHash,
	buildMaterialFileAttachment,
	canAttachMaterialFile,
	clearStagedMaterialAsk,
	isMaterialAskFile,
	isMaterialAskHash,
	materialAskHref,
	materialFileHref,
	normalizeMaterialAskRef,
	parseMaterialAskHash,
	peekStagedMaterialAsk,
	resolveMaterialAskRequest,
	stageMaterialAskRequest
} from './materialAsk';
import {
	readingFileOwnerStorageKey,
	type HomeStorage
} from '$lib/components/qiyue/homeData';

const here = dirname(fileURLToPath(import.meta.url));
const read = (...parts: string[]) => readFileSync(join(here, ...parts), 'utf8');

const materialSource = read('materialAsk.ts');
const chatSource = read('Chat.svelte');
const messageInputSource = read('MessageInput.svelte');
const placeholderSource = read('Placeholder.svelte');
const fileViewerSource = read('../workspace/Knowledge/KnowledgeBase/FileViewer.svelte');
const chatCss = read('../../styles/qiyue-chat.css');

const memoryStorage = (entries: Record<string, string>) => {
	const map = new Map(Object.entries(entries));
	const writes: [string, string][] = [];
	const storage: HomeStorage = {
		get length() {
			return map.size;
		},
		key: (index: number) => Array.from(map.keys())[index] ?? null,
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, value: string) => {
			writes.push([key, value]);
			map.set(key, value);
		}
	};
	return { storage, writes };
};

const ownerStorage = (userId: string, fileId: string, knowledgeId: string, fileName = '') => {
	const stored = { [fileId]: { knowledgeId, ...(fileName ? { fileName } : {}), updatedAt: 10 } };
	return memoryStorage({ [readingFileOwnerStorageKey(userId)]: JSON.stringify(stored) });
};

const USER_FILE = {
	id: 'file-1',
	name: 'raw-report',
	meta: { name: '研究报告.md' },
	content_type: 'text/markdown',
	url: 'file-1'
};

beforeEach(() => {
	clearStagedMaterialAsk();
});

describe('material ask handoff helpers', () => {
	it('reuses the existing chat attachment object shape', () => {
		const attachment = buildMaterialFileAttachment(USER_FILE, '定稿版.md');
		expect(attachment).toMatchObject({
			type: 'file',
			id: 'file-1',
			name: '定稿版.md',
			status: 'processed',
			content_type: 'text/markdown'
		});
		expect(buildMaterialFileAttachment(USER_FILE)?.name).toBe('研究报告.md');
		expect(buildMaterialFileAttachment({ ...USER_FILE, meta: undefined, name: 'x.pdf' })?.name).toBe(
			'x.pdf'
		);
		expect(buildMaterialFileAttachment({ ...USER_FILE, id: '' })).toBeNull();
		expect(buildMaterialFileAttachment(null)).toBeNull();
	});

	it('round-trips only opaque encoded ids through the hash route', () => {
		const ref = { knowledgeId: 'kb 1/中文', fileId: 'file:2?x' };
		const href = materialAskHref(ref);
		expect(href.startsWith('/?chat=1#qy-ask-file=')).toBe(true);
		expect(href).not.toContain('报告');
		expect(href).not.toContain('prompt');
		expect(href).not.toContain('token');
		const hash = href.slice(href.indexOf('#'));
		expect(isMaterialAskHash(hash)).toBe(true);
		expect(parseMaterialAskHash(hash)).toEqual({
			knowledgeId: 'kb 1/中文',
			fileId: 'file:2?x'
		});
		expect(buildMaterialAskHash({ knowledgeId: '', fileId: 'file-2' })).toBe('');
		expect(buildMaterialAskHash({ knowledgeId: 'kb', fileId: '  ' })).toBe('');
		expect(materialAskHref({ knowledgeId: 'kb', fileId: '' })).toBe('');
		expect(normalizeMaterialAskRef({ knowledgeId: ' kb ', fileId: ' f ' })).toEqual({
			knowledgeId: 'kb',
			fileId: 'f'
		});
		expect(materialFileHref('kb/1', 'file 2')).toBe('/workspace/knowledge/kb%2F1?file=file%202');
		expect(materialFileHref('', 'file-1')).toBe('');
	});

	it('rejects malformed hashes and control characters', () => {
		expect(isMaterialAskHash('?chat=1')).toBe(false);
		expect(isMaterialAskHash(`${MATERIAL_ASK_HASH_PREFIX}kb`)).toBe(true);
		for (const bad of [
			`${MATERIAL_ASK_HASH_PREFIX}kb`,
			`${MATERIAL_ASK_HASH_PREFIX}kb:file:extra`,
			`${MATERIAL_ASK_HASH_PREFIX}:file`,
			`${MATERIAL_ASK_HASH_PREFIX}kb:`,
			`${MATERIAL_ASK_HASH_PREFIX}kb:%E0%A4%A`,
			`${MATERIAL_ASK_HASH_PREFIX}kb:file%0A`,
			`${MATERIAL_ASK_HASH_PREFIX}kb%00:file`,
			`${MATERIAL_ASK_HASH_PREFIX}${'a'.repeat(600)}:file`
		]) {
			expect(parseMaterialAskHash(bad), bad).toBeNull();
		}
	});

	it('mirrors the existing upload control and permission gates', () => {
		const visible = { 'chat.attach_knowledge': true };
		expect(
			canAttachMaterialFile({
				visibleControls: visible,
				user: { role: 'user', permissions: { chat: { file_upload: true } } }
			})
		).toBe(true);
		expect(
			canAttachMaterialFile({
				visibleControls: visible,
				user: { role: 'user', permissions: { chat: { file_upload: false } } }
			})
		).toBe(false);
		expect(canAttachMaterialFile({ visibleControls: visible, user: { role: 'admin' } })).toBe(true);
		expect(
			canAttachMaterialFile({
				visibleControls: { 'chat.attach_knowledge': false },
				user: { role: 'admin' }
			})
		).toBe(false);
		expect(canAttachMaterialFile({ visibleControls: visible, user: null })).toBe(false);
		expect(canAttachMaterialFile({ visibleControls: null, user: { role: 'admin' } })).toBe(false);
	});

	it('stages the attachment in memory and applies it once for the same account', () => {
		const staged = stageMaterialAskRequest({
			file: USER_FILE,
			knowledgeId: 'kb-1',
			userId: 'user-1',
			fileName: '研究报告.md',
			now: 1000
		});
		expect(staged?.ref).toEqual({
			knowledgeId: 'kb-1',
			fileId: 'file-1',
			fileName: '研究报告.md'
		});
		expect(peekStagedMaterialAsk()?.attachment.id).toBe('file-1');
		const resolved = resolveMaterialAskRequest({
			hash: buildMaterialAskHash(staged!.ref),
			userId: 'user-1',
			canAttach: true,
			storage: null,
			now: 1200
		});
		expect(resolved).toMatchObject({
			recognized: true,
			applied: true,
			reason: 'applied',
			ref: { knowledgeId: 'kb-1', fileId: 'file-1', fileName: '研究报告.md' }
		});
		expect(resolved.attachment).toMatchObject({
			type: 'file',
			id: 'file-1',
			name: '研究报告.md',
			status: 'processed'
		});
		expect(peekStagedMaterialAsk()).toBeNull();
		expect(
			resolveMaterialAskRequest({
				hash: buildMaterialAskHash(staged!.ref),
				userId: 'user-1',
				canAttach: true,
				storage: null,
				now: 1201
			})
		).toMatchObject({ recognized: true, applied: false, reason: 'reference-mismatch' });
	});

	it('rejects account, reference, expiry, permission and malformed handoffs', () => {
		stageMaterialAskRequest({
			file: USER_FILE,
			knowledgeId: 'kb-1',
			userId: 'user-1',
			now: 1000
		});
		expect(
			resolveMaterialAskRequest({
				hash: buildMaterialAskHash({ knowledgeId: 'kb-1', fileId: 'file-1' }),
				userId: 'user-2',
				canAttach: true,
				storage: null,
				now: 1100
			})
		).toMatchObject({ recognized: true, applied: false, reason: 'account-mismatch' });
		expect(peekStagedMaterialAsk()).toBeNull();

		stageMaterialAskRequest({
			file: USER_FILE,
			knowledgeId: 'kb-1',
			userId: 'user-1',
			now: 1000
		});
		expect(
			resolveMaterialAskRequest({
				hash: buildMaterialAskHash({ knowledgeId: 'kb-1', fileId: 'file-2' }),
				userId: 'user-1',
				canAttach: true,
				storage: null,
				now: 1100
			})
		).toMatchObject({ recognized: true, applied: false, reason: 'reference-mismatch' });
		expect(peekStagedMaterialAsk()).toBeNull();

		stageMaterialAskRequest({
			file: USER_FILE,
			knowledgeId: 'kb-1',
			userId: 'user-1',
			now: 1000
		});
		expect(
			resolveMaterialAskRequest({
				hash: buildMaterialAskHash({ knowledgeId: 'kb-1', fileId: 'file-1' }),
				userId: 'user-1',
				canAttach: true,
				storage: null,
				now: 1000 + MATERIAL_ASK_STAGE_TTL_MS + 1
			})
		).toMatchObject({ recognized: true, applied: false, reason: 'expired' });

		stageMaterialAskRequest({
			file: USER_FILE,
			knowledgeId: 'kb-1',
			userId: 'user-1',
			now: 1000
		});
		expect(
			resolveMaterialAskRequest({
				hash: buildMaterialAskHash({ knowledgeId: 'kb-1', fileId: 'file-1' }),
				userId: 'user-1',
				canAttach: false,
				storage: null,
				now: 1100
			})
		).toMatchObject({ recognized: true, applied: false, reason: 'permission-denied' });
		expect(peekStagedMaterialAsk()).toBeNull();

		stageMaterialAskRequest({
			file: USER_FILE,
			knowledgeId: 'kb-1',
			userId: 'user-1',
			now: 1000
		});
		expect(
			resolveMaterialAskRequest({
				hash: `${MATERIAL_ASK_HASH_PREFIX}broken`,
				userId: 'user-1',
				canAttach: true,
				storage: null
			})
		).toMatchObject({ recognized: true, applied: false, reason: 'malformed' });
		expect(peekStagedMaterialAsk()).toBeNull();
	});

	it('falls back read-only to the current account reader index after reload', () => {
		const { storage, writes } = ownerStorage('user-1', 'file-1', 'kb-1', '资料.pdf');
		const resolved = resolveMaterialAskRequest({
			hash: buildMaterialAskHash({ knowledgeId: 'kb-1', fileId: 'file-1' }),
			userId: 'user-1',
			canAttach: true,
			storage
		});
		expect(resolved).toMatchObject({
			recognized: true,
			applied: true,
			reason: 'applied',
			ref: { knowledgeId: 'kb-1', fileId: 'file-1', fileName: '资料.pdf' }
		});
		expect(resolved.attachment).toMatchObject({
			type: 'file',
			id: 'file-1',
			name: '资料.pdf',
			status: 'processed'
		});
		expect(writes).toEqual([]);

		// Another account cannot reuse the first account's reader index.
		expect(
			resolveMaterialAskRequest({
				hash: buildMaterialAskHash({ knowledgeId: 'kb-1', fileId: 'file-1' }),
				userId: 'user-2',
				canAttach: true,
				storage
			})
		).toMatchObject({ recognized: true, applied: false, reason: 'reference-mismatch' });
		// Knowledge base id must match the stored owner.
		expect(
			resolveMaterialAskRequest({
				hash: buildMaterialAskHash({ knowledgeId: 'kb-2', fileId: 'file-1' }),
				userId: 'user-1',
				canAttach: true,
				storage
			})
		).toMatchObject({ recognized: true, applied: false, reason: 'reference-mismatch' });
		expect(writes).toEqual([]);
		expect(
			resolveMaterialAskRequest({
				hash: buildMaterialAskHash({ knowledgeId: 'kb-1', fileId: 'file-1' }),
				userId: 'user-1',
				canAttach: false,
				storage
			})
		).toMatchObject({ recognized: true, applied: false, reason: 'permission-denied' });

		const noTitle = ownerStorage('user-1', 'file-9', 'kb-1');
		expect(
			resolveMaterialAskRequest({
				hash: buildMaterialAskHash({ knowledgeId: 'kb-1', fileId: 'file-9' }),
				userId: 'user-1',
				canAttach: true,
				storage: noTitle.storage
			}).attachment?.name
		).toBe('file-9');
	});

	it('recognizes which existing file is the referenced attachment', () => {
		const ref = { fileId: 'file-1' };
		expect(isMaterialAskFile({ type: 'file', id: 'file-1' }, ref)).toBe(true);
		expect(isMaterialAskFile({ type: 'file', id: 1 }, { fileId: '1' })).toBe(true);
		expect(isMaterialAskFile({ type: 'image', id: 'file-1' }, ref)).toBe(false);
		expect(isMaterialAskFile({ type: 'collection', id: 'file-1' }, ref)).toBe(false);
		expect(isMaterialAskFile({ type: 'file', id: 'file-2' }, ref)).toBe(false);
		expect(isMaterialAskFile(null, ref)).toBe(false);
	});
});

describe('material ask wiring', () => {
	it('keeps the helper memory-only and free of submission calls', () => {
		expect(materialSource).not.toContain('setItem');
		expect(materialSource).not.toContain('sessionStorage');
		expect(materialSource).not.toContain('localStorage');
		expect(materialSource).not.toMatch(/fetch\s*\(/);
		expect(materialSource).not.toMatch(/\b(submitHandler|generateOpenAI|createMessagePair)\b/);
	});

	it('adds one real Ask action to the FileViewer page menu without touching other readers', () => {
		expect(fileViewerSource).toContain("import { goto } from '$app/navigation';");
		expect(fileViewerSource).toContain(
			"from '$lib/components/chat/materialAsk';"
		);
		expect(fileViewerSource).toContain('canAttachMaterialFile({ visibleControls: $visibleControls, user: $user })');
		expect(fileViewerSource).toContain('!saving &&');
		expect(fileViewerSource).toContain('data-viewer-ask-material');
		expect(fileViewerSource).toContain('data-testid="file-ask-material"');
		expect(fileViewerSource).toContain("copy('就此提问', 'Ask about this material')");
		expect(fileViewerSource).toContain('stageMaterialAskRequest({');
		expect(fileViewerSource).toContain('const href = materialAskHref(staged.ref);');
		expect(fileViewerSource).toContain('void goto(href);');
		expect(fileViewerSource).not.toContain('MaterialReturnLink');
		// MaterialNotes is mounted separately as the material↔notes affordance; the Ask
		// action below must stay independent of it (verified by the block slice).

		const start = fileViewerSource.indexOf('const askMaterial = () => {');
		const block = fileViewerSource.slice(start, fileViewerSource.indexOf('// Single write point', start));
		expect(start).toBeGreaterThan(-1);
		expect(block).not.toMatch(/\b(fetch|submitHandler|generateOpenAI|createMessagePair)\b/);
		expect(block).not.toContain('submit(');
	});

	it('consumes the handoff in Chat as an attachment only, guarded against old drafts and accounts', () => {
		expect(chatSource).toContain('visibleControls');
		expect(chatSource).toContain('resolveMaterialAskRequest({');
		expect(chatSource).toContain('canAttachMaterialFile({ visibleControls: $visibleControls, user: $user })');
		expect(chatSource).toContain("const materialHash = url?.pathname === '/' ? String(url.hash ?? '') : '';");
		expect(chatSource).toContain('const materialHandoffHash = isMaterialAskHash(materialHash);');
		expect(chatSource).toContain('isMaterialAskHash(navigation?.to?.url?.hash)');
		expect(chatSource).toContain('!loading && !$temporaryChat && !materialHandoff');
		expect(chatSource).toContain('preserveInput && !materialHandoffHash');
		expect(chatSource).toContain(
			'!materialHandoffHash && (await restoreChatInput(sessionStorage.getItem(getChatInputKey())))'
		);
		expect(chatSource).toContain(
			"files = [attachment, ...files.filter((file) => !isMaterialAskFile(file, resolved.ref))];"
		);
		expect(chatSource).toContain('materialAskOwnerId = ownerId;');
		expect(chatSource).toContain("mainChatHref = buildChatHomeHref(url?.search ?? '');");
		expect(chatSource).toContain(
			"window.history.replaceState(window.history.state, '', mainChatHref);"
		);
		expect(chatSource).toContain(
			"messageInput?.setText(materialHandoffHash ? '' : input?.prompt || chatInputPrompt || '');"
		);
		expect(chatSource).toContain('discardStagedMaterialAskForOtherUser(currentUserId);');
		expect(chatSource).toContain('clearMaterialAskAttachment');
		expect(chatSource).toContain('stripMaterialAskFiles');
		expect(chatSource).toContain('isUntouchedMaterialHandoffDraft');
		expect(chatSource).toContain('clearStagedMaterialAsk();');
		expect(chatSource).not.toContain('materialAskHref(');

		const applyStart = chatSource.indexOf('if (resolved?.applied && resolved.ref && resolved.attachment)');
		const applyBlock = chatSource.slice(
			applyStart,
			chatSource.indexOf('if (preserveTabs) tabs?.focusMainChat();', applyStart)
		);
		expect(applyStart).toBeGreaterThan(-1);
		expect(applyBlock).not.toMatch(
			/\b(fetch|submitHandler|generateOpenAI|createMessagePair|desktopEvent)\b/
		);

		const draftGuard = chatSource.slice(
			chatSource.indexOf('const isUntouchedMaterialHandoffDraft'),
			chatSource.indexOf('const saveDraft = async')
		);
		expect(draftGuard).toContain('stripMaterialAskFiles');
		expect(draftGuard).toContain("draft.prompt.trim().length > 0");

		// Main composer + empty placeholder get the reference; embedded note chat stays isolated.
		expect((chatSource.match(/\{materialAsk\}/g) ?? []).length).toBe(2);
		expect((chatSource.match(/on:removeMaterialAsk=\{clearMaterialAskAttachment\}/g) ?? []).length).toBe(2);
		const embeddedStart = chatSource.indexOf('{:else if embedded}');
		const embeddedBlock = chatSource.slice(
			embeddedStart,
			chatSource.indexOf('{:else}', embeddedStart)
		);
		expect(embeddedBlock).not.toContain('materialAsk');
	});

	it('shows the referenced file with explicit remove and return actions', () => {
		expect(messageInputSource).toContain('qy-chat-material-ref');
		expect(messageInputSource).toContain('data-qy-material-ref');
		expect(messageInputSource).toContain("copy('正在引用资料', 'Referencing material')");
		expect(messageInputSource).toContain("{copy('正在引用的文件', 'Referenced file')}");
		expect(messageInputSource).toContain('data-qy-material-ref-remove');
		expect(messageInputSource).toContain("copy('移除附件', 'Remove attachment')");
		expect(messageInputSource).toContain('data-qy-material-ref-back');
		expect(messageInputSource).toContain("copy('回到当前文件', 'Back to this file')");
		expect(messageInputSource).toContain('materialFileHref(activeMaterialAsk.knowledgeId, activeMaterialAsk.fileId)');
		expect(messageInputSource).toContain('appLayout.openPageTab({');
		expect(messageInputSource).toContain("dispatch('removeMaterialAsk');");
		expect(messageInputSource).toContain('files.some((file) => isMaterialAskFile(file, materialAsk))');
		expect(messageInputSource).toContain('isMaterialAskFile(files[fileIdx], activeMaterialAsk)');

		const start = messageInputSource.indexOf('let activeMaterialAsk');
		const block = messageInputSource.slice(
			start,
			messageInputSource.indexOf('let canCreateMachine', start)
		);
		expect(start).toBeGreaterThan(-1);
		expect(block).not.toMatch(/\b(fetch|submitHandler|generateOpenAI|createMessagePair)\b/);
		expect(block).not.toContain("dispatch('submit'");

		expect(placeholderSource).toContain('export let materialAsk');
		expect(placeholderSource).toContain('{materialAsk}');
		expect(placeholderSource).toContain("dispatch('removeMaterialAsk', e.detail)");
	});

	it('styles the reference row with scoped shell tokens and narrow-view stacking', () => {
		for (const selector of [
			'.qy-chat-material-ref',
			'.qy-chat-material-ref__main',
			'.qy-chat-material-ref__label',
			'.qy-chat-material-ref__name',
			'.qy-chat-material-ref__actions',
			'.qy-chat-material-ref__remove',
			'.qy-chat-material-ref__back'
		]) {
			expect(chatCss).toContain(selector);
		}
		expect(chatCss).toContain('var(--qy-chat-accent-soft)');
		expect(chatCss).toContain('var(--qy-chat-accent-line)');
		expect(chatCss).toContain('text-overflow: ellipsis');
		expect(chatCss).toContain('min-height: 36px;');
	});
});
