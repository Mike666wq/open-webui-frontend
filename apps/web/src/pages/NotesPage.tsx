import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Pin,
  PinOff,
  Trash2,
  Save,
  Tag,
  X,
  ArrowLeft,
  Bold,
  Italic,
  Heading2,
  List,
  Quote,
  Code,
  Link2,
  ImagePlus,
  BookOpen,
  RefreshCw,
  Unlink,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import {
  addNoteTag,
  createNote,
  deleteNote,
  linkNoteToKnowledge,
  listNotes,
  removeNoteTag,
  syncNoteToKnowledge,
  togglePinNote,
  unlinkNoteFromKnowledge,
  updateNote,
} from '../api/notes';
import { getAggregatedNote } from '../api/workbench';
import { listKnowledgeBases } from '../api/knowledge';
import { apiRequest } from '../api/client';
import type { KnowledgeBaseItem, NoteItem, TagItem } from '../api/types';
import { extractNoteMarkdown, formatRelativeTime } from '../lib/format';
import { Badge, ConfirmDialog, ErrorBanner, LoadingState } from '../components/ui';
import { MarkdownView } from '../components/MarkdownView';

type EditorMode = 'edit' | 'split' | 'read';

interface LocalDraft {
  title: string;
  content: string;
  savedAt: number;
}

const draftKey = (noteId: string) => `wb-note-draft:${noteId}`;

