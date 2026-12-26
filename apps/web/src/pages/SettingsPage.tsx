import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Cpu,
  Search,
  HardDrive,
  User,
  Plus,
  Trash2,
  RefreshCw,
  Play,
  Square,
  RotateCcw,
  KeyRound,
  Copy,
  Check,
  AlertTriangle,
  Loader2,
  ShieldCheck,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { THEME_PRESETS } from '../lib/theme';
import {
  clearMediaAssignment,
  controlService,
  createProvider,
  deleteProvider,
  flattenMediaCandidates,
  getMediaAssignment,
  getWorkbenchSettings,
  normalizeAssignedModelId,
  refreshProviderModels,
  setMediaAssignment,
  testProviderModel,
  toggleProviderEnabled,
  toggleProviderModelEnabled,
  updateMcpConfig,
  updateRetrievalSettings,
  updateServiceConfig,
  updateTranscriptionSettings,
} from '../api/settings';
import {
  getResourcesOverview,
  listRecycleBin,
  purgeExpiredRecycleBin,
  restoreFromRecycleBin,
} from '../api/resources';
import {
  createApiKey,
  deleteApiKey,
  deleteUser,
  getApiKey,
  getUsersSummary,
  updatePassword,
  updateUserRole,
} from '../api/auth';
import type {
  ProviderConnectionItem,
  RecycleBinEntry,
  ServiceCardItem,
  UserInfo,
} from '../api/types';
import { formatBytes, formatDateTime } from '../lib/format';
import { Badge, ConfirmDialog, ErrorBanner, LoadingState, Modal, ServicePhaseBadge } from '../components/ui';

type SettingsTab = 'models' | 'retrieval' | 'resources' | 'account';

const TABS: Array<{ id: SettingsTab; label: string; icon: typeof Cpu }> = [
  { id: 'models', label: '模型与服务调度', icon: Cpu },
  { id: 'retrieval', label: '检索与嵌入', icon: Search },
  { id: 'resources', label: '资源与回收站', icon: HardDrive },
  { id: 'account', label: '账号与安全', icon: User },
];

export function SettingsPage() {
  const { tab } = useParams<{ tab: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const activeTab: SettingsTab = (TABS.some((t) => t.id === tab) ? tab : 'models') as SettingsTab;

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-semibold">设置</h1>
        <p className="mt-0.5 text-sm" style={{ color: 'var(--wb-ink-muted)' }}>
          将模型连接、本地服务调度、检索嵌入、回收站与账号收敛为 4 个清晰入口。
        </p>
      </div>

      {/* 4-Tab Bar */}
      <div
        role="tablist"
        aria-label="设置分类"
        className="flex flex-wrap gap-1.5 rounded-xl border p-1"
        style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
      >
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => navigate(`/settings/${t.id}`)}
              className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition"
              style={{
                backgroundColor: active ? 'var(--wb-accent-soft)' : 'transparent',
                color: active ? 'var(--wb-accent-ink)' : 'var(--wb-ink-secondary)',
              }}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'models' && (
        user?.role === 'admin' ? <ModelsAndServicesTab /> : <AdminOnlyHint />
      )}
      {activeTab === 'retrieval' && (
        user?.role === 'admin' ? <RetrievalTab /> : <AdminOnlyHint />
      )}
      {activeTab === 'resources' && <ResourcesTab />}
      {activeTab === 'account' && <AccountTab key={`${user?.id}-${user?.role}`} />}
    </div>
  );
}

function AdminOnlyHint() {
  return (
    <div className="wb-card p-8 text-center">
      <p className="text-sm font-medium">需要管理员权限</p>
      <p className="mt-1 text-xs" style={{ color: 'var(--wb-ink-muted)' }}>请联系管理员配置模型连接、服务调度或检索参数。</p>
    </div>
  );
}

function useSettingsRead<T>(read: () => Promise<T>, label: string, enabled = true) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(enabled);
  const request = useRef(0);
  const reload = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const result = await read();
      if (current === request.current) setData(result);
    } catch (err) {
      if (current === request.current) setError((err instanceof Error && err.message) || '请求失败');
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [read]);

  useEffect(() => {
    if (enabled) void reload();
    return () => { request.current++; };
  }, [enabled, reload]);

  const status = error ? (
    <div className="space-y-2">
      <ErrorBanner message={`加载${label}失败，${error}`} />
      <button type="button" className="wb-btn wb-btn-secondary" onClick={() => void reload()}>重试加载{label}</button>
    </div>
  ) : loading && data === undefined ? <LoadingState label={`加载${label}…`} /> : null;
  return { data, setData, reload, status };
}

