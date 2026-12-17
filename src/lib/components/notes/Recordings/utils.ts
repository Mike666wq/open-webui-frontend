import { v5 as uuidv5 } from 'uuid';
import type { RecordingJob } from '$lib/apis/recordings';
import sha256 from 'js-sha256';

export const snapshotFingerprint = (title: string, content: string) =>
	sha256(JSON.stringify([title, content]));

// Stable namespace for recording summary idempotency keys (K7).
export const SUMMARY_REQUEST_KEY_NAMESPACE = '8f4d9a21-6c73-4b8e-9a15-2d3e4f5a6b7c';

export function summaryRequestKey(
	jobId: string,
	template: string,
	model: string,
	fingerprint: string
): string {
	return uuidv5([jobId, template, model, fingerprint].join('\n'), SUMMARY_REQUEST_KEY_NAMESPACE);
}

export const formatSyncTime = (timestamp?: number): string => {
	if (!timestamp) return '';
	const date = new Date(timestamp);
	return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
};

export async function mapWithConcurrency<T, R>(
	items: readonly T[],
	limit: number,
	task: (item: T) => Promise<R>
): Promise<R[]> {
	const results = new Array<R>(items.length);
	let cursor = 0;
	const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
		while (cursor < items.length) {
			const index = cursor++;
			results[index] = await task(items[index]);
		}
	});
	await Promise.all(workers);
	return results;
}

/**
 * Body for `POST /api/v1/notes/{id}/update` when this page writes a transcript
 * note back.
 *
 * Notes are page-based (`data.pages` + `data.pages_revision`) and the server
 * rejects any update that carries the page list back to it:
 * `400 Use page operations instead of replacing all pages`. Spreading the
 * loaded `note.data` into the payload therefore broke both the Save button and
 * the knowledge snapshot, which records its mapping through this same call.
 * Only the text of one page may cross the wire, and `page_id` says which one.
 */
export function transcriptNoteUpdate(title: string, content: string, meta?: object) {
	return {
		title,
		data: { content: { md: content } },
		page_id: 'main',
		...(meta === undefined ? {} : { meta })
	};
}

export function knowledgeSnapshotState(
	meta: any,
	knowledgeId: string,
	title: string,
	content: string
) {
	if (!knowledgeId || !meta?.recording_knowledge?.[knowledgeId]) return 'new';
	return meta?.recording_knowledge_sync?.[knowledgeId]?.fingerprint ===
		snapshotFingerprint(title, content)
		? 'synced'
		: 'changed';
}