export function NotesPage({ isNew = false }: { isNew?: boolean }) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listQuery, setListQuery] = useState('');

  const [activeNote, setActiveNote] = useState<NoteItem | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [savedSnapshot, setSavedSnapshot] = useState({ title: '', content: '' });
  const [tags, setTags] = useState<TagItem[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [linkedKbs, setLinkedKbs] = useState<Array<{ knowledge_id: string; name?: string; state?: string }>>([]);
  const [allKbs, setAllKbs] = useState<KnowledgeBaseItem[]>([]);
  const [linkDrawerOpen, setLinkDrawerOpen] = useState(false);
  const [selectedKbId, setSelectedKbId] = useState('');

  const [mode, setMode] = useState<EditorMode>('split');
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<LocalDraft | null>(null);

  const effectiveId = isNew ? 'new' : id || null;
  const dirty = title !== savedSnapshot.title || content !== savedSnapshot.content;

  const loadList = useCallback(async () => {
    try {
      const items = await listNotes();
      setNotes(Array.isArray(items) ? items : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载笔记列表失败');
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
    listKnowledgeBases(1)
      .then((res) => setAllKbs(res.items || []))
      .catch(() => {});
  }, [loadList]);

  useEffect(() => {
    setError(null);
    setNotice(null);
    setPendingDraft(null);
    if (isNew) {
      setActiveNote(null);
      setTitle('');
      setContent('');
      setSavedSnapshot({ title: '', content: '' });
      setTags([]);
      setLinkedKbs([]);
      setMode('edit');
      try {
        const raw = localStorage.getItem(draftKey('new'));
        if (raw) {
          const parsed = JSON.parse(raw) as LocalDraft;
          if (parsed.title || parsed.content) setPendingDraft(parsed);
        }
      } catch {
        // ignore
      }
      return;
    }
    if (!id) {
      setActiveNote(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    getAggregatedNote(id)
      .then((res) => {
        if (cancelled) return;
        const md = extractNoteMarkdown(res.note);
        setActiveNote(res.note);
        setTitle(res.note.title || '');
        setContent(md);
        setSavedSnapshot({ title: res.note.title || '', content: md });
        setTags(res.tags || []);
        setLinkedKbs(res.linked_knowledge?.links || []);
        try {
          const raw = localStorage.getItem(draftKey(id));
          if (raw) {
            const parsed = JSON.parse(raw) as LocalDraft;
            if (parsed.title !== (res.note.title || '') || parsed.content !== md) {
              setPendingDraft(parsed);
            }
          }
        } catch {
          // ignore
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '加载笔记详情失败');
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, isNew]);

  // Autosave local draft when dirty.
  useEffect(() => {
    if (!effectiveId || !dirty) return;
    const timer = setTimeout(() => {
      try {
        const payload: LocalDraft = { title, content, savedAt: Date.now() };
        localStorage.setItem(draftKey(effectiveId), JSON.stringify(payload));
      } catch {
        // ignore
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [effectiveId, dirty, title, content]);

  const filteredNotes = useMemo(() => {
    const q = listQuery.trim().toLowerCase();
    const sorted = [...notes].sort(
      (a, b) => Number(!!b.is_pinned) - Number(!!a.is_pinned) || (b.updated_at || 0) - (a.updated_at || 0),
    );
    if (!q) return sorted;
    return sorted.filter(
      (n) =>
        (n.title || '').toLowerCase().includes(q) ||
        extractNoteMarkdown(n).toLowerCase().includes(q),
    );
  }, [notes, listQuery]);

  const clearDraft = (noteKey: string) => {
    try {
      localStorage.removeItem(draftKey(noteKey));
    } catch {
      // ignore
    }
    setPendingDraft(null);
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (isNew || !activeNote) {
        const created = await createNote(title || '未命名笔记', content);
        clearDraft('new');
        await loadList();
        navigate(`/notes/${created.id}`, { replace: true });
        setNotice('笔记已创建');
      } else {
        const updated = await updateNote(activeNote.id, title, content);
        setActiveNote({ ...activeNote, ...updated });
        setSavedSnapshot({ title, content });
        clearDraft(activeNote.id);
        await loadList();
        setNotice('已保存');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!activeNote) return;
    setSaving(true);
    setError(null);
    try {
      await deleteNote(activeNote.id);
      clearDraft(activeNote.id);
      setDeleteOpen(false);
      await loadList();
      navigate('/notes', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除笔记失败');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async () => {
    if (!activeNote) return;
    try {
      const next = !activeNote.is_pinned;
      await togglePinNote(activeNote.id, next);
      setActiveNote({ ...activeNote, is_pinned: next });
      await loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : '置顶操作失败');
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNote || !tagInput.trim()) return;
    try {
      const next = await addNoteTag(activeNote.id, tagInput.trim());
      setTags(next);
      setTagInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '添加标签失败');
    }
  };

  const handleRemoveTag = async (name: string) => {
    if (!activeNote) return;
    try {
      const next = await removeNoteTag(activeNote.id, name);
      setTags(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : '移除标签失败');
    }
  };

  const insertSnippet = (before: string, after = '') => {
    const el = textareaRef.current;
    if (!el) {
      setContent((prev) => `${prev}${before}${after}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = content.slice(start, end);
    const next = content.slice(0, start) + before + selected + after + content.slice(end);
    setContent(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  const handleImageUpload = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await apiRequest<{ id: string }>('/api/v1/files/', {
        method: 'POST',
        rawBody: form,
      });
      insertSnippet(`\n![${file.name}](/api/v1/files/${uploaded.id}/content)\n`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '图片上传失败');
    }
  };

  const refreshLinks = async (noteId: string) => {
    const agg = await getAggregatedNote(noteId);
    setLinkedKbs(agg.linked_knowledge?.links || []);
  };

  const handleLinkKb = async () => {
    if (!activeNote || !selectedKbId) return;
    try {
      await linkNoteToKnowledge(activeNote.id, selectedKbId);
      setSelectedKbId('');
      await refreshLinks(activeNote.id);
      setNotice('已关联知识库');
    } catch (err) {
      setError(err instanceof Error ? err.message : '关联知识库失败');
    }
  };

  const handleSyncKb = async (kbId: string) => {
    if (!activeNote) return;
    try {
      await syncNoteToKnowledge(activeNote.id, kbId);
      await refreshLinks(activeNote.id);
      setNotice('已同步至知识库');
    } catch (err) {
      setError(err instanceof Error ? err.message : '同步失败');
    }
  };

  const handleUnlinkKb = async (kbId: string) => {
    if (!activeNote) return;
    try {
      await unlinkNoteFromKnowledge(activeNote.id, kbId);
      await refreshLinks(activeNote.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : '解除关联失败');
    }
  };

  const showEditorOnMobile = Boolean(effectiveId);

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden">
      {/* Notes List Pane */}
      <aside
        className={`${showEditorOnMobile ? 'hidden md:flex' : 'flex'} w-full shrink-0 flex-col border-r md:w-72 lg:w-80`}
        style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
      >
        <div className="flex items-center justify-between border-b px-3 py-3" style={{ borderColor: 'var(--wb-border)' }}>
          <h1 className="text-sm font-semibold">笔记 ({notes.length})</h1>
          <Link to="/notes/new" className="wb-btn wb-btn-primary wb-btn-sm">
            <Plus className="h-3.5 w-3.5" />
            新建
          </Link>
        </div>
        <div className="border-b p-2.5" style={{ borderColor: 'var(--wb-border)' }}>
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5" style={{ color: 'var(--wb-ink-muted)' }} />
            <input
              type="search"
              className="wb-input pl-8 py-1.5 text-xs"
              placeholder="筛选笔记…"
              value={listQuery}
              onChange={(e) => setListQuery(e.target.value)}
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {listLoading ? (
            <LoadingState label="加载列表…" />
          ) : filteredNotes.length === 0 ? (
            <p className="py-10 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
              {listQuery ? '没有匹配的笔记' : '还没有笔记，点右上角新建'}
            </p>
          ) : (
            <ul className="space-y-1">
              {filteredNotes.map((item) => {
                const active = item.id === id;
                return (
                  <li key={item.id}>
                    <Link
                      to={`/notes/${item.id}`}
                      className="block rounded-lg border px-3 py-2.5 transition"
                      style={{
                        backgroundColor: active ? 'var(--wb-accent-soft)' : 'transparent',
                        borderColor: active ? 'var(--wb-accent)' : 'transparent',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium" style={{ color: active ? 'var(--wb-accent-ink)' : 'var(--wb-ink)' }}>
                          {item.is_pinned && <Pin className="h-3 w-3 shrink-0" />}
                          <span className="truncate">{item.title || '未命名笔记'}</span>
                        </span>
                        <span className="shrink-0 text-[11px]" style={{ color: 'var(--wb-ink-muted)' }}>
                          {formatRelativeTime(item.updated_at)}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                        {extractNoteMarkdown(item).slice(0, 80) || '空白笔记'}
                      </p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* Editor Pane */}
      <section className={`${showEditorOnMobile ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col overflow-hidden`}>
        {!effectiveId ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <p className="text-sm font-medium" style={{ color: 'var(--wb-ink-secondary)' }}>选择一篇笔记开始阅读或编辑</p>
            <Link to="/notes/new" className="wb-btn wb-btn-primary mt-4">
              <Plus className="h-4 w-4" />
              新建 Markdown 笔记
            </Link>
          </div>
        ) : detailLoading ? (
          <LoadingState label="加载笔记…" />
        ) : (
          <>
            {/* Top Toolbar */}
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5 md:px-4"
              style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <Link to="/notes" className="wb-btn wb-btn-ghost p-1.5 md:hidden" aria-label="返回列表">
                  <ArrowLeft className="h-4 w-4" />
                </Link>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="笔记标题…"
                  className="min-w-0 flex-1 bg-transparent text-base font-semibold outline-none"
                  style={{ color: 'var(--wb-ink)' }}
                />
                {dirty && <Badge tone="warn">未保存</Badge>}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex rounded-lg border p-0.5" style={{ borderColor: 'var(--wb-border)' }}>
                  {(['edit', 'split', 'read'] as EditorMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMode(m)}
                      className="rounded-md px-2.5 py-1 text-xs font-medium"
                      style={{
                        backgroundColor: mode === m ? 'var(--wb-accent-soft)' : 'transparent',
                        color: mode === m ? 'var(--wb-accent-ink)' : 'var(--wb-ink-muted)',
                      }}
                    >
                      {m === 'edit' ? '编辑' : m === 'split' ? '分栏' : '阅读'}
                    </button>
                  ))}
                </div>

                {activeNote && (
                  <>
                    <button
                      type="button"
                      onClick={() => setLinkDrawerOpen((v) => !v)}
                      className="wb-btn wb-btn-secondary wb-btn-sm"
                      title="知识库关联与同步"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">关联</span>
                      {linkedKbs.length > 0 && <span>({linkedKbs.length})</span>}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleTogglePin()}
                      className="wb-btn wb-btn-ghost p-1.5"
                      title={activeNote.is_pinned ? '取消置顶' : '置顶'}
                      aria-label={activeNote.is_pinned ? '取消置顶' : '置顶'}
                    >
                      {activeNote.is_pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteOpen(true)}
                      className="wb-btn wb-btn-ghost p-1.5"
                      style={{ color: 'var(--wb-err-ink)' }}
                      title="删除笔记"
                      aria-label="删除笔记"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => void handleSave()}
                  className="wb-btn wb-btn-primary wb-btn-sm"
                  disabled={saving}
                >
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  保存
                </button>
              </div>
            </div>

            {/* Alerts & Draft Recovery */}
            <div className="space-y-2 px-3 pt-2 md:px-4">
              <ErrorBanner message={error} onDismiss={() => setError(null)} />
              {notice && (
                <div
                  className="flex items-center justify-between rounded-lg px-3 py-1.5 text-xs"
                  style={{ backgroundColor: 'var(--wb-ok-bg)', color: 'var(--wb-ok-ink)' }}
                >
                  <span>{notice}</span>
                  <button type="button" onClick={() => setNotice(null)} aria-label="关闭">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              {pendingDraft && (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                  style={{ backgroundColor: 'var(--wb-warn-bg)', color: 'var(--wb-warn-ink)', borderColor: 'var(--wb-warn-ink)' }}
                >
                  <span className="flex items-center gap-1.5">
                    <RotateCcw className="h-3.5 w-3.5" />
                    检测到未保存的本地草稿（{formatRelativeTime(pendingDraft.savedAt)}）
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="font-semibold underline"
                      onClick={() => {
                        setTitle(pendingDraft.title);
                        setContent(pendingDraft.content);
                        setPendingDraft(null);
                      }}
                    >
                      恢复草稿
                    </button>
                    <button
                      type="button"
                      className="underline opacity-85"
                      onClick={() => effectiveId && clearDraft(effectiveId)}
                    >
                      丢弃
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Tag bar */}
            {activeNote && (
              <div className="flex flex-wrap items-center gap-1.5 border-b px-3 py-2 md:px-4" style={{ borderColor: 'var(--wb-border)' }}>
                <Tag className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--wb-ink-muted)' }} />
                {tags.map((t) => (
                  <span
                    key={t.id || t.name}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs"
                    style={{ backgroundColor: 'var(--wb-surface-subtle)', color: 'var(--wb-ink-secondary)' }}
                  >
                    {t.name}
                    <button
                      type="button"
                      onClick={() => void handleRemoveTag(t.name)}
                      className="hover:opacity-70"
                      aria-label={`移除标签 ${t.name}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                <form onSubmit={(e) => void handleAddTag(e)} className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    placeholder="+ 标签"
                    className="w-24 rounded border bg-transparent px-1.5 py-0.5 text-xs outline-none"
                    style={{ borderColor: 'var(--wb-border)', color: 'var(--wb-ink)' }}
                  />
                </form>
              </div>
            )}

            {/* Knowledge Link Drawer */}
            {linkDrawerOpen && activeNote && (
              <div
                className="border-b px-4 py-3 text-xs"
                style={{ backgroundColor: 'var(--wb-surface-subtle)', borderColor: 'var(--wb-border)' }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">关联知识库：</span>
                  <select
                    className="wb-input w-auto py-1 text-xs"
                    value={selectedKbId}
                    onChange={(e) => setSelectedKbId(e.target.value)}
                  >
                    <option value="">选择知识库…</option>
                    {allKbs.map((kb) => (
                      <option key={kb.id} value={kb.id}>{kb.name}</option>
                    ))}
                  </select>
                  <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" onClick={() => void handleLinkKb()} disabled={!selectedKbId}>
                    建立关联
                  </button>
                </div>
                {linkedKbs.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {linkedKbs.map((lk) => (
                      <div
                        key={lk.knowledge_id}
                        className="inline-flex items-center gap-2 rounded-lg border px-2.5 py-1"
                        style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
                      >
                        <Link to={`/workspace/knowledge/${lk.knowledge_id}`} className="font-medium underline" style={{ color: 'var(--wb-accent-ink)' }}>
                          {lk.name || lk.knowledge_id}
                        </Link>
                        {lk.state && <Badge tone="neutral">{lk.state}</Badge>}
                        <button type="button" onClick={() => void handleSyncKb(lk.knowledge_id)} title="同步到知识库">
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={() => void handleUnlinkKb(lk.knowledge_id)} title="解除关联">
                          <Unlink className="h-3.5 w-3.5" style={{ color: 'var(--wb-err-ink)' }} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Markdown Formatting Bar */}
            {mode !== 'read' && (
              <div
                className="flex flex-wrap items-center gap-1 border-b px-3 py-1.5 md:px-4"
                style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
              >
                <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={() => insertSnippet('## ', '')} title="标题"><Heading2 className="h-3.5 w-3.5" /></button>
                <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={() => insertSnippet('**', '**')} title="加粗"><Bold className="h-3.5 w-3.5" /></button>
                <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={() => insertSnippet('*', '*')} title="斜体"><Italic className="h-3.5 w-3.5" /></button>
                <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={() => insertSnippet('- ', '')} title="列表"><List className="h-3.5 w-3.5" /></button>
                <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={() => insertSnippet('> ', '')} title="引用"><Quote className="h-3.5 w-3.5" /></button>
                <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={() => insertSnippet('`', '`')} title="代码"><Code className="h-3.5 w-3.5" /></button>
                <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={() => insertSnippet('[链接文字](', ')')} title="链接"><Link2 className="h-3.5 w-3.5" /></button>
                <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={() => imageInputRef.current?.click()} title="上传图片"><ImagePlus className="h-3.5 w-3.5" /></button>
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void handleImageUpload(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <span className="ml-auto text-[11px]" style={{ color: 'var(--wb-ink-muted)' }}>
                  {content.length} 字
                </span>
              </div>
            )}

            {/* Editor & Preview Body */}
            <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden" style={mode === 'split' ? { gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' } : undefined}>
              {mode !== 'read' && (
                <textarea
                  ref={textareaRef}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="使用 Markdown 开始写作…"
                  className="h-full w-full resize-none border-r p-4 font-mono text-sm leading-6 outline-none"
                  style={{
                    backgroundColor: 'var(--wb-surface)',
                    color: 'var(--wb-ink)',
                    borderColor: mode === 'split' ? 'var(--wb-border)' : 'transparent',
                  }}
                />
              )}
              {mode !== 'edit' && (
                <div className="h-full overflow-y-auto p-5" style={{ backgroundColor: 'var(--wb-canvas)' }}>
                  <div className="mx-auto max-w-3xl">
                    {content.trim() ? (
                      <MarkdownView content={content} />
                    ) : (
                      <p className="text-sm" style={{ color: 'var(--wb-ink-muted)' }}>暂无预览内容</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </section>

      <ConfirmDialog
        open={deleteOpen}
        title="删除笔记"
        description={`确定要将「${activeNote?.title || '未命名笔记'}」移入回收站吗？`}
        confirmLabel="删除"
        danger
        loading={saving}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  );
}
