export interface UserInfo {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'user' | 'pending' | string;
  profile_image_url?: string;
  token?: string;
  created_at?: number;
  last_active_at?: number;
}

export interface AccessGrantItem {
  id?: string;
  resource_type?: string;
  resource_id?: string;
  principal_type: string;
  principal_id: string;
  permission: string;
}

export interface TagItem {
  id: string;
  name: string;
  color?: string;
}

export interface NoteItem {
  id: string;
  user_id?: string;
  title: string;
  data?: {
    content?: { json?: unknown; html?: string; md?: string } | string;
    files?: unknown[];
    pages?: unknown[];
  };
  meta?: Record<string, unknown> | null;
  access_grants?: AccessGrantItem[];
  is_pinned?: boolean;
  write_access?: boolean;
  updated_at?: number;
  created_at?: number;
  tags?: TagItem[];
  excerpt?: string;
}

export interface KnowledgeBaseItem {
  id: string;
  user_id?: string;
  name: string;
  description?: string;
  meta?: Record<string, unknown> | null;
  data?: { file_ids?: string[] } | null;
  access_grants?: AccessGrantItem[];
  file_count?: number | null;
  write_access?: boolean;
  updated_at?: number;
  created_at?: number;
}

export interface KnowledgeDirectory {
  id: string;
  name: string;
  parent_id?: string | null;
  knowledge_id?: string;
}

export interface KnowledgeFileItem {
  id: string;
  filename?: string;
  name?: string;
  directory_id?: string | null;
  directory_path?: string;
  meta?: {
    name?: string;
    content_type?: string;
    size?: number;
    directory_id?: string | null;
    [key: string]: unknown;
  };
  created_at?: number;
  updated_at?: number;
  status?: string;
}

export interface KnowledgeDocumentDetail {
  file_id?: string;
  knowledge_id?: string;
  filename?: string;
  content?: string;
  version?: number | string;
  updated_at?: number;
  editable?: boolean;
  [key: string]: unknown;
}

export interface KnowledgeDocumentVersion {
  version: number;
  created_at?: number;
  summary?: string;
  author_name?: string;
  content?: string;
  size?: number;
  [key: string]: unknown;
}

export interface RecordingSegment {
  id?: string | number;
  start?: number;
  end?: number;
  text: string;
  speaker?: string;
}

export interface RecordingItem {
  id: string;
  filename?: string;
  title?: string;
  status?: string;
  state?: string;
  language?: string;
  duration_seconds?: number;
  duration?: number;
  size_bytes?: number;
  note_id?: string | null;
  transcript?: string;
  text?: string;
  summary?: string;
  error?: string | null;
  segments?: RecordingSegment[];
  speakers?: Record<string, string>;
  speaker_names?: Record<string, string>;
  source_present?: boolean;
  has_audio?: boolean;
  created_at?: number;
  updated_at?: number;
}

export interface SearchResultItem {
  id: string;
  kind: 'chat' | 'message' | 'note' | 'recording' | 'knowledge' | 'knowledge_file';
  title: string;
  context?: string;
  snippet?: string;
  preview?: string;
  url: string;
  updated_at?: number;
  pinned?: boolean;
  knowledge_id?: string | null;
  file_id?: string | null;
  recording_id?: string | null;
}

export interface WorkbenchOverview {
  counts: {
    notes: number;
    knowledge: number;
    recordings: number;
    recycle_bin: number;
    active_transcriptions: number;
  };
  recent_notes: NoteItem[];
  recent_knowledge: KnowledgeBaseItem[];
  recent_recordings: RecordingItem[];
  services_health: Array<{
    id: string;
    name: string;
    kind: string;
    phase: string;
    model?: string;
  }>;
  capabilities: {
    minimal: boolean;
    is_admin: boolean;
  };
  user?: { id: string; name: string; role: string };
  fallback?: boolean;
}

export interface ProviderModelItem {
  id: string;
  upstream_id: string;
  name?: string;
  enabled?: boolean;
  uses?: string[];
  latency_ms?: number | null;
  ttft_ms?: number | null;
}

export interface ProviderConnectionItem {
  id: string;
  name: string;
  family?: string;
  provider?: string;
  base_url?: string;
  enabled?: boolean;
  visibility?: string;
  models?: ProviderModelItem[];
  model_count?: number;
  enabled_model_count?: number;
}

export interface MediaAssignmentItem {
  purpose: string;
  label?: string;
  mode?: string;
  connection_id?: string;
  connection_name?: string;
  model_id?: string;
  model?: string;
  upstream_model?: string;
  configured?: boolean;
  ready?: boolean;
  engine?: string;
  error?: string | null;
  reasons?: Array<{ code?: string; message?: string }>;
}

export interface MediaCandidateOption {
  connection_id: string;
  connection_name: string;
  model_id: string;
  label: string;
}

export interface ServiceCardItem {
  id: string;
  name: string;
  kind: string;
  mcp_model: string;
  idle_seconds: number;
  auto_start: boolean;
  base_url?: string;
  model?: string;
  api_key_configured?: boolean;
  provided_by?: string | null;
  resolution_error?: string | null;
  phase: string;
  raw_state?: string;
  endpoint_reachable?: boolean | null;
  endpoint_status?: number | null;
  idle_remaining_seconds?: number | null;
  message?: string;
}

export interface WorkbenchSettingsSummary {
  schema: number;
  models: {
    connections: ProviderConnectionItem[];
    total_connections: number;
    total_models: number;
    enabled_models: number;
    media_assignments: MediaAssignmentItem[];
  };
  retrieval: {
    effective_source: string;
    warnings: string[];
    embedding: {
      engine: string;
      model: string;
      base_url: string;
      api_key_configured: boolean;
      api_key_masked: string;
      provider_connection_id: string;
      batch_size: number;
      async_embedding: boolean;
      concurrent_requests: number;
    };
    search: {
      top_k: number;
      top_k_reranker: number;
      hybrid_search: boolean;
      relevance_threshold: number;
      hybrid_bm25_weight: number;
      reranking_engine: string;
      reranking_model: string;
      external_reranker_url: string;
      external_reranker_key_configured: boolean;
      chunk_size: number;
      chunk_overlap: number;
      markdown_header_splitter: boolean;
    };
  };
  transcription: {
    effective_source: string;
    warnings: string[];
    stt: {
      engine: string;
      model: string;
      base_url: string;
      api_key_configured: boolean;
      api_key_masked: string;
      api_request_format: string;
      whisper_model: string;
      provider_connection_id: string;
    };
    recordings: {
      max_size_mb: number;
      max_duration_seconds: number;
      response_format: string;
    };
  };
  services: {
    mcp: {
      url: string;
      token_configured: boolean;
      token_masked: string;
      reachable: boolean;
      error: string;
    };
    items: ServiceCardItem[];
  };
}

export interface RecycleBinEntry {
  id: string;
  resource_id: string;
  type: string;
  title?: string;
  name?: string;
  state: string;
  size_bytes?: number;
  deleted_at?: number;
  expires_at?: number;
}