export const timeLabel = (seconds: number) => {
	const s = Math.max(0, Math.floor(seconds));
	return `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

export function hasCompleteSegments(job: RecordingJob): boolean {
	return (
		!!job.segments?.length &&
		job.segments.map((s) => s.text.replace(/\s/g, '')).join('') ===
			(job.text ?? '').replace(/\s/g, '')
	);
}

export function transcriptText(job: RecordingJob, timestamps: boolean, speakers: boolean): string {
	if ((!timestamps && !speakers) || !job.segments?.length) return job.text ?? '';
	// Some services return detail for only part of the transcript. Never export a
	// partial segment list as if it were the complete original.
	const segments = job.segments;
	if (
		segments.map((s) => s.text.replace(/\s/g, '')).join('') !== (job.text ?? '').replace(/\s/g, '')
	)
		return job.text ?? '';
	return segments
		.map((s) =>
			[
				timestamps && s.start !== undefined ? `[${timeLabel(s.start)}]` : '',
				speakers && s.speaker ? `${job.speaker_names[s.speaker] || s.speaker}:` : '',
				s.text
			]
				.filter(Boolean)
				.join(' ')
		)
		.join('\n\n');
}

export type RecordingErrorKind =
	| 'rate_limited'
	| 'timeout'
	| 'auth'
	| 'payload_too_large'
	| 'not_found'
	| 'provider_rejected'
	| 'provider_unavailable'
	| 'network'
	| 'interrupted'
	| 'unknown';

export type RecordingErrorInfo = {
	kind: RecordingErrorKind;
	raw: string;
	segment?: number;
	statuses: number[];
	stepStatus?: number;
	providerStatus?: number;
	chargeUncertain: boolean;
};

export type RecordingErrorTranslate = (
	key: string,
	options?: Record<string, string | number>
) => string;

export type RecordingErrorView = {
	kind: RecordingErrorKind;
	title: string;
	summary: string;
	retained: string;
	suggestion: string;
	chargeNotice: string;
	technical: string;
	raw: string;
};

const httpStatusPattern = /\bHTTP\s+(\d{3})\b/gi;

export function parseRecordingError(
	error?: string | null,
	state?: string
): RecordingErrorInfo | null {
	const raw = (error ?? '').trim();
	if (!raw && state !== 'interrupted') return null;

	const segmentMatch =
		raw.match(/\((?:segment|chunk)\s+(\d+)\)/i) ?? raw.match(/\b(?:segment|chunk)\s+(\d+)\b/i);
	const parsedSegment = segmentMatch ? Number(segmentMatch[1]) : NaN;
	const segment = Number.isInteger(parsedSegment) && parsedSegment > 0 ? parsedSegment : undefined;
	const statuses = [...raw.matchAll(httpStatusPattern)].map((match) => Number(match[1]));
	const providerMatch =
		raw.match(/Provider request failed(?:\s+with)?\s+HTTP\s+(\d{3})/i) ??
		raw.match(/\bprovider[^.;]*?\bHTTP\s+(\d{3})/i);
	const providerStatus = providerMatch ? Number(providerMatch[1]) : undefined;
	const stepStatus =
		providerStatus === undefined ? undefined : statuses.find((status) => status !== providerStatus);
	const effectiveStatus = providerStatus ?? statuses[statuses.length - 1];
	const lower = raw.toLowerCase();
	const rateLimited =
		effectiveStatus === 429 || /\b(?:rate[\s-]?limit|too many requests)\b/.test(lower);
	const chargeUncertain =
		/may (?:already )?have been charged/i.test(raw) || (!raw && state === 'interrupted');

	let kind: RecordingErrorKind = 'unknown';
	if (rateLimited) {
		kind = 'rate_limited';
	} else if (
		effectiveStatus === 408 ||
		effectiveStatus === 504 ||
		/\b(?:timed?\s*out|timeout)\b|etimedout|deadline exceeded/.test(lower)
	) {
		kind = 'timeout';
	} else if (effectiveStatus === 401 || effectiveStatus === 403) {
		kind = 'auth';
	} else if (effectiveStatus === 413) {
		kind = 'payload_too_large';
	} else if (effectiveStatus === 404) {
		kind = 'not_found';
	} else if (effectiveStatus === 400 || effectiveStatus === 422) {
		kind = 'provider_rejected';
	} else if (effectiveStatus !== undefined && effectiveStatus >= 500) {
		kind = 'provider_unavailable';
	} else if (
		/\b(?:network|fetch failed|econnreset|econnrefused|enotfound|socket hang up)\b/.test(lower)
	) {
		kind = 'network';
	} else if (!raw && state === 'interrupted') {
		kind = 'interrupted';
	}

	return {
		kind,
		raw,
		segment,
		statuses,
		stepStatus,
		providerStatus,
		chargeUncertain
	};
}

function errorTechnicalText(info: RecordingErrorInfo, translate: RecordingErrorTranslate): string {
	const parts: string[] = [];
	if (
		info.stepStatus !== undefined &&
		info.providerStatus !== undefined &&
		info.stepStatus !== info.providerStatus
	) {
		parts.push(translate('Task step status: HTTP {{status}}', { status: info.stepStatus }));
		parts.push(translate('Provider status: HTTP {{status}}', { status: info.providerStatus }));
	} else if (info.providerStatus !== undefined) {
		parts.push(translate('Provider status: HTTP {{status}}', { status: info.providerStatus }));
	} else if (info.statuses.length) {
		parts.push(
			translate('HTTP status: {{status}}', {
				status: info.statuses.map((status) => `HTTP ${status}`).join(' / ')
			})
		);
	} else {
		parts.push(translate('No HTTP status code was returned.'));
	}
	if (info.segment !== undefined) {
		parts.push(translate('Segment: {{segment}}', { segment: info.segment }));
	}
	return parts.join(' · ');
}

export function recordingErrorView(
	error: string | null | undefined,
	context: { state?: string; completedChunks?: number; totalChunks?: number },
	translate: RecordingErrorTranslate
): RecordingErrorView | null {
	const info = parseRecordingError(error, context.state);
	if (!info) return null;

	const status = info.providerStatus ?? info.statuses[info.statuses.length - 1];
	const statusLabel = status === undefined ? '' : `HTTP ${status}`;
	const completed = context.completedChunks;
	const total = context.totalChunks;
	const hasCompletedCount =
		typeof completed === 'number' &&
		typeof total === 'number' &&
		completed > 0 &&
		total > 0 &&
		completed <= total;

	let title: string;
	if (info.kind === 'interrupted') {
		title = translate('Transcription interrupted');
	} else if (info.segment !== undefined) {
		title = translate('Segment {{segment}} transcription failed', { segment: info.segment });
	} else {
		title = translate('Transcription failed');
	}

	let summary: string;
	let suggestion: string;
	switch (info.kind) {
		case 'rate_limited':
			summary = statusLabel
				? translate('The transcription service rate-limited this request ({{status}}).', {
						status: statusLabel
					})
				: translate('The transcription service rate-limited this request.');
			suggestion = translate(
				'Wait briefly, then retry unfinished segments; avoid starting several transcriptions at once.'
			);
			break;
		case 'timeout':
			summary = translate('The transcription request timed out.');
			suggestion = translate(
				'Retry unfinished segments later; if it keeps timing out, try another transcription model or contact the administrator.'
			);
			break;
		case 'auth':
			summary = translate('The transcription service rejected the credentials ({{status}}).', {
				status: statusLabel
			});
			suggestion = translate(
				'Check the transcription service credentials and permissions, then retry unfinished segments.'
			);
			break;
		case 'payload_too_large':
			summary = translate(
				'The audio segment is too large for the transcription service ({{status}}).',
				{ status: statusLabel }
			);
			suggestion = translate(
				'Check upload/ASR limits or try another transcription model, then restart transcription.'
			);
			break;
		case 'not_found':
			summary = translate('The transcription endpoint or model was not found ({{status}}).', {
				status: statusLabel
			});
			suggestion = translate(
				'Check the selected transcription model and endpoint configuration, then retry.'
			);
			break;
		case 'provider_rejected':
			summary = translate(
				'The transcription service rejected this segment request ({{status}}). The status code alone does not determine the cause; it may be a parameter, format, or length limit.',
				{ status: statusLabel }
			);
			suggestion = translate(
				'Retry unfinished segments; if it fails again, try another transcription model or check the ASR configuration.'
			);
			break;
		case 'provider_unavailable':
			summary = translate('The transcription service is temporarily unavailable ({{status}}).', {
				status: statusLabel
			});
			suggestion = translate(
				'Retry unfinished segments later; if the service stays unavailable, try another transcription model or contact the administrator.'
			);
			break;
		case 'network':
			summary = translate('Could not reach the transcription service.');
			suggestion = translate('Check your connection and retry unfinished segments.');
			break;
		case 'interrupted':
			summary = translate('The transcription service was interrupted.');
			suggestion = translate(
				'Retry unfinished segments manually, or restart the full transcription with the selected model.'
			);
			break;
		default:
			summary = info.raw
				? translate('The transcription service returned an unclassified error: {{message}}', {
						message: info.raw
					})
				: translate('The transcription service returned an unclassified error.');
			suggestion = translate(
				'Retry unfinished segments manually; if it fails again, try another transcription model or check the ASR service logs.'
			);
	}

	return {
		kind: info.kind,
		title,
		summary,
		retained: hasCompletedCount
			? translate('Completed segments are kept ({{completed}}/{{total}} segments completed).', {
					completed,
					total
				})
			: translate('Completed segments are kept.'),
		suggestion,
		chargeNotice: info.chargeUncertain
			? translate(
					'Only if you use a paid transcription service, the last request may have been charged.'
				)
			: '',
		technical: errorTechnicalText(info, translate),
		raw: info.raw
	};
}
