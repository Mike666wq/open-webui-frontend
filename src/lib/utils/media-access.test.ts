import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { microphoneAccessIssue, microphoneErrorKey, microphoneErrorKind } from './media-access';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '../..');
const read = (path: string) => readFileSync(join(src, path), 'utf8');

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('microphone access diagnostics', () => {
	it('reports plain HTTP without mediaDevices as HTTPS required, not denied permission', () => {
		vi.stubGlobal('window', { isSecureContext: false });
		vi.stubGlobal('navigator', {});
		expect(microphoneAccessIssue()).toBe('insecure');
		expect(microphoneErrorKey('insecure')).toContain('HTTPS');
		expect(microphoneErrorKey('insecure')).toContain('Upload an audio file');
	});

	it('distinguishes denied, missing and unavailable microphones', () => {
		expect(microphoneErrorKind({ name: 'NotAllowedError' })).toBe('denied');
		expect(microphoneErrorKind({ name: 'SecurityError' })).toBe('denied');
		expect(microphoneErrorKind({ name: 'NotFoundError' })).toBe('not-found');
		expect(microphoneErrorKind(new Error('device busy'))).toBe('unavailable');
		expect(microphoneErrorKey('denied')).toContain('permission was denied');
		expect(microphoneErrorKey('not-found')).toContain('No microphone');
		expect(microphoneErrorKey('unavailable')).toContain('unavailable');
	});

	it('recognizes a secure context with getUserMedia as available', () => {
		vi.stubGlobal('window', { isSecureContext: true });
		vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn() } });
		expect(microphoneAccessIssue()).toBeNull();
	});
});

describe('voice entry points use the HTTPS-aware helper', () => {
	it('wires the note recorder, composer, and recording panel', () => {
		const editor = read('lib/components/notes/NoteEditor.svelte');
		const input = read('lib/components/chat/MessageInput.svelte');
		const voice = read('lib/components/chat/MessageInput/VoiceRecording.svelte');
		for (const source of [editor, input, voice]) {
			expect(source).toContain("from '$lib/utils/media-access'");
		}
		expect(editor).toContain('microphoneErrorKey');
		expect(input).toContain('probeMicrophoneAccess');
		expect(voice).toContain('microphoneAccessIssue');
	});

	it('defines bilingual messages for HTTPS and denied permission', () => {
		const zh = JSON.parse(read('lib/i18n/locales/zh-CN/translation.json'));
		const en = JSON.parse(read('lib/i18n/locales/en-US/translation.json'));
		for (const key of [
			'Voice recording requires HTTPS. Upload an audio file instead.',
			'Microphone permission was denied. Allow microphone access or upload an audio file instead.',
			'No microphone was found. Upload an audio file instead.',
			'Microphone is unavailable. Upload an audio file instead.'
		]) {
			expect(zh[key], `zh-CN missing ${key}`).toBeTruthy();
			expect(en[key], `en-US missing ${key}`).toBeTruthy();
		}
	});
});
