import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({
  breaks: true,
  gfm: true,
});

export function renderMarkdown(source: string): string {
  const html = marked.parse(source || '', { async: false }) as string;
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target', 'rel'],
  });
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function normalizeEpochMs(ts: number | null | undefined): number | null {
  if (!ts || !Number.isFinite(ts)) return null;
  if (ts > 1e15) return Math.floor(ts / 1e6); // nanoseconds
  if (ts > 1e12) return Math.floor(ts); // milliseconds
  return Math.floor(ts * 1000); // seconds
}

export function formatRelativeTime(ts: number | null | undefined): string {
  const ms = normalizeEpochMs(ts);
  if (!ms) return '—';
  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)} 天前`;
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatDateTime(ts: number | null | undefined): string {
  const ms = normalizeEpochMs(ts);
  if (!ms) return '—';
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return '00:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export type ServicePhase = 'online' | 'starting' | 'offline' | 'unknown' | 'error';

export function normalizeServicePhase(raw: string | null | undefined): ServicePhase {
  const v = String(raw ?? '').trim().toLowerCase();
  if (['ready', 'running', 'online', 'loaded'].includes(v)) return 'online';
  if (['starting', 'loading', 'warming', 'pulling'].includes(v)) return 'starting';
  if (['offline', 'stopped', 'unloaded', 'idle', 'sleeping'].includes(v)) return 'offline';
  if (['error', 'failed', 'degraded'].includes(v)) return 'error';
  return 'unknown';
}

export function getServicePhaseMeta(phase: ServicePhase): {
  label: string;
  bg: string;
  ink: string;
} {
  switch (phase) {
    case 'online':
      return { label: '在线', bg: 'var(--wb-ok-bg)', ink: 'var(--wb-ok-ink)' };
    case 'starting':
      return { label: '启动中', bg: 'var(--wb-warn-bg)', ink: 'var(--wb-warn-ink)' };
    case 'offline':
      return { label: '离线', bg: 'var(--wb-neutral-bg)', ink: 'var(--wb-neutral-ink)' };
    case 'error':
      return { label: '异常', bg: 'var(--wb-err-bg)', ink: 'var(--wb-err-ink)' };
    case 'unknown':
    default:
      // Unknown stays neutral slate (never misleading red).
      return { label: '未知', bg: 'var(--wb-neutral-bg)', ink: 'var(--wb-neutral-ink)' };
  }
}

export function getRecordingStateMeta(rawState: string | null | undefined): {
  label: string;
  bg: string;
  ink: string;
  active: boolean;
} {
  const s = String(rawState ?? '').toLowerCase();
  if (s === 'completed' || s === 'done' || s === 'saved') {
    return { label: '已完成', bg: 'var(--wb-ok-bg)', ink: 'var(--wb-ok-ink)', active: false };
  }
  if (['preparing', 'transcribing', 'saving', 'queued', 'pending'].includes(s)) {
    const label = s === 'transcribing' ? '转写中' : s === 'saving' ? '保存中' : s === 'preparing' ? '准备中' : '排队中';
    return { label, bg: 'var(--wb-warn-bg)', ink: 'var(--wb-warn-ink)', active: true };
  }
  if (s === 'failed' || s === 'error') {
    return { label: '失败', bg: 'var(--wb-err-bg)', ink: 'var(--wb-err-ink)', active: false };
  }
  if (s === 'cancelled' || s === 'canceled') {
    return { label: '已取消', bg: 'var(--wb-neutral-bg)', ink: 'var(--wb-neutral-ink)', active: false };
  }
  return { label: rawState || '未知', bg: 'var(--wb-neutral-bg)', ink: 'var(--wb-neutral-ink)', active: false };
}

export function extractNoteMarkdown(note: { data?: { content?: unknown } } | null | undefined): string {
  const content = note?.data?.content;
  if (typeof content === 'string') return content;
  if (content && typeof content === 'object' && 'md' in content) {
    return String((content as { md?: unknown }).md ?? '');
  }
  return '';
}

export function classNames(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}
