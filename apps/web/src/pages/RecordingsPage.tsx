import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Mic,
  Square,
  Upload,
  RefreshCw,
  Trash2,
  FileText,
  Sparkles,
  Users,
  XCircle,
  Loader2,
  ArrowLeft,
  Search,
} from 'lucide-react';
import {
  cancelRecording,
  deleteRecording,
  deleteRecordingAudio,
  generateRecordingSummary,
  getRecording,
  getRecordingAudioUrl,
  listAllRecordings,
  retryRecording,
  updateRecordingSpeakers,
  uploadRecording,
} from '../api/recordings';
import type { RecordingItem } from '../api/types';
import { formatBytes, formatDateTime, formatDuration, getRecordingStateMeta } from '../lib/format';
import { ConfirmDialog, EmptyState, ErrorBanner, LoadingState, Modal } from '../components/ui';

export function RecordingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeId = searchParams.get('id');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const [items, setItems] = useState<RecordingItem[]>([]);
  const [recording, setDetail] = useState<RecordingItem | null>(null);
  const detail = recording?.id === activeId ? recording : null;
  const [listError, setListError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const listRequest = useRef(0);
  const detailRequest = useRef(0);
  const selected = useRef(activeId);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const [speakerModalOpen, setSpeakerModalOpen] = useState(false);
  const [speakerDraft, setSpeakerDraft] = useState<Record<string, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<RecordingItem | null>(null);
  const [listQuery, setListQuery] = useState('');
  const [audioError, setAudioError] = useState(false);

  const loadList = useCallback(async () => {
    const current = ++listRequest.current;
    setLoading(true);
    setListError(null);
    try {
      const rows = await listAllRecordings();
      if (current === listRequest.current) setItems(Array.isArray(rows) ? rows : []);
    } catch (err) {
      if (current === listRequest.current) setListError((err instanceof Error && err.message) || '加载录音列表失败');
    } finally {
      if (current === listRequest.current) setLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (recordingId: string) => {
    if (selected.current !== recordingId) return;
    const current = ++detailRequest.current;
    setDetailError(null);
    setDetailLoading(true);
    try {
      const data = await getRecording(recordingId);
      if (current === detailRequest.current) setDetail(data);
    } catch (err) {
      if (current === detailRequest.current) setDetailError((err instanceof Error && err.message) || '加载录音详情失败');
    } finally {
      if (current === detailRequest.current) setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
    return () => { listRequest.current++; };
  }, [loadList]);

  useEffect(() => {
    selected.current = activeId;
    setAudioError(false);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(false);
    setSpeakerModalOpen(false);
    if (activeId) void loadDetail(activeId);
    return () => {
      selected.current = null;
      detailRequest.current++;
    };
  }, [activeId, loadDetail]);

  // Auto-select first recording on desktop so the detail pane is not empty on arrival
  useEffect(() => {
    if (!loading && !listError && !activeId && items.length > 0 && typeof window !== 'undefined' && window.innerWidth >= 1024) {
      const next = new URLSearchParams(searchParams);
      next.set('id', items[0].id);
      setSearchParams(next, { replace: true });
    }
  }, [loading, listError, activeId, items, searchParams, setSearchParams]);

  const filteredItems = useMemo(() => {
    const q = listQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        (item.title || '').toLowerCase().includes(q) ||
        (item.filename || '').toLowerCase().includes(q),
    );
  }, [items, listQuery]);

  // Poll automatically when any item is active
  useEffect(() => {
    const hasActive = items.some((item) => getRecordingStateMeta(item.state || item.status).active);
    if (!hasActive) return;
    const timer = setInterval(() => {
      if (!loading && !listError) void loadList();
      if (activeId && !detailLoading && !detailError) void loadDetail(activeId);
    }, 5000);
    return () => clearInterval(timer);
  }, [items, activeId, loadList, loadDetail, loading, detailLoading, listError, detailError]);

  useEffect(() => {
    if (!isRecording) return;
    const timer = setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [isRecording]);

  const selectRecording = (recId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('id', recId);
    setSearchParams(next);
  };

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const created = await uploadRecording(file, file.name);
      void loadList();
      if (selected.current === activeId) selectRecording(created.id);
      setNotice('音频已上传，正在排队转写');
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传音频失败');
    } finally {
      setUploading(false);
    }
  };

  const startLiveRecording = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('当前浏览器不支持直接录音，请使用上传音频。');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const ext = blob.type.includes('ogg') ? 'ogg' : 'webm';
        const filename = `recording-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${ext}`;
        setUploading(true);
        try {
          const created = await uploadRecording(blob, filename);
          void loadList();
          if (selected.current === activeId) selectRecording(created.id);
          setNotice('录音已上传并开始转写');
        } catch (err) {
          setError(err instanceof Error ? err.message : '上传录音失败');
        } finally {
          setUploading(false);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecordSeconds(0);
      setIsRecording(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法获取麦克风权限');
    }
  };

  const stopLiveRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const runAction = async (fn: () => Promise<unknown>, message?: string) => {
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      await loadList();
      if (activeId) await loadDetail(activeId);
      if (message) setNotice(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusyAction(false);
    }
  };

  const openSpeakers = () => {
    if (!detail) return;
    const map: Record<string, string> = { ...(detail.speaker_names || detail.speakers || {}) };
    for (const seg of detail.segments || []) {
      if (seg.speaker && !(seg.speaker in map)) map[seg.speaker] = seg.speaker;
    }
    setSpeakerDraft(map);
    setSpeakerModalOpen(true);
  };

  const saveSpeakers = async () => {
    if (!detail) return;
    await runAction(() => updateRecordingSpeakers(detail.id, speakerDraft), '说话人名称已更新');
    setSpeakerModalOpen(false);
  };

  const stateMeta = detail ? getRecordingStateMeta(detail.state || detail.status) : null;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <header
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3"
        style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
      >
        <div>
          <h1 className="text-base font-semibold md:text-lg">录音与转写</h1>
          <p className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>在线录音或上传音频，自动转写并生成笔记与摘要。</p>
        </div>
        <div className="flex items-center gap-2">
          {isRecording ? (
            <button type="button" className="wb-btn wb-btn-danger wb-btn-sm" onClick={stopLiveRecording}>
              <Square className="h-3.5 w-3.5" />
              停止 ({formatDuration(recordSeconds)})
            </button>
          ) : (
            <button type="button" className="wb-btn wb-btn-primary wb-btn-sm" onClick={() => void startLiveRecording()} disabled={uploading}>
              <Mic className="h-3.5 w-3.5" />
              开始录音
            </button>
          )}
          <button
            type="button"
            className="wb-btn wb-btn-secondary wb-btn-sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading || isRecording}
          >
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            上传音频
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,video/*"
            className="hidden"
            onChange={(e) => {
              void handleUpload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </header>

      {(error || notice) && (
        <div className="space-y-1.5 px-4 pt-2">
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
          {notice && (
            <div className="rounded-lg px-3 py-1.5 text-xs" style={{ backgroundColor: 'var(--wb-ok-bg)', color: 'var(--wb-ok-ink)' }}>
              {notice}
            </div>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Recordings List */}
        <aside
          className={`${activeId ? 'hidden lg:flex' : 'flex'} w-full shrink-0 flex-col border-r lg:w-80`}
          style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
        >
          <div className="border-b p-2.5" style={{ borderColor: 'var(--wb-border)' }}>
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-xs font-semibold" style={{ color: 'var(--wb-ink-secondary)' }}>
                录音 ({filteredItems.length}{listQuery.trim() ? `/${items.length}` : ''})
              </span>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5" style={{ color: 'var(--wb-ink-muted)' }} />
              <input
                type="search"
                className="wb-input py-1.5 pl-8 text-xs"
                placeholder="筛选录音标题…"
                value={listQuery}
                onChange={(e) => setListQuery(e.target.value)}
              />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-2.5">
            {listError && (
              <div className="space-y-2">
                <ErrorBanner message={listError} />
                <button type="button" className="wb-btn wb-btn-secondary" onClick={() => void loadList()}>重试加载列表</button>
              </div>
            )}
            {loading && !items.length ? (
              <LoadingState label="加载录音记录…" />
            ) : listError && !items.length ? null : filteredItems.length === 0 ? (
              <EmptyState
                icon={<Mic className="h-5 w-5" />}
                title={listQuery.trim() ? '未找到匹配的录音' : '暂无录音'}
                description={listQuery.trim() ? '换个关键词试试。' : '点击上方「开始录音」或「上传音频」创建转写任务。'}
              />
            ) : (
              <ul className="space-y-1.5">
                {filteredItems.map((item) => {
                  const st = getRecordingStateMeta(item.state || item.status);
                  const active = item.id === activeId;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => selectRecording(item.id)}
                        className="w-full rounded-lg border px-3 py-2.5 text-left transition"
                        style={{
                          backgroundColor: active ? 'var(--wb-accent-soft)' : 'transparent',
                          borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium">{item.title || item.filename || '录音记录'}</span>
                          <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: st.bg, color: st.ink }}>
                            {st.label}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px]" style={{ color: 'var(--wb-ink-muted)' }}>
                          <span>{formatDateTime(item.created_at)}</span>
                          {(item.duration_seconds || item.duration) ? (
                            <span>{formatDuration(item.duration_seconds || item.duration)}</span>
                          ) : null}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Detail Pane */}
        <section className={`${activeId ? 'flex' : 'hidden lg:flex'} min-w-0 flex-1 flex-col overflow-y-auto p-4 md:p-6`}>
          {activeId && !detail && (
            <button type="button" className="wb-btn wb-btn-ghost lg:hidden" onClick={() => setSearchParams({})}>返回列表</button>
          )}
          {activeId && detailError && (
            <div className="space-y-2">
              <ErrorBanner message={detailError} />
              <button type="button" className="wb-btn wb-btn-secondary" onClick={() => void loadDetail(activeId)}>重试加载详情</button>
            </div>
          )}
          {!activeId ? (
            <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--wb-ink-muted)' }}>
              选择一条录音查看音频、转写内容与摘要
            </div>
          ) : detailLoading && !detail ? (
            <LoadingState label="加载录音详情…" />
          ) : detail ? (
            <div className="mx-auto w-full max-w-3xl space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2">
                  <button
                    type="button"
                    className="wb-btn wb-btn-ghost p-1.5 lg:hidden"
                    onClick={() => setSearchParams({})}
                    aria-label="返回列表"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-lg font-semibold">{detail.title || detail.filename || '录音记录'}</h2>
                      {stateMeta && (
                        <span className="rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ backgroundColor: stateMeta.bg, color: stateMeta.ink }}>
                          {stateMeta.label}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                      {formatDateTime(detail.created_at)}
                      {detail.size_bytes ? ` · ${formatBytes(detail.size_bytes)}` : ''}
                      {(detail.duration_seconds || detail.duration) ? ` · ${formatDuration(detail.duration_seconds || detail.duration)}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {detail.note_id && (
                    <Link to={`/notes/${detail.note_id}`} className="wb-btn wb-btn-secondary wb-btn-sm">
                      <FileText className="h-3.5 w-3.5" />
                      打开关联笔记
                    </Link>
                  )}
                  {stateMeta?.active && (
                    <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" disabled={busyAction} onClick={() => void runAction(() => cancelRecording(detail.id), '已取消任务')}>
                      <XCircle className="h-3.5 w-3.5" />
                      取消
                    </button>
                  )}
                  {(detail.state === 'failed' || detail.status === 'failed' || detail.state === 'cancelled' || detail.status === 'cancelled') && (
                    <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" disabled={busyAction} onClick={() => void runAction(() => retryRecording(detail.id), '已重新排队')}>
                      <RefreshCw className="h-3.5 w-3.5" />
                      重试
                    </button>
                  )}
                  <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" disabled={busyAction} onClick={() => void runAction(() => generateRecordingSummary(detail.id), '已生成摘要')}>
                    <Sparkles className="h-3.5 w-3.5" />
                    生成摘要
                  </button>
                  <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" onClick={openSpeakers} title="说话人重命名">
                    <Users className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">说话人</span>
                  </button>
                  <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" style={{ color: 'var(--wb-err-ink)' }} onClick={() => setDeleteTarget(detail)} title="删除录音">
                    <Trash2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">删除</span>
                  </button>
                </div>
              </div>

              {detail.error && <ErrorBanner message={detail.error} />}

              {/* Audio Player */}
              {(detail.source_present !== undefined ? Boolean(detail.source_present) : detail.has_audio !== false) ? (
                <div className="wb-card flex flex-wrap items-center justify-between gap-3 p-4">
                  {audioError ? (
                    <p className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                      当前音频暂时无法加载或原始文件已不可用。
                    </p>
                  ) : (
                    <audio
                      key={detail.id}
                      controls
                      preload="metadata"
                      src={getRecordingAudioUrl(detail.id)}
                      onError={() => setAudioError(true)}
                      className="w-full min-w-[200px]"
                    />
                  )}
                  <div className="flex w-full justify-end">
                    <button
                      type="button"
                      className="text-xs underline"
                      style={{ color: 'var(--wb-ink-muted)' }}
                      onClick={() => void runAction(() => deleteRecordingAudio(detail.id), '已删除原始音频（保留转写文本）')}
                    >
                      仅删除音频文件以释放空间
                    </button>
                  </div>
                </div>
              ) : (
                <div className="wb-card px-4 py-3 text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                  原始音频已删除，当前保留转写文本与摘要。
                </div>
              )}

              {/* Summary */}
              {detail.summary && (
                <div className="wb-card p-4">
                  <h3 className="mb-2 text-sm font-semibold">摘要</h3>
                  <p className="whitespace-pre-wrap text-sm leading-6" style={{ color: 'var(--wb-ink-secondary)' }}>
                    {detail.summary}
                  </p>
                </div>
              )}

              {/* Transcript */}
              <div className="wb-card p-4">
                <h3 className="mb-3 text-sm font-semibold">转写正文</h3>
                {detail.segments && detail.segments.length > 0 ? (
                  <div className="space-y-2.5">
                    {detail.segments.map((seg, i) => {
                      const speakerMap = detail.speaker_names || detail.speakers || {};
                      const speaker = seg.speaker ? (speakerMap[seg.speaker] || seg.speaker) : '';
                      return (
                        <div key={seg.id ?? i} className="rounded-lg p-2.5 text-sm" style={{ backgroundColor: 'var(--wb-surface-subtle)' }}>
                          <div className="mb-1 flex items-center gap-2 text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                            {speaker && <span className="font-semibold" style={{ color: 'var(--wb-ink)' }}>{speaker}</span>}
                            {typeof seg.start === 'number' && <span>{formatDuration(seg.start)}</span>}
                          </div>
                          <p className="leading-6" style={{ color: 'var(--wb-ink-secondary)' }}>{seg.text}</p>
                        </div>
                      );
                    })}
                  </div>
                ) : (detail.transcript || detail.text) ? (
                  <p className="whitespace-pre-wrap text-sm leading-7" style={{ color: 'var(--wb-ink-secondary)' }}>
                    {detail.transcript || detail.text}
                  </p>
                ) : (
                  <p className="py-6 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                    {stateMeta?.active ? '正在转写，完成后会自动刷新…' : '暂无转写文本'}
                  </p>
                )}
              </div>
            </div>
          ) : null}
        </section>
      </div>

      <Modal open={speakerModalOpen} title="说话人名称映射" onClose={() => setSpeakerModalOpen(false)}>
        {Object.keys(speakerDraft).length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--wb-ink-muted)' }}>此录音未包含说话人标签。</p>
        ) : (
          <div className="space-y-3">
            {Object.entries(speakerDraft).map(([key, val]) => (
              <div key={key}>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--wb-ink-secondary)' }}>{key}</label>
                <input
                  type="text"
                  className="wb-input"
                  value={val}
                  onChange={(e) => setSpeakerDraft((prev) => ({ ...prev, [key]: e.target.value }))}
                />
              </div>
            ))}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="wb-btn wb-btn-secondary" onClick={() => setSpeakerModalOpen(false)}>取消</button>
              <button type="button" className="wb-btn wb-btn-primary" onClick={() => void saveSpeakers()}>保存</button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除录音"
        description={`确定要永久删除「${deleteTarget?.title || deleteTarget?.filename || ''}」吗？`}
        confirmLabel="删除"
        danger
        loading={busyAction}
        onConfirm={() =>
          deleteTarget &&
          void runAction(async () => {
            await deleteRecording(deleteTarget.id);
            setItems((prev) => prev.filter((item) => item.id !== deleteTarget.id));
            setDeleteTarget(null);
            if (selected.current === deleteTarget.id) setSearchParams({});
          }, '录音已删除')
        }
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
