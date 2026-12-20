import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { DiffViewer } from '../components/DiffViewer';
import { ServicePhaseBadge } from '../components/ui';
import { ThemeProvider } from '../context/ThemeContext';
import { AuthProvider } from '../context/AuthContext';
import { SettingsPage } from '../pages/SettingsPage';
import { AuthPage } from '../pages/AuthPage';

describe('UI components', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('renders added and removed lines in DiffViewer', () => {
    render(<DiffViewer oldText={'line1\nold line'} newText={'line1\nnew line'} oldLabel="v1" newLabel="v2" />);
    expect(screen.getByText('v1 → v2')).toBeInTheDocument();
    expect(screen.getByText('old line')).toBeInTheDocument();
    expect(screen.getByText('new line')).toBeInTheDocument();
  });

  it('renders neutral badge for unknown service state', () => {
    render(<ServicePhaseBadge phase="mystery" />);
    expect(screen.getByText('未知')).toBeInTheDocument();
  });

  it('renders AuthPage login form cleanly', () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ detail: 'Unauthorized' }),
    }) as unknown as typeof fetch;

    render(
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={['/auth']}>
            <AuthPage />
          </MemoryRouter>
        </AuthProvider>
      </ThemeProvider>,
    );
    expect(screen.getByRole('heading', { name: /Open WebUI 知识工作台/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '登录' })).toBeInTheDocument();
  });

  it('renders exactly 4 consolidated tabs in SettingsPage', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/v1/auths/')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({ id: 'u1', name: 'Admin', email: 'a@b.com', role: 'admin' }),
        });
      }
      if (url.includes('/api/v1/workbench/settings')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            schema: 1,
            models: { connections: [], total_connections: 0, total_models: 0, enabled_models: 0, media_assignments: [] },
            retrieval: {
              effective_source: 'legacy_rag_config',
              warnings: [],
              embedding: { engine: 'openai', model: 'qwen', base_url: '', api_key_configured: false, api_key_masked: '', provider_connection_id: '', batch_size: 8, async_embedding: true, concurrent_requests: 0 },
              search: { top_k: 5, top_k_reranker: 3, hybrid_search: false, relevance_threshold: 0, hybrid_bm25_weight: 0.5, reranking_engine: '', reranking_model: '', external_reranker_url: '', external_reranker_key_configured: false, chunk_size: 1000, chunk_overlap: 100, markdown_header_splitter: false },
            },
            transcription: {
              effective_source: 'unconfigured',
              warnings: [],
              stt: { engine: '', model: '', base_url: '', api_key_configured: false, api_key_masked: '', api_request_format: 'multipart', whisper_model: '', provider_connection_id: '' },
              recordings: { max_size_mb: 500, max_duration_seconds: 7200, response_format: 'json' },
            },
            services: { mcp: { url: '', token_configured: false, token_masked: '', reachable: false, error: '' }, items: [] },
          }),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ purposes: [], candidates: {} }),
      });
    }) as unknown as typeof fetch;

    render(
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={['/settings/models']}>
            <Routes>
              <Route path="/settings/:tab" element={<SettingsPage />} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </ThemeProvider>,
    );

    const tabs = await screen.findAllByRole('tab');
    expect(tabs).toHaveLength(4);
    expect(screen.getByRole('tab', { name: '模型与服务调度' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '检索与嵌入' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '资源与回收站' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '账号与安全' })).toBeInTheDocument();
  });
});
