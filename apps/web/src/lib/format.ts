import { marked } from 'marked';
import DOMPurify from 'dompurify';
import katex from 'katex';

marked.setOptions({
  breaks: true,
  gfm: true,
});

export interface RichMarkdownHeading {
  id: string;
  level: number;
  text: string;
}

function renderKatexOutsideCode(markdown: string): { text: string; tokens: Array<{ key: string; html: string }> } {
  const tokens: Array<{ key: string; html: string }> = [];
  const stash = (raw: string, displayMode: boolean) => {
    const key = `@@WBKATEX_${tokens.length}@@`;
    try {
      const html = katex.renderToString(raw.trim(), { displayMode, throwOnError: false, strict: 'ignore' });
      tokens.push({ key, html });
    } catch {
      tokens.push({ key, html: raw });
    }
    return key;
  };

  // Preserve fenced code blocks and inline code spans untouched.
  const codeBlocks: Array<{ key: string; raw: string }> = [];
  let text = markdown.replace(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`)/g, (match) => {
    const key = `@@WBCODE_${codeBlocks.length}@@`;
    codeBlocks.push({ key, raw: match });
    return key;
  });

  // Display math $$...$$
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => `\n\n${stash(expr, true)}\n\n`);
  // Inline math $...$ (avoid matching currency like $100 and $200 or empty $$)
  text = text.replace(/(?<!\$)\$(?!\s)([^\n$]+?)(?<!\s)\$(?!\$)/g, (full, expr: string) => {
    if (/^\d+(?:[.,]\d+)?$/.test(expr.trim())) return full;
    return stash(expr, false);
  });

  for (const cb of codeBlocks) {
    text = text.replace(cb.key, () => cb.raw);
  }
  return { text, tokens };
}

function postProcessHtml(html: string): { html: string; headings: RichMarkdownHeading[] } {
  const headings: RichMarkdownHeading[] = [];
  let headingCounter = 0;

  let processed = html.replace(
    /<h([1-3])([^>]*)>([\s\S]*?)<\/h\1>/gi,
    (_full, levelStr: string, attrs: string, inner: string) => {
      const level = Number(levelStr);
      const id = `h-${headingCounter++}`;
      const plainText = inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      headings.push({ id, level, text: plainText || `章节 ${headingCounter}` });
      const cleanAttrs = attrs.replace(/\s*id="[^"]*"/i, '');
      return `<h${level}${cleanAttrs} id="${id}">${inner}</h${level}>`;
    },
  );

  // Wrap tables for clean horizontal scrolling
  processed = processed.replace(/<table([\s\S]*?)<\/table>/gi, '<div class="wb-table-wrap"><table$1</table></div>');

  // Wrap fenced code blocks with dedicated header bar & copy button (never overlaps line 1)
  processed = processed.replace(
    /<pre><code(?:\s+class="language-([^"]*)")?>([\s\S]*?)<\/code><\/pre>/gi,
    (_full, langRaw: string | undefined, codeInner: string) => {
      const lang = (langRaw || 'text').replace(/[^a-zA-Z0-9_+#.-]/g, '') || 'text';
      return `<div class="wb-code-block"><div class="wb-code-header"><span class="wb-code-lang">${lang}</span><button type="button" class="wb-code-copy">复制</button></div><pre><code class="language-${lang}">${codeInner}</code></pre></div>`;
    },
  );

  return { html: processed, headings };
}

export function renderRichMarkdown(source: string): { html: string; headings: RichMarkdownHeading[] } {
  const { text, tokens } = renderKatexOutsideCode(source || '');
  let rawHtml = marked.parse(text, { async: false }) as string;

  for (const tok of tokens) {
    rawHtml = rawHtml.replace(tok.key, () => tok.html);
  }

  const sanitized = DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true, mathMl: true, svg: true },
    ADD_ATTR: ['target', 'rel', 'aria-hidden', 'style', 'id', 'class'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed'],
  });

  return postProcessHtml(sanitized);
}

export function renderMarkdown(source: string): string {
  return renderRichMarkdown(source).html;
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

export function stripMarkdownExcerpt(source: string | null | undefined, maxLen = 140): string {
  if (!source) return '';
  let s = String(source);
  s = s.replace(/!\[[^\]]*\]\(\s*data:[^)]*\)/gi, ' ');
  s = s.replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, ' ');
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  s = s.replace(/```[\w+-]*|~~~[\w+-]*/g, ' ');
  s = s.replace(/<[^>]+>/g, ' ');
  const cleanedLines: string[] = [];
  for (const rawLine of s.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(line)) continue;
    if (/^[-*_]{3,}$/.test(line)) continue;
    cleanedLines.push(
      line
        .replace(/^#{1,6}\s+/, '')
        .replace(/^>\s*/, '')
        .replace(/^[-*+]\s+/, '')
        .replace(/^\d+\.\s+/, '')
        .replace(/\|/g, ' '),
    );
  }
  const out = cleanedLines.join(' ').replace(/[*_`~]+/g, '').replace(/\s+/g, ' ').trim();
  if (maxLen > 0 && out.length > maxLen) return out.slice(0, maxLen).trimEnd();
  return out;
}

export function countReadableWords(source: string | null | undefined): number {
  if (!source) return 0;
  let s = String(source);
  s = s.replace(/!\[([^\]]*)\]\(\s*data:[^)]*\)/gi, '$1');
  s = s.replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '');
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  s = s.replace(/<[^>]+>/g, '');
  s = s.replace(/```[\w+-]*|~~~[\w+-]*/g, '');
  s = s.replace(/[#>*_`~|\-]+/g, '');
  s = s.replace(/\s+/g, '');
  return s.length;
}

export function formatDocVersionLabel(version: string | number | null | undefined): string {
  if (version === undefined || version === null || version === '') return '';
  if (typeof version === 'number' || /^\d+$/.test(String(version).trim())) {
    return `v${String(version).trim()}`;
  }
  const raw = String(version).trim();
  const sha = /^sha256:([0-9a-f]+)/i.exec(raw);
  if (sha) {
    return `sha256:${sha[1].slice(0, 8)}`;
  }
  return raw;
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
