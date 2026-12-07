import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const editor = readFileSync(join(here, 'NoteEditor.svelte'), 'utf8');
const recordMenuPath = join(here, 'RecordMenu.svelte');
const recordMenu = readFileSync(recordMenuPath, 'utf8');

// The 0.13.5 rebase rewrote NoteEditor.svelte from upstream and dropped the fork's
// recording entry: the toolbar RecordMenu (Record / Capture Audio / Upload Audio)
// and the floating VoiceRecording panel were deleted, so recording audio into a
// note - which uploads the recording for server-side transcription - disappeared
// from the UI. These guards fail if that mount is lost again.
describe('note editor recording entry', () => {
	it('mounts the record menu from the note toolbar', () => {
		expect(editor.match(/import RecordMenu from '\.\/RecordMenu\.svelte';/g)).toHaveLength(1);
		expect(editor.match(/<RecordMenu\n/g)).toHaveLength(1);
		expect(editor.match(/<\/RecordMenu>/g)).toHaveLength(1);
	});

	it('mounts the recorder panel and keeps it wired to the note file handler', () => {
		expect(
			editor.match(/import VoiceRecording from '\$lib\/components\/chat\/MessageInput\/VoiceRecording\.svelte';/g)
		).toHaveLength(1);
		expect(editor.match(/<VoiceRecording\n/g)).toHaveLength(1);
		// The recording is uploaded into the note rather than transcribed into the composer.
		expect(editor).toMatch(/onConfirm=\{\(data\) => \{[\s\S]*?inputFileHandler\(data\?\.file\);[\s\S]*?\}\}/);
	});

	it('keeps the recording entry editable-note only', () => {
		expect(editor).toMatch(/\{#if note\?\.write_access\}\s*<RecordMenu/);
	});

	it('links a transcribed note back to its task', () => {
		expect(editor).toMatch(/\{#if note\?\.meta\?\.recording_id && note\?\.user_id === \$user\?\.id\}/);
		expect(editor).toContain('href={`/notes/recordings?id=${note.meta.recording_id}`}');
	});

	it('keeps the record menu actions and their locale keys', () => {
		for (const prop of ['onRecord', 'onCaptureAudio', 'onUpload']) {
			expect(recordMenu).toContain(`export let ${prop}`);
		}

		for (const locale of ['zh-CN', 'en-US']) {
			const translation = readFileSync(
				join(here, `../../i18n/locales/${locale}/translation.json`),
				'utf8'
			);
			for (const key of ['Record', 'Capture Audio', 'Upload Audio']) {
				expect(translation).toContain(`"${key}"`);
			}
		}
	});
});