import { apiRequest, ApiError } from './client';
import { normalizeServicePhase } from '../lib/format';
import type {
  MediaAssignmentItem,
  MediaCandidateOption,
  ProviderConnectionItem,
  ServiceCardItem,
  WorkbenchSettingsSummary,
} from './types';

export async function getWorkbenchSettings(): Promise<WorkbenchSettingsSummary> {
  try {
    return await apiRequest<WorkbenchSettingsSummary>('/api/v1/workbench/settings');
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 404) throw err;
    // Fallback composition for backends that don't yet have /api/v1/workbench/settings.
    const [providersRes, mediaRes, svcCfgRes, svcStatusRes, embRes, ragRes] = await Promise.allSettled([
      apiRequest<ProviderConnectionItem[]>('/api/v1/providers/connections'),
      apiRequest<{ purposes?: MediaAssignmentItem[] }>('/api/v1/providers/media-assignment'),
      apiRequest<{ mcp?: WorkbenchSettingsSummary['services']['mcp']; services?: ServiceCardItem[] }>('/api/v1/services/config'),
      apiRequest<{ mcp_reachable?: boolean; mcp_error?: string; services?: ServiceCardItem[] }>('/api/v1/services/status'),
      apiRequest<Record<string, unknown>>('/api/v1/retrieval/embedding'),
      apiRequest<Record<string, unknown>>('/api/v1/retrieval/config'),
    ]);

    const connections = providersRes.status === 'fulfilled' && Array.isArray(providersRes.value) ? providersRes.value : [];
    const assignments = mediaRes.status === 'fulfilled' ? mediaRes.value.purposes || [] : [];
    const svcCfg = svcCfgRes.status === 'fulfilled' ? svcCfgRes.value : { mcp: undefined, services: [] };
    const svcStatus = svcStatusRes.status === 'fulfilled' ? svcStatusRes.value : { services: [] };
    const emb = embRes.status === 'fulfilled' ? embRes.value : {};
    const rag = ragRes.status === 'fulfilled' ? ragRes.value : {};

    const liveById = new Map<string, ServiceCardItem>();
    for (const item of svcStatus.services || []) liveById.set(item.id, item);

    const enabledModels = connections.reduce(
      (sum, c) => sum + (c.models || []).filter((m) => m.enabled !== false).length,
      0,
    );
    const totalModels = connections.reduce((sum, c) => sum + (c.models || []).length, 0);

    return {
      schema: 1,
      models: {
        connections,
        total_connections: connections.length,
        total_models: totalModels,
        enabled_models: enabledModels,
        media_assignments: assignments,
      },
      retrieval: {
        effective_source: emb.RAG_EMBEDDING_ENGINE === 'provider' ? 'provider_assignment' : emb.RAG_EMBEDDING_MODEL ? 'legacy_rag_config' : 'unconfigured',
        warnings: [],
        embedding: {
          engine: String(emb.RAG_EMBEDDING_ENGINE || ''),
          model: String(emb.RAG_EMBEDDING_MODEL || ''),
          base_url: String((emb.openai_config as Record<string, unknown> | undefined)?.url || ''),
          api_key_configured: Boolean((emb.openai_config as Record<string, unknown> | undefined)?.key),
          api_key_masked: '',
          provider_connection_id: '',
          batch_size: Number(emb.RAG_EMBEDDING_BATCH_SIZE || 1),
          async_embedding: Boolean(emb.ENABLE_ASYNC_EMBEDDING ?? true),
          concurrent_requests: Number(emb.RAG_EMBEDDING_CONCURRENT_REQUESTS || 0),
        },
        search: {
          top_k: Number(rag.TOP_K || 5),
          top_k_reranker: Number(rag.TOP_K_RERANKER || 3),
          hybrid_search: Boolean(rag.ENABLE_RAG_HYBRID_SEARCH ?? false),
          relevance_threshold: Number(rag.RELEVANCE_THRESHOLD || 0),
          hybrid_bm25_weight: Number(rag.HYBRID_BM25_WEIGHT || 0.5),
          reranking_engine: String(rag.RAG_RERANKING_ENGINE || ''),
          reranking_model: String(rag.RAG_RERANKING_MODEL || ''),
          external_reranker_url: String(rag.RAG_EXTERNAL_RERANKER_URL || ''),
          external_reranker_key_configured: Boolean(rag.RAG_EXTERNAL_RERANKER_API_KEY),
          chunk_size: Number(rag.CHUNK_SIZE || 1000),
          chunk_overlap: Number(rag.CHUNK_OVERLAP || 100),
          markdown_header_splitter: Boolean(rag.ENABLE_MARKDOWN_HEADER_TEXT_SPLITTER ?? false),
        },
      },
      transcription: {
        effective_source: 'unknown',
        warnings: [],
        stt: {
          engine: '',
          model: '',
          base_url: '',
          api_key_configured: false,
          api_key_masked: '',
          api_request_format: 'multipart',
          whisper_model: '',
          provider_connection_id: '',
        },
        recordings: { max_size_mb: 500, max_duration_seconds: 7200, response_format: 'json' },
      },
      services: {
        mcp: {
          url: svcCfg.mcp?.url || '',
          token_configured: Boolean(svcCfg.mcp?.token_configured),
          token_masked: svcCfg.mcp?.token_masked || '',
          reachable: Boolean(svcStatus.mcp_reachable),
          error: svcStatus.mcp_error || '',
        },
        items: (svcCfg.services || []).map((item) => {
          const live = liveById.get(item.id);
          return {
            ...item,
            phase: normalizeServicePhase(live?.phase || (live as unknown as { state?: string })?.state),
            endpoint_reachable: live?.endpoint_reachable,
            endpoint_status: live?.endpoint_status,
            idle_remaining_seconds: live?.idle_remaining_seconds,
            message: live?.message || '',
          };
        }),
      },
    };
  }
}