function ModelsAndServicesTab() {
  const { data: summary, reload: reloadSummary, status } = useSettingsRead(getWorkbenchSettings, '模型与服务调度');
  const media = useSettingsRead(getMediaAssignment, '媒体模型候选项');
  const assignments = media.data?.purposes?.length ? media.data.purposes : summary?.models.media_assignments || [];
  const candidates = media.data?.candidates || {};
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [mcpUrl, setMcpUrl] = useState('');
  const [mcpToken, setMcpToken] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [newProvider, setNewProvider] = useState({ name: '', family: 'openai_compatible', base_url: '', api_key: '' });
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [deleteConn, setDeleteConn] = useState<ProviderConnectionItem | null>(null);

  useEffect(() => {
    if (summary) setMcpUrl(summary.services.mcp.url || '');
  }, [summary]);

  const load = () => {
    void media.reload();
    return reloadSummary();
  };

  const handleSaveMcp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('mcp');
    setError(null);
    setNotice(null);
    try {
      await updateMcpConfig(mcpUrl.trim(), mcpToken.trim() || undefined);
      setMcpToken('');
      await load();
      setNotice('MCP 控制面配置已保存');
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存 MCP 配置失败');
    } finally {
      setBusy(null);
    }
  };

  const handleCreateProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('add-provider');
    setError(null);
    try {
      await createProvider({
        name: newProvider.name.trim(),
        family: newProvider.family,
        base_url: newProvider.base_url.trim(),
        api_key: newProvider.api_key.trim(),
        visibility: 'private',
      });
      setAddOpen(false);
      setNewProvider({ name: '', family: 'openai_compatible', base_url: '', api_key: '' });
      await load();
      setNotice('服务商连接已添加');
    } catch (err) {
      setError(err instanceof Error ? err.message : '添加服务商失败');
    } finally {
      setBusy(null);
    }
  };

  const handleServiceAction = async (svc: ServiceCardItem, action: 'start' | 'stop' | 'restart') => {
    setBusy(`${svc.id}:${action}`);
    setError(null);
    setNotice(null);
    try {
      await controlService(svc.id, action);
      await load();
      setNotice(`${svc.name} 已发送 ${action} 指令`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `${svc.name} 操作失败`);
    } finally {
      setBusy(null);
    }
  };

  const handleServiceSave = async (svc: ServiceCardItem, patch: { mcp_model: string; idle_seconds: number; auto_start: boolean }) => {
    setBusy(`${svc.id}:save`);
    setError(null);
    try {
      await updateServiceConfig(svc.id, patch);
      await load();
      setNotice(`${svc.name} 配置已保存`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存服务配置失败');
    } finally {
      setBusy(null);
    }
  };

  const handleAssignMedia = async (purpose: string, value: string) => {
    setError(null);
    try {
      if (!value) {
        await clearMediaAssignment(purpose);
      } else {
        const [connectionId, ...rest] = value.split('::');
        await setMediaAssignment(purpose, connectionId, rest.join('::'));
      }
      await load();
      setNotice('模型用途指派已更新');
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新指派失败');
    }
  };

  if (!summary) return status;

  return (
    <div className="space-y-6">
      {status}
      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      {notice && (
        <div className="rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: 'var(--wb-ok-bg)', color: 'var(--wb-ok-ink)' }}>
          {notice}
        </div>
      )}

      {/* Provider Connections */}
      <section className="wb-card space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">模型服务商连接</h2>
            <p className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
              共 {summary?.models.total_connections || 0} 个连接 · {summary?.models.enabled_models || 0}/{summary?.models.total_models || 0} 个模型启用
            </p>
          </div>
          <button type="button" className="wb-btn wb-btn-primary wb-btn-sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            添加连接
          </button>
        </div>

        {(summary?.models.connections || []).length === 0 ? (
          <p className="py-6 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>尚未配置模型服务商连接</p>
        ) : (
          <div className="space-y-2.5">
            {summary!.models.connections.map((conn) => {
              const expanded = expandedId === conn.id;
              return (
                <div key={conn.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--wb-border)', backgroundColor: 'var(--wb-surface-subtle)' }}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold">{conn.name}</span>
                        <Badge tone={conn.enabled !== false ? 'ok' : 'neutral'}>{conn.enabled !== false ? '已启用' : '已禁用'}</Badge>
                      </div>
                      <p className="truncate text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                        {conn.base_url || conn.family || '—'} · {conn.enabled_model_count ?? conn.models?.length ?? 0} 模型
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        className="wb-btn wb-btn-secondary wb-btn-sm"
                        onClick={() => setExpandedId(expanded ? null : conn.id)}
                      >
                        {expanded ? '收起模型' : '查看模型'}
                      </button>
                      <button
                        type="button"
                        className="wb-btn wb-btn-secondary wb-btn-sm"
                        onClick={() => void refreshProviderModels(conn.id).then(load).catch((e) => setError(e.message))}
                        title="刷新模型列表"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        className="wb-btn wb-btn-secondary wb-btn-sm"
                        onClick={() => void toggleProviderEnabled(conn.id, conn.enabled === false).then(load).catch((e) => setError(e.message))}
                      >
                        {conn.enabled !== false ? '禁用' : '启用'}
                      </button>
                      <button
                        type="button"
                        className="wb-btn wb-btn-ghost wb-btn-sm"
                        style={{ color: 'var(--wb-err-ink)' }}
                        onClick={() => setDeleteConn(conn)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {expanded && conn.models && conn.models.length > 0 && (
                    <div className="mt-3 divide-y rounded-lg border" style={{ borderColor: 'var(--wb-border)', backgroundColor: 'var(--wb-surface)' }}>
                      {conn.models.map((m) => (
                        <div key={m.upstream_id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                          <span className="truncate font-mono">{m.name || m.upstream_id}</span>
                          <div className="flex items-center gap-2">
                            {typeof m.latency_ms === 'number' && (
                              <span style={{ color: 'var(--wb-ink-muted)' }}>{m.latency_ms}ms</span>
                            )}
                            <button
                              type="button"
                              className="wb-btn wb-btn-ghost wb-btn-sm"
                              onClick={() =>
                                void testProviderModel(conn.id, m.upstream_id)
                                  .then(() => setNotice(`模型 ${m.upstream_id} 测试成功`))
                                  .catch((e) => setError(e.message))
                              }
                            >
                              测试
                            </button>
                            <button
                              type="button"
                              className="wb-btn wb-btn-secondary wb-btn-sm"
                              onClick={() => void toggleProviderModelEnabled(conn.id, m.upstream_id, m.enabled === false).then(load).catch((e) => setError(e.message))}
                            >
                              {m.enabled !== false ? '已开' : '已关'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Media Purpose Assignment */}
      {media.status}
      {assignments.length > 0 && (
        <section className="wb-card space-y-3 p-4 md:p-5">
          <div>
            <h2 className="text-base font-semibold">全局用途指派</h2>
            <p className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>Embedding / 语音转写等用途的单一权威出口。</p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {assignments.map((a) => {
              const list = flattenMediaCandidates(candidates[a.purpose]);
              const assignedModel = normalizeAssignedModelId(a);
              const currentVal = a.connection_id && assignedModel ? `${a.connection_id}::${assignedModel}` : '';
              return (
                <div key={a.purpose} className="rounded-lg border p-3" style={{ borderColor: 'var(--wb-border)' }}>
                  <label className="mb-1.5 block text-xs font-semibold">{a.label || a.purpose}</label>
                  {list.length === 0 && a.reasons && a.reasons.length > 0 ? (
                    <p className="text-xs leading-5" style={{ color: 'var(--wb-ink-muted)' }}>
                      {a.reasons[0].message || '当前用途暂无可指派模型'}
                    </p>
                  ) : (
                    <select
                      className="wb-input text-xs"
                      disabled={!media.data}
                      value={currentVal}
                      onChange={(e) => void handleAssignMedia(a.purpose, e.target.value)}
                    >
                      <option value="">未指派（回退旧配置）</option>
                      {list.map((c) => (
                        <option key={`${c.connection_id}::${c.model_id}`} value={`${c.connection_id}::${c.model_id}`}>
                          {c.connection_name} / {c.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* MCP Control Plane & Service Dispatch */}
      <section className="wb-card space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">按需服务调度 (MCP)</h2>
            <p className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>管理本地 Embedding / ASR 服务的按需启停与空闲回收。</p>
          </div>
          <Badge tone={summary?.services.mcp.reachable ? 'ok' : 'neutral'}>
            {summary?.services.mcp.reachable ? 'MCP 已连通' : 'MCP 状态未知'}
          </Badge>
        </div>

        <form onSubmit={(e) => void handleSaveMcp(e)} className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
          <div>
            <label htmlFor="mcp-url" className="mb-1 block text-xs font-medium" style={{ color: 'var(--wb-ink-secondary)' }}>MCP 端点 URL</label>
            <input id="mcp-url" type="url" className="wb-input text-xs" value={mcpUrl} onChange={(e) => setMcpUrl(e.target.value)} placeholder="http://magpie:3425/mcp/magpie/hub" />
          </div>
          <div>
            <label htmlFor="mcp-token" className="mb-1 block text-xs font-medium" style={{ color: 'var(--wb-ink-secondary)' }}>
              Bearer Token（{summary?.services.mcp.token_configured ? '已配置，留空保持不变' : '未配置'}）
            </label>
            <input id="mcp-token" type="password" className="wb-input text-xs" value={mcpToken} onChange={(e) => setMcpToken(e.target.value)} placeholder="留空不修改" />
          </div>
          <button type="submit" className="wb-btn wb-btn-secondary wb-btn-sm" disabled={busy === 'mcp'}>
            保存端点
          </button>
        </form>

        <div className="grid gap-3 md:grid-cols-2">
          {(summary?.services.items || []).map((svc) => (
            <ServiceDispatchCard
              key={svc.id}
              service={svc}
              busy={busy}
              onAction={(action) => void handleServiceAction(svc, action)}
              onSave={(patch) => void handleServiceSave(svc, patch)}
            />
          ))}
        </div>
      </section>

      <Modal open={addOpen} title="添加模型服务商连接" onClose={() => setAddOpen(false)}>
        <form onSubmit={(e) => void handleCreateProvider(e)} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium">名称</label>
            <input className="wb-input" value={newProvider.name} onChange={(e) => setNewProvider((p) => ({ ...p, name: e.target.value }))} placeholder="例如：LM Studio / DeepSeek" required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">协议类型</label>
            <select className="wb-input" value={newProvider.family} onChange={(e) => setNewProvider((p) => ({ ...p, family: e.target.value }))}>
              <option value="openai_compatible">OpenAI 兼容</option>
              <option value="ollama">Ollama</option>
              <option value="anthropic">Anthropic</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Base URL</label>
            <input type="url" className="wb-input" value={newProvider.base_url} onChange={(e) => setNewProvider((p) => ({ ...p, base_url: e.target.value }))} placeholder="http://192.168.31.203:1234/v1" required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">API Key（可选）</label>
            <input type="password" className="wb-input" value={newProvider.api_key} onChange={(e) => setNewProvider((p) => ({ ...p, api_key: e.target.value }))} placeholder="sk-..." />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="wb-btn wb-btn-secondary" onClick={() => setAddOpen(false)}>取消</button>
            <button type="submit" className="wb-btn wb-btn-primary" disabled={busy === 'add-provider'}>添加</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteConn)}
        title="删除服务商连接"
        description={`确定要删除连接「${deleteConn?.name || ''}」吗？`}
        confirmLabel="删除"
        danger
        onConfirm={() => {
          if (!deleteConn) return;
          void deleteProvider(deleteConn.id)
            .then(() => {
              setDeleteConn(null);
              return load();
            })
            .catch((e) => setError(e.message));
        }}
        onCancel={() => setDeleteConn(null)}
      />
    </div>
  );
}

function ServiceDispatchCard({
  service,
  busy,
  onAction,
  onSave,
}: {
  service: ServiceCardItem;
  busy: string | null;
  onAction: (action: 'start' | 'stop' | 'restart') => void;
  onSave: (patch: { mcp_model: string; idle_seconds: number; auto_start: boolean }) => void;
}) {
  const [mcpModel, setMcpModel] = useState(service.mcp_model || '');
  const [idleSeconds, setIdleSeconds] = useState(String(service.idle_seconds ?? 0));
  const [autoStart, setAutoStart] = useState(Boolean(service.auto_start));

  useEffect(() => {
    setMcpModel(service.mcp_model || '');
    setIdleSeconds(String(service.idle_seconds ?? 0));
    setAutoStart(Boolean(service.auto_start));
  }, [service.mcp_model, service.idle_seconds, service.auto_start]);

  return (
    <div className="flex flex-col gap-3 rounded-xl border p-4" style={{ borderColor: 'var(--wb-border-strong)', backgroundColor: 'var(--wb-surface)' }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{service.name}</h3>
            <Badge tone="accent">{service.kind}</Badge>
          </div>
          <p className="mt-1 truncate text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
            {service.model || '未解析模型'} {service.endpoint_status ? `· HTTP ${service.endpoint_status}` : ''}
          </p>
        </div>
        <ServicePhaseBadge phase={service.phase} />
      </div>

      {/* Primary Operational Actions */}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="wb-btn wb-btn-primary wb-btn-sm" onClick={() => onAction('start')} disabled={Boolean(busy)}>
          <Play className="h-3.5 w-3.5" />
          启动
        </button>
        <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" onClick={() => onAction('restart')} disabled={Boolean(busy)}>
          <RotateCcw className="h-3.5 w-3.5" />
          重启
        </button>
        <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" onClick={() => onAction('stop')} disabled={Boolean(busy)}>
          <Square className="h-3.5 w-3.5" />
          停止
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 border-t pt-3 text-xs" style={{ borderColor: 'var(--wb-border)' }}>
        <div>
          <label className="mb-1 block" style={{ color: 'var(--wb-ink-muted)' }}>MCP 模型名</label>
          <input className="wb-input py-1.5 text-xs" value={mcpModel} onChange={(e) => setMcpModel(e.target.value)} placeholder="如 embedding / asr" />
        </div>
        <div>
          <label className="mb-1 block" style={{ color: 'var(--wb-ink-muted)' }}>空闲回收（秒）</label>
          <input type="number" className="wb-input py-1.5 text-xs" value={idleSeconds} onChange={(e) => setIdleSeconds(e.target.value)} min={0} max={86400} />
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--wb-ink-secondary)' }}>
          <input type="checkbox" checked={autoStart} onChange={(e) => setAutoStart(e.target.checked)} />
          按需自动启动
        </label>
        <button
          type="button"
          className="wb-btn wb-btn-secondary wb-btn-sm"
          disabled={busy === `${service.id}:save`}
          onClick={() => onSave({ mcp_model: mcpModel.trim(), idle_seconds: Number(idleSeconds) || 0, auto_start: autoStart })}
        >
          保存配置
        </button>
      </div>
    </div>
  );
}

function RetrievalTab() {
  const { data, reload: load, status } = useSettingsRead(getWorkbenchSettings, '检索与嵌入配置');
  const [form, setForm] = useState<Record<string, unknown>>({});
  const [tForm, setTForm] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setForm({
      engine: data.retrieval.embedding.engine,
      model: data.retrieval.embedding.model,
      base_url: data.retrieval.embedding.base_url,
      api_key: '',
      batch_size: data.retrieval.embedding.batch_size,
      concurrent_requests: data.retrieval.embedding.concurrent_requests,
      async_embedding: data.retrieval.embedding.async_embedding,
      top_k: data.retrieval.search.top_k,
      top_k_reranker: data.retrieval.search.top_k_reranker,
      hybrid_search: data.retrieval.search.hybrid_search,
      relevance_threshold: data.retrieval.search.relevance_threshold,
      hybrid_bm25_weight: data.retrieval.search.hybrid_bm25_weight,
      reranking_engine: data.retrieval.search.reranking_engine,
      reranking_model: data.retrieval.search.reranking_model,
      external_reranker_url: data.retrieval.search.external_reranker_url,
      chunk_size: data.retrieval.search.chunk_size,
      chunk_overlap: data.retrieval.search.chunk_overlap,
      markdown_header_splitter: data.retrieval.search.markdown_header_splitter,
    });
    setTForm({
      engine: data.transcription.stt.engine,
      model: data.transcription.stt.model,
      base_url: data.transcription.stt.base_url,
      api_key: '',
      max_size_mb: data.transcription.recordings.max_size_mb,
      max_duration_seconds: data.transcription.recordings.max_duration_seconds,
      response_format: data.transcription.recordings.response_format,
    });
  }, [data]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await updateRetrievalSettings(form);
      await updateTranscriptionSettings(tForm);
      await load();
      setNotice('检索、嵌入与转写参数已保存并即时生效');
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  if (!data) return status;

  const warnings = [...(data?.retrieval.warnings || []), ...(data?.transcription.warnings || [])];

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-5">
      {status}
      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      {notice && (
        <div className="rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: 'var(--wb-ok-bg)', color: 'var(--wb-ok-ink)' }}>
          {notice}
        </div>
      )}

      {warnings.length > 0 && (
        <div className="rounded-xl border p-4 text-xs" style={{ backgroundColor: 'var(--wb-warn-bg)', color: 'var(--wb-warn-ink)', borderColor: 'var(--wb-warn-ink)' }}>
          <div className="mb-1 flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4" />
            检测到配置源不一致提示
          </div>
          <ul className="list-disc space-y-1 pl-5">
            {warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </div>
      )}

      <section className="wb-card space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Embedding 向量嵌入</h2>
          <Badge tone="accent">当前生效源：{data?.retrieval.effective_source || 'unconfigured'}</Badge>
        </div>
        {data?.retrieval.effective_source === 'provider_assignment' ? (
          <div className="space-y-3">
            {(() => {
              const rawModel = String(form.model ?? '');
              const parts = rawModel.startsWith('provider:') ? rawModel.split(':') : [];
              const displayModel = parts.length >= 3 ? parts.slice(2).join(':') : rawModel;
              return (
                <div className="rounded-lg border p-3 text-xs" style={{ borderColor: 'var(--wb-border)', backgroundColor: 'var(--wb-surface-subtle)' }}>
                  <p style={{ color: 'var(--wb-ink-secondary)' }}>
                    当前由「模型与服务调度 → 全局用途指派」统一管理，生效模型：
                    <strong className="ml-1 font-mono" style={{ color: 'var(--wb-ink)' }}>{displayModel || '未指定'}</strong>
                  </p>
                  <button
                    type="button"
                    className="mt-2 font-medium underline"
                    style={{ color: 'var(--wb-accent-ink)' }}
                    onClick={() => {
                      window.history.pushState({}, '', '/settings/models');
                      window.dispatchEvent(new PopStateEvent('popstate'));
                    }}
                  >
                    前往模型与服务调度修改 →
                  </button>
                </div>
              );
            })()}
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium">批大小 (Batch Size)</label>
                <input type="number" className="wb-input" value={Number(form.batch_size ?? 1)} onChange={(e) => setForm((f) => ({ ...f, batch_size: Number(e.target.value) }))} min={1} max={256} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">并发请求数</label>
                <input type="number" className="wb-input" value={Number(form.concurrent_requests ?? 0)} onChange={(e) => setForm((f) => ({ ...f, concurrent_requests: Number(e.target.value) }))} min={0} max={64} />
              </div>
            </div>
            <details className="rounded-lg border p-3 text-xs" style={{ borderColor: 'var(--wb-border)' }}>
              <summary className="cursor-pointer font-medium" style={{ color: 'var(--wb-ink-secondary)' }}>
                查看/修改旧版回退参数（当前未生效）
              </summary>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium">引擎</label>
                  <select className="wb-input" value={String(form.engine ?? '')} onChange={(e) => setForm((f) => ({ ...f, engine: e.target.value }))}>
                    <option value="openai">OpenAI 兼容</option>
                    <option value="provider">服务商连接指派 (provider)</option>
                    <option value="ollama">Ollama</option>
                    <option value="">默认内置</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">模型名</label>
                  <input className="wb-input" value={String(form.model ?? '')} onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))} placeholder="text-embedding-qwen3-embedding-0.6b" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">API Base URL</label>
                  <input className="wb-input" value={String(form.base_url ?? '')} onChange={(e) => setForm((f) => ({ ...f, base_url: e.target.value }))} placeholder="http://192.168.31.203:1234/v1" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">API Key（{data?.retrieval.embedding.api_key_configured ? '已配置，留空保持' : '未配置'}）</label>
                  <input type="password" className="wb-input" value={String(form.api_key ?? '')} onChange={(e) => setForm((f) => ({ ...f, api_key: e.target.value }))} placeholder="留空不修改" />
                </div>
              </div>
            </details>
          </div>
        ) : (
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium">引擎</label>
            <select className="wb-input" value={String(form.engine ?? '')} onChange={(e) => setForm((f) => ({ ...f, engine: e.target.value }))}>
              <option value="openai">OpenAI 兼容</option>
              <option value="provider">服务商连接指派 (provider)</option>
              <option value="ollama">Ollama</option>
              <option value="">默认内置</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">模型名</label>
            <input className="wb-input" value={String(form.model ?? '')} onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))} placeholder="text-embedding-qwen3-embedding-0.6b" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">API Base URL</label>
            <input className="wb-input" value={String(form.base_url ?? '')} onChange={(e) => setForm((f) => ({ ...f, base_url: e.target.value }))} placeholder="http://192.168.31.203:1234/v1" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">API Key（{data?.retrieval.embedding.api_key_configured ? '已配置，留空保持' : '未配置'}）</label>
            <input type="password" className="wb-input" value={String(form.api_key ?? '')} onChange={(e) => setForm((f) => ({ ...f, api_key: e.target.value }))} placeholder="留空不修改" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">批大小 (Batch Size)</label>
            <input type="number" className="wb-input" value={Number(form.batch_size ?? 1)} onChange={(e) => setForm((f) => ({ ...f, batch_size: Number(e.target.value) }))} min={1} max={256} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">并发请求数</label>
            <input type="number" className="wb-input" value={Number(form.concurrent_requests ?? 0)} onChange={(e) => setForm((f) => ({ ...f, concurrent_requests: Number(e.target.value) }))} min={0} max={64} />
          </div>
        </div>
        )}
      </section>

      <section className="wb-card space-y-4 p-4 md:p-5">
        <h2 className="text-base font-semibold">检索、分块与重排</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium">Top K</label>
            <input type="number" className="wb-input" value={Number(form.top_k ?? 5)} onChange={(e) => setForm((f) => ({ ...f, top_k: Number(e.target.value) }))} min={1} max={100} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">分块大小 (Chunk Size)</label>
            <input type="number" className="wb-input" value={Number(form.chunk_size ?? 1000)} onChange={(e) => setForm((f) => ({ ...f, chunk_size: Number(e.target.value) }))} min={100} max={16000} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">分块重叠 (Overlap)</label>
            <input type="number" className="wb-input" value={Number(form.chunk_overlap ?? 100)} onChange={(e) => setForm((f) => ({ ...f, chunk_overlap: Number(e.target.value) }))} min={0} max={4000} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">重排引擎</label>
            <select className="wb-input" value={String(form.reranking_engine ?? '')} onChange={(e) => setForm((f) => ({ ...f, reranking_engine: e.target.value }))}>
              <option value="">关闭</option>
              <option value="external">外部 Reranker</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">重排模型</label>
            <input className="wb-input" value={String(form.reranking_model ?? '')} onChange={(e) => setForm((f) => ({ ...f, reranking_model: e.target.value }))} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">BM25 权重</label>
            <input type="number" step="0.05" className="wb-input" value={Number(form.hybrid_bm25_weight ?? 0.5)} onChange={(e) => setForm((f) => ({ ...f, hybrid_bm25_weight: Number(e.target.value) }))} min={0} max={1} />
          </div>
        </div>
        <div className="flex flex-wrap gap-5 pt-1 text-xs">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={Boolean(form.hybrid_search)} onChange={(e) => setForm((f) => ({ ...f, hybrid_search: e.target.checked }))} />
            启用混合检索 (Vector + BM25)
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={Boolean(form.markdown_header_splitter)} onChange={(e) => setForm((f) => ({ ...f, markdown_header_splitter: e.target.checked }))} />
            按 Markdown 标题分块
          </label>
        </div>
      </section>

      <section className="wb-card space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">录音与语音转写 (ASR)</h2>
          <Badge tone="neutral">生效源：{data?.transcription.effective_source || 'unconfigured'}</Badge>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium">转写引擎</label>
            <select className="wb-input" value={String(tForm.engine ?? '')} onChange={(e) => setTForm((f) => ({ ...f, engine: e.target.value }))}>
              <option value="provider">服务商连接指派</option>
              <option value="openai">OpenAI 兼容</option>
              <option value="">未启用</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">单文件上限 (MB)</label>
            <input type="number" className="wb-input" value={Number(tForm.max_size_mb ?? 500)} onChange={(e) => setTForm((f) => ({ ...f, max_size_mb: Number(e.target.value) }))} min={1} max={2048} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">返回格式</label>
            <select className="wb-input" value={String(tForm.response_format ?? 'json')} onChange={(e) => setTForm((f) => ({ ...f, response_format: e.target.value }))}>
              <option value="json">json</option>
              <option value="verbose_json">verbose_json</option>
              <option value="diarized_json">diarized_json</option>
            </select>
          </div>
        </div>
      </section>

      <div className="flex justify-end">
        <button type="submit" className="wb-btn wb-btn-primary" disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          保存全部检索与转写设置
        </button>
      </div>
    </form>
  );
}

const RECYCLE_TYPE_LABELS: Record<string, string> = {
  knowledge_file: '知识库附件',
  knowledge: '知识库',
  note: '笔记',
  recording: '录音',
  file: '文件',
};

function ResourcesTab() {
  const { data: overview, reload: reloadOverview, status } = useSettingsRead(getResourcesOverview, '资源概览');
  const recycle = useSettingsRead(listRecycleBin, '回收站');
  const bin = recycle.data || [];
  const [binPage, setBinPage] = useState(1);
  const BIN_PAGE_SIZE = 25;
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [purgeOpen, setPurgeOpen] = useState(false);

  const load = () => {
    void reloadOverview();
    setBinPage(1);
    return recycle.reload();
  };

  const handleRestore = async (entry: RecycleBinEntry) => {
    try {
      await restoreFromRecycleBin([{ type: entry.type, id: entry.resource_id || entry.id }]);
      await load();
      setNotice(`已恢复 ${entry.title || entry.name || entry.resource_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '恢复失败');
    }
  };

  return (
    <div className="space-y-5">
      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      {notice && (
        <div className="rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: 'var(--wb-ok-bg)', color: 'var(--wb-ok-ink)' }}>
          {notice}
        </div>
      )}

      {status}
      {overview && <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="wb-card p-4">
          <p className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>已用上传空间</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">{formatBytes(overview?.total_bytes)}</p>
        </div>
        <div className="wb-card p-4">
          <p className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>文件数</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">{overview?.files ?? 0}</p>
        </div>
        <div className="wb-card p-4">
          <p className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>回收站条目</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">{overview?.recycled_count ?? bin.length}</p>
        </div>
        <div className="wb-card p-4" title="后台资源清理/物理删除失败记录数">
          <p className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>失败任务</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">{overview?.failed_tasks ?? 0}</p>
          {(overview?.failed_tasks ?? 0) > 0 && (
            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--wb-warn-ink)' }}>清理任务待重试</p>
          )}
        </div>
      </div>}

      {recycle.status}
      {recycle.data && <section className="wb-card min-w-0 p-4 md:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">回收站 ({bin.length})</h2>
          <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" onClick={() => setPurgeOpen(true)} disabled={bin.length === 0}>
            <Trash2 className="h-3.5 w-3.5" />
            清理过期条目
          </button>
        </div>
        {bin.length === 0 ? (
          <p className="py-8 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>回收站为空</p>
        ) : (
          <>
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead style={{ color: 'var(--wb-ink-muted)' }}>
                <tr className="border-b" style={{ borderColor: 'var(--wb-border)' }}>
                  <th className="py-2 pr-3 font-medium">类型</th>
                  <th className="py-2 pr-3 font-medium">名称</th>
                  <th className="py-2 pr-3 font-medium">大小</th>
                  <th className="py-2 pr-3 font-medium">删除时间</th>
                  <th className="py-2 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--wb-border)' }}>
                {bin.slice((binPage - 1) * BIN_PAGE_SIZE, binPage * BIN_PAGE_SIZE).map((entry) => (
                  <tr key={`${entry.type}-${entry.resource_id || entry.id}`}>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <Badge tone="neutral">{RECYCLE_TYPE_LABELS[entry.type] || entry.type}</Badge>
                    </td>
                    <td className="py-2.5 pr-3 font-medium break-all">{entry.title || entry.name || entry.resource_id}</td>
                    <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums" style={{ color: 'var(--wb-ink-muted)' }}>
                      {entry.size_bytes && entry.size_bytes > 0 ? formatBytes(entry.size_bytes) : '—'}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap" style={{ color: 'var(--wb-ink-muted)' }}>{formatDateTime(entry.deleted_at)}</td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" onClick={() => void handleRestore(entry)}>
                        恢复
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {bin.length > BIN_PAGE_SIZE && (
            <div className="mt-3 flex items-center justify-between text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
              <span>第 {binPage} / {Math.ceil(bin.length / BIN_PAGE_SIZE)} 页（共 {bin.length} 条）</span>
              <div className="flex gap-1.5">
                <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" disabled={binPage <= 1} onClick={() => setBinPage((p) => Math.max(1, p - 1))}>
                  上一页
                </button>
                <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" disabled={binPage >= Math.ceil(bin.length / BIN_PAGE_SIZE)} onClick={() => setBinPage((p) => p + 1)}>
                  下一页
                </button>
              </div>
            </div>
          )}
          </>
        )}
      </section>}

      <ConfirmDialog
        open={purgeOpen}
        title="清理过期条目"
        description="确定永久清理回收站中已过期的条目吗？此操作无法撤销。"
        confirmLabel="确认清理"
        danger
        onConfirm={() => {
          void purgeExpiredRecycleBin()
            .then(() => {
              setPurgeOpen(false);
              return load();
            })
            .then(() => setNotice('已清理过期条目'))
            .catch((e) => setError(e.message));
        }}
        onCancel={() => setPurgeOpen(false)}
      />
    </div>
  );
}

function AccountTab() {
  const { user } = useAuth();
  const { preset, setPreset, paperTexture, setPaperTexture } = useTheme();
  const { data: apiKey, setData: setApiKey, status: keyStatus } = useSettingsRead(getApiKey, '个人 API Key');
  const [showApiKey, setShowApiKey] = useState(false);
  const [copied, setCopied] = useState(false);
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const { data: usersData, reload: loadUsers, status: usersStatus } = useSettingsRead(getUsersSummary, '用户列表', user?.role === 'admin');
  const [roleFilter, setRoleFilter] = useState<'all' | 'pending' | 'user' | 'admin'>('all');
  const [userQuery, setUserQuery] = useState('');
  const [userPage, setUserPage] = useState(1);
  const USER_PAGE_SIZE = 20;
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleteUserTarget, setDeleteUserTarget] = useState<UserInfo | null>(null);

  const handleCopyKey = () => {
    if (!apiKey) return;
    navigator.clipboard?.writeText(apiKey).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }).catch(() => {});
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await updatePassword(oldPwd, newPwd);
      setOldPwd('');
      setNewPwd('');
      setNotice('密码已更新');
    } catch (err) {
      setError(err instanceof Error ? err.message : '修改密码失败');
    }
  };

  const visibleUsers = (usersData?.users || []).filter((u) => {
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    const q = userQuery.trim().toLowerCase();
    if (!q) return true;
    return (u.name || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q);
  });
  const totalUserPages = Math.max(1, Math.ceil(visibleUsers.length / USER_PAGE_SIZE));
  const safeUserPage = Math.min(userPage, totalUserPages);
  const pagedUsers = visibleUsers.slice((safeUserPage - 1) * USER_PAGE_SIZE, safeUserPage * USER_PAGE_SIZE);

  return (
    <div className="space-y-5">
      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      {notice && (
        <div className="rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: 'var(--wb-ok-bg)', color: 'var(--wb-ok-ink)' }}>
          {notice}
        </div>
      )}

      {/* Profile & Theme Gallery */}
      <section className="wb-card space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{user?.name || '用户'}</h2>
            <p className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>{user?.email} · {user?.role}</p>
          </div>
          <label className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs" style={{ borderColor: 'var(--wb-border)', color: 'var(--wb-ink-secondary)' }}>
            <input
              type="checkbox"
              checked={paperTexture}
              onChange={(e) => setPaperTexture(e.target.checked)}
            />
            <span>画布暗纹与书页装饰</span>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-5">
          {THEME_PRESETS.map((t) => {
            const active = preset === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setPreset(t.id)}
                className="wb-card-interactive flex flex-col overflow-hidden rounded-xl border text-left"
                style={{
                  borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                  boxShadow: active ? '0 0 0 1px var(--wb-accent)' : undefined,
                  backgroundColor: active ? 'var(--wb-accent-soft)' : 'var(--wb-surface)',
                }}
              >
                <div
                  className="relative flex h-11 items-end justify-between px-2.5 pb-1.5"
                  style={{
                    background: `linear-gradient(135deg, ${t.swatchCanvas} 0%, ${t.swatchPaper} 100%)`,
                    borderBottom: `2px solid ${t.swatchAccent}`,
                  }}
                >
                  <span
                    className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[10px] font-bold"
                    style={{ backgroundColor: t.swatchAccent, color: t.swatchAccentFg ?? '#ffffff' }}
                  >
                    {t.ornamentGlyph}
                  </span>
                  <span
                    className="h-2.5 w-2.5 rounded-full border border-white/60"
                    style={{ backgroundColor: t.swatchOrnament }}
                  />
                </div>
                <div className="px-2.5 py-2">
                  <p className="truncate text-xs font-semibold" style={{ color: 'var(--wb-ink)' }}>
                    {t.name}
                  </p>
                  <p className="mt-0.5 truncate text-[10px]" style={{ color: 'var(--wb-ink-muted)' }}>
                    {t.category}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* API Key */}
      <section className="wb-card space-y-3 p-4 md:p-5">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4" style={{ color: 'var(--wb-accent-ink)' }} />
          <h2 className="text-base font-semibold">个人 API Key</h2>
        </div>
        {keyStatus}
        {apiKey !== undefined && <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-md min-w-[200px] flex-1">
            <input
              type={apiKey && !showApiKey ? 'password' : 'text'}
              readOnly
              className="wb-input pr-10 font-mono text-xs"
              value={apiKey || '未生成'}
              aria-label="个人 API Key"
            />
            {apiKey && (
              <button
                type="button"
                onClick={() => setShowApiKey((v) => !v)}
                className="wb-btn wb-btn-ghost absolute top-1/2 right-1 -translate-y-1/2 p-1"
                aria-label={showApiKey ? '隐藏 API Key' : '显示 API Key'}
                title={showApiKey ? '隐藏 API Key' : '显示 API Key'}
              >
                {showApiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>
          {apiKey && (
            <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" onClick={handleCopyKey}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? '已复制' : '复制'}
            </button>
          )}
          <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" onClick={() => void createApiKey().then(setApiKey).catch((e) => setError(e.message))}>
            {apiKey ? '重新生成' : '生成 Key'}
          </button>
          {apiKey && (
            <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" style={{ color: 'var(--wb-err-ink)' }} onClick={() => void deleteApiKey().then(() => { setApiKey(null); setShowApiKey(false); }).catch((e) => setError(e.message))}>
              吊销
            </button>
          )}
        </div>}
      </section>

      {usersStatus}
      {/* Password */}
      <section className="wb-card space-y-3 p-4 md:p-5">
        <h2 className="text-base font-semibold">修改密码</h2>
        <form onSubmit={(e) => void handleChangePassword(e)} className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
          <div>
            <label className="mb-1 block text-xs font-medium">当前密码</label>
            <input type="password" className="wb-input" value={oldPwd} onChange={(e) => setOldPwd(e.target.value)} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">新密码</label>
            <input type="password" className="wb-input" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} required />
          </div>
          <button type="submit" className="wb-btn wb-btn-secondary">更新密码</button>
        </form>
      </section>

      {/* Admin Users */}
      {user?.role === 'admin' && usersData && (
        <section className="wb-card min-w-0 space-y-3 p-4 md:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-base font-semibold">
                <ShieldCheck className="h-4 w-4" style={{ color: 'var(--wb-accent-ink)' }} />
                账号管理（共 {usersData.total}）
              </h2>
              <p className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                管理员 {usersData.counts.admin || 0} · 成员 {usersData.counts.user || 0} · 待审核 {usersData.counts.pending || 0}
              </p>
            </div>
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5" style={{ color: 'var(--wb-ink-muted)' }} />
              <input
                type="search"
                className="wb-input py-1.5 pl-8 text-xs"
                placeholder="搜索名称或邮箱…"
                value={userQuery}
                onChange={(e) => {
                  setUserQuery(e.target.value);
                  setUserPage(1);
                }}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {([
              { id: 'all', label: `全部 (${usersData.total})` },
              { id: 'pending', label: `待审核 (${usersData.counts.pending || 0})` },
              { id: 'user', label: `成员 (${usersData.counts.user || 0})` },
              { id: 'admin', label: `管理员 (${usersData.counts.admin || 0})` },
            ] as const).map((tab) => {
              const active = roleFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setRoleFilter(tab.id);
                    setUserPage(1);
                  }}
                  className="rounded-md border px-2.5 py-1 text-xs font-medium"
                  style={{
                    borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                    backgroundColor: active ? 'var(--wb-accent-soft)' : 'transparent',
                    color: active ? 'var(--wb-accent-ink)' : 'var(--wb-ink-secondary)',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead style={{ color: 'var(--wb-ink-muted)' }}>
                <tr className="border-b" style={{ borderColor: 'var(--wb-border)' }}>
                  <th className="py-2 pr-3 font-medium">名称</th>
                  <th className="py-2 pr-3 font-medium">邮箱</th>
                  <th className="py-2 pr-3 font-medium">角色</th>
                  <th className="py-2 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--wb-border)' }}>
                {pagedUsers.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center" style={{ color: 'var(--wb-ink-muted)' }}>
                      没有匹配的账号
                    </td>
                  </tr>
                ) : (
                  pagedUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2 pr-3 font-medium whitespace-nowrap">{u.name}</td>
                      <td className="py-2 pr-3" style={{ color: 'var(--wb-ink-muted)' }}>{u.email}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        <Badge tone={u.role === 'admin' ? 'accent' : u.role === 'pending' ? 'warn' : 'neutral'}>{u.role}</Badge>
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">
                        <div className="inline-flex gap-1">
                          {u.role === 'pending' && (
                            <button
                              type="button"
                              className="wb-btn wb-btn-secondary wb-btn-sm"
                              onClick={() => void updateUserRole(u.id, 'user').then(loadUsers).catch((e) => setError(e.message))}
                            >
                              批准
                            </button>
                          )}
                          {u.id !== user.id && (
                            <button
                              type="button"
                              className="wb-btn wb-btn-ghost wb-btn-sm"
                              style={{ color: 'var(--wb-err-ink)' }}
                              onClick={() => setDeleteUserTarget(u)}
                            >
                              删除
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {visibleUsers.length > USER_PAGE_SIZE && (
            <div className="flex items-center justify-between text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
              <span>第 {safeUserPage} / {totalUserPages} 页（共 {visibleUsers.length} 条）</span>
              <div className="flex gap-1.5">
                <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" disabled={safeUserPage <= 1} onClick={() => setUserPage((p) => Math.max(1, p - 1))}>
                  上一页
                </button>
                <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" disabled={safeUserPage >= totalUserPages} onClick={() => setUserPage((p) => Math.min(totalUserPages, p + 1))}>
                  下一页
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      <ConfirmDialog
        open={Boolean(deleteUserTarget)}
        title="删除用户账号"
        description={`确定删除账号「${deleteUserTarget?.email || ''}」吗？`}
        confirmLabel="删除"
        danger
        onConfirm={() => {
          if (!deleteUserTarget) return;
          void deleteUser(deleteUserTarget.id)
            .then(() => {
              setDeleteUserTarget(null);
              return loadUsers();
            })
            .catch((e) => setError(e.message));
        }}
        onCancel={() => setDeleteUserTarget(null)}
      />
    </div>
  );
}
