import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, FileText, BookOpen, Mic, Folder, X } from 'lucide-react';
import { searchWorkspace } from '../api/search';
import type { SearchResultItem } from '../api/types';
import { formatRelativeTime } from '../lib/format';

const KIND_FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'note', label: '笔记' },
  { id: 'knowledge', label: '知识库' },
  { id: 'knowledge_file', label: '文件' },
  { id: 'recording', label: '录音' },
];

export function resolveSearchUrl(item: SearchResultItem): string {
  if (item.kind === 'note') return `/notes/${item.id}`;
  if (item.kind === 'knowledge') return `/workspace/knowledge/${item.id}`;
  if (item.kind === 'knowledge_file' && item.knowledge_id) {
    return `/workspace/knowledge/${item.knowledge_id}${item.file_id ? `?file=${encodeURIComponent(item.file_id)}` : ''}`;
  }
  if (item.kind === 'recording') {
    return `/notes/recordings?id=${encodeURIComponent(item.recording_id || item.id)}`;
  }
  return item.url || '/';
}

function KindIcon({ kind }: { kind: SearchResultItem['kind'] }) {
  switch (kind) {
    case 'note':
      return <FileText className="h-4 w-4" />;
    case 'knowledge':
      return <BookOpen className="h-4 w-4" />;
    case 'knowledge_file':
      return <Folder className="h-4 w-4" />;
    case 'recording':
      return <Mic className="h-4 w-4" />;
    default:
      return <Search className="h-4 w-4" />;
  }
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [items, setItems] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!open) return;
    setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setItems([]);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await searchWorkspace(trimmed, { kind });
        if (!cancelled) {
          setItems(res.items || []);
          setActiveIndex(0);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '搜索失败');
          setItems([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, kind]);

  const filtered = useMemo(() => {
    if (kind === 'all') return items;
    return items.filter((item) => item.kind === kind);
  }, [items, kind]);

  if (!open) return null;

  const selectItem = (item: SearchResultItem) => {
    onClose();
    navigate(resolveSearchUrl(item));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((idx) => Math.min(idx + 1, Math.max(0, filtered.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((idx) => Math.max(idx - 1, 0));
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      selectItem(filtered[activeIndex]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label="全局搜索"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="wb-card flex w-full max-w-xl flex-col overflow-hidden"
        style={{ boxShadow: 'var(--wb-shadow-md)' }}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--wb-border)' }}>
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--wb-ink-muted)' }} />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索笔记、知识库、文件或录音…"
            className="w-full bg-transparent text-sm outline-none"
            style={{ color: 'var(--wb-ink)' }}
          />
          <button
            type="button"
            onClick={onClose}
            className="wb-btn wb-btn-ghost p-1"
            aria-label="关闭搜索"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b px-4 py-2" style={{ borderColor: 'var(--wb-border)' }}>
          {KIND_FILTERS.map((f) => {
            const active = kind === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setKind(f.id)}
                className="rounded-full px-2.5 py-1 text-xs font-medium transition"
                style={{
                  backgroundColor: active ? 'var(--wb-accent)' : 'var(--wb-surface-subtle)',
                  color: active ? 'var(--wb-accent-fg)' : 'var(--wb-ink-secondary)',
                }}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <div className="max-h-[50vh] overflow-y-auto p-2">
          {!query.trim() ? (
            <p className="px-3 py-8 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
              输入关键词跨库检索，支持方向键选择、Enter 跳转。
            </p>
          ) : loading ? (
            <p className="px-3 py-8 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
              正在搜索…
            </p>
          ) : error ? (
            <p className="px-3 py-6 text-center text-xs" style={{ color: 'var(--wb-err-ink)' }}>
              {error}
            </p>
          ) : filtered.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
              未找到匹配结果
            </p>
          ) : (
            <ul className="space-y-1">
              {filtered.map((item, idx) => {
                const active = idx === activeIndex;
                return (
                  <li key={`${item.kind}-${item.id}`}>
                    <button
                      type="button"
                      onClick={() => selectItem(item)}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition"
                      style={{
                        backgroundColor: active ? 'var(--wb-accent-soft)' : 'transparent',
                        color: 'var(--wb-ink)',
                      }}
                    >
                      <span className="mt-0.5 shrink-0" style={{ color: active ? 'var(--wb-accent-ink)' : 'var(--wb-ink-muted)' }}>
                        <KindIcon kind={item.kind} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium">{item.title || '无标题'}</span>
                          <span className="shrink-0 text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                            {formatRelativeTime(item.updated_at)}
                          </span>
                        </span>
                        {(item.snippet || item.context) && (
                          <span className="mt-0.5 line-clamp-1 block text-xs" style={{ color: 'var(--wb-ink-muted)' }}>
                            {item.snippet || item.context}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
