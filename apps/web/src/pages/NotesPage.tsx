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
  Maximize2,
  Minimize2,
  PanelLeft,
  ListTree,
  Edit3,
  Eye,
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
  updateNoteAccess,
} from '../api/notes';
import { getAggregatedNote } from '../api/workbench';
import { listAllKnowledgeBases } from '../api/knowledge';
import { apiRequest } from '../api/client';
import type { KnowledgeBaseItem, NoteItem, TagItem } from '../api/types';
import {
  countReadableWords,
  extractNoteMarkdown,
  formatRelativeTime,
  stripMarkdownExcerpt,
  type RichMarkdownHeading,
} from '../lib/format';
import {
  getLocalReadProgress,
  saveLastRead,
  syncReadingProgressToServer,
} from '../lib/reading';
import { Badge, ConfirmDialog, ErrorBanner, LoadingState, Modal } from '../components/ui';
import {
  buildAccessGrants,
  getVisibilityLabel,
  inferVisibility,
  isCrossDomainPermissionError,
  type EditableVisibilityPreset,
  type VisibilityPreset,
} from '../lib/access';
import { MarkdownView } from '../components/MarkdownView';
import { TableOfContents } from '../components/TableOfContents';
import { ReadingPopover } from '../components/ReadingPopover';
import { ReadingBookmarkRibbon, ThemeOrnamentDivider } from '../components/ThemeArtwork';
import { useTheme } from '../context/ThemeContext';

type EditorMode = 'read' | 'edit' | 'split';

interface LocalDraft {
  title: string;
  content: string;
  savedAt: number;
}

const draftKey = (noteId: string) => `wb-note-draft:${noteId}`;

