import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const read = (relative: string) => readFileSync(join(here, relative), 'utf8');

const modal = read('../../chat/SettingsModal.svelte');
const providerServices = read('../../providers/ProviderServices.svelte');
const mediaAssignment = read('MediaAssignment.svelte');
const documents = read('Documents.svelte');
const audio = read('Audio.svelte');
const serviceDispatch = read('ServiceDispatchSettings.svelte');
const servicesApi = read('../../../apis/services/index.ts');
const providersApi = read('../../../apis/providers/index.ts');
const providerModels = read('../../../utils/provider-models.ts');
const providerServicesUtils = read('../../../utils/provider-services.ts');

describe('unified model connections surface', () => {
	it('folds purpose assignment into the model connections page, not a new tab', () => {
		expect(providerServices).toContain('import MediaAssignment from');
		expect(providerServices).toContain('<MediaAssignment embedded />');
		expect(providerServices).toContain('data-testid="provider-purpose-defaults"');
		expect(mediaAssignment).toContain('export let embedded = false;');
		expect(modal).not.toContain('admin:media');
		expect(modal).not.toContain('MediaAssignment');
	});

	it('labels the existing connections tab as model connections', () => {
		expect(modal).toContain("titleKey: 'settings.admin.modelConnections.title'");
		expect(modal).toContain("$i18n.t('settings.admin.modelConnections.title')");
		expect(modal).toContain("id: 'connections'");
	});

	it('knows embedding as a connection purpose with its adapter', () => {
		expect(providerModels).toContain("'chat', 'embedding', 'transcription', 'speech', 'image'");
		expect(providerModels).toContain("embedding: 'Embedding'");
		expect(providerModels).toContain("embedding: ['openai-embedding']");
		expect(providerServicesUtils).toContain(
			"['chat', 'embedding', 'transcription', 'speech', 'image']"
		);
		expect(providersApi).toContain(
			"purpose: 'chat' | 'embedding' | 'transcription' | 'speech' | 'image' | 'realtime'"
		);
	});

	it('removes the duplicated embedding form from the documents page', () => {
		expect(documents).not.toContain('id="embedding-openai-url"');
		expect(documents).not.toContain('id="embedding-model"');
		expect(documents).not.toContain('bind:value={RAG_EMBEDDING_ENGINE}');
		expect(documents).toContain('data-testid="documents-open-model-connections"');
		expect(documents).toContain("showSettings.set('connections')");
	});

	it('removes the duplicated STT model form from the audio page', () => {
		expect(audio).not.toContain('id="stt-openai-api-base-url"');
		expect(audio).not.toContain('id="stt-openai-model"');
		expect(audio).not.toContain('bind:value={STT_ENGINE}');
		expect(audio).toContain('data-testid="audio-open-model-connections"');
		expect(audio).toContain("showSettings.set('connections')");
		// The macmini status card was removed together with the legacy ASR gateway.
		expect(audio).not.toContain('AsrStatusCard');
	});

	it('slims the service dispatch card to lifecycle fields and a read-only provider line', () => {
		expect(serviceDispatch).toContain('data-testid="service-provider-line"');
		expect(serviceDispatch).toContain('serviceProvider(service)');
		expect(serviceDispatch).not.toContain('bind:value={draft.base_url}');
		expect(serviceDispatch).not.toContain('bind:value={draft.api_key}');
		expect(serviceDispatch).not.toContain('bind:value={draft.model}');
		expect(servicesApi).toContain('provided_by?: ServiceProvidedBy');
		expect(servicesApi).not.toContain('base_url?: string;\n\tapi_key?: string;');
	});
});
