import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Folder,
  FolderPlus,
  FileText,
  Upload,
  Download,
  Save,
  Trash2,
  History,
  Activity,
  Search,
  PanelRight,
  PanelLeft,
  Maximize2,
  Minimize2,
  ListTree,
  Loader2,
  X,
  Edit3,
  Eye,
  Bold,
  Italic,
  Heading2,
  List,
  Quote,
  Code,
} from 'lucide-react';
import {
  createDirectory,
  deleteDirectory,
  getDocumentVersion,
  getDocumentVersions,
  getDocumentsHealth,
  getFileContentUrl,
  getFileExtractedContent,
  getFilePreviewUrl,
  getKnowledgeBase,
  getKnowledgeDocument,
  getKnowledgeExportUrl,
  getLinkedNotes,
  listAllKnowledgeFiles,
  listKnowledgeFiles,
  moveKnowledgeFile,
  queryKnowledgeCollection,
  removeKnowledgeFile,
  renameDirectory,
  updateKnowledgeAccess,
  updateKnowledgeDocument,
  uploadAndAddFile,
} from '../api/knowledge';
import type {
  KnowledgeBaseItem,
  KnowledgeDirectory,
  KnowledgeDocumentVersion,
  KnowledgeFileItem,
} from '../api/types';
import { formatBytes, formatDateTime, formatDocVersionLabel, type RichMarkdownHeading } from '../lib/format';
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
  type EditableVisibilityPreset,
} from '../lib/access';
import { MarkdownView } from '../components/MarkdownView';
import { DiffViewer } from '../components/DiffViewer';
import { TableOfContents } from '../components/TableOfContents';
import { ReadingPopover } from '../components/ReadingPopover';
import { ImageLightbox } from '../components/ImageLightbox';
import { ReadingBookmarkRibbon, ThemeOrnamentDivider } from '../components/ThemeArtwork';
import { useTheme } from '../context/ThemeContext';

type InspectorTab = 'toc' | 'versions' | 'health' | 'search';

function getFileName(file: KnowledgeFileItem): string {
  return file.filename || file.name || file.meta?.name || file.id;
}

function getFileDirId(file: KnowledgeFileItem): string | null {
  return file.directory_id ?? file.meta?.directory_id ?? null;
}

function isMarkdownFile(name: string): boolean {
  return /\.(md|markdown|txt)$/i.test(name);
}

function isImageFile(name: string): boolean {
  return /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(name);
}

function isPdfFile(name: string): boolean {
  return /\.pdf$/i.test(name);
}

function isPptFile(name: string): boolean {
  return /\.(ppt|pptx)$/i.test(name);
}

export function KnowledgeDetailPage() {
  const { id } = useParams<{ id: string }>();
  if (!id) return <Link to="/workspace/knowledge">缺少知识库 ID，返回知识库列表</Link>;
  return <KnowledgeDetail key={id} id={id} />;
}

