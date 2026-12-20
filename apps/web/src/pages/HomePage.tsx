import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  FileText,
  BookOpen,
  Mic,
  Trash2,
  Plus,
  ArrowRight,
  Pin,
  Loader2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getWorkbenchOverview } from '../api/workbench';
import { createNote } from '../api/notes';
import type { WorkbenchOverview } from '../api/types';
import { formatRelativeTime, getRecordingStateMeta } from '../lib/format';
import { Badge, ErrorBanner, LoadingState, ServicePhaseBadge } from '../components/ui';

export function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<WorkbenchOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [captureTitle, setCaptureTitle] = useState('');
  const [captureBody, setCaptureBody] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const overview = await getWorkbenchOverview(user);
      setData(overview);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载工作台总览失败');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleQuickCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!captureTitle.trim() && !captureBody.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const created = await createNote(captureTitle || '快速记录', captureBody);
      setCaptureTitle('');
      setCaptureBody('');
      navigate(`/notes/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建笔记失败');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState label="正在加载工作台…" />;

  const counts = data?.counts || { notes: 0, knowledge: 0, recordings: 0, recycle_bin: 0, active_transcriptions: 0 };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold md:text-2xl">你好，{user?.name || '欢迎回来'}</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--wb-ink-muted)' }}>
            管理你的笔记、知识库文档、录音转写与本地服务。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/notes/new" className="wb-btn wb-btn-primary wb-btn-sm">
            <Plus className="h-4 w-4" />
            新建笔记
          </Link>
          <Link to="/notes/recordings" className="wb-btn wb-btn-secondary wb-btn-sm">
            <Upload className="h-4 w-4" />
            上传录音
          </Link>
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      {/* Stats Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link to="/notes" className="wb-card p-4 transition hover:opacity-95">
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--wb-ink-muted)' }}>
            <span>笔记</span>
            <FileText className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums">{counts.notes}</p>
        </Link>
        <Link to="/workspace/knowledge" className="wb-card p-4 transition hover:opacity-95">
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--wb-ink-muted)' }}>
            <span>知识库</span>
            <BookOpen className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums">{counts.knowledge}</p>
        </Link>
        <Link to="/notes/recordings" className="wb-card p-4 transition hover:opacity-95">
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--wb-ink-muted)' }}>
            <span>录音</span>
            <Mic className="h-4 w-4" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <p className="text-2xl font-semibold tabular-nums">{counts.recordings}</p>
            {counts.active_transcriptions > 0 && (
              <Badge tone="warn">{counts.active_transcriptions} 处理中</Badge>
            )}
          </div>
        </Link>
        <Link to="/settings/resources" className="wb-card p-4 transition hover:opacity-95">
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--wb-ink-muted)' }}>
            <span>回收站</span>
            <Trash2 className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums">{counts.recycle_bin}</p>
        </Link>
      </div>

      {/* Service Health Bar (if present) */}
      {data?.services_health && data.services_health.length > 0 && (
        <div className="wb-card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold" style={{ color: 'var(--wb-ink-secondary)' }}>服务状态</span>
            {data.services_health.map((svc) => (
              <div key={svc.id} className="flex items-center gap-2 text-xs">
                <span style={{ color: 'var(--wb-ink-muted)' }}>{svc.name}</span>
                <ServicePhaseBadge phase={svc.phase} />
              </div>
            ))}
          </div>
          <Link to="/settings/models" className="flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--wb-accent-ink)' }}>
            管理调度
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* Quick Capture */}
      <form onSubmit={(e) => void handleQuickCapture(e)} className="wb-card p-4 md:p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">快速记录</h2>
          <span className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>保存为 Markdown 笔记</span>
        </div>
        <div className="space-y-3">
          <input
            type="text"
            className="wb-input"
            placeholder="标题（可选）"
            value={captureTitle}
            onChange={(e) => setCaptureTitle(e.target.value)}
          />
          <textarea
            className="wb-input min-h-[84px] resize-y"
            placeholder="随手记下想法、摘要或待办…"
            value={captureBody}
            onChange={(e) => setCaptureBody(e.target.value)}
          />
          <div className="flex justify-end">
            <button
              type="submit"
              className="wb-btn wb-btn-primary wb-btn-sm"
              disabled={saving || (!captureTitle.trim() && !captureBody.trim())}
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              保存到笔记
            </button>
          </div>
        </div>
      </form>

      {/* 3 Recent Columns */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Recent Notes */}
        <section className="wb-card flex flex-col p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">最近笔记</h2>
            <Link to="/notes" className="text-xs font-medium" style={{ color: 'var(--wb-accent-ink)' }}>全部</Link>
          </div>
          <div className="space-y-2">
            {(data?.recent_notes || []).length === 0 ? (
              <p className="py-6 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>暂无笔记</p>
            ) : (
              data!.recent_notes.slice(0, 6).map((note) => (
                <Link
                  key={note.id}
                  to={`/notes/${note.id}`}
                  className="block rounded-lg border p-2.5 transition hover:opacity-95"
                  style={{ borderColor: 'var(--wb-border)', backgroundColor: 'var(--wb-surface-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                      {note.is_pinned && <Pin className="h-3 w-3 shrink-0" style={{ color: 'var(--wb-accent-ink)' }} />}
                      <span className="truncate">{note.title || '未命名笔记'}</span>
                    </span>
                    <span className="shrink-0 text-[11px]" style={{ color: 'var(--wb-ink-muted)' }}>
                      {formatRelativeTime(note.updated_at)}
                    </span>
                  </div>
                  {note.excerpt && (
                    <p className="mt-1 line-clamp-2 text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                      {note.excerpt}
                    </p>
                  )}
                </Link>
              ))
            )}
          </div>
        </section>

        {/* Recent Knowledge Bases */}
        <section className="wb-card flex flex-col p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">知识库</h2>
            <Link to="/workspace/knowledge" className="text-xs font-medium" style={{ color: 'var(--wb-accent-ink)' }}>全部</Link>
          </div>
          <div className="space-y-2">
            {(data?.recent_knowledge || []).length === 0 ? (
              <p className="py-6 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>暂无知识库</p>
            ) : (
              data!.recent_knowledge.slice(0, 6).map((kb) => (
                <Link
                  key={kb.id}
                  to={`/workspace/knowledge/${kb.id}`}
                  className="block rounded-lg border p-2.5 transition hover:opacity-95"
                  style={{ borderColor: 'var(--wb-border)', backgroundColor: 'var(--wb-surface-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">{kb.name}</span>
                    <span className="shrink-0 text-[11px]" style={{ color: 'var(--wb-ink-muted)' }}>
                      {formatRelativeTime(kb.updated_at)}
                    </span>
                  </div>
                  {kb.description && (
                    <p className="mt-1 line-clamp-2 text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                      {kb.description}
                    </p>
                  )}
                </Link>
              ))
            )}
          </div>
        </section>

        {/* Recent Recordings */}
        <section className="wb-card flex flex-col p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">最近录音</h2>
            <Link to="/notes/recordings" className="text-xs font-medium" style={{ color: 'var(--wb-accent-ink)' }}>全部</Link>
          </div>
          <div className="space-y-2">
            {(data?.recent_recordings || []).length === 0 ? (
              <p className="py-6 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>暂无录音记录</p>
            ) : (
              data!.recent_recordings.slice(0, 6).map((rec) => {
                const st = getRecordingStateMeta(rec.state || rec.status);
                return (
                  <Link
                    key={rec.id}
                    to={`/notes/recordings?id=${encodeURIComponent(rec.id)}`}
                    className="block rounded-lg border p-2.5 transition hover:opacity-95"
                    style={{ borderColor: 'var(--wb-border)', backgroundColor: 'var(--wb-surface-subtle)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">
                        {rec.title || rec.filename || '录音记录'}
                      </span>
                      <span
                        className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium"
                        style={{ backgroundColor: st.bg, color: st.ink }}
                      >
                        {st.label}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px]" style={{ color: 'var(--wb-ink-muted)' }}>
                      {formatRelativeTime(rec.updated_at || rec.created_at)}
                    </p>
                  </Link>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
