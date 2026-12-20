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
  Loader2,
  X,
  Edit3,
  Eye,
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
  listKnowledgeFiles,
  moveKnowledgeFile,
  queryKnowledgeCollection,
  removeKnowledgeFile,
  renameDirectory,
  updateKnowledgeDocument,
  uploadAndAddFile,
} from '../api/knowledge';
import type {
  KnowledgeBaseItem,
  KnowledgeDirectory,
  KnowledgeDocumentVersion,
  KnowledgeFileItem,
} from '../api/types';
import { formatBytes, formatDateTime } from '../lib/format';
import { Badge, ConfirmDialog, ErrorBanner, LoadingState, Modal } from '../components/ui';
import { MarkdownView } from '../components/MarkdownView';
import { DiffViewer } from '../components/DiffViewer';

type InspectorTab = 'versions' | 'health' | 'search';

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
  const [searchParams, setSearchParams] = useSearchParams();
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const [kb, setKb] = useState<KnowledgeBaseItem | null>(null);
  const [files, setFiles] = useState<KnowledgeFileItem[]>([]);
  const [directories, setDirectories] = useState<KnowledgeDirectory[]>([]);
  const [activeDirId, setActiveDirId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeFileId = searchParams.get('file');
  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) || null,
    [files, activeFileId],
  );

  // Document viewer/editor state
  const [docLoading, setDocLoading] = useState(false);
  const [docContent, setDocContent] = useState('');
  const [docSavedContent, setDocSavedContent] = useState('');
  const [docVersion, setDocVersion] = useState<number | undefined>(undefined);
  const [docEditable, setDocEditable] = useState(false);
  const [docEditMode, setDocEditMode] = useState(false);
  const [docSaving, setDocSaving] = useState(false);

  // Inspector state
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('versions');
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
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);

  const loadBase = useCallback(async () => {
    if (!id) return;
    setError(null);
    try {
      const [kbRes, filesRes] = await Promise.all([
        getKnowledgeBase(id),
        listKnowledgeFiles(id, 1),
      ]);
      setKb(kbRes);
      setFiles(filesRes.items || kbRes.files || []);
      setDirectories(filesRes.directories || kbRes.directories || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载知识库失败');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  // Load selected document content and versions
  useEffect(() => {
    if (!id || !activeFileId || !activeFile) {
      setDocContent('');
      setDocSavedContent('');
      setDocVersion(undefined);
      setDocEditable(false);
      setVersions([]);
      setSelectedVersion(null);
      setCompareContent(null);
      return;
    }
    const name = getFileName(activeFile);
    if (isImageFile(name) || isPdfFile(name)) {
      setDocEditable(false);
      setDocEditMode(false);
      return;
    }
    let cancelled = false;
    setDocLoading(true);
    setCompareContent(null);
    setSelectedVersion(null);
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
        try {
          const extracted = await getFileExtractedContent(activeFileId);
          if (cancelled) return;
          setDocContent(extracted.content || '');
          setDocSavedContent(extracted.content || '');
          setDocVersion(undefined);
          setDocEditable(false);
          setDocEditMode(false);
        } catch (err2) {
          if (!cancelled) setError(err2 instanceof Error ? err2.message : '无法读取文件内容');
        }
      })
      .finally(() => {
        if (!cancelled) setDocLoading(false);
      });

    getDocumentVersions(id, activeFileId)
      .then((list) => {
        if (!cancelled) setVersions(list);
      })
      .catch(() => {
        if (!cancelled) setVersions([]);
      });

    return () => {
      cancelled = true;
    };
  }, [id, activeFileId, activeFile]);

  // Load health & linked notes when switching to health tab
  useEffect(() => {
    if (!id || !inspectorOpen || inspectorTab !== 'health') return;
    getDocumentsHealth(id).then(setHealthData).catch(() => setHealthData(null));
    getLinkedNotes(id).then(setLinkedNotes).catch(() => setLinkedNotes([]));
  }, [id, inspectorOpen, inspectorTab]);

  const visibleFiles = useMemo(() => {
    if (activeDirId === null) return files;
    return files.filter((f) => getFileDirId(f) === activeDirId);
  }, [files, activeDirId]);

  const selectFile = (fileId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('file', fileId);
    setSearchParams(next);
    setMobileTreeOpen(false);
  };

  const handleSaveDoc = async () => {
    if (!id || !activeFileId) return;
    setDocSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateKnowledgeDocument(id, activeFileId, docContent, docVersion);
      setDocSavedContent(docContent);
      setDocVersion(updated.version);
      setDocEditMode(false);
      setNotice('文档已保存并生成新版本');
      const list = await getDocumentVersions(id, activeFileId).catch(() => []);
      setVersions(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存文档失败');
    } finally {
      setDocSaving(false);
    }
  };

  const handleLoadVersion = async (ver: number) => {
    if (!id || !activeFileId) return;
    setSelectedVersion(ver);
    try {
      const detail = await getDocumentVersion(id, activeFileId, ver);
      setCompareContent(typeof detail.content === 'string' ? detail.content : '');
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取版本内容失败');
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
      if (activeFileId === deleteFileTarget.id) {
        const next = new URLSearchParams(searchParams);
        next.delete('file');
        setSearchParams(next);
      }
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

  if (loading) return <LoadingState label="加载知识库工作区…" />;

  const activeName = activeFile ? getFileName(activeFile) : '';
  const dirty = docContent !== docSavedContent;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Header */}
      <header
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5 md:px-4"
        style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Link to="/workspace/knowledge" className="wb-btn wb-btn-ghost p-1.5" aria-label="返回知识库列表">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold md:text-base">{kb?.name || '知识库'}</h1>
            {kb?.description && (
              <p className="hidden truncate text-xs sm:block" style={{ color: 'var(--wb-ink-muted)' }}>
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
            文件 ({files.length})
          </button>
          <button
            type="button"
            className="wb-btn wb-btn-secondary wb-btn-sm"
            onClick={() => uploadInputRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            上传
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
          <button
            type="button"
            className="wb-btn wb-btn-ghost wb-btn-sm"
            onClick={() => setInspectorOpen((v) => !v)}
            title="切换侧边检查器"
          >
            <PanelRight className="h-4 w-4" />
          </button>
        </div>
      </header>

      {(error || notice) && (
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

      {/* 3-Pane Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Directory & Files Tree */}
        <aside
          className={`${mobileTreeOpen ? 'flex fixed inset-0 z-40 w-72 shadow-xl' : 'hidden'} md:flex md:static md:w-64 lg:w-72 shrink-0 flex-col border-r`}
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
              <button type="button" className="wb-btn wb-btn-ghost p-1 md:hidden" onClick={() => setMobileTreeOpen(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 text-xs">
            <button
              type="button"
              onClick={() => setActiveDirId(null)}
              className="mb-1 flex w-full items-center justify-between rounded-md px-2 py-1.5 font-medium"
              style={{
                backgroundColor: activeDirId === null ? 'var(--wb-accent-soft)' : 'transparent',
                color: activeDirId === null ? 'var(--wb-accent-ink)' : 'var(--wb-ink-secondary)',
              }}
            >
              <span>全部文件</span>
              <span>{files.length}</span>
            </button>

            {directories.map((dir) => (
              <div
                key={dir.id}
                className="group mb-0.5 flex items-center justify-between rounded-md px-2 py-1.5"
                style={{
                  backgroundColor: activeDirId === dir.id ? 'var(--wb-accent-soft)' : 'transparent',
                  color: activeDirId === dir.id ? 'var(--wb-accent-ink)' : 'var(--wb-ink-secondary)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setActiveDirId(dir.id)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-medium"
                >
                  <Folder className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{dir.name}</span>
                </button>
                <div className="hidden gap-1 group-hover:flex">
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

        {/* Center Document Viewer / Editor */}
        <section className="flex min-w-0 flex-1 flex-col overflow-hidden" style={{ backgroundColor: 'var(--wb-canvas)' }}>
          {!activeFile ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center">
              <FileText className="mb-3 h-10 w-10" style={{ color: 'var(--wb-border-strong)' }} />
              <p className="text-sm font-medium" style={{ color: 'var(--wb-ink-secondary)' }}>从左侧选择一个文件查看或编辑</p>
              <p className="mt-1 text-xs" style={{ color: 'var(--wb-ink-muted)' }}>支持 Markdown 原地编辑、版本 Diff、PDF / PPT / 图片预览。</p>
            </div>
          ) : (
            <>
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2"
                style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm font-semibold">{activeName}</span>
                  {docVersion !== undefined && <Badge tone="neutral">v{docVersion}</Badge>}
                  {activeFile.meta?.size ? (
                    <span className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>{formatBytes(activeFile.meta.size)}</span>
                  ) : null}
                  {dirty && <Badge tone="warn">未保存</Badge>}
                </div>
                <div className="flex items-center gap-1.5">
                  {directories.length > 0 && (
                    <select
                      className="wb-input w-auto py-1 text-xs"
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
                  {docEditable && (
                    <button
                      type="button"
                      className="wb-btn wb-btn-secondary wb-btn-sm"
                      onClick={() => setDocEditMode((v) => !v)}
                    >
                      {docEditMode ? <><Eye className="h-3.5 w-3.5" />预览</> : <><Edit3 className="h-3.5 w-3.5" />编辑</>}
                    </button>
                  )}
                  {docEditMode && (
                    <button
                      type="button"
                      className="wb-btn wb-btn-primary wb-btn-sm"
                      onClick={() => void handleSaveDoc()}
                      disabled={docSaving || !dirty}
                    >
                      {docSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                      保存版本
                    </button>
                  )}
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

              <div className="min-h-0 flex-1 overflow-auto p-4 md:p-6">
                {compareContent !== null ? (
                  <div className="space-y-3">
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
                    <img src={getFileContentUrl(activeFile.id)} alt={activeName} className="max-h-[75vh] rounded-lg border object-contain" style={{ borderColor: 'var(--wb-border)' }} />
                  </div>
                ) : isPdfFile(activeName) ? (
                  <iframe
                    src={getFileContentUrl(activeFile.id)}
                    title={activeName}
                    className="h-[75vh] w-full rounded-lg border"
                    style={{ borderColor: 'var(--wb-border)', backgroundColor: '#ffffff' }}
                  />
                ) : docLoading ? (
                  <LoadingState label="读取文件内容…" />
                ) : docEditMode ? (
                  <textarea
                    value={docContent}
                    onChange={(e) => setDocContent(e.target.value)}
                    className="h-full min-h-[420px] w-full resize-y rounded-lg border p-4 font-mono text-sm leading-6 outline-none"
                    style={{ backgroundColor: 'var(--wb-surface)', color: 'var(--wb-ink)', borderColor: 'var(--wb-border-strong)' }}
                  />
                ) : (
                  <div className="mx-auto max-w-3xl space-y-4">
                    {isPptFile(activeName) && (
                      <div className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs" style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}>
                        <span>以下为服务端抽取的文本视图。</span>
                        <a href={getFilePreviewUrl(activeFile.id)} target="_blank" rel="noreferrer" className="font-medium underline" style={{ color: 'var(--wb-accent-ink)' }}>
                          打开幻灯片预览
                        </a>
                      </div>
                    )}
                    {isMarkdownFile(activeName) ? (
                      <MarkdownView content={docContent || '（空文档）'} />
                    ) : (
                      <pre className="whitespace-pre-wrap break-words rounded-lg border p-4 font-mono text-xs leading-6" style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}>
                        {docContent || '（无可显示的文本内容）'}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </section>

        {/* Right Inspector Drawer */}
        {inspectorOpen && (
          <aside
            className="hidden w-72 shrink-0 flex-col border-l lg:flex xl:w-80"
            style={{ backgroundColor: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
          >
            <div className="flex border-b" style={{ borderColor: 'var(--wb-border)' }}>
              {([
                { id: 'versions', label: '版本', icon: History },
                { id: 'health', label: '健康/关联', icon: Activity },
                { id: 'search', label: '检索测试', icon: Search },
              ] as const).map((tab) => {
                const Icon = tab.icon;
                const active = inspectorTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setInspectorTab(tab.id)}
                    className="flex flex-1 items-center justify-center gap-1 border-b-2 px-2 py-2.5 text-xs font-medium"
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

            <div className="flex-1 overflow-y-auto p-3 text-xs">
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
        )}
      </div>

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
