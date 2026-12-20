import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  ImagePlus,
  X,
  BookMarked,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { SCENES, THEME_PRESETS, compressCoverImage, type SceneId } from '../lib/theme';
import { getLastRead, type LastReadRecord } from '../lib/reading';
import { getWorkbenchOverview } from '../api/workbench';
import { createNote } from '../api/notes';
import type { WorkbenchOverview } from '../api/types';
import { extractNoteMarkdown, formatRelativeTime, getRecordingStateMeta, stripMarkdownExcerpt } from '../lib/format';
import { Badge, ErrorBanner, LoadingState, ServicePhaseBadge } from '../components/ui';
import { ReadingPopover } from '../components/ReadingPopover';

function SceneArtwork({ scene }: { scene: SceneId }) {
  if (scene === 'night') {
    return (
      <svg aria-hidden="true" viewBox="0 0 360 180" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-70">
        <circle cx="290" cy="48" r="24" fill="var(--wb-hero-accent)" />
        <circle cx="298" cy="42" r="22" fill="var(--wb-hero-from)" />
        <circle cx="220" cy="36" r="1.5" fill="var(--wb-hero-muted)" />
        <circle cx="248" cy="68" r="1.2" fill="var(--wb-hero-muted)" />
        <circle cx="330" cy="84" r="1.6" fill="var(--wb-hero-muted)" />
        <path d="M120 180 Q210 112 360 148 L360 180 Z" fill="var(--wb-hero-accent)" />
      </svg>
    );
  }
  if (scene === 'dusk') {
    return (
      <svg aria-hidden="true" viewBox="0 0 360 180" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-75">
        <circle cx="275" cy="112" r="46" fill="var(--wb-hero-accent)" />
        <path d="M90 180 Q210 108 360 138 L360 180 Z" fill="var(--wb-hero-accent)" />
        <path d="M160 180 Q265 130 360 152 L360 180 Z" fill="var(--wb-hero-accent)" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 360 180" className="pointer-events-none absolute right-0 bottom-0 h-full w-auto opacity-65">
      <circle cx="288" cy="62" r="42" fill="var(--wb-hero-accent)" />
      <path d="M110 180 Q215 118 360 146 L360 180 Z" fill="var(--wb-hero-accent)" />
      <path d="M190 180 Q290 132 360 156 L360 180 Z" fill="var(--wb-hero-accent)" />
    </svg>
  );
}

export function HomePage() {
  const { user } = useAuth();
  const { preset, scene, homeCover, setHomeCover } = useTheme();
  const navigate = useNavigate();
  const coverInputRef = useRef<HTMLInputElement>(null);

  const [data, setData] = useState<WorkbenchOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastRead, setLastRead] = useState<LastReadRecord | null>(() => getLastRead());

  const [captureTitle, setCaptureTitle] = useState('');
  const [captureBody, setCaptureBody] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const overview = await getWorkbenchOverview(user);
      setData(overview);
      setLastRead(getLastRead());
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载书房总览失败');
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

  const handleCoverUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressCoverImage(file);
      setHomeCover(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传封面失败');
    }
  };

  if (loading) return <LoadingState label="正在打开书房…" />;

  const sceneMeta = SCENES[scene];
  const presetLabel =
    preset === 'auto-scene'
      ? sceneMeta.badge
      : THEME_PRESETS.find((t) => t.id === preset)?.name || '素笺';
  const counts = data?.counts || { notes: 0, knowledge: 0, recordings: 0, recycle_bin: 0, active_transcriptions: 0 };
  const hasCover = Boolean(homeCover);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-7">
      {/* Atmospheric Scene Hero Banner */}
      <section className="wb-hero px-6 py-7 md:px-8 md:py-9">
        {hasCover ? (
          <>
            <img
              src={homeCover!}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(105deg, rgba(16,18,22,0.78) 0%, rgba(16,18,22,0.52) 60%, rgba(16,18,22,0.34) 100%)',
              }}
            />
          </>
        ) : (
          <SceneArtwork scene={scene} />
        )}

        <div className="relative z-10 flex flex-wrap items-end justify-between gap-5">
          <div className="max-w-xl">
            <span
              className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: hasCover ? 'rgba(255,255,255,0.18)' : 'var(--wb-surface)',
                color: hasCover ? '#f8f8f5' : 'var(--wb-ink-secondary)',
                border: hasCover ? '1px solid rgba(255,255,255,0.28)' : '1px solid var(--wb-border)',
              }}
            >
              {presetLabel}
            </span>
            <h1
              className="wb-serif mt-3 text-2xl font-bold tracking-tight md:text-3xl"
              style={{ color: hasCover ? '#ffffff' : 'var(--wb-hero-ink)' }}
            >
              {sceneMeta.greeting}，{user?.name || '朋友'}
            </h1>
            <p
              className="mt-2 text-sm leading-6"
              style={{ color: hasCover ? 'rgba(255,255,255,0.88)' : 'var(--wb-hero-muted)' }}
            >
              {sceneMeta.subtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link to="/notes/new" className="wb-btn wb-btn-primary wb-btn-sm">
              <Plus className="h-4 w-4" />
              新建笔记
            </Link>
            <Link to="/notes/recordings" className="wb-btn wb-btn-secondary wb-btn-sm">
              <Upload className="h-4 w-4" />
              上传录音
            </Link>
            <button
              type="button"
              onClick={() => coverInputRef.current?.click()}
              className="wb-btn wb-btn-secondary wb-btn-sm"
              title="自定义书房封面"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              封面
            </button>
            {hasCover && (
              <button
                type="button"
                onClick={() => setHomeCover(null)}
                className="wb-btn wb-btn-secondary wb-btn-sm px-2"
                title="恢复动态时辰场景"
                aria-label="清除封面"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <ReadingPopover label="场景与排版" />
            <input
              ref={coverInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void handleCoverUpload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>
        </div>
      </section>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      {/* Continue Reading Card */}
      {lastRead && (
        <Link
          to={lastRead.url}
          className="wb-card flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition hover:opacity-95"
        >
          <div className="flex min-w-0 items-center gap-3.5">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--wb-accent-soft)', color: 'var(--wb-accent-ink)' }}
            >
              <BookMarked className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium" style={{ color: 'var(--wb-ink-muted)' }}>
                继续上次阅读 · {lastRead.kind === 'note' ? '笔记' : '知识库文档'}
              </p>
              <p className="wb-serif truncate text-base font-semibold">{lastRead.title}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden w-28 sm:block">
              <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--wb-surface-subtle)' }}>
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.round((lastRead.progress || 0) * 100)}%`,
                    backgroundColor: 'var(--wb-accent)',
                  }}
                />
              </div>
              <p className="mt-1 text-right text-[11px] tabular-nums" style={{ color: 'var(--wb-ink-muted)' }}>
                {Math.round((lastRead.progress || 0) * 100)}%
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--wb-accent-ink)' }}>
              继续
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </div>
        </Link>
      )}

      {/* Quiet Metadata Bar */}
      <div className="wb-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link to="/notes" className="flex items-center gap-1.5 hover:underline" style={{ color: 'var(--wb-ink-secondary)' }}>
            <FileText className="h-3.5 w-3.5" style={{ color: 'var(--wb-ink-muted)' }} />
            <span>笔记</span>
            <strong className="tabular-nums" style={{ color: 'var(--wb-ink)' }}>{counts.notes}</strong>
          </Link>
          <Link to="/workspace/knowledge" className="flex items-center gap-1.5 hover:underline" style={{ color: 'var(--wb-ink-secondary)' }}>
            <BookOpen className="h-3.5 w-3.5" style={{ color: 'var(--wb-ink-muted)' }} />
            <span>知识库</span>
            <strong className="tabular-nums" style={{ color: 'var(--wb-ink)' }}>{counts.knowledge}</strong>
          </Link>
          <Link to="/notes/recordings" className="flex items-center gap-1.5 hover:underline" style={{ color: 'var(--wb-ink-secondary)' }}>
            <Mic className="h-3.5 w-3.5" style={{ color: 'var(--wb-ink-muted)' }} />
            <span>录音</span>
            <strong className="tabular-nums" style={{ color: 'var(--wb-ink)' }}>{counts.recordings}</strong>
            {counts.active_transcriptions > 0 && <Badge tone="warn">{counts.active_transcriptions} 处理中</Badge>}
          </Link>
          <Link to="/settings/resources" className="flex items-center gap-1.5 hover:underline" style={{ color: 'var(--wb-ink-secondary)' }}>
            <Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--wb-ink-muted)' }} />
            <span>回收站</span>
            <strong className="tabular-nums" style={{ color: 'var(--wb-ink)' }}>{counts.recycle_bin}</strong>
          </Link>
        </div>

        {data?.services_health && data.services_health.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            {data.services_health.map((svc) => (
              <div key={svc.id} className="flex items-center gap-1.5">
                <span style={{ color: 'var(--wb-ink-muted)' }}>{svc.name}</span>
                <ServicePhaseBadge phase={svc.phase} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Quick Capture */}
      <form onSubmit={(e) => void handleQuickCapture(e)} className="wb-card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="wb-serif text-base font-semibold">随手记</h2>
          <span className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>支持 Markdown 与 LaTeX 公式</span>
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
            className="wb-input min-h-[88px] resize-y"
            placeholder="记下一段灵光、读书摘录或待梳理的问题…"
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
              收入笔记
            </button>
          </div>
        </div>
      </form>

      {/* 3 Recent Study Streams */}
      <div className="grid gap-5 lg:grid-cols-3">
        <section className="wb-card flex min-w-0 flex-col p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="wb-serif min-w-0 truncate text-base font-semibold">近期笔记</h2>
            <Link to="/notes" className="shrink-0 whitespace-nowrap text-xs font-medium" style={{ color: 'var(--wb-accent-ink)' }}>查看全部</Link>
          </div>
          <div className="space-y-2.5">
            {(data?.recent_notes || []).length === 0 ? (
              <p className="py-6 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>暂无笔记</p>
            ) : (
              data!.recent_notes.slice(0, 6).map((note) => {
                const excerpt = stripMarkdownExcerpt(note.excerpt || extractNoteMarkdown(note), 140);
                return (
                <Link
                  key={note.id}
                  to={`/notes/${note.id}`}
                  className="block min-w-0 rounded-xl border p-3 transition hover:opacity-95"
                  style={{ borderColor: 'var(--wb-border)', backgroundColor: 'var(--wb-surface-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                      {note.is_pinned && <Pin className="h-3 w-3 shrink-0" style={{ color: 'var(--wb-accent-ink)' }} />}
                      <span className="truncate">{note.title || '未命名笔记'}</span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-[11px]" style={{ color: 'var(--wb-ink-muted)' }}>
                      {formatRelativeTime(note.updated_at)}
                    </span>
                  </div>
                  {excerpt && (
                    <p className="mt-1 line-clamp-2 break-words text-xs leading-5" style={{ color: 'var(--wb-ink-muted)' }}>
                      {excerpt}
                    </p>
                  )}
                </Link>
                );
              })
            )}
          </div>
        </section>

        <section className="wb-card flex min-w-0 flex-col p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="wb-serif min-w-0 truncate text-base font-semibold">知识库</h2>
            <Link to="/workspace/knowledge" className="shrink-0 whitespace-nowrap text-xs font-medium" style={{ color: 'var(--wb-accent-ink)' }}>查看全部</Link>
          </div>
          <div className="space-y-2.5">
            {(data?.recent_knowledge || []).length === 0 ? (
              <p className="py-6 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>暂无知识库</p>
            ) : (
              data!.recent_knowledge.slice(0, 6).map((kb) => (
                <Link
                  key={kb.id}
                  to={`/workspace/knowledge/${kb.id}`}
                  className="block rounded-xl border p-3 transition hover:opacity-95"
                  style={{ borderColor: 'var(--wb-border)', backgroundColor: 'var(--wb-surface-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">{kb.name}</span>
                    <span className="shrink-0 text-[11px]" style={{ color: 'var(--wb-ink-muted)' }}>
                      {formatRelativeTime(kb.updated_at)}
                    </span>
                  </div>
                  {kb.description && (
                    <p className="mt-1 line-clamp-2 text-xs leading-5" style={{ color: 'var(--wb-ink-muted)' }}>
                      {kb.description}
                    </p>
                  )}
                </Link>
              ))
            )}
          </div>
        </section>

        <section className="wb-card flex min-w-0 flex-col p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="wb-serif min-w-0 truncate text-base font-semibold">最近录音</h2>
            <Link to="/notes/recordings" className="shrink-0 whitespace-nowrap text-xs font-medium" style={{ color: 'var(--wb-accent-ink)' }}>查看全部</Link>
          </div>
          <div className="space-y-2.5">
            {(data?.recent_recordings || []).length === 0 ? (
              <p className="py-6 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>暂无录音记录</p>
            ) : (
              data!.recent_recordings.slice(0, 6).map((rec) => {
                const st = getRecordingStateMeta(rec.state || rec.status);
                return (
                  <Link
                    key={rec.id}
                    to={`/notes/recordings?id=${encodeURIComponent(rec.id)}`}
                    className="block rounded-xl border p-3 transition hover:opacity-95"
                    style={{ borderColor: 'var(--wb-border)', backgroundColor: 'var(--wb-surface-subtle)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">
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
