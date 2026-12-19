import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

// Static assertions for the "material" paper layout of the recording page:
// existing tasks/transcript come first, upload stays compact until requested,
// and the page consumes the shared --qy-* palette (including dark mode).

const componentRoot = join(__dirname, '..');
const source = readFileSync(join(componentRoot, 'Recordings.svelte'), 'utf8');

const zhCN = JSON.parse(
	readFileSync(join(__dirname, '../../../i18n/locales/zh-CN/translation.json'), 'utf8')
);

describe('Recordings material layout', () => {
	it('marks the content region as qiyue material and consumes the shared palette', () => {
		expect(source).toContain('data-qy-paper="material"');
		for (const token of [
			'--qy-paper',
			'--qy-ink',
			'--qy-muted',
			'--qy-line',
			'--qy-accent',
			'--qy-panel'
		]) {
			expect(source, `missing ${token}`).toContain(`var(${token}`);
		}
		expect(source).toContain(":global(.dark) .recordings-page[data-qy-paper='material']");
	});

	it('collapses upload by default when tasks exist and auto-opens it in the empty state', () => {
		expect(source).toContain('let uploadPanelOpen = false;');
		expect(source).toContain('uploadPanelOpen = jobs.length === 0;');
		expect(source).toContain("const id = new URLSearchParams(location.search).get('id');");
		expect(source).toContain('if (selected) uploadPanelOpen = false;');
		expect(source).toContain('function toggleUploadPanel(force?: boolean)');
		expect(source).toContain('data-testid="toggle-upload-panel"');
		expect(source).toContain('data-testid="upload-panel"');
		expect(source).toContain('data-testid="detail-toggle-upload"');
		expect(source).toContain('data-testid="empty-upload-recording"');
	});

	it('keeps the upload form real operations reachable inside the collapsible panel', () => {
		expect(source).toContain('id="recording-upload-panel"');
		expect(source).toContain('aria-controls="recording-upload-panel"');
		expect(source).toContain('id="recording-file"');
		expect(source).toContain('on:change={(e) =>');
		expect(source).toContain('await uploadRecording(');
		expect(source).toContain('purpose="transcription"');
		expect(source).toContain('bind:value={selectedModelRef}');
	});

	it('puts selected transcript editing before audio and admin settings after the workspace', () => {
		const workspaceIndex = source.indexOf('data-testid="recording-workspace"');
		const tasksIndex = source.indexOf('data-testid="recording-tasks"');
		const transcriptIndex = source.indexOf('class="transcript-card"');
		const audioIndex = source.indexOf('class="audio-player w-full"');
		const settingsIndex = source.indexOf('Upload limits and transcription output format');

		expect(workspaceIndex).toBeGreaterThan(-1);
		expect(tasksIndex).toBeGreaterThan(workspaceIndex);
		expect(transcriptIndex).toBeGreaterThan(tasksIndex);
		expect(audioIndex).toBeGreaterThan(transcriptIndex);
		expect(settingsIndex).toBeGreaterThan(audioIndex);
	});

	it('keeps mobile detail navigation and existing recording actions intact', () => {
		expect(source).toContain('class="detail-mobile-bar"');
		expect(source).toContain("i18n.t('Back to tasks')");
		expect(source).toContain("matchMedia('(max-width: 1023px)')");
		expect(source).toContain('compactListVisible');
		expect(source).toContain('savedListScroll');
		expect(source).toContain('recordings-detail-mode');
		expect(source).toContain('data-testid="recording-error"');
		expect(source).toContain('data-testid="recording-error-technical"');
		expect(source).toContain('data-testid="summary-documents-list"');
		expect(source).toContain('data-testid="summary-regenerate"');
		expect(source).toContain('data-testid="knowledge-snapshot-list"');
		expect(source).toContain('data-testid="knowledge-sync"');
		expect(source).toContain('data-testid="confirm-remove-recording-task"');
		expect(source).toContain('data-testid="recording-poll-warning"');
		expect(source).toContain('data-testid="recording-note-missing"');
	});
});

describe('Recordings material layout i18n keys', () => {
	const keys = [
		'Hide',
		'Close',
		'Upload recording',
		'Edit and save notes',
		'Unsaved changes',
		'Saved to notes',
		'Original recording',
		'Completed segments',
		'Back to tasks'
	];
	it.each(keys)('defines "%s" in zh-CN', (key) => {
		expect(zhCN[key], `zh-CN missing: ${key}`).toBeTruthy();
	});
});
