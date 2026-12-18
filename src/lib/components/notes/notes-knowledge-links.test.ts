import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

import {
	findLink,
	linkIds,
	linkViewState,
	noteKnowledgeMode,
	requiresCopyConfirmation,
	selectLinkableKnowledgeBases,
	snapshotViewState
} from './note-knowledge';

const dir = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(dir, p), 'utf8');

describe('note knowledge link helpers', () => {
	it('filters linkable bases without requiring KB write access', () => {
		const bases = selectLinkableKnowledgeBases({
			items: [
				{ id: 'read-only', name: 'Shared', write_access: false, external: false },
				{ id: 'write', name: 'Mine', write_access: true },
				{ id: 'ext-meta', name: 'External', meta: { source: 'external' } },
				{ id: 'ext-flag', name: 'External 2', external: true },
				{ id: 'write', name: 'Duplicate', write_access: true }
			]
		});
		expect(bases.map((base) => base.id)).toEqual(['read-only', 'write']);
	});

	it('distinguishes linked notes from independent snapshots', () => {
		expect(noteKnowledgeMode({ mode: 'linked' })).toBe('linked');
		expect(noteKnowledgeMode({ mode: 'snapshot', file_id: 'f1' })).toBe('snapshot');
		expect(noteKnowledgeMode({ file_id: 'legacy' })).toBe('snapshot');
		expect(requiresCopyConfirmation({ cross_domain: true })).toBe(true);
		expect(requiresCopyConfirmation({ requires_copy_confirmation: true })).toBe(true);
		expect(requiresCopyConfirmation({ cross_domain: false })).toBe(false);
	});

	it('classifies link states and reads legacy link meta', () => {
		expect(linkViewState({ state: 'linked', can_open: true })).toBe('linked');
		expect(linkViewState({ state: 'permission-mismatch' })).toBe('permission-mismatch');
		expect(linkViewState({ state: 'unavailable' })).toBe('unavailable');
		expect(linkViewState({ exists: false })).toBe('unavailable');
		const meta = { note_links: { kb1: { note_id: 'n1' } } };
		expect(findLink(meta, 'kb1')).toEqual({ note_id: 'n1' });
		expect(findLink(meta, 'kb2')).toBeNull();
		expect(findLink(null, 'kb1')).toBeNull();
		expect(linkIds(meta)).toEqual(['kb1']);
	});

	it('shows conflict for snapshots modified outside the note', () => {
		expect(snapshotViewState({ conflict: true, state: 'synced' }, 'fp')).toBe('conflict');
		expect(snapshotViewState({ state: 'conflict' }, 'fp')).toBe('conflict');
		expect(snapshotViewState({ is_legacy: true, file_id: 'f', fingerprint: 'fp' }, 'fp')).toBe(
			'synced'
		);
	});
});

describe('note knowledge links UI/API wiring', () => {
	it('modal renders the link section separately from independent snapshots', () => {
		const modal = read('Notes/NoteKnowledgeModal.svelte');
		for (const needle of [
			'NoteKnowledgeLinks',
			'knowledge-snapshots-section',
			'独立快照（手动同步副本）',
			'cross_domain_confirmation_required',
			'confirmCopy',
			'selectLinkableKnowledgeBases'
		]) {
			expect(modal, `missing ${needle}`).toContain(needle);
		}
	});

	it('link component uses explicit link/unlink/list APIs and permissions', () => {
		const src = read('Notes/NoteKnowledgeLinks.svelte');
		for (const needle of [
			'getNoteKnowledgeLinks',
			'linkNoteKnowledge',
			'unlinkNoteKnowledge',
			'describeApiError',
			'role="alert"',
			'关联笔记，后续更新',
			'打开原笔记',
			'取消关联',
			'knowledge-link-confirm',
			'knowledge-unlink'
		]) {
			expect(src, `missing ${needle}`).toContain(needle);
		}
	});

	it('workspace-loop API exposes link, unlink and list endpoints', () => {
		const src = read('../../apis/notes/index.ts');
		for (const needle of [
			'/knowledge/links',
			'/link',
			'linkNoteKnowledge',
			'unlinkNoteKnowledge',
			'confirm_copy: true'
		]) {
			expect(src, `missing ${needle}`).toContain(needle);
		}
	});
});