export function NotesPage({ isNew = false }: { isNew?: boolean }) {
  const { id } = useParams<{ id: string }>();
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listQuery, setListQuery] = useState('');
  const [listOpen, setListOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );

  const [listError, setListError] = useState<string | null>(null);
  const listRequest = useRef(0);
  const loadList = useCallback(async () => {
    const request = ++listRequest.current;
    setListLoading(true);
    setListError(null);
    try {
      const items = await listNotes();
      if (request === listRequest.current) setNotes(items);
    } catch (err) {
      if (request === listRequest.current) setListError(loadMessage('加载笔记列表失败', err));
    } finally {
      if (request === listRequest.current) setListLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
    return () => { listRequest.current++; };
  }, [loadList]);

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

  const hasDetail = Boolean(isNew || id);
  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden">
      {/* Collapsible Notes List Pane */}
      {(!hasDetail || listOpen) && (
        <aside
          className={`${hasDetail ? 'hidden md:flex' : 'flex'} w-full shrink-0 flex-col border-r md:w-72`}
          style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
        >
          <div className="flex items-center justify-between border-b px-3 py-3" style={{ borderColor: 'var(--wb-border)' }}>
            <h1 className="wb-serif text-sm font-semibold">笔记 ({notes.length})</h1>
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
                className="wb-input py-1.5 pl-8 text-xs"
                placeholder="筛选笔记…"
                value={listQuery}
                onChange={(e) => setListQuery(e.target.value)}
              />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {listLoading ? (
              <LoadingState label="加载列表…" />
            ) : listError ? (
              <LoadError message={listError} label="重试加载笔记列表" onRetry={loadList} />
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
                          <span
                            className="flex min-w-0 items-center gap-1.5 text-sm font-medium"
                            style={{ color: active ? 'var(--wb-accent-ink)' : 'var(--wb-ink)' }}
                          >
                            {item.is_pinned && <Pin className="h-3 w-3 shrink-0" />}
                            <span className="truncate">{item.title || '未命名笔记'}</span>
                          </span>
                          <span className="shrink-0 text-[11px]" style={{ color: 'var(--wb-ink-muted)' }}>
                            {formatRelativeTime(item.updated_at)}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-1 text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                          {stripMarkdownExcerpt(extractNoteMarkdown(item), 80) || '空白笔记'}
                        </p>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>
      )}

      {isNew || id ? (
        <NoteDetail
          key={isNew ? 'new' : id}
          id={id ?? 'new'}
          isNew={isNew}
          listOpen={listOpen}
          setListOpen={setListOpen}
          loadList={loadList}
        />
      ) : (
        <section className="hidden min-w-0 flex-1 md:block">
          <div className="flex h-full flex-col items-center justify-center p-6 text-center" style={{ backgroundColor: 'var(--wb-canvas)' }}>
            <p className="wb-serif text-base font-medium" style={{ color: 'var(--wb-ink-secondary)' }}>
              选择一篇笔记静心阅读，或新建一页随笔
            </p>
            <Link to="/notes/new" className="wb-btn wb-btn-primary mt-4">
              <Plus className="h-4 w-4" />
              新建 Markdown 笔记
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

function loadMessage(label: string, err: unknown) {
  return err instanceof Error && err.message ? label + '，' + err.message : label;
}

function LoadError({ message, label, onRetry }: { message: string; label: string; onRetry: () => void }) {
  return (
    <div className="space-y-2">
      <ErrorBanner message={message} />
      <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" onClick={onRetry}>
        {label}
      </button>
    </div>
  );
}

// Each route owns its editor, draft timer and pending detail requests.
function NoteDetail({ id, isNew, listOpen, setListOpen, loadList }: {
  id: string;
  isNew: boolean;
  listOpen: boolean;
  setListOpen: React.Dispatch<React.SetStateAction<boolean>>;
  loadList: () => Promise<void>;
}) {
  const { preset } = useTheme();
  const navigate = useNavigate();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  const syncTimerRef = useRef<number | null>(null);

  const [activeNote, setActiveNote] = useState<NoteItem | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [savedSnapshot, setSavedSnapshot] = useState({ title: '', content: '' });
  const [tags, setTags] = useState<TagItem[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [linkedKbs, setLinkedKbs] = useState<Array<{ knowledge_id: string; name?: string; state?: string }>>([]);
  const [allKbs, setAllKbs] = useState<KnowledgeBaseItem[] | null>(null);
  const [kbError, setKbError] = useState<string | null>(null);
  const [linkDrawerOpen, setLinkDrawerOpen] = useState(false);
  const [selectedKbId, setSelectedKbId] = useState('');
  const [accessSaving, setAccessSaving] = useState(false);
  const [crossDomainPrompt, setCrossDomainPrompt] = useState<{
    kbId: string;
    kbName: string;
    kbVisibility: VisibilityPreset;
    mode: 'link' | 'sync';
  } | null>(null);
  const [crossDomainBusy, setCrossDomainBusy] = useState(false);

  useEffect(() => {
    if (!linkDrawerOpen || allKbs || kbError) return;
    let cancelled = false;
    listAllKnowledgeBases()
      .then((res) => {
        if (!cancelled) setAllKbs(res.items || []);
      })
      .catch((err) => {
        if (!cancelled) setKbError(loadMessage('加载知识库失败', err));
      });
    return () => { cancelled = true; };
  }, [linkDrawerOpen, allKbs, kbError]);

  // Reading-first: existing notes open in Read mode; new notes open in Edit mode
  const [mode, setMode] = useState<EditorMode>(isNew ? 'edit' : 'read');
  const [fullscreen, setFullscreen] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [headings, setHeadings] = useState<RichMarkdownHeading[]>([]);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [readProgress, setReadProgress] = useState(0);

  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailAttempt, setDetailAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<LocalDraft | null>(null);

  const dirty = title !== savedSnapshot.title || content !== savedSnapshot.content;

  const toggleFullscreen = useCallback(() => {
    const el = scrollRef.current;
    const ratio = el && el.scrollHeight > el.clientHeight
      ? el.scrollTop / (el.scrollHeight - el.clientHeight)
      : 0;
    setFullscreen((prev) => !prev);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const next = scrollRef.current;
        if (next && next.scrollHeight > next.clientHeight) {
          next.scrollTop = ratio * (next.scrollHeight - next.clientHeight);
        }
      });
    });
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
  }, []);

  // Keyboard shortcuts: F enters/toggles fullscreen when not typing; Esc exits fullscreen
  useEffect(() => {
    if (!isNew && !activeNote) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (e.key === 'Escape' && fullscreen) {
        e.preventDefault();
        toggleFullscreen();
      } else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isNew, activeNote, fullscreen, toggleFullscreen]);

  useEffect(() => {
    if (isNew) {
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
    let cancelled = false;
    getAggregatedNote(id)
      .then((res) => {
        if (cancelled) return;
        if (res.note?.id !== id) throw new Error('笔记详情响应异常');
        const md = extractNoteMarkdown(res.note);
        setActiveNote(res.note);
        setTitle(res.note.title || '');
        setContent(md);
        setSavedSnapshot({ title: res.note.title || '', content: md });
        setTags(res.tags || []);
        setLinkedKbs(res.linked_knowledge?.links || []);
        const prevProg = getLocalReadProgress('note', id);
        setReadProgress(prevProg);
        saveLastRead({
          kind: 'note',
          id,
          title: res.note.title || '未命名笔记',
          url: `/notes/${id}`,
          progress: prevProg,
          updatedAt: Date.now(),
        });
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
        if (!cancelled) setDetailError(loadMessage('加载笔记详情失败', err));
      });
    return () => {
      cancelled = true;
    };
  }, [id, isNew, detailAttempt]);

  // Autosave local draft when dirty.
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => {
      try {
        const payload: LocalDraft = { title, content, savedAt: Date.now() };
        localStorage.setItem(draftKey(id), JSON.stringify(payload));
      } catch {
        // ignore
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [id, dirty, title, content]);

  const handleReaderScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    const ratio = max > 0 ? Math.max(0, Math.min(1, el.scrollTop / max)) : 1;
    setReadProgress(ratio);

    if (headings.length > 0) {
      let currentId = headings[0].id;
      const containerTop = el.getBoundingClientRect().top;
      for (const h of headings) {
        const node = el.querySelector(`#${CSS.escape(h.id)}`);
        if (node && node.getBoundingClientRect().top - containerTop <= 110) {
          currentId = h.id;
        }
      }
      setActiveHeadingId(currentId);
    }

    if (activeNote) {
      saveLastRead({
        kind: 'note',
        id: activeNote.id,
        title: title || activeNote.title || '未命名笔记',
        url: `/notes/${activeNote.id}`,
        progress: ratio,
        updatedAt: Date.now(),
      });
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = window.setTimeout(() => {
        void syncReadingProgressToServer('note', activeNote.id, ratio);
      }, 900);
    }
  };

  const jumpToHeading = (headingId: string) => {
    const node = scrollRef.current?.querySelector(`#${CSS.escape(headingId)}`);
    node?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setActiveHeadingId(headingId);
  };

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
      if (isNew) {
        const created = await createNote(title || '未命名笔记', content);
        clearDraft('new');
        await loadList();
        if (mounted.current) navigate(`/notes/${created.id}`, { replace: true });
        setNotice('笔记已创建');
      } else if (activeNote) {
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
      if (mounted.current) navigate('/notes', { replace: true });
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

  const noteVisibility = inferVisibility(activeNote?.access_grants);

  const handleChangeNoteVisibility = async (next: EditableVisibilityPreset) => {
    if (!activeNote) return;
    setAccessSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateNoteAccess(activeNote.id, buildAccessGrants(next));
      setActiveNote({ ...activeNote, ...updated, access_grants: updated.access_grants ?? buildAccessGrants(next) });
      setNotice(`笔记可见权限已更新为「${getVisibilityLabel(next)}」`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新笔记权限失败');
    } finally {
      setAccessSaving(false);
    }
  };

  const openCrossDomainPrompt = (kbId: string, mode: 'link' | 'sync') => {
    const kb = allKbs?.find((item) => item.id === kbId);
    setError(null);
    setCrossDomainPrompt({
      kbId,
      kbName: kb?.name || kbId,
      kbVisibility: inferVisibility(kb?.access_grants),
      mode,
    });
  };

  const handleLinkKb = async () => {
    if (!activeNote || !selectedKbId) return;
    setError(null);
    try {
      await linkNoteToKnowledge(activeNote.id, selectedKbId);
      setSelectedKbId('');
      await refreshLinks(activeNote.id);
      setNotice('已关联知识库');
    } catch (err) {
      if (isCrossDomainPermissionError(err)) {
        openCrossDomainPrompt(selectedKbId, 'link');
      } else {
        setError(err instanceof Error ? err.message : '关联知识库失败');
      }
    }
  };

  const handleSyncKb = async (kbId: string) => {
    if (!activeNote) return;
    setError(null);
    try {
      await syncNoteToKnowledge(activeNote.id, kbId);
      await refreshLinks(activeNote.id);
      setNotice('已同步至知识库');
    } catch (err) {
      if (isCrossDomainPermissionError(err)) {
        openCrossDomainPrompt(kbId, 'sync');
      } else {
        setError(err instanceof Error ? err.message : '同步失败');
      }
    }
  };

  const handleConfirmSnapshotCopy = async () => {
    if (!activeNote || !crossDomainPrompt) return;
    setCrossDomainBusy(true);
    setError(null);
    try {
      await syncNoteToKnowledge(activeNote.id, crossDomainPrompt.kbId, { confirmCopy: true });
      const kbName = crossDomainPrompt.kbName;
      setCrossDomainPrompt(null);
      setSelectedKbId('');
      await refreshLinks(activeNote.id);
      setNotice(`已将独立快照副本保存至「${kbName}」`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存快照副本失败');
    } finally {
      setCrossDomainBusy(false);
    }
  };

  const handleAlignAndLink = async () => {
    if (!activeNote || !crossDomainPrompt || crossDomainPrompt.kbVisibility === 'custom') return;
    setCrossDomainBusy(true);
    setError(null);
    try {
      const nextGrants = buildAccessGrants(crossDomainPrompt.kbVisibility);
      const updated = await updateNoteAccess(activeNote.id, nextGrants);
      setActiveNote({ ...activeNote, ...updated, access_grants: updated.access_grants ?? nextGrants });
      if (crossDomainPrompt.mode === 'link') {
        await linkNoteToKnowledge(activeNote.id, crossDomainPrompt.kbId);
        setSelectedKbId('');
      } else {
        await syncNoteToKnowledge(activeNote.id, crossDomainPrompt.kbId);
      }
      const modeLabel = crossDomainPrompt.mode === 'link' ? '建立关联' : '同步至知识库';
      setCrossDomainPrompt(null);
      await refreshLinks(activeNote.id);
      setNotice(`已对齐权限并${modeLabel}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '对齐权限并关联失败');
    } finally {
      setCrossDomainBusy(false);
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

  const wordCount = useMemo(() => countReadableWords(content), [content]);
  const backLink = (
    <Link to="/notes" className="wb-btn wb-btn-ghost p-1.5" aria-label="返回列表">
      <ArrowLeft className="h-4 w-4" />
    </Link>
  );
  if (!isNew && (!activeNote || detailError)) {
    return (
      <section className="min-w-0 flex-1 space-y-3 overflow-y-auto p-3">
        {backLink}
        {detailError ? (
          <LoadError message={detailError} label="重试加载笔记详情" onRetry={() => {
            setDetailError(null);
            setDetailAttempt((attempt) => attempt + 1);
          }} />
        ) : <LoadingState label="展开纸页…" />}
      </section>
    );
  }

  return (
    <>
      <section
        className={
          fullscreen
            ? 'fixed inset-0 z-50 flex flex-col overflow-hidden'
            : 'flex min-w-0 flex-1 flex-col overflow-hidden'
        }
        style={{ backgroundColor: 'var(--wb-surface)' }}
      >
            {/* Reading Progress Hairline */}
            {mode === 'read' && (
              <div className="h-[2px] w-full shrink-0" style={{ backgroundColor: 'var(--wb-border)' }}>
                <div className="wb-progress-bar" style={{ width: `${Math.round(readProgress * 100)}%` }} />
              </div>
            )}

            {/* Compact Studio Toolbar */}
            <header
              className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 md:px-5"
              style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
            >
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                {backLink}
                {!fullscreen && (
                    <button
                      type="button"
                      onClick={() => setListOpen((v) => !v)}
                      className="wb-btn wb-btn-ghost hidden p-1.5 md:inline-flex"
                      title={listOpen ? '收起笔记列表' : '展开笔记列表'}
                      aria-label={listOpen ? '收起笔记列表' : '展开笔记列表'}
                    >
                      <PanelLeft className="h-4 w-4" />
                    </button>
                )}
                {mode === 'read' ? (
                  <span className="wb-serif truncate text-sm font-semibold md:text-base">{title || '未命名笔记'}</span>
                ) : (
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="笔记标题…"
                    className="wb-serif min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none md:text-base"
                    style={{ color: 'var(--wb-ink)' }}
                  />
                )}
                {dirty && <Badge tone="warn">未保存</Badge>}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {mode === 'read' ? (
                  <button
                    type="button"
                    onClick={() => setMode('edit')}
                    className="wb-btn wb-btn-secondary wb-btn-sm"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    编辑
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const nextMode = mode === 'split' ? 'edit' : 'split';
                        setMode(nextMode);
                        if (nextMode === 'split' && window.innerWidth < 1440) {
                          setListOpen(false);
                        }
                      }}
                      className="wb-btn wb-btn-secondary wb-btn-sm hidden md:inline-flex"
                    >
                      {mode === 'split' ? '单栏编辑' : '分栏预览'}
                    </button>
                    {activeNote && (
                      <button
                        type="button"
                        onClick={() => setMode('read')}
                        className="wb-btn wb-btn-secondary wb-btn-sm"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        阅读
                      </button>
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
                  </>
                )}

                {headings.length > 0 && mode !== 'edit' && (
                  <button
                    type="button"
                    onClick={() => setTocOpen((v) => !v)}
                    className="wb-btn wb-btn-secondary wb-btn-sm"
                    title="文档目录大纲"
                  >
                    <ListTree className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">大纲</span>
                  </button>
                )}

                <ReadingPopover compact />

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="wb-btn wb-btn-secondary wb-btn-sm"
                  title={fullscreen ? '退出全屏 (Esc)' : '全屏沉浸阅读 (F)'}
                  aria-label={fullscreen ? '退出全屏' : '全屏沉浸阅读'}
                >
                  {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                  <span className="hidden sm:inline">{fullscreen ? '退出' : '全屏'}</span>
                </button>

                {!fullscreen && activeNote && (
                  <>
                    <button
                      type="button"
                      onClick={() => setLinkDrawerOpen((v) => !v)}
                      className="wb-btn wb-btn-ghost p-1.5"
                      title="知识库关联"
                      aria-label="知识库关联"
                    >
                      <BookOpen className="h-4 w-4" />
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
              </div>
            </header>

            {/* Alerts & Draft Recovery */}
            {(error || notice || pendingDraft) && (
              <div className="space-y-2 px-4 pt-2">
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
                      检测到未保存草稿（{formatRelativeTime(pendingDraft.savedAt)}）
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="font-semibold underline"
                        onClick={() => {
                          setTitle(pendingDraft.title);
                          setContent(pendingDraft.content);
                          setPendingDraft(null);
                          setMode('edit');
                        }}
                      >
                        恢复并编辑
                      </button>
                      <button type="button" className="underline opacity-85" onClick={() => clearDraft(id)}>
                        丢弃
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Knowledge Link Drawer */}
            {!fullscreen && linkDrawerOpen && activeNote && (
              <div
                className="border-b px-4 py-3 text-xs"
                style={{ backgroundColor: 'var(--wb-surface-subtle)', borderColor: 'var(--wb-border)' }}
              >
                {kbError ? (
                  <LoadError message={kbError} label="重试加载知识库" onRetry={() => setKbError(null)} />
                ) : !allKbs ? (
                  <LoadingState label="加载知识库…" />
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">关联知识库：</span>
                    <select className="wb-input w-auto py-1 text-xs" value={selectedKbId} onChange={(e) => setSelectedKbId(e.target.value)}>
                      <option value="">选择知识库…</option>
                      {allKbs.map((kb) => (
                        <option key={kb.id} value={kb.id}>
                          {kb.name}（{getVisibilityLabel(inferVisibility(kb.access_grants))}）
                        </option>
                      ))}
                    </select>
                    <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" onClick={() => void handleLinkKb()} disabled={!selectedKbId}>
                      建立关联
                    </button>
                    <div className="ml-auto flex items-center gap-1.5">
                      <span style={{ color: 'var(--wb-ink-muted)' }}>当前笔记权限：</span>
                      <select
                        aria-label="笔记可见权限"
                        className="wb-input w-auto py-1 text-xs"
                        value={noteVisibility}
                        disabled={accessSaving}
                        onChange={(e) => {
                          const val = e.target.value as EditableVisibilityPreset;
                          if (val === 'private' || val === 'public_read' || val === 'public_write') {
                            void handleChangeNoteVisibility(val);
                          }
                        }}
                      >
                        <option value="private">私有</option>
                        <option value="public_read">全员可读</option>
                        <option value="public_write">全员可读写</option>
                        {noteVisibility === 'custom' && <option value="custom" disabled>自定义权限</option>}
                      </select>
                    </div>
                  </div>
                )}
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
                        <button type="button" disabled={!allKbs} onClick={() => void handleSyncKb(lk.knowledge_id)} title="同步到知识库">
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

            {/* Markdown Formatting Bar (edit / split only) */}
            {mode !== 'read' && (
              <div
                className="flex shrink-0 flex-wrap items-center gap-1 border-b px-3 py-1.5 md:px-5"
                style={{ backgroundColor: 'var(--wb-surface-subtle)', borderColor: 'var(--wb-border)' }}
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
                <span className="ml-auto text-[11px] tabular-nums" style={{ color: 'var(--wb-ink-muted)' }}>
                  {wordCount} 字
                </span>
              </div>
            )}

            {/* Main Body + Optional TOC Rail */}
            <div className="relative flex min-h-0 flex-1 overflow-hidden">
              {mode === 'read' ? (
                <div
                  ref={scrollRef}
                  onScroll={handleReaderScroll}
                  className="relative flex-1 overflow-y-auto px-5 py-8 md:px-10 md:py-12"
                  style={{ backgroundColor: 'var(--wb-surface)' }}
                >
                  <ReadingBookmarkRibbon />
                  <article className="mx-auto w-full min-w-0" style={{ maxWidth: 'var(--wb-read-measure)' }}>
                    <h1 className="wb-serif mb-4 break-words text-2xl font-bold leading-tight [overflow-wrap:anywhere] sm:text-3xl md:text-[2.1rem]">
                      {title || '未命名笔记'}
                    </h1>
                    <div className="mb-8 flex flex-wrap items-center gap-x-3 gap-y-2 border-b pb-4 text-xs" style={{ borderColor: 'var(--wb-border)', color: 'var(--wb-ink-muted)' }}>
                      {activeNote?.updated_at && <span>更新于 {formatRelativeTime(activeNote.updated_at)}</span>}
                      <span className="tabular-nums">{wordCount} 字</span>
                      {tags.map((t) => (
                        <span
                          key={t.id || t.name}
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
                          style={{ backgroundColor: 'var(--wb-surface-subtle)', color: 'var(--wb-ink-secondary)' }}
                        >
                          <Tag className="h-2.5 w-2.5" />
                          {t.name}
                          <button type="button" onClick={() => void handleRemoveTag(t.name)} aria-label={`移除标签 ${t.name}`}>
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </span>
                      ))}
                      {activeNote && (
                        <form onSubmit={(e) => void handleAddTag(e)} className="inline-flex">
                          <input
                            type="text"
                            value={tagInput}
                            onChange={(e) => setTagInput(e.target.value)}
                            placeholder="+ 标签"
                            className="w-20 rounded border bg-transparent px-1.5 py-0.5 text-[11px] outline-none"
                            style={{ borderColor: 'var(--wb-border)', color: 'var(--wb-ink)' }}
                          />
                        </form>
                      )}
                    </div>
                    {content.trim() ? (
                      <>
                        <MarkdownView content={content} onHeadingsChange={setHeadings} />
                        <ThemeOrnamentDivider preset={preset} />
                      </>
                    ) : (
                      <p className="py-10 text-center text-sm" style={{ color: 'var(--wb-ink-muted)' }}>
                        这一页还是空白，点击右上角「编辑」开始书写。
                      </p>
                    )}
                  </article>
                </div>
              ) : (
                <div
                  className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden"
                  style={mode === 'split' ? { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' } : undefined}
                >
                  <div className="flex min-h-0 justify-center overflow-y-auto border-r" style={{ borderColor: mode === 'split' ? 'var(--wb-border)' : 'transparent', backgroundColor: 'var(--wb-surface)' }}>
                    <textarea
                      ref={textareaRef}
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      placeholder="使用 Markdown 或 $LaTeX$ 开始写作…"
                      className="h-full min-h-[420px] w-full resize-none bg-transparent px-5 py-6 outline-none md:px-10 md:py-8"
                      style={{
                        maxWidth: mode === 'edit' ? 'var(--wb-read-measure)' : 'none',
                        color: 'var(--wb-ink)',
                        fontFamily: mode === 'split' ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : 'var(--wb-read-font)',
                        fontSize: mode === 'split' ? '14px' : 'var(--wb-read-size)',
                        lineHeight: 'var(--wb-read-lh)',
                      }}
                    />
                  </div>
                  {mode === 'split' && (
                    <div ref={scrollRef} className="min-h-0 overflow-y-auto px-6 py-8" style={{ backgroundColor: 'var(--wb-surface)' }}>
                      {content.trim() ? (
                        <MarkdownView content={content} onHeadingsChange={setHeadings} />
                      ) : (
                        <p className="text-sm" style={{ color: 'var(--wb-ink-muted)' }}>暂无预览内容</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Collapsible TOC Drawer */}
              {tocOpen && mode !== 'edit' && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-black/25 lg:hidden"
                    onClick={() => setTocOpen(false)}
                    aria-hidden="true"
                  />
                  <aside
                    className="fixed inset-y-0 right-0 z-50 flex w-64 flex-col border-l p-4 shadow-xl lg:static lg:z-auto lg:shadow-none"
                    style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-semibold">本页大纲</span>
                      <button type="button" onClick={() => setTocOpen(false)} className="wb-btn wb-btn-ghost p-1" aria-label="关闭大纲">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex-1 overflow-y-auto">
                      <TableOfContents headings={headings} activeId={activeHeadingId} onSelect={jumpToHeading} />
                    </div>
                  </aside>
                </>
              )}
            </div>
      </section>

      <Modal
        open={Boolean(crossDomainPrompt)}
        title="权限不一致，无法直接持续关联"
        onClose={() => !crossDomainBusy && setCrossDomainPrompt(null)}
      >
        {crossDomainPrompt && (
          <div className="space-y-4 text-sm">
            <p style={{ color: 'var(--wb-ink-secondary)' }}>
              当前笔记权限为「<strong>{getVisibilityLabel(noteVisibility)}</strong>」，
              目标知识库「<strong>{crossDomainPrompt.kbName}</strong>」权限为「
              <strong>{getVisibilityLabel(crossDomainPrompt.kbVisibility)}</strong>」。
              为避免意外泄露内容，系统不允许跨权限域直接建立持续关联。
            </p>
            <p className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
              你可以仅保存一份独立快照副本到该知识库，或将当前笔记权限对齐后继续。
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                className="wb-btn wb-btn-ghost wb-btn-sm"
                disabled={crossDomainBusy}
                onClick={() => setCrossDomainPrompt(null)}
              >
                取消
              </button>
              {crossDomainPrompt.kbVisibility !== 'custom' && (
                <button
                  type="button"
                  className="wb-btn wb-btn-secondary wb-btn-sm"
                  disabled={crossDomainBusy}
                  onClick={() => void handleAlignAndLink()}
                >
                  对齐笔记权限为「{getVisibilityLabel(crossDomainPrompt.kbVisibility)}」并继续
                </button>
              )}
              <button
                type="button"
                className="wb-btn wb-btn-primary wb-btn-sm"
                disabled={crossDomainBusy}
                onClick={() => void handleConfirmSnapshotCopy()}
              >
                {crossDomainBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                保存独立快照副本
              </button>
            </div>
          </div>
        )}
      </Modal>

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
    </>
  );
}
