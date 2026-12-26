import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Search, BookOpen, Download, Trash2, Loader2 } from 'lucide-react';
import {
  createKnowledgeBase,
  deleteKnowledgeBase,
  getKnowledgeExportUrl,
  listAllKnowledgeBases,
} from '../api/knowledge';
import type { KnowledgeBaseItem } from '../api/types';
import { formatRelativeTime } from '../lib/format';
import { getVisibilityLabel, inferVisibility } from '../lib/access';
import { ConfirmDialog, EmptyState, ErrorBanner, LoadingState, Modal } from '../components/ui';

export function KnowledgeListPage({ openCreateOnMount = false }: { openCreateOnMount?: boolean }) {
  const navigate = useNavigate();
  const [items, setItems] = useState<KnowledgeBaseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const [createOpen, setCreateOpen] = useState(openCreateOnMount);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<KnowledgeBaseItem | null>(null);

  const request = useRef(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const current = ++request.current;
    setLoadError(null);
    setLoading(true);
    try {
      const res = await listAllKnowledgeBases();
      if (current !== request.current) return;
      setItems(res.items || []);
    } catch (err) {
      if (current === request.current) setLoadError((err instanceof Error && err.message) || '加载知识库列表失败');
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => { request.current++; };
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (kb) =>
        (kb.name || '').toLowerCase().includes(q) ||
        (kb.description || '').toLowerCase().includes(q),
    );
  }, [items, query]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await createKnowledgeBase(newName, newDesc);
      setCreateOpen(false);
      setNewName('');
      setNewDesc('');
      navigate(`/workspace/knowledge/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建知识库失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    setError(null);
    try {
      await deleteKnowledgeBase(deleteTarget.id);
      setItems((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除知识库失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">知识库</h1>
          <p className="mt-0.5 text-sm" style={{ color: 'var(--wb-ink-muted)' }}>
            集中管理文档目录、原地编辑 Markdown、版本 Diff 与检索测试。
          </p>
        </div>
        <button type="button" className="wb-btn wb-btn-primary wb-btn-sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          新建知识库
        </button>
      </div>

      {loadError && (
        <div className="space-y-2">
          <ErrorBanner message={loadError} />
          <button type="button" className="wb-btn wb-btn-secondary" onClick={() => void load()}>重试</button>
        </div>
      )}
      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4" style={{ color: 'var(--wb-ink-muted)' }} />
        <input
          type="search"
          className="wb-input pl-9"
          placeholder="搜索知识库名称或描述…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {loading && !items.length ? (
        <LoadingState label="加载知识库…" />
      ) : loadError && !items.length ? null : filtered.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-6 w-6" />}
          title={query ? '未找到匹配的知识库' : '还没有知识库'}
          description="创建第一个知识库来组织参考文档、支持语义检索和 Agent 读写。"
          action={
            !query && (
              <button type="button" className="wb-btn wb-btn-primary" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" />
                新建知识库
              </button>
            )
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((kb) => {
            const fileCount = typeof kb.file_count === 'number' ? kb.file_count : kb.data?.file_ids?.length;
            return (
              <div key={kb.id} className="wb-card flex flex-col justify-between p-4">
                <Link to={`/workspace/knowledge/${kb.id}`} className="group block min-w-0">
                  <div className="flex items-start gap-2.5">
                    <div
                      className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                      style={{ backgroundColor: 'var(--wb-accent-soft)', color: 'var(--wb-accent-ink)' }}
                    >
                      <BookOpen className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="truncate text-sm font-semibold group-hover:underline">{kb.name}</h2>
                      <p className="mt-0.5 text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                        {getVisibilityLabel(inferVisibility(kb.access_grants))} ·{' '}
                        {fileCount !== undefined ? `${fileCount} 个文件 · ` : ''}
                        更新于 {formatRelativeTime(kb.updated_at)}
                      </p>
                    </div>
                  </div>
                  <p className="mt-3 line-clamp-2 text-xs" style={{ color: 'var(--wb-ink-secondary)' }}>
                    {kb.description || '暂无描述'}
                  </p>
                </Link>

                <div className="mt-4 flex items-center justify-between gap-2 border-t pt-3" style={{ borderColor: 'var(--wb-border)' }}>
                  <Link
                    to={`/workspace/knowledge/${kb.id}`}
                    className="text-xs font-medium hover:underline"
                    style={{ color: 'var(--wb-ink-muted)' }}
                  >
                    {fileCount !== undefined ? `${fileCount} 个文件` : '进入知识库 →'}
                  </Link>
                  <div className="flex items-center gap-1">
                  <a
                    href={getKnowledgeExportUrl(kb.id)}
                    className="wb-btn wb-btn-ghost wb-btn-sm"
                    download
                    title="导出 ZIP"
                  >
                    <Download className="h-3.5 w-3.5" />
                    导出
                  </a>
                  <button
                    type="button"
                    className="wb-btn wb-btn-ghost wb-btn-sm"
                    style={{ color: 'var(--wb-err-ink)' }}
                    onClick={() => setDeleteTarget(kb)}
                    title="删除知识库"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={createOpen} title="新建知识库" onClose={() => setCreateOpen(false)}>
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          <div>
            <label htmlFor="kb-name" className="mb-1 block text-xs font-medium" style={{ color: 'var(--wb-ink-secondary)' }}>
              名称
            </label>
            <input
              id="kb-name"
              type="text"
              className="wb-input"
              placeholder="例如：项目文档 / 读书笔记"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="kb-desc" className="mb-1 block text-xs font-medium" style={{ color: 'var(--wb-ink-secondary)' }}>
              描述（可选）
            </label>
            <textarea
              id="kb-desc"
              className="wb-input min-h-[80px]"
              placeholder="说明该知识库包含哪些资料…"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="wb-btn wb-btn-secondary" onClick={() => setCreateOpen(false)}>
              取消
            </button>
            <button type="submit" className="wb-btn wb-btn-primary" disabled={submitting || !newName.trim()}>
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              创建
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除知识库"
        description={`确定要删除知识库「${deleteTarget?.name || ''}」吗？此操作将移入回收站。`}
        confirmLabel="删除"
        danger
        loading={submitting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
