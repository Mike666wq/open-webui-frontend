import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { transcriptNoteUpdate } from './utils';

const here = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(join(here, '../Recordings.svelte'), 'utf8');

// The 0.13.5 notes model keeps note text on pages (`data.pages` +
// `data.pages_revision`) and `POST /api/v1/notes/{id}/update` rejects any body
// that carries the page list back (`400 Use page operations instead of
// replacing all pages`). This page used to send `data: { ...note.data, ... }`
// and `data: fresh.data`, so both "save the transcript" and "save to knowledge
// base" failed on production — the knowledge snapshot was uploaded to the base,
// then the mapping write blew up, leaving an unusable, silently duplicated file.
describe('recording transcript note update', () => {
	it('never sends the page list back to the server', () => {
		const body = transcriptNoteUpdate('课堂', '正文', { recording_kind: 'transcript' });

		expect(body.data).toEqual({ content: { md: '正文' } });
		expect(Object.keys(body.data)).toEqual(['content']);
		expect(JSON.stringify(body)).not.toContain('pages');
	});

	it('targets the main page and keeps the meta it was given', () => {
		const meta = { recording_id: 'r1', recording_knowledge: { kb: 'file' } };
		const body = transcriptNoteUpdate('课堂', '正文', meta);

		expect(body.page_id).toBe('main');
		expect(body.meta).toEqual(meta);
		expect(body.title).toBe('课堂');
	});

	it('omits meta when no meta is passed', () => {
		expect('meta' in transcriptNoteUpdate('课堂', '正文')).toBe(false);
	});

	it('is the only way this page writes a note back', () => {
		// A spread of the loaded note data reintroduces `pages`/`pages_revision`.
		expect(page).not.toContain('...note.data');
		expect(page).not.toMatch(/data:\s*fresh\.data/);
		expect(page.match(/transcriptNoteUpdate\(/g)).toHaveLength(2);
	});

	it('still records the snapshot mapping after the document is published', () => {
		// The mapping is what turns "file exists in the base" into "this
		// transcript is up to date there"; without it every retry re-uploads.
		expect(page).toContain('recording_knowledge: { ...mappings, [knowledgeId]: fileId }');
		expect(page).toContain('await addFileToKnowledgeById(');
	});
});
