import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyProviderDraft } from '$lib/apis/providers';
import type { ProviderError } from '$lib/utils/provider-errors';
import { checkDraftResult, isMissingCatalog, shouldSkipMediaCatalog } from './provider-draft-check';

const source = readFileSync(new URL('./AddProviderDialog.svelte', import.meta.url), 'utf8');
const authError = {
	category: 'authentication',
	stage: 'catalog',
	reason: 'invalid_credentials',
	upstream_status: 401
};
const networkError = { category: 'connection', stage: 'catalog', reason: 'dns_failure' };
const unavailableError = { category: 'upstream', stage: 'catalog', upstream_status: 404 };
const models = [{ upstream_id: 'chat-model' }];

function mockReply(body: unknown, status: number) {
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })));
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('add provider catalog check', () => {
	it('preserves purpose and reason from a non-2xx draft failure even with chat candidates', async () => {
		mockReply({
			ok: false,
			status: 'failed',
			models,
			error: authError,
			services: { chat: { status: 'connected' }, speech: { status: 'failed', error: authError } }
		}, 401);
		const result = await verifyProviderDraft({});
		expect(checkDraftResult(result, ['chat', 'speech'])).toEqual({
			kind: 'failed',
			issues: [{ purpose: 'speech', status: 'failed', error: authError }]
		});
	});

	it('blocks a failed service independently of the top-level success flag', () => {
		expect(checkDraftResult({
			ok: true,
			status: 'connected',
			models,
			services: { transcription: { status: 'failed', error: networkError } }
		}, ['chat', 'transcription'])).toMatchObject({
			kind: 'failed', issues: [{ purpose: 'transcription', error: networkError }]
		});
		expect(checkDraftResult({ ok: false, status: 'failed', models }, ['chat']).kind).toBe('failed');
		expect(checkDraftResult({ models }, ['chat']).kind).toBe('failed');
	});

	it('accepts discovered models, and routes an empty or unavailable catalog to manual entry', () => {
		expect(checkDraftResult({ ok: true, status: 'connected', models }, ['chat']).kind).toBe('ready');
		expect(checkDraftResult({ ok: true, status: 'connected', models: [] }, ['chat']).kind).toBe('manual');
		expect(checkDraftResult({ ok: false, status: 'manual', models }, ['chat']).kind).toBe('manual');
		expect(checkDraftResult({
			ok: false, status: 'failed', services: { chat: { status: 'failed', error: unavailableError } }
		}, ['chat']).kind).toBe('manual');
		expect(checkDraftResult({
			ok: false,
			status: 'failed',
			services: {
				chat: { status: 'failed', error: { category: 'upstream', stage: 'catalog', reason: 'catalog_empty' } },
				speech: { status: 'failed', error: { category: 'upstream', stage: 'catalog', reason: 'catalog_empty' } }
			}
		}, ['chat', 'speech']).kind).toBe('manual');
		expect(isMissingCatalog({ ...unavailableError, upstream_status: 405 })).toBe(true);
	});

	it.each<ProviderError>([authError, networkError, { stage: 'inference', upstream_status: 404 }])(
		'blocks a connection or inference failure even with a manual status (%j)',
		(error) => {
			expect(isMissingCatalog(error)).toBe(false);
			expect(checkDraftResult({ ok: false, status: 'manual', error, models }, ['chat']).kind).toBe('failed');
		}
	);

	it('still throws HTTP session errors and transport failures', async () => {
		mockReply({ detail: 'Session expired' }, 401);
		await expect(verifyProviderDraft({})).rejects.toThrow('Session expired');
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
		await expect(verifyProviderDraft({})).rejects.toThrow('Cannot reach the Open WebUI server');
	});

	it('classifies a refused transcription endpoint and accepts a reachable response on retry', async () => {
		const payload = {
			config: {
				services: {
					chat: { enabled: false },
					transcription: {
						enabled: true,
						endpoint: { kind: 'endpoint_url', url: 'https://provider.example/v1/audio/transcriptions' }
					}
				}
			}
		};
		const error = { category: 'connection', hint: 'The provider port refused the connection.' };
		mockReply({
			ok: false,
			status: 'failed',
			services: { transcription: { status: 'failed', scope: 'reachability', error } }
		}, 502);
		const failed = await verifyProviderDraft(payload);
		expect(checkDraftResult(failed, ['transcription'])).toEqual({
			kind: 'failed',
			issues: [{ purpose: 'transcription', status: 'failed', scope: 'reachability', error }]
		});

		mockReply({
			ok: true,
			status: 'reachable',
			models: [],
			services: { transcription: { status: 'reachable', scope: 'reachability' } }
		}, 200);
		const reachable = await verifyProviderDraft(payload);
		expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/connections\/verify$/),
			expect.objectContaining({ method: 'POST', body: JSON.stringify(payload) }));
		expect(checkDraftResult(reachable, ['transcription'])).toEqual({ kind: 'ready', issues: [] });
	});

	it('allows unprobed presets and keeps media-only remote models away from the chat catalog', () => {
		const template = { id: 'media', services: {
			chat: { discovery: 'remote' as const },
			transcription: { discovery: 'preset' as const },
			speech: { discovery: 'remote' as const }
		} };
		expect(shouldSkipMediaCatalog(template, ['transcription'])).toBe(false);
		expect(shouldSkipMediaCatalog(template, ['speech'])).toBe(true);
		expect(shouldSkipMediaCatalog(template, ['chat', 'speech'])).toBe(false);
		expect(checkDraftResult({
			ok: false, status: 'not_applicable', models: [],
			services: { chat: { status: 'disabled' }, transcription: { status: 'not_applicable' } }
		}, ['transcription']).kind).toBe('ready');
	});

	it('wires retry and explicit manual entry to the setup screen and saves manual provenance', () => {
		expect(source).toContain('on:click={checkConnection}');
		expect(source).toContain("hasDraftFailure ? $i18n.t('Retry')");
		expect(source).toContain('{providerErrorHint(issue.error)}');
		expect(source).toContain('on:click={() => openModels([], true)}');
		expect(source).toContain('data-testid="provider-manual-chat-model-input"');
		expect(source).toContain("source: candidate?.source === 'manual' ? 'manual' : 'provider'");
	});

	it('verifies media drafts before opening model selection and preserves manual media saving', () => {
		const checkConnection = source.slice(source.indexOf('async function checkConnection()'),
			source.indexOf('function togglePick('));
		const verifyIndex = checkConnection.indexOf('await verifyProviderDraft');
		expect(verifyIndex).toBeGreaterThan(0);
		expect(checkConnection.indexOf('openModels(')).toBeGreaterThan(verifyIndex);
		expect(checkConnection).not.toContain('skipMediaCatalog');
		expect(checkConnection).toContain("if (outcome.kind === 'ready') openModels(enabled.includes('chat') ? result.models ?? [] : [])");
		expect(source).toContain("((skipMediaCatalog || catalogUnavailable) && discovery === 'remote')");
		expect(source).toContain("entries.push({ upstream_id: upstreamId, purpose, adapter, source: 'manual' })");
	});
});