function KnowledgeDetail({ id }: { id: string }) {
  const { preset } = useTheme();
  const [searchParams, setSearchParams] = useSearchParams();
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const docTextareaRef = useRef<HTMLTextAreaElement>(null);
  const syncTimerRef = useRef<number | null>(null);
  const loadedSubdirParentsRef = useRef<Set<string>>(new Set());

  const [kb, setKb] = useState<KnowledgeBaseItem | null>(null);
  const [files, setFiles] = useState<KnowledgeFileItem[]>([]);
  const [totalFiles, setTotalFiles] = useState(0);
  const [directories, setDirectories] = useState<KnowledgeDirectory[]>([]);
  const [activeDirId, setActiveDirId] = useState<string | null>(null);
  const [fileQuery, setFileQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeFileId = searchParams.get('file');
  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) || null,
    [files, activeFileId],
  );

  // Reading-first layout: tree toggleable, inspector closed by default to maximize reading area
  const [treeOpen, setTreeOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('toc');
  const [fullscreen, setFullscreen] = useState(false);
  const [zenTocOpen, setZenTocOpen] = useState(false);
  const [headings, setHeadings] = useState<RichMarkdownHeading[]>([]);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [readProgress, setReadProgress] = useState(0);
  const [imageZoom, setImageZoom] = useState<string | null>(null);

  // Document viewer/editor state
  const [docLoading, setDocLoading] = useState(false);
  const [docContent, setDocContent] = useState('');
  const [docSavedContent, setDocSavedContent] = useState('');
  const [docVersion, setDocVersion] = useState<number | string | undefined>(undefined);
  const [docEditable, setDocEditable] = useState(false);
  const [docEditMode, setDocEditMode] = useState(false);
  const [docSplitMode, setDocSplitMode] = useState(false);
  const [docSaving, setDocSaving] = useState(false);

  // Versions / Health / RAG state
  const [versions, setVersions] = useState<KnowledgeDocumentVersion[]>([]);
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const [compareContent, setCompareContent] = useState<string | null>(null);
  const [healthData, setHealthData] = useState<Record<string, unknown> | null>(null);
  const [linkedNotes, setLinkedNotes] = useState<Array<{ id: string; title: string; state?: string }>>([]);
  const [ragQuery, setRagQuery] = useState('');
  const [ragResults, setRagResults] = useState<Array<{ text: string; score?: number; source?: string }>>([]);
  const [ragLoading, setRagLoading] = useState(false);

  // Modals
  const [dirModalOpen, setDirModalOpen] = useState(false);
  const [dirModalName, setDirModalName] = useState('');
  const [editingDir, setEditingDir] = useState<KnowledgeDirectory | null>(null);
  const [deleteFileTarget, setDeleteFileTarget] = useState<KnowledgeFileItem | null>(null);
  const [uploading, setUploading] = useState(false);
  const [accessSaving, setAccessSaving] = useState(false);
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);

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
    return () => {
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!fullscreen) setZenTocOpen(false);
  }, [fullscreen]);

  const insertDocSnippet = (before: string, after = '') => {
    const el = docTextareaRef.current;
    if (!el) {
      setDocContent((prev) => `${prev}${before}${after}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = docContent.slice(start, end);
    const next = docContent.slice(0, start) + before + selected + after + docContent.slice(end);
    setDocContent(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  useEffect(() => {
    if (!activeFile) return;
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
  }, [activeFile, fullscreen, toggleFullscreen]);

  const mergeDirectories = useCallback((existing: KnowledgeDirectory[], incoming: KnowledgeDirectory[]) => {
    if (incoming.length === 0) return existing;
    const map = new Map<string, KnowledgeDirectory>();
    for (const d of existing) map.set(d.id, d);
    for (const d of incoming) {
      if (!map.has(d.id)) map.set(d.id, d);
    }
    return Array.from(map.values());
  }, []);

  const baseRequest = useRef(0);
  const [baseError, setBaseError] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [docRetry, setDocRetry] = useState(0);
  const loadBase = useCallback(async () => {
    const current = ++baseRequest.current;
    setBaseError(null);
    setLoading(true);
    loadedSubdirParentsRef.current.clear();
    try {
      const [kbRes, filesRes] = await Promise.all([
        getKnowledgeBase(id),
        listAllKnowledgeFiles(id),
      ]);
      if (current !== baseRequest.current) return;
      const loadedFiles = filesRes.items || kbRes.files || [];
      setKb(kbRes);
      setFiles(loadedFiles);
      setTotalFiles(
        typeof filesRes.total === 'number'
          ? Math.max(filesRes.total, loadedFiles.length)
          : loadedFiles.length,
      );

      let dirs = mergeDirectories([], filesRes.directories || kbRes.directories || []);
      const dirIds = new Set(dirs.map((d) => d.id));
      const missingDirs: KnowledgeDirectory[] = [];
      for (const f of loadedFiles) {
        const fid = getFileDirId(f);
        if (fid && !dirIds.has(fid)) {
          dirIds.add(fid);
          const segments = (f.directory_path || '').split('/').filter(Boolean);
          missingDirs.push({
            id: fid,
            name: segments[segments.length - 1] || fid,
            parent_id: null,
          });
        }
      }
      if (missingDirs.length > 0) {
        dirs = mergeDirectories(dirs, missingDirs);
      }
      setDirectories(dirs);
    } catch (err) {
      if (current === baseRequest.current) setBaseError((err instanceof Error && err.message) || '加载知识库失败');
    } finally {
      if (current === baseRequest.current) setLoading(false);
    }
  }, [id, mergeDirectories]);

  useEffect(() => {
    void loadBase();
    return () => { baseRequest.current++; };
  }, [loadBase]);

  const handleSelectDir = useCallback(
    (dirId: string | null) => {
      setActiveDirId(dirId);
      if (!id || !dirId || loadedSubdirParentsRef.current.has(dirId)) return;
      loadedSubdirParentsRef.current.add(dirId);
      const current = baseRequest.current;
      listKnowledgeFiles(id, 1, dirId)
        .then((res) => {
          if (current !== baseRequest.current) return;
          const children = Array.isArray(res.directories) ? res.directories : [];
          if (children.length > 0) {
            setDirectories((prev) => mergeDirectories(prev, children));
          }
        })
        .catch(() => {
          if (current === baseRequest.current) loadedSubdirParentsRef.current.delete(dirId);
        });
    },
    [id, mergeDirectories],
  );

  const documentRequest = useRef(0);
  const versionsRequest = useRef(0);
  const comparisonRequest = useRef(0);
  const activeName = activeFile ? getFileName(activeFile) : '';
  useEffect(() => {
    documentRequest.current++;
    comparisonRequest.current++;
    setDocSaving(false);
    setDocError(null);
    setDocLoading(false);
    setDocContent('');
    setDocSavedContent('');
    setDocVersion(undefined);
    setDocEditable(false);
    setDocEditMode(false);
    setVersions([]);
    setSelectedVersion(null);
    setCompareContent(null);
    setHeadings([]);
    setActiveHeadingId(null);
    if (!activeFileId || !activeName) return;
    const name = activeName;
    const prevProg = getLocalReadProgress('file', activeFileId);
    setReadProgress(prevProg);
    saveLastRead({
      kind: 'knowledge_file',
      id: activeFileId,
      knowledgeId: id,
      title: name,
      url: `/workspace/knowledge/${id}?file=${encodeURIComponent(activeFileId)}`,
      progress: prevProg,
      updatedAt: Date.now(),
    });

    if (isImageFile(name) || isPdfFile(name)) return;
    let cancelled = false;
    setDocLoading(true);
    getKnowledgeDocument(id, activeFileId)
      .then((doc) => {
        if (cancelled) return;
        const text = typeof doc.content === 'string' ? doc.content : '';
        setDocContent(text);
        setDocSavedContent(text);
        setDocVersion(doc.version);
        setDocEditable(doc.editable !== false && isMarkdownFile(name));
        setDocEditMode(false);
      })
      .catch(async () => {
        if (cancelled) return;
        try {
          const extracted = await getFileExtractedContent(activeFileId);
          if (cancelled) return;
          setDocContent(extracted.content || '');
          setDocSavedContent(extracted.content || '');
          setDocVersion(undefined);
          setDocEditable(false);
          setDocEditMode(false);
        } catch (err2) {
          if (!cancelled) setDocError((err2 instanceof Error && err2.message) || '无法读取文件内容');
        }
      })
      .finally(() => {
        if (!cancelled) setDocLoading(false);
      });

    const versionsId = ++versionsRequest.current;
    getDocumentVersions(id, activeFileId)
      .then((list) => {
        if (!cancelled && versionsId === versionsRequest.current) setVersions(list);
      })
      .catch(() => {
        if (!cancelled && versionsId === versionsRequest.current) setVersions([]);
      });

    return () => {
      cancelled = true;
      documentRequest.current++;
      comparisonRequest.current++;
    };
  }, [id, activeFileId, activeName, docRetry]);

  useEffect(() => {
    if (!id || !inspectorOpen || inspectorTab !== 'health') return;
    getDocumentsHealth(id).then(setHealthData).catch(() => setHealthData(null));
    getLinkedNotes(id).then(setLinkedNotes).catch(() => setLinkedNotes([]));
  }, [id, inspectorOpen, inspectorTab]);

  const handleReaderScroll = () => {
    const el = scrollRef.current;
    if (!el || !id || !activeFile) return;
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

    saveLastRead({
      kind: 'knowledge_file',
      id: activeFile.id,
      knowledgeId: id,
      title: getFileName(activeFile),
      url: `/workspace/knowledge/${id}?file=${encodeURIComponent(activeFile.id)}`,
      progress: ratio,
      updatedAt: Date.now(),
    });
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      void syncReadingProgressToServer('file', activeFile.id, ratio);
    }, 900);
  };

  const jumpToHeading = (headingId: string) => {
    const node = scrollRef.current?.querySelector(`#${CSS.escape(headingId)}`);
    node?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setActiveHeadingId(headingId);
  };

  const dirChildrenMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const d of directories) {
      if (!d.parent_id) continue;
      const list = map.get(d.parent_id) || [];
      list.push(d.id);
      map.set(d.parent_id, list);
    }
    return map;
  }, [directories]);

  const getDescendantDirIds = useCallback(
    (rootId: string): Set<string> => {
      const result = new Set<string>([rootId]);
      const stack = [rootId];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        const kids = dirChildrenMap.get(cur);
        if (!kids) continue;
        for (const kid of kids) {
          if (!result.has(kid)) {
            result.add(kid);
            stack.push(kid);
          }
        }
      }
      return result;
    },
    [dirChildrenMap],
  );

  const dirFileCounts = useMemo(() => {
    const directCounts = new Map<string, number>();
    for (const f of files) {
      const fid = getFileDirId(f);
      if (fid) directCounts.set(fid, (directCounts.get(fid) || 0) + 1);
    }
    const counts = new Map<string, number>();
    for (const d of directories) {
      let sum = 0;
      for (const did of getDescendantDirIds(d.id)) {
        sum += directCounts.get(did) || 0;
      }
      counts.set(d.id, sum);
    }
    return counts;
  }, [files, directories, getDescendantDirIds]);

  const orderedDirectories = useMemo(() => {
    const dirIdSet = new Set(directories.map((d) => d.id));
    const byParent = new Map<string | null, KnowledgeDirectory[]>();
    for (const d of directories) {
      const parentKey = d.parent_id && dirIdSet.has(d.parent_id) ? d.parent_id : null;
      const list = byParent.get(parentKey) || [];
      list.push(d);
      byParent.set(parentKey, list);
    }
    const out: Array<{ dir: KnowledgeDirectory; depth: number }> = [];
    const visited = new Set<string>();
    const walk = (parentId: string | null, depth: number) => {
      const nodes = byParent.get(parentId) || [];
      for (const node of nodes) {
        if (visited.has(node.id)) continue;
        visited.add(node.id);
        out.push({ dir: node, depth });
        walk(node.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [directories]);

  const visibleFiles = useMemo(() => {
    let list = files;
    if (activeDirId !== null) {
      const allowedDirs = getDescendantDirIds(activeDirId);
      list = list.filter((f) => {
        const fid = getFileDirId(f);
        return fid !== null && allowedDirs.has(fid);
      });
    }
    const q = fileQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (f) =>
          getFileName(f).toLowerCase().includes(q) ||
          (f.directory_path || '').toLowerCase().includes(q),
      );
    }
    return list;
  }, [files, activeDirId, fileQuery, getDescendantDirIds]);

  const selectFile = (fileId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('file', fileId);
    setSearchParams(next);
    setMobileTreeOpen(false);
  };

  const backToFilesMobile = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('file');
    setSearchParams(next);
  };

  const handleSaveDoc = async () => {
    if (!id || !activeFileId) return;
    const current = documentRequest.current;
    setDocSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateKnowledgeDocument(
        id,
        activeFileId,
        docContent,
        typeof docVersion === 'number' ? docVersion : undefined,
      );
      if (current !== documentRequest.current) return;
      setDocSavedContent(docContent);
      setDocVersion(updated.version);
      setDocEditMode(false);
      setNotice('文档已保存并生成新版本');
      const versionsId = ++versionsRequest.current;
      void getDocumentVersions(id, activeFileId).then((list) => {
        if (current === documentRequest.current && versionsId === versionsRequest.current) setVersions(list);
      }).catch(() => {
        if (current === documentRequest.current && versionsId === versionsRequest.current) setVersions([]);
      });
    } catch (err) {
      if (current === documentRequest.current) setError(err instanceof Error ? err.message : '保存文档失败');
    } finally {
      if (current === documentRequest.current) setDocSaving(false);
    }
  };

  const handleLoadVersion = async (ver: number) => {
    if (!id || !activeFileId) return;
    const current = ++comparisonRequest.current;
    setCompareContent(null);
    setSelectedVersion(ver);
    try {
      const detail = await getDocumentVersion(id, activeFileId, ver);
      if (current !== comparisonRequest.current) return;
      setCompareContent(typeof detail.content === 'string' ? detail.content : '');
    } catch (err) {
      if (current === comparisonRequest.current) setError(err instanceof Error ? err.message : '读取版本内容失败');
    }
  };

  const handleUpload = async (fileList: FileList | null) => {
    if (!id || !fileList || fileList.length === 0) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      for (const file of Array.from(fileList)) {
        await uploadAndAddFile(id, file, activeDirId);
      }
      await loadBase();
      setNotice(`已上传 ${fileList.length} 个文件`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传文件失败');
    } finally {
      setUploading(false);
    }
  };

  const handleSaveDir = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !dirModalName.trim()) return;
    try {
      if (editingDir) {
        await renameDirectory(id, editingDir.id, dirModalName);
      } else {
        await createDirectory(id, dirModalName, activeDirId);
      }
      setDirModalOpen(false);
      setDirModalName('');
      setEditingDir(null);
      await loadBase();
    } catch (err) {
      setError(err instanceof Error ? err.message : '目录操作失败');
    }
  };

  const handleDeleteDir = async (dirId: string) => {
    if (!id) return;
    try {
      await deleteDirectory(id, dirId);
      if (activeDirId === dirId) setActiveDirId(null);
      await loadBase();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除目录失败');
    }
  };

  const handleMoveFile = async (fileId: string, dirId: string) => {
    if (!id) return;
    try {
      await moveKnowledgeFile(id, fileId, dirId === '__root__' ? null : dirId);
      await loadBase();
    } catch (err) {
      setError(err instanceof Error ? err.message : '移动文件失败');
    }
  };

  const handleRemoveFile = async () => {
    if (!id || !deleteFileTarget) return;
    try {
      await removeKnowledgeFile(id, deleteFileTarget.id);
      if (activeFileId === deleteFileTarget.id) backToFilesMobile();
      setDeleteFileTarget(null);
      await loadBase();
    } catch (err) {
      setError(err instanceof Error ? err.message : '移除文件失败');
    }
  };

  const handleRagSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !ragQuery.trim()) return;
    setRagLoading(true);
    setError(null);
    try {
      const res = await queryKnowledgeCollection(id, ragQuery.trim(), 6);
      const docs = res.documents?.[0] || [];
      const metas = res.metadatas?.[0] || [];
      const dists = res.distances?.[0] || [];
      setRagResults(
        docs.map((text, idx) => ({
          text,
          score: typeof dists[idx] === 'number' ? dists[idx] : undefined,
          source: String(metas[idx]?.name || metas[idx]?.source || ''),
        })),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '检索测试失败');
    } finally {
      setRagLoading(false);
    }
  };

  const handleChangeKbVisibility = async (next: EditableVisibilityPreset) => {
    if (!id || !kb) return;
    setAccessSaving(true);
    setError(null);
    setNotice(null);
    try {
      const nextGrants = buildAccessGrants(next);
      const updated = await updateKnowledgeAccess(id, nextGrants);
      setKb({ ...kb, ...updated, access_grants: updated.access_grants ?? nextGrants });
      setNotice(`知识库可见权限已更新为「${getVisibilityLabel(next)}」`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新知识库权限失败');
    } finally {
      setAccessSaving(false);
    }
  };

  if (loading && !kb) return <LoadingState label="加载知识库…" />;
  const baseFailure = baseError && (
    <div className="space-y-2 p-4">
      <ErrorBanner message={baseError} />
      <button type="button" className="wb-btn wb-btn-secondary" onClick={() => void loadBase()}>重试加载知识库</button>
    </div>
  );
  if (!kb) return baseFailure;

  const kbVisibility = inferVisibility(kb?.access_grants);
  const dirty = docContent !== docSavedContent;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {baseFailure}
      {/* Knowledge Header (hidden in fullscreen) */}
      {!fullscreen && (
        <header
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 md:px-4"
          style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            {activeFile ? (
              <button
                type="button"
                className="wb-btn wb-btn-ghost p-1.5 md:hidden"
                onClick={backToFilesMobile}
                aria-label="返回文件列表"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            ) : (
              <Link to="/workspace/knowledge" className="wb-btn wb-btn-ghost p-1.5 md:hidden" aria-label="返回知识库列表">
                <ArrowLeft className="h-4 w-4" />
              </Link>
            )}
            <Link to="/workspace/knowledge" className="wb-btn wb-btn-ghost hidden p-1.5 md:inline-flex" aria-label="返回知识库列表">
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => setTreeOpen((v) => !v)}
              className="wb-btn wb-btn-ghost hidden p-1.5 md:inline-flex"
              title={treeOpen ? '收起目录树' : '展开目录树'}
              aria-label={treeOpen ? '收起目录树' : '展开目录树'}
            >
              <PanelLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="wb-serif truncate text-sm font-semibold md:text-base">{kb?.name || '知识库'}</h1>
              {kb?.description && (
                <p className="hidden truncate text-xs lg:block" style={{ color: 'var(--wb-ink-muted)' }}>
                  {kb.description}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="wb-btn wb-btn-secondary wb-btn-sm md:hidden"
              onClick={() => setMobileTreeOpen((v) => !v)}
            >
              <Folder className="h-3.5 w-3.5" />
              文件 ({totalFiles})
            </button>
            {id && (
              <select
                aria-label="知识库可见权限"
                className="wb-input w-auto py-1 text-xs"
                value={kbVisibility}
                disabled={accessSaving}
                onChange={(e) => {
                  const val = e.target.value as EditableVisibilityPreset;
                  if (val === 'private' || val === 'public_read' || val === 'public_write') {
                    void handleChangeKbVisibility(val);
                  }
                }}
              >
                <option value="private">私有</option>
                <option value="public_read">全员可读</option>
                <option value="public_write">全员可读写</option>
                {kbVisibility === 'custom' && <option value="custom" disabled>自定义权限</option>}
              </select>
            )}
            <button
              type="button"
              className="wb-btn wb-btn-secondary wb-btn-sm"
              onClick={() => uploadInputRef.current?.click()}
              disabled={uploading}
            >
              {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">上传</span>
            </button>
            <input
              ref={uploadInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleUpload(e.target.files);
                e.target.value = '';
              }}
            />
            {id && (
              <a href={getKnowledgeExportUrl(id)} download className="wb-btn wb-btn-ghost wb-btn-sm" title="导出 ZIP">
                <Download className="h-3.5 w-3.5" />
              </a>
            )}
            <ReadingPopover compact />
            <button
              type="button"
              className="wb-btn wb-btn-secondary wb-btn-sm"
              onClick={() => {
                setInspectorOpen((v) => {
                  const next = !v;
                  if (next && window.innerWidth < 1440) setTreeOpen(false);
                  return next;
                });
              }}
              title="切换右侧大纲与版本检查器"
            >
              <PanelRight className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">工具栏</span>
            </button>
          </div>
        </header>
      )}

      {!fullscreen && (error || notice) && (
        <div className="space-y-1.5 px-4 pt-2">
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
          {notice && (
            <div
              className="flex items-center justify-between rounded-lg px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--wb-ok-bg)', color: 'var(--wb-ok-ink)' }}
            >
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice(null)} aria-label="关闭"><X className="h-3.5 w-3.5" /></button>
            </div>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Directory & Files Tree */}
        {!fullscreen && (treeOpen || mobileTreeOpen) && (
          <aside
            className={`${mobileTreeOpen ? 'fixed inset-0 z-40 flex w-72 shadow-xl' : activeFile ? 'hidden md:flex' : 'flex'} shrink-0 flex-col border-r md:static md:w-64 lg:w-72`}
            style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
          >
            <div className="flex items-center justify-between border-b px-3 py-2" style={{ borderColor: 'var(--wb-border)' }}>
              <span className="text-xs font-semibold" style={{ color: 'var(--wb-ink-secondary)' }}>目录与文件</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="wb-btn wb-btn-ghost p-1"
                  onClick={() => {
                    setEditingDir(null);
                    setDirModalName('');
                    setDirModalOpen(true);
                  }}
                  title="新建目录"
                >
                  <FolderPlus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  className="wb-btn wb-btn-ghost p-1 md:hidden"
                  onClick={() => setMobileTreeOpen(false)}
                  aria-label="关闭目录树"
                  title="关闭目录树"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 text-xs">
              <div className="relative mb-2">
                <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5" style={{ color: 'var(--wb-ink-muted)' }} />
                <input
                  type="search"
                  className="wb-input py-1.5 pl-8 text-xs"
                  placeholder="筛选文件…"
                  value={fileQuery}
                  onChange={(e) => setFileQuery(e.target.value)}
                />
              </div>

              <button
                type="button"
                onClick={() => handleSelectDir(null)}
                className="mb-1 flex w-full items-center justify-between rounded-md px-2 py-1.5 font-medium"
                style={{
                  backgroundColor: activeDirId === null ? 'var(--wb-accent-soft)' : 'transparent',
                  color: activeDirId === null ? 'var(--wb-accent-ink)' : 'var(--wb-ink-secondary)',
                }}
              >
                <span>全部文件</span>
                <span>{totalFiles}</span>
              </button>

              {orderedDirectories.map(({ dir, depth }) => (
                <div
                  key={dir.id}
                  className="group mb-0.5 flex items-center justify-between gap-1 rounded-md py-1.5 pr-2"
                  style={{
                    paddingLeft: `${8 + Math.min(depth, 4) * 12}px`,
                    backgroundColor: activeDirId === dir.id ? 'var(--wb-accent-soft)' : 'transparent',
                    color: activeDirId === dir.id ? 'var(--wb-accent-ink)' : 'var(--wb-ink-secondary)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectDir(dir.id)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-medium"
                  >
                    <Folder className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{dir.name}</span>
                  </button>
                  <span
                    className="shrink-0 text-[11px] tabular-nums group-hover:hidden"
                    style={{ color: activeDirId === dir.id ? 'var(--wb-accent-ink)' : 'var(--wb-ink-muted)' }}
                  >
                    {dirFileCounts.get(dir.id) ?? 0}
                  </span>
                  <div className="hidden shrink-0 gap-1 group-hover:flex">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDir(dir);
                        setDirModalName(dir.name);
                        setDirModalOpen(true);
                      }}
                      title="重命名目录"
                    >
                      <Edit3 className="h-3 w-3" />
                    </button>
                    <button type="button" onClick={() => void handleDeleteDir(dir.id)} title="删除目录">
                      <Trash2 className="h-3 w-3" style={{ color: 'var(--wb-err-ink)' }} />
                    </button>
                  </div>
                </div>
              ))}

              <div className="my-2 border-t" style={{ borderColor: 'var(--wb-border)' }} />

              {visibleFiles.length === 0 ? (
                <p className="py-6 text-center" style={{ color: 'var(--wb-ink-muted)' }}>当前目录暂无文件</p>
              ) : (
                <ul className="space-y-0.5">
                  {visibleFiles.map((file) => {
                    const name = getFileName(file);
                    const active = file.id === activeFileId;
                    return (
                      <li
                        key={file.id}
                        className="group flex items-center justify-between gap-1 rounded-md px-2 py-1.5"
                        style={{
                          backgroundColor: active ? 'var(--wb-accent-soft)' : 'transparent',
                          color: active ? 'var(--wb-accent-ink)' : 'var(--wb-ink)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => selectFile(file.id)}
                          title={file.directory_path ? `${file.directory_path}/${name}` : name}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          <FileText className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{name}</span>
                        </button>
                        <button
                          type="button"
                          className="hidden shrink-0 opacity-75 hover:opacity-100 group-hover:inline-flex"
                          onClick={() => setDeleteFileTarget(file)}
                          title="移出知识库"
                        >
                          <Trash2 className="h-3 w-3" style={{ color: 'var(--wb-err-ink)' }} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>
        )}

        {/* Center Document Studio (becomes fixed fullscreen in Zen mode) */}
        <section
          className={
            fullscreen
              ? 'fixed inset-0 z-50 flex flex-col overflow-hidden'
              : `${activeFile ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col overflow-hidden`
          }
          style={{ backgroundColor: 'var(--wb-surface)' }}
        >
          {!activeFile ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center" style={{ backgroundColor: 'var(--wb-canvas)' }}>
              <FileText className="mb-3 h-10 w-10" style={{ color: 'var(--wb-border-strong)' }} />
              <p className="wb-serif text-base font-medium" style={{ color: 'var(--wb-ink-secondary)' }}>
                从左侧选取一卷文档开始阅读
              </p>
              <p className="mt-1 text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                支持一键全屏 (F)、目录大纲、KaTeX 公式、代码复制、版本 Diff 与 PDF/PPT/图片预览。
              </p>
            </div>
          ) : (
            <>
              {/* Reading Progress Hairline */}
              {!docEditMode && !isImageFile(activeName) && !isPdfFile(activeName) && (
                <div className="h-[2px] w-full shrink-0" style={{ backgroundColor: 'var(--wb-border)' }}>
                  <div className="wb-progress-bar" style={{ width: `${Math.round(readProgress * 100)}%` }} />
                </div>
              )}

              {/* Document Toolbar */}
              <div
                className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 md:px-4"
                style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="wb-serif min-w-0 truncate text-sm font-semibold md:text-[15px]" title={activeName}>
                    {activeName}
                  </span>
                  {docVersion !== undefined && docVersion !== '' && (
                    <Badge tone="neutral">{formatDocVersionLabel(docVersion)}</Badge>
                  )}
                  {activeFile.meta?.size ? (
                    <span className="hidden shrink-0 whitespace-nowrap text-xs sm:inline" style={{ color: 'var(--wb-ink-muted)' }}>
                      {formatBytes(activeFile.meta.size)}
                    </span>
                  ) : null}
                  {dirty && <Badge tone="warn">未保存</Badge>}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {!fullscreen && directories.length > 0 && (
                    <select
                      className="wb-input hidden w-auto py-1 text-xs sm:block"
                      value={getFileDirId(activeFile) || '__root__'}
                      onChange={(e) => void handleMoveFile(activeFile.id, e.target.value)}
                      aria-label="移动到目录"
                    >
                      <option value="__root__">根目录</option>
                      {directories.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  )}
                  {headings.length > 0 && !docEditMode && (
                    <button
                      type="button"
                      className="wb-btn wb-btn-secondary wb-btn-sm"
                      onClick={() => {
                        if (fullscreen) {
                          setZenTocOpen((v) => !v);
                        } else {
                          const nextOpen = !(inspectorOpen && inspectorTab === 'toc');
                          setInspectorTab('toc');
                          setInspectorOpen(nextOpen);
                          if (nextOpen && window.innerWidth < 1440) setTreeOpen(false);
                        }
                      }}
                    >
                      <ListTree className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">大纲</span>
                    </button>
                  )}
                  {docEditable && (
                    <button
                      type="button"
                      className="wb-btn wb-btn-secondary wb-btn-sm"
                      onClick={() => {
                        setDocEditMode((v) => {
                          if (v) setDocSplitMode(false);
                          return !v;
                        });
                      }}
                    >
                      {docEditMode ? <><Eye className="h-3.5 w-3.5" />预览</> : <><Edit3 className="h-3.5 w-3.5" />编辑</>}
                    </button>
                  )}
                  {docEditMode && (
                    <>
                      <button
                        type="button"
                        className="wb-btn wb-btn-secondary wb-btn-sm hidden md:inline-flex"
                        onClick={() => {
                          setDocSplitMode((v) => {
                            const next = !v;
                            if (next && window.innerWidth < 1440) setTreeOpen(false);
                            return next;
                          });
                        }}
                      >
                        {docSplitMode ? '单栏编辑' : '分栏预览'}
                      </button>
                      <button
                        type="button"
                        className="wb-btn wb-btn-primary wb-btn-sm"
                        onClick={() => void handleSaveDoc()}
                        disabled={docSaving || !dirty}
                      >
                        {docSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                        保存版本
                      </button>
                    </>
                  )}
                  {fullscreen && <ReadingPopover compact />}
                  <button
                    type="button"
                    className="wb-btn wb-btn-secondary wb-btn-sm"
                    onClick={toggleFullscreen}
                    title={fullscreen ? '退出全屏 (Esc)' : '全屏沉浸阅读 (F)'}
                    aria-label={fullscreen ? '退出全屏' : '全屏沉浸阅读'}
                  >
                    {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                    <span className="hidden sm:inline">{fullscreen ? '退出' : '全屏'}</span>
                  </button>
                  <a
                    href={getFileContentUrl(activeFile.id)}
                    download={activeName}
                    className="wb-btn wb-btn-ghost wb-btn-sm"
                    title="下载原件"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>

              {/* Edit Mode Markdown Formatting Toolbar */}
              {docEditMode && (
                <div
                  className="flex shrink-0 flex-wrap items-center gap-1 border-b px-3 py-1.5 md:px-4"
                  style={{ backgroundColor: 'var(--wb-surface-subtle)', borderColor: 'var(--wb-border)' }}
                >
                  <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={() => insertDocSnippet('## ', '')} title="标题"><Heading2 className="h-3.5 w-3.5" /></button>
                  <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={() => insertDocSnippet('**', '**')} title="加粗"><Bold className="h-3.5 w-3.5" /></button>
                  <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={() => insertDocSnippet('*', '*')} title="斜体"><Italic className="h-3.5 w-3.5" /></button>
                  <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={() => insertDocSnippet('- ', '')} title="列表"><List className="h-3.5 w-3.5" /></button>
                  <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={() => insertDocSnippet('> ', '')} title="引用"><Quote className="h-3.5 w-3.5" /></button>
                  <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={() => insertDocSnippet('`', '`')} title="代码"><Code className="h-3.5 w-3.5" /></button>
                </div>
              )}

              {/* Scrollable Reading Body (+ Zen TOC Drawer) */}
              <div className="relative flex min-h-0 flex-1 overflow-hidden">
              <div
                ref={scrollRef}
                onScroll={handleReaderScroll}
                className={`relative min-h-0 min-w-0 flex-1 overflow-auto ${isPdfFile(activeName) ? 'p-2 md:p-4' : docEditMode && docSplitMode ? 'p-0' : 'px-5 py-8 md:px-10 md:py-12'}`}
                style={{ backgroundColor: 'var(--wb-surface)' }}
              >
                {!docEditMode && !isPdfFile(activeName) && !isImageFile(activeName) && <ReadingBookmarkRibbon />}
                {compareContent !== null ? (
                  <div className="mx-auto w-full space-y-3" style={{ maxWidth: 'var(--wb-read-measure)' }}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold">对比版本 v{selectedVersion} 与当前内容</span>
                      <button type="button" className="wb-btn wb-btn-secondary wb-btn-sm" onClick={() => setCompareContent(null)}>
                        关闭对比
                      </button>
                    </div>
                    <DiffViewer
                      oldText={compareContent}
                      newText={docContent}
                      oldLabel={`v${selectedVersion}`}
                      newLabel={docVersion !== undefined ? `当前 (v${docVersion})` : '当前'}
                    />
                  </div>
                ) : isImageFile(activeName) ? (
                  <div className="flex justify-center">
                    <img
                      src={getFileContentUrl(activeFile.id)}
                      alt={activeName}
                      onClick={() => setImageZoom(getFileContentUrl(activeFile.id))}
                      className="max-h-[82vh] cursor-zoom-in rounded-xl border object-contain"
                      style={{ borderColor: 'var(--wb-border)' }}
                    />
                  </div>
                ) : isPdfFile(activeName) ? (
                  <iframe
                    src={getFileContentUrl(activeFile.id)}
                    title={activeName}
                    className={`${fullscreen ? 'h-[calc(100vh-76px)]' : 'h-[78vh]'} w-full rounded-lg border`}
                    style={{ borderColor: 'var(--wb-border)', backgroundColor: '#ffffff' }}
                  />
                ) : docLoading ? (
                  <LoadingState label="展开文档…" />
                ) : docError ? (
                  <div className="space-y-2">
                    <ErrorBanner message={docError} />
                    <button type="button" className="wb-btn wb-btn-secondary" onClick={() => setDocRetry((n) => n + 1)}>重试读取文档</button>
                  </div>
                ) : docEditMode ? (
                  docSplitMode ? (
                    <div className="grid h-full min-h-[520px] grid-cols-2 overflow-hidden">
                      <div className="flex min-h-0 overflow-y-auto border-r" style={{ borderColor: 'var(--wb-border)' }}>
                        <textarea
                          ref={docTextareaRef}
                          value={docContent}
                          onChange={(e) => setDocContent(e.target.value)}
                          className="h-full min-h-[520px] w-full resize-none bg-transparent p-5 font-mono text-sm leading-7 outline-none"
                          style={{ color: 'var(--wb-ink)' }}
                        />
                      </div>
                      <div className="min-h-0 min-w-0 overflow-y-auto px-6 py-6">
                        <MarkdownView content={docContent || '（空文档）'} onHeadingsChange={setHeadings} />
                      </div>
                    </div>
                  ) : (
                    <div className="mx-auto h-full w-full" style={{ maxWidth: 'var(--wb-read-measure)' }}>
                      <textarea
                        ref={docTextareaRef}
                        value={docContent}
                        onChange={(e) => setDocContent(e.target.value)}
                        className="h-full min-h-[520px] w-full resize-y rounded-xl border p-5 outline-none"
                        style={{
                          backgroundColor: 'var(--wb-surface)',
                          color: 'var(--wb-ink)',
                          borderColor: 'var(--wb-border-strong)',
                          fontFamily: 'var(--wb-read-font)',
                          fontSize: 'var(--wb-read-size)',
                          lineHeight: 'var(--wb-read-lh)',
                        }}
                      />
                    </div>
                  )
                ) : (
                  <article className="mx-auto w-full min-w-0 space-y-5" style={{ maxWidth: 'var(--wb-read-measure)' }}>
                    {isPptFile(activeName) && (
                      <div
                        className="flex items-center justify-between rounded-lg border px-3.5 py-2 text-xs"
                        style={{ backgroundColor: 'var(--wb-surface-subtle)', borderColor: 'var(--wb-border)' }}
                      >
                        <span>以下为服务端抽取的文本视图。</span>
                        <a href={getFilePreviewUrl(activeFile.id)} target="_blank" rel="noreferrer" className="font-medium underline" style={{ color: 'var(--wb-accent-ink)' }}>
                          打开幻灯片预览
                        </a>
                      </div>
                    )}
                    {isMarkdownFile(activeName) ? (
                      <>
                        <MarkdownView content={docContent || '（空文档）'} onHeadingsChange={setHeadings} />
                        <ThemeOrnamentDivider preset={preset} />
                      </>
                    ) : (
                      <pre
                        className="whitespace-pre-wrap break-words rounded-xl border p-5 font-mono text-sm leading-7"
                        style={{ backgroundColor: 'var(--wb-code-bg)', borderColor: 'var(--wb-border)' }}
                      >
                        {docContent || '（无可显示的文本内容）'}
                      </pre>
                    )}
                  </article>
                )}
              </div>

              {/* Dedicated TOC Drawer inside Fullscreen Zen Mode */}
              {fullscreen && zenTocOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-black/25 lg:hidden"
                    onClick={() => setZenTocOpen(false)}
                    aria-hidden="true"
                  />
                  <aside
                    className="fixed inset-y-0 right-0 z-50 flex w-64 flex-col border-l p-4 shadow-xl lg:static lg:z-auto lg:shadow-none"
                    style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
                    aria-label="本页大纲"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-semibold">本页大纲</span>
                      <button
                        type="button"
                        onClick={() => setZenTocOpen(false)}
                        className="wb-btn wb-btn-ghost p-1"
                        aria-label="关闭大纲"
                      >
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
            </>
          )}
        </section>

        {/* Right Collapsible Inspector Drawer (TOC / Versions / Health / RAG) */}
        {!fullscreen && inspectorOpen && (
          <>
          <div
            className="fixed inset-0 z-30 bg-black/25 lg:hidden"
            onClick={() => setInspectorOpen(false)}
            aria-hidden="true"
          />
          <aside
            className="fixed inset-y-0 right-0 z-40 flex w-72 shrink-0 flex-col border-l shadow-xl lg:static lg:z-auto lg:shadow-none xl:w-80"
            style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
          >
            <div className="flex items-center justify-between border-b px-2" style={{ borderColor: 'var(--wb-border)' }}>
              <div className="flex flex-1">
                {([
                  { id: 'toc', label: '大纲', icon: ListTree },
                  { id: 'versions', label: '版本', icon: History },
                  { id: 'health', label: '健康', icon: Activity },
                  { id: 'search', label: '检索', icon: Search },
                ] as const).map((tab) => {
                  const Icon = tab.icon;
                  const active = inspectorTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setInspectorTab(tab.id)}
                      className="flex flex-1 items-center justify-center gap-1 border-b-2 px-1.5 py-2.5 text-[11px] font-medium"
                      style={{
                        borderColor: active ? 'var(--wb-accent)' : 'transparent',
                        color: active ? 'var(--wb-accent-ink)' : 'var(--wb-ink-muted)',
                      }}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <button type="button" className="wb-btn wb-btn-ghost p-1" onClick={() => setInspectorOpen(false)} aria-label="关闭侧栏" title="关闭侧栏">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 text-xs">
              {inspectorTab === 'toc' && (
                <TableOfContents headings={headings} activeId={activeHeadingId} onSelect={jumpToHeading} />
              )}

              {inspectorTab === 'versions' && (
                !activeFile ? (
                  <p className="py-6 text-center" style={{ color: 'var(--wb-ink-muted)' }}>请选择一个文件查看版本历史</p>
                ) : versions.length === 0 ? (
                  <p className="py-6 text-center" style={{ color: 'var(--wb-ink-muted)' }}>暂无历史版本记录</p>
                ) : (
                  <ul className="space-y-2">
                    {versions.map((v) => (
                      <li
                        key={v.version}
                        className="rounded-lg border p-2.5"
                        style={{
                          borderColor: selectedVersion === v.version ? 'var(--wb-accent)' : 'var(--wb-border)',
                          backgroundColor: selectedVersion === v.version ? 'var(--wb-accent-soft)' : 'var(--wb-surface-subtle)',
                        }}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold">v{v.version}</span>
                          <span style={{ color: 'var(--wb-ink-muted)' }}>{formatDateTime(v.created_at)}</span>
                        </div>
                        {v.summary && <p className="mt-1" style={{ color: 'var(--wb-ink-secondary)' }}>{v.summary}</p>}
                        <button
                          type="button"
                          className="mt-2 font-medium underline"
                          style={{ color: 'var(--wb-accent-ink)' }}
                          onClick={() => void handleLoadVersion(v.version)}
                        >
                          与当前版本 Diff
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              )}

              {inspectorTab === 'health' && (
                <div className="space-y-4">
                  <div>
                    <h3 className="mb-2 font-semibold">附件与文档健康</h3>
                    {healthData ? (
                      <pre className="max-h-48 overflow-auto rounded-lg border p-2 font-mono text-[11px]" style={{ borderColor: 'var(--wb-border)', backgroundColor: 'var(--wb-surface-subtle)' }}>
                        {JSON.stringify(healthData, null, 2)}
                      </pre>
                    ) : (
                      <p style={{ color: 'var(--wb-ink-muted)' }}>暂无健康报告</p>
                    )}
                  </div>
                  <div>
                    <h3 className="mb-2 font-semibold">关联笔记 ({linkedNotes.length})</h3>
                    {linkedNotes.length === 0 ? (
                      <p style={{ color: 'var(--wb-ink-muted)' }}>暂无笔记关联此知识库</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {linkedNotes.map((n) => (
                          <li key={n.id}>
                            <Link
                              to={`/notes/${n.id}`}
                              className="block rounded-lg border px-2.5 py-1.5 font-medium hover:underline"
                              style={{ borderColor: 'var(--wb-border)', color: 'var(--wb-accent-ink)' }}
                            >
                              {n.title || n.id}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {inspectorTab === 'search' && (
                <div className="space-y-3">
                  <form onSubmit={(e) => void handleRagSearch(e)} className="flex gap-1.5">
                    <input
                      type="search"
                      className="wb-input py-1.5 text-xs"
                      placeholder="输入检索词测试 RAG…"
                      value={ragQuery}
                      onChange={(e) => setRagQuery(e.target.value)}
                    />
                    <button type="submit" className="wb-btn wb-btn-primary wb-btn-sm" disabled={ragLoading}>
                      {ragLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : '查'}
                    </button>
                  </form>
                  {ragResults.length === 0 ? (
                    <p className="py-4 text-center" style={{ color: 'var(--wb-ink-muted)' }}>输入查询查看语义命中片段</p>
                  ) : (
                    <ul className="space-y-2">
                      {ragResults.map((r, i) => (
                        <li key={i} className="rounded-lg border p-2.5" style={{ borderColor: 'var(--wb-border)', backgroundColor: 'var(--wb-surface-subtle)' }}>
                          <div className="mb-1 flex items-center justify-between gap-2">
                            <span className="truncate font-semibold">{r.source || `片段 #${i + 1}`}</span>
                            {r.score !== undefined && <Badge tone="neutral">{r.score.toFixed(3)}</Badge>}
                          </div>
                          <p className="line-clamp-5 whitespace-pre-wrap" style={{ color: 'var(--wb-ink-secondary)' }}>{r.text}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </aside>
          </>
        )}
      </div>

      <ImageLightbox src={imageZoom} alt={activeName} onClose={() => setImageZoom(null)} />

      <Modal open={dirModalOpen} title={editingDir ? '重命名目录' : '新建目录'} onClose={() => setDirModalOpen(false)}>
        <form onSubmit={(e) => void handleSaveDir(e)} className="space-y-4">
          <input
            type="text"
            className="wb-input"
            placeholder="目录名称"
            value={dirModalName}
            onChange={(e) => setDirModalName(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <button type="button" className="wb-btn wb-btn-secondary" onClick={() => setDirModalOpen(false)}>取消</button>
            <button type="submit" className="wb-btn wb-btn-primary">确认</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteFileTarget)}
        title="移出文件"
        description={`确定将「${deleteFileTarget ? getFileName(deleteFileTarget) : ''}」从此知识库移除吗？`}
        confirmLabel="移除"
        danger
        onConfirm={() => void handleRemoveFile()}
        onCancel={() => setDeleteFileTarget(null)}
      />
    </div>
  );
}