export async function updateRetrievalSettings(payload: Record<string, unknown>): Promise<WorkbenchSettingsSummary['retrieval']> {
  return apiRequest<WorkbenchSettingsSummary['retrieval']>('/api/v1/workbench/settings/retrieval', {
    method: 'PUT',
    body: payload,
  });
}

export async function updateTranscriptionSettings(payload: Record<string, unknown>): Promise<WorkbenchSettingsSummary['transcription']> {
  return apiRequest<WorkbenchSettingsSummary['transcription']>('/api/v1/workbench/settings/transcription', {
    method: 'PUT',
    body: payload,
  });
}

export async function listProviders(): Promise<ProviderConnectionItem[]> {
  return apiRequest<ProviderConnectionItem[]>('/api/v1/providers/connections');
}

export async function createProvider(payload: Record<string, unknown>): Promise<ProviderConnectionItem> {
  return apiRequest<ProviderConnectionItem>('/api/v1/providers/connections', {
    method: 'POST',
    body: payload,
  });
}

export async function deleteProvider(connectionId: string): Promise<unknown> {
  return apiRequest(`/api/v1/providers/connections/${encodeURIComponent(connectionId)}`, {
    method: 'DELETE',
  });
}

export async function toggleProviderEnabled(connectionId: string, enabled: boolean): Promise<unknown> {
  return apiRequest(`/api/v1/providers/connections/${encodeURIComponent(connectionId)}/enabled`, {
    method: 'PUT',
    body: { enabled },
  });
}

export async function refreshProviderModels(connectionId: string): Promise<unknown> {
  return apiRequest(`/api/v1/providers/connections/${encodeURIComponent(connectionId)}/models/refresh`, {
    method: 'POST',
  });
}

export async function toggleProviderModelEnabled(connectionId: string, upstreamId: string, enabled: boolean): Promise<unknown> {
  return apiRequest(`/api/v1/providers/connections/${encodeURIComponent(connectionId)}/model-enabled`, {
    method: 'PUT',
    body: { upstream_id: upstreamId, enabled },
  });
}

