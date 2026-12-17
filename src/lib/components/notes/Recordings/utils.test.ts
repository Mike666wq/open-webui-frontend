import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { RecordingJob } from '$lib/apis/recordings';
import {
	timeLabel,
	transcriptText,
	snapshotFingerprint,
	knowledgeSnapshotState,
	summaryRequestKey,
	formatSyncTime,
	mapWithConcurrency,
	parseRecordingError,
	recordingErrorView
} from './utils';

const zhCN: Record<string, string> = JSON.parse(
	readFileSync(join(__dirname, '../../../i18n/locales/zh-CN/translation.json'), 'utf8')
);

const translate = (key: string, options: Record<string, string | number> = {}) => {
	const template = zhCN[key];
	if (!template) throw new Error(`Missing zh-CN translation: ${key}`);
	return template.replace(/\{\{(\w+)\}\}/g, (_, name) => String(options[name] ?? ''));
};

const job: RecordingJob = {
	id: 'recording',
	title: '课堂',
	state: 'completed',
	duration: 3002,
	size_bytes: 1,
	source_present: true,
	completed_chunks: 6,
	total_chunks: 6,
	note_id: 'note',
	summary_note_ids: [],
	text: '老师讲课。\n\n同学提问。',
	speaker_names: { 'part-1:0': '老师' },
	segments: [
		{ text: '老师讲课。', start: 0, end: 2, speaker: 'part-1:0' },
		{ text: '同学提问。', start: 3000, end: 3002, speaker: 'part-6:0' }
	]
};

describe('recording documents', () => {
	it('tracks each knowledge snapshot across edits and reloads', () => {
		const meta = {
			recording_knowledge: { kb: 'file' },
			recording_knowledge_sync: { kb: { fingerprint: snapshotFingerprint('title', 'text') } }
		};
		expect(knowledgeSnapshotState(meta, 'kb', 'title', 'text')).toBe('synced');
		expect(knowledgeSnapshotState(meta, 'kb', 'title', 'edited')).toBe('changed');
		expect(knowledgeSnapshotState(meta, 'kb', 'renamed', 'text')).toBe('changed');
		expect(knowledgeSnapshotState(meta, 'other-kb', 'title', 'text')).toBe('new');
		expect(
			knowledgeSnapshotState({ recording_knowledge: { kb: 'legacy-file' } }, 'kb', 'title', 'text')
		).toBe('changed');
	});
	it('formats class and longer meeting timestamps', () => {
		expect(timeLabel(3000)).toBe('50:00');
		expect(timeLabel(7201)).toBe('2:00:01');
	});
	it('exports complete original text without markers', () => {
		expect(transcriptText(job, false, false)).toBe(job.text);
	});
	it('exports timestamps and renamed speakers without conflating chunk speakers', () => {
		expect(transcriptText(job, true, true)).toBe(
			'[00:00] 老师: 老师讲课。\n\n[50:00] part-6:0: 同学提问。'
		);
	});
	it('allows either marker independently', () => {
		expect(transcriptText(job, true, false)).not.toContain('老师:');
		expect(transcriptText(job, false, true)).not.toContain('[00:00]');
	});
	it('falls back to the full text if segment detail is incomplete', () => {
		expect(transcriptText({ ...job, segments: job.segments!.slice(0, 1) }, true, true)).toBe(
			job.text
		);
	});
	it('does not invent detail for text-only ASR', () => {
		expect(transcriptText({ ...job, segments: [] }, true, true)).toBe(job.text);
	});
});

describe('summary request keys (K7)', () => {
	const fingerprint = snapshotFingerprint('transcript', 'content');
	it('derives a stable UUID from job, template, model and source fingerprint', () => {
		const key = summaryRequestKey('job-1', 'class', 'model-a', fingerprint);
		expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
		expect(summaryRequestKey('job-1', 'class', 'model-a', fingerprint)).toBe(key);
	});
	it('changes when any semantic input changes', () => {
		const base = summaryRequestKey('job-1', 'class', 'model-a', fingerprint);
		expect(summaryRequestKey('job-2', 'class', 'model-a', fingerprint)).not.toBe(base);
		expect(summaryRequestKey('job-1', 'meeting', 'model-a', fingerprint)).not.toBe(base);
		expect(summaryRequestKey('job-1', 'class', 'model-b', fingerprint)).not.toBe(base);
		expect(
			summaryRequestKey('job-1', 'class', 'model-a', snapshotFingerprint('t', 'other'))
		).not.toBe(base);
	});
});

describe('formatSyncTime (K8)', () => {
	it('returns a non-empty string for a valid timestamp', () => {
		const label = formatSyncTime(1735689600000);
		expect(typeof label).toBe('string');
		expect(label.length).toBeGreaterThan(0);
	});
	it('returns an empty string for missing or invalid timestamps', () => {
		expect(formatSyncTime(undefined)).toBe('');
		expect(formatSyncTime(0)).toBe('');
		expect(formatSyncTime(Number.NaN)).toBe('');
	});
});

describe('mapWithConcurrency (K5)', () => {
	it('maps all items preserving order', async () => {
		const result = await mapWithConcurrency([1, 2, 3, 4, 5], 2, async (n) => n * 10);
		expect(result).toEqual([10, 20, 30, 40, 50]);
	});
	it('never runs more than the configured number of tasks at once', async () => {
		let running = 0;
		let peak = 0;
		await mapWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
			running += 1;
			peak = Math.max(peak, running);
			await new Promise((resolve) => setTimeout(resolve, 5));
			running -= 1;
			return n;
		});
		expect(peak).toBeLessThanOrEqual(3);
	});
	it('propagates task failures', async () => {
		await expect(
			mapWithConcurrency(['a', 'b'], 2, async (item) => {
				if (item === 'b') throw new Error('boom');
				return item;
			})
		).rejects.toThrow('boom');
	});
});

