import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const component = readFileSync(join(__dirname, '../Recordings.svelte'), 'utf8');
const zhCN: Record<string, string> = JSON.parse(
	readFileSync(join(__dirname, '../../../i18n/locales/zh-CN/translation.json'), 'utf8')
);

const placeholders = (text: string) =>
	[...text.matchAll(/\{\{([^{}]+)\}\}/g)].map((match) => match[1].trim()).sort();

describe('Recordings transcription error presentation', () => {
	it('renders a structured localized error with expandable technical details', () => {
		expect(component).toContain('recordingErrorView(');
		expect(component).toContain('data-testid="recording-error"');
		expect(component).toContain('data-testid="recording-error-technical"');
		expect(component).toContain('<details');
		for (const field of [
			'title',
			'summary',
			'retained',
			'suggestion',
			'chargeNotice',
			'technical',
			'raw'
		]) {
			expect(component, `missing selectedErrorView.${field}`).toContain(
				`selectedErrorView.${field}`
			);
		}
		expect(component).not.toContain('{selected.error ||');
	});

	it('states the paid-service condition in retry and restart confirmations', () => {
		const retryKey =
			'Retry unfinished segments? Completed segments are kept. Only if you use a paid transcription service, the previous request may already have been charged. A changed ASR configuration restarts the transcript.';
		const restartKey =
			'Restart the entire recording with this model? Saved segments will be replaced. Only if you use a paid transcription service, new charges may apply.';
		const summaryKey =
			'Uses the saved transcript note. Only if the selected text model is a paid service may it charge separately. Original transcription is never overwritten.';

		expect(component).toContain(retryKey);
		expect(component).toContain(restartKey);
		expect(component).toContain(summaryKey);
		for (const key of [retryKey, restartKey, summaryKey]) {
			expect(zhCN[key], `zh-CN missing: ${key}`).toContain('仅当使用收费服务时');
		}
	});

	it('defines zh-CN translations with matching placeholders for every new string', () => {
		const keys = [
			'Segment {{segment}} transcription failed',
			'Transcription failed',
			'Transcription interrupted',
			'The transcription service rate-limited this request ({{status}}).',
			'The transcription service rate-limited this request.',
			'The transcription request timed out.',
			'The transcription service rejected this segment request ({{status}}). The status code alone does not determine the cause; it may be a parameter, format, or length limit.',
			'The transcription service rejected the credentials ({{status}}).',
			'The audio segment is too large for the transcription service ({{status}}).',
			'The transcription endpoint or model was not found ({{status}}).',
			'The transcription service is temporarily unavailable ({{status}}).',
			'Could not reach the transcription service.',
			'The transcription service was interrupted.',
			'The transcription service returned an unclassified error: {{message}}',
			'The transcription service returned an unclassified error.',
			'Completed segments are kept ({{completed}}/{{total}} segments completed).',
			'Completed segments are kept.',
			'Wait briefly, then retry unfinished segments; avoid starting several transcriptions at once.',
			'Retry unfinished segments later; if it keeps timing out, try another transcription model or contact the administrator.',
			'Retry unfinished segments; if it fails again, try another transcription model or check the ASR configuration.',
			'Check the transcription service credentials and permissions, then retry unfinished segments.',
			'Check upload/ASR limits or try another transcription model, then restart transcription.',
			'Check the selected transcription model and endpoint configuration, then retry.',
			'Retry unfinished segments later; if the service stays unavailable, try another transcription model or contact the administrator.',
			'Check your connection and retry unfinished segments.',
			'Retry unfinished segments manually, or restart the full transcription with the selected model.',
			'Retry unfinished segments manually; if it fails again, try another transcription model or check the ASR service logs.',
			'Only if you use a paid transcription service, the last request may have been charged.',
			'Task step status: HTTP {{status}}',
			'Provider status: HTTP {{status}}',
			'HTTP status: {{status}}',
			'Segment: {{segment}}',
			'No HTTP status code was returned.',
			'Technical details',
			'Original service message'
		];
		for (const key of keys) {
			const value = zhCN[key];
			expect(value, `zh-CN missing: ${key}`).toBeTruthy();
			expect(value).not.toBe(key);
			expect(placeholders(value), `placeholder mismatch: ${key}`).toEqual(placeholders(key));
		}
	});
});
