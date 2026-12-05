import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

/**
 * Source-level guards for the import dialog. The behaviour lives in
 * `answer-import.ts` (unit-tested separately); these assertions keep the
 * wiring honest — no silent fetch/clipboard/auto-submit path, an explicit
 * confirmation, and a chat-identity check before anything is written.
 */

const dir = dirname(fileURLToPath(import.meta.url));
const read = (relative: string) => readFileSync(join(dir, relative), 'utf8');

const modal = read('AnswerImportModal.svelte');
const core = read('answer-import.ts');
const messageInput = read('../MessageInput.svelte');
const inputMenu = read('../MessageInput/InputMenu.svelte');

describe('answer import has no hidden remote or automatic path', () => {
	it('never fetches, embeds, or reads the clipboard itself', () => {
		for (const source of [modal, core]) {
			expect(source).not.toMatch(/\bfetch\s*\(/);
			expect(source).not.toMatch(/navigator\.clipboard/);
			expect(source).not.toMatch(/readText\(/);
			expect(source).not.toMatch(/<iframe/i);
			expect(source).not.toMatch(/XMLHttpRequest/);
			expect(source).not.toMatch(/window\.open/);
		}
	});

	it('opens the official pages as plain links in a new tab', () => {
		for (const source of [modal, inputMenu]) {
			expect(source).toContain('target="_blank"');
			expect(source).toContain('rel="noopener noreferrer"');
			expect(source).toMatch(/OFFICIAL_ANSWER_SOURCES/);
		}
	});

	it('never submits the chat input from the dialog', () => {
		expect(modal).not.toMatch(/submitHandler|submitPrompt|createMessagePair/);
		expect(messageInput).toContain('appendToInput(current, block)');
	});
});

describe('answer import writes only after explicit confirmation', () => {
	it('gates both actions on the confirmation checkbox', () => {
		expect(modal).toContain('bind:checked={confirmed}');
		expect(modal).toContain('canInsert = canConfirm');
		expect(modal).toContain('canSaveNote = canConfirm');
	});

	it('refuses to write when the chat identity changed', () => {
		expect(modal).toContain('chatChanged = opened && chatKey !== openedChatKey');
		expect(modal).toContain('The chat changed. Nothing was inserted or saved.');
		expect(messageInput).toContain('answerImportChatKey');
	});

	it('creates the note once and pins the sync target at save time', () => {
		expect(modal).toContain('session.saveNote({ payload, knowledgeId, knowledgeName })');
		expect(modal).toContain('const knowledgeId = selectedKnowledgeId || null;');
		expect(modal).toContain('retrySync');
		// The note is created in exactly one place.
		expect(modal.match(/createNewNote\(/g)?.length).toBe(1);
	});

	it('never preselects a knowledge base when the dialog opens', () => {
		expect(modal).not.toContain('writableBases[0]?.id');
		expect(modal).toContain("selectedKnowledgeId = ''");
		// The list request is invalidated when the dialog, account or chat moves on.
		expect(modal).toContain('request !== knowledgeRequest');
		expect(modal).toContain('requestAccountKey !== accountKey');
		expect(modal).toContain('requestChatKey !== chatKey');
		// Save/sync state is scope-bound in its own module.
		expect(modal).toContain('createAnswerImportSession');
	});

	it('retires the scope irreversibly on chat changes and teardown', () => {
		// Generation is monotonic and part of the scope, so "away and back" is stale.
		expect(modal).toContain('generation += 1');
		expect(modal).toContain('scope: () => ({ epoch, generation, accountKey, chatKey })');
		expect(modal).toContain('onDestroy(');
		expect(modal).toContain('observedChatKey');
		// A replaced session cannot paint over the current one.
		expect(modal).toContain('if (session === created) sessionState = state;');
	});

	it('closes and retires the dialog when the chat changes, and on close', () => {
		// Chat change: close instead of leaving a half-valid import behind.
		const watcher = modal.slice(modal.indexOf('if (chatKey !== observedChatKey)'));
		expect(watcher.slice(0, 400)).toContain('retireScope();');
		expect(watcher.slice(0, 400)).toContain('show = false;');

		// Closing retires immediately, so a create finishing afterwards cannot sync.
		const closeBranch = modal.slice(modal.indexOf('} else if (!show && opened) {'));
		expect(closeBranch.slice(0, 260)).toContain('retireScope();');

		// Retiring also releases the readiness spinner.
		const retire = modal.slice(modal.indexOf('function retireScope()'));
		expect(retire.slice(0, 260)).toContain('knowledgeLoading = false;');
	});

	it('tracks whether the url was picker-filled or typed by the user', () => {
		expect(modal).toContain('nextSourceUrl(id, sourceUrl, urlMode)');
		expect(modal).toContain("urlMode = 'user'");
		expect(modal).toContain("urlMode = 'untouched'");
		expect(modal).not.toContain('sourceUrlDefault');
	});

	it('previews markdown with the existing renderer', () => {
		expect(modal).toContain("import Markdown from '$lib/components/chat/Messages/Markdown.svelte'");
		expect(modal).toContain('<Markdown content={draft}');
	});
});