describe('recording transcription errors', () => {
	const provider422 =
		'Failed during provider transcription (segment 2); HTTP 502; Provider request failed with HTTP 422. The last request may have been charged; retry manually.';

	it('localizes the segment, retained segments, guidance, conditional charge notice and technical codes', () => {
		const info = parseRecordingError(provider422, 'failed');
		expect(info).toMatchObject({
			kind: 'provider_rejected',
			segment: 2,
			stepStatus: 502,
			providerStatus: 422,
			chargeUncertain: true,
			raw: provider422
		});

		const view = recordingErrorView(
			provider422,
			{ state: 'failed', completedChunks: 1, totalChunks: 3 },
			translate
		)!;
		expect(view.title).toBe('第 2 段转写失败');
		expect(view.summary).toContain('转写服务拒绝了该分段的请求（HTTP 422）');
		expect(view.summary).toContain('仅凭状态码无法确定具体原因');
		expect(view.summary.toLowerCase()).not.toContain('token');
		expect(view.retained).toBe('已完成的分段仍然保留（已完成 1/3 段）。');
		expect(view.suggestion).toContain('重试未完成分段');
		expect(view.chargeNotice).toBe('仅当使用收费服务时，上次请求可能已计费。');
		expect(view.technical).toBe('任务步骤状态：HTTP 502 · 服务商状态：HTTP 422 · 分段：第 2 段');
		expect(view.raw).toBe(provider422);
	});

	it('distinguishes rate limits and timeouts', () => {
		const rate = parseRecordingError(
			'Failed during provider transcription (segment 3); HTTP 502; Provider request failed with HTTP 429.',
			'failed'
		)!;
		expect(rate).toMatchObject({ kind: 'rate_limited', segment: 3, providerStatus: 429 });
		const rateView = recordingErrorView(
			'Failed during provider transcription (segment 3); HTTP 502; Provider request failed with HTTP 429.',
			{ state: 'failed' },
			translate
		)!;
		expect(rateView.title).toBe('第 3 段转写失败');
		expect(rateView.summary).toContain('请求频率（HTTP 429）');
		expect(rateView.suggestion).toContain('稍后重试未完成分段');
		expect(rateView.chargeNotice).toBe('');

		const textRate = recordingErrorView(
			'Provider request failed: too many requests',
			{},
			translate
		)!;
		expect(textRate.kind).toBe('rate_limited');
		expect(textRate.summary).toBe('转写服务限制了请求频率。');

		const timeout = recordingErrorView(
			'Failed during provider transcription (segment 1); HTTP 504; Provider request timed out.',
			{ state: 'failed' },
			translate
		)!;
		expect(timeout.kind).toBe('timeout');
		expect(timeout.title).toBe('第 1 段转写失败');
		expect(timeout.summary).toBe('转写请求超时。');
		expect(timeout.technical).toBe('HTTP 状态：HTTP 504 · 分段：第 1 段');
		expect(timeout.suggestion).toContain('若持续超时');
	});

	it('classifies other known HTTP failures without inventing details', () => {
		const cases = [
			['Provider request failed with HTTP 401', 'auth', '转写服务鉴权失败（HTTP 401）。'],
			[
				'Provider request failed with HTTP 413',
				'payload_too_large',
				'该分段音频超出转写服务的大小限制（HTTP 413）。'
			],
			['Provider request failed with HTTP 404', 'not_found', '未找到转写接口或模型（HTTP 404）。'],
			[
				'Provider request failed with HTTP 503',
				'provider_unavailable',
				'转写服务暂时不可用（HTTP 503）。'
			],
			['fetch failed: network error', 'network', '无法连接到转写服务。']
		] as const;
		for (const [error, kind, summary] of cases) {
			const view = recordingErrorView(error, { state: 'failed' }, translate)!;
			expect(view.kind).toBe(kind);
			expect(view.summary).toBe(summary);
			expect(view.title).toBe('转写失败');
			expect(view.chargeNotice).toBe('');
		}
	});

	it('preserves unknown errors instead of swallowing them', () => {
		const raw = 'unexpected backend failure from custom ASR adapter';
		const info = parseRecordingError(raw, 'failed');
		expect(info).toMatchObject({ kind: 'unknown', raw, chargeUncertain: false });
		const view = recordingErrorView(raw, { state: 'failed' }, translate)!;
		expect(view.title).toBe('转写失败');
		expect(view.summary).toContain(raw);
		expect(view.retained).toBe('已完成的分段仍然保留。');
		expect(view.technical).toBe('服务端未返回 HTTP 状态码。');
		expect(view.raw).toBe(raw);
		expect(view.chargeNotice).toBe('');
	});

	it('handles interrupted jobs with no server error and conditional paid warning', () => {
		const view = recordingErrorView(
			'',
			{ state: 'interrupted', completedChunks: 0, totalChunks: 4 },
			translate
		)!;
		expect(view.kind).toBe('interrupted');
		expect(view.title).toBe('转写曾中断');
		expect(view.summary).toBe('转写服务曾中断。');
		expect(view.retained).toBe('已完成的分段仍然保留。');
		expect(view.suggestion).toContain('重试未完成分段');
		expect(view.chargeNotice).toBe('仅当使用收费服务时，上次请求可能已计费。');
		expect(recordingErrorView('', { state: 'completed' }, translate)).toBeNull();
	});
});