export async function testProviderModel(connectionId: string, upstreamId: string): Promise<Record<string, unknown>> {
  return apiRequest(`/api/v1/providers/connections/${encodeURIComponent(connectionId)}/model-test`, {
    method: 'POST',
    body: { upstream_id: upstreamId },
  });
}

export function flattenMediaCandidates(raw: unknown): MediaCandidateOption[] {
  if (!Array.isArray(raw)) return [];
  const options: MediaCandidateOption[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    const connectionId = String(entry.connection_id ?? '').trim();
    if (!connectionId) continue;
    const connectionName = String(entry.connection_name ?? entry.name ?? connectionId).trim() || connectionId;

    // Nested backend shape from assignment_candidates(): { connection_id, name, models: [{ id, upstream_id, display_name }] }
    if (Array.isArray(entry.models)) {
      for (const m of entry.models) {
        if (!m || typeof m !== 'object') continue;
        const model = m as Record<string, unknown>;
        const modelId = String(model.upstream_id ?? model.id ?? '').trim();
        if (!modelId) continue;
        const label = String(model.display_name ?? model.name ?? model.upstream_id ?? model.id ?? modelId).trim() || modelId;
        options.push({ connection_id: connectionId, connection_name: connectionName, model_id: modelId, label });
      }
      continue;
    }

    // Flat fallback shape: { connection_id, connection_name, model_id, label }
    const modelId = String(entry.model_id ?? entry.upstream_id ?? '').trim();
    if (!modelId) continue;
    const label = String(entry.label ?? entry.display_name ?? entry.name ?? modelId).trim() || modelId;
    options.push({ connection_id: connectionId, connection_name: connectionName, model_id: modelId, label });
  }
  return options;
}

export function normalizeAssignedModelId(item: MediaAssignmentItem): string {
  const upstream = String(item.upstream_model ?? '').trim();
  if (upstream) return upstream;
  const direct = String(item.model_id ?? '').trim();
  if (direct && !direct.startsWith('provider:')) return direct;
  const raw = direct || String(item.model ?? '').trim();
  if (!raw) return '';
  if (raw.startsWith('provider:')) {
    const parts = raw.split(':');
    return parts.length >= 3 ? parts.slice(2).join(':') : raw;
  }
  return raw;
}

export async function getMediaAssignment(): Promise<{
  purposes: MediaAssignmentItem[];
  candidates: Record<string, unknown[]>;
}> {
  return apiRequest('/api/v1/providers/media-assignment');
}

export async function setMediaAssignment(purpose: string, connectionId: string, modelId: string): Promise<unknown> {
  return apiRequest(`/api/v1/providers/media-assignment/${encodeURIComponent(purpose)}`, {
    method: 'PUT',
    body: { connection_id: connectionId, model_id: modelId },
  });
}

export async function clearMediaAssignment(purpose: string): Promise<unknown> {
  return apiRequest(`/api/v1/providers/media-assignment/${encodeURIComponent(purpose)}`, {
    method: 'DELETE',
  });
}

export async function updateServiceConfig(serviceId: string, payload: { name?: string; mcp_model?: string; idle_seconds?: number; auto_start?: boolean }): Promise<unknown> {
  return apiRequest(`/api/v1/services/${encodeURIComponent(serviceId)}/config`, {
    method: 'PUT',
    body: payload,
  });
}

export async function updateMcpConfig(url: string, token?: string): Promise<unknown> {
  return apiRequest('/api/v1/services/config', {
    method: 'PUT',
    body: { mcp: token ? { url, token } : { url } },
  });
}

export async function controlService(serviceId: string, action: 'start' | 'stop' | 'restart'): Promise<unknown> {
  return apiRequest(`/api/v1/services/${encodeURIComponent(serviceId)}/${action}`, {
    method: 'POST',
  });
}
