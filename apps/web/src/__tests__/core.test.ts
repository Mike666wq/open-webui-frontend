import { describe, expect, it, beforeEach } from 'vitest';
import { extractErrorMessage } from '../api/client';
import {
  countReadableWords,
  extractNoteMarkdown,
  formatBytes,
  formatDocVersionLabel,
  formatDuration,
  getRecordingStateMeta,
  getServicePhaseMeta,
  normalizeServicePhase,
  renderMarkdown,
  renderRichMarkdown,
  stripMarkdownExcerpt,
} from '../lib/format';
import {
  THEME_PRESETS,
  applyTheme,
  getSavedTheme,
  getThemeColorHex,
  isPresetDark,
  resolveSceneForHour,
  resolveTheme,
  saveTheme,
} from '../lib/theme';
import { getSavedReadingPrefs, saveReadingPrefs } from '../lib/reading';
import { resolveSearchUrl } from '../components/CommandPalette';
import { flattenMediaCandidates, normalizeAssignedModelId } from '../api/settings';

describe('extractErrorMessage', () => {
  it('handles plain strings and FastAPI details cleanly without [object Object]', () => {
    expect(extractErrorMessage('出错了')).toBe('出错了');
    expect(extractErrorMessage({ detail: '未授权访问' })).toBe('未授权访问');
    expect(extractErrorMessage({ detail: { message: '上游连接超时' } })).toBe('上游连接超时');
    expect(extractErrorMessage({ detail: [{ loc: ['body', 'url'], msg: 'invalid url' }] })).toContain('body.url: invalid url');
    expect(extractErrorMessage({ error: { reason: 'quota exceeded' } })).toBe('quota exceeded');
    expect(extractErrorMessage({})).not.toContain('[object Object]');
  });
});

describe('format helpers', () => {
  it('formats bytes and durations', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatDuration(65)).toBe('01:05');
    expect(formatDuration(3661)).toBe('1:01:01');
  });

  it('maps unknown service phase to neutral slate, never error red', () => {
    expect(normalizeServicePhase('ready')).toBe('online');
    expect(normalizeServicePhase('loading')).toBe('starting');
    expect(normalizeServicePhase('stopped')).toBe('offline');
    expect(normalizeServicePhase('failed')).toBe('error');
    expect(normalizeServicePhase('weird-state')).toBe('unknown');

    const unknownMeta = getServicePhaseMeta('unknown');
    expect(unknownMeta.label).toBe('未知');
    expect(unknownMeta.bg).toBe('var(--wb-neutral-bg)');
    expect(unknownMeta.bg).not.toBe('var(--wb-err-bg)');
  });

  it('maps recording states accurately', () => {
    expect(getRecordingStateMeta('transcribing').active).toBe(true);
    expect(getRecordingStateMeta('completed').active).toBe(false);
    expect(getRecordingStateMeta('failed').label).toBe('失败');
  });

  it('extracts markdown from note objects and sanitizes HTML output', () => {
    expect(extractNoteMarkdown({ data: { content: { md: '# Hi' } } })).toBe('# Hi');
    expect(extractNoteMarkdown({ data: { content: 'plain' } })).toBe('plain');
    const html = renderMarkdown('**bold** <script>alert(1)</script>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).not.toContain('<script>');
  });

  it('strips markdown excerpts, ignores base64 images in word counts, and formats version labels', () => {
    const raw = [
      '# 单片机复习笔记',
      '> 依据：[串口文档](https://example.com)',
      '| 术语 | 含义 |',
      '| --- | --- |',
      '| SCON | 控制寄存器 |',
      `![img](data:image/png;base64,${'A'.repeat(2000)})`,
      '**重点** `9600`',
    ].join('\n');
    const excerpt = stripMarkdownExcerpt(raw, 120);
    expect(excerpt).not.toMatch(/[#|>]|data:image|---/);
    expect(excerpt).toContain('单片机复习笔记');
    expect(excerpt).toContain('串口文档');
    expect(excerpt).toContain('SCON');

    const words = countReadableWords(raw);
    expect(words).toBeGreaterThan(15);
    expect(words).toBeLessThan(80);

    expect(formatDocVersionLabel(3)).toBe('v3');
    expect(formatDocVersionLabel('12')).toBe('v12');
    expect(formatDocVersionLabel('sha256:885122803fd75940abcd')).toBe('sha256:88512280');
    expect(formatDocVersionLabel(undefined)).toBe('');
  });
});

describe('theme helpers', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  it('persists and applies light/dark/system modes', () => {
    expect(getSavedTheme()).toBe('system');
    expect(saveTheme('dark')).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(getSavedTheme()).toBe('dark');
    expect(resolveTheme('light')).toBe('light');
    expect(applyTheme('light')).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('resolves time-of-day scenes accurately', () => {
    expect(resolveSceneForHour(6)).toBe('dawn');
    expect(resolveSceneForHour(14)).toBe('daylight');
    expect(resolveSceneForHour(18)).toBe('dusk');
    expect(resolveSceneForHour(23)).toBe('night');
    expect(resolveSceneForHour(2)).toBe('night');
  });

  it('persists reading typography preferences', () => {
    saveReadingPrefs({ fontFamily: 'sans', fontSize: 20, lineHeight: 2.05, measure: 'wide' });
    const loaded = getSavedReadingPrefs();
    expect(loaded.fontFamily).toBe('sans');
    expect(loaded.fontSize).toBe(20);
    expect(loaded.measure).toBe('wide');
  });

  it('defines 15 curated themes with valid dark flags and hex theme colors', () => {
    expect(THEME_PRESETS).toHaveLength(15);
    const ids = new Set(THEME_PRESETS.map((t) => t.id));
    for (const id of [
      'auto-scene',
      'paper',
      'sakura',
      'jade',
      'palace',
      'sepia',
      'editorial',
      'aurora',
      'lavender',
      'ink',
      'forest',
      'ocean',
      'espresso',
      'cyber',
      'oled',
    ] as const) {
      expect(ids.has(id)).toBe(true);
      expect(getThemeColorHex(id, 'daylight')).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(isPresetDark('ink', 'daylight')).toBe(true);
    expect(isPresetDark('forest', 'daylight')).toBe(true);
    expect(isPresetDark('ocean', 'daylight')).toBe(true);
    expect(isPresetDark('espresso', 'daylight')).toBe(true);
    expect(isPresetDark('cyber', 'daylight')).toBe(true);
    expect(isPresetDark('oled', 'daylight')).toBe(true);
    expect(isPresetDark('paper', 'night')).toBe(false);
    expect(isPresetDark('sakura', 'night')).toBe(false);
    expect(isPresetDark('jade', 'night')).toBe(false);
    expect(isPresetDark('palace', 'night')).toBe(false);
    expect(isPresetDark('aurora', 'night')).toBe(false);
    expect(isPresetDark('lavender', 'night')).toBe(false);
    expect(isPresetDark('sepia', 'night')).toBe(false);
    expect(isPresetDark('editorial', 'night')).toBe(false);
  });
});

describe('renderRichMarkdown', () => {
  it('extracts headings, wraps tables/code headers, and renders KaTeX outside code', () => {
    const src = [
      '# 一级标题',
      '',
      '公式 $E=mc^2$ 与代码 `$not_math$`。',
      '',
      '## 二级标题',
      '',
      '```ts',
      'const a = "$literal$";',
      '```',
      '',
      '| A | B |',
      '| - | - |',
      '| 1 | 2 |',
    ].join('\n');
    const { html, headings } = renderRichMarkdown(src);
    expect(headings.map((h) => [h.level, h.text])).toEqual([
      [1, '一级标题'],
      [2, '二级标题'],
    ]);
    expect(html).toContain('class="wb-code-header"');
    expect(html).toContain('class="wb-code-copy"');
    expect(html).toContain('class="wb-table-wrap"');
    expect(html).toContain('katex');
    expect(html).toContain('$not_math$');
    expect(html).toContain('$literal$');
  });
});

describe('resolveSearchUrl', () => {
  it('preserves exact MCP deep-link paths', () => {
    expect(resolveSearchUrl({ id: 'n1', kind: 'note', title: 'A', url: '/x' })).toBe('/notes/n1');
    expect(resolveSearchUrl({ id: 'k1', kind: 'knowledge', title: 'B', url: '/x' })).toBe('/workspace/knowledge/k1');
    expect(
      resolveSearchUrl({ id: 'f1', kind: 'knowledge_file', title: 'C', url: '/x', knowledge_id: 'k1', file_id: 'f1' }),
    ).toBe('/workspace/knowledge/k1?file=f1');
    expect(resolveSearchUrl({ id: 'r1', kind: 'recording', title: 'D', url: '/x', recording_id: 'r1' })).toBe(
      '/notes/recordings?id=r1',
    );
  });
});

describe('media assignment helpers', () => {
  it('flattens nested backend candidate connections and flat fallback items', () => {
    const nested = flattenMediaCandidates([
      {
        connection_id: 'conn-1',
        name: 'LM Studio',
        models: [
          { id: 'provider:conn-1:qwen3-emb', upstream_id: 'qwen3-emb', display_name: 'Qwen3 Embedding' },
          { id: 'm2', upstream_id: 'bge-m3' },
        ],
      },
      { connection_id: 'conn-empty', name: 'Empty', models: [] },
    ]);
    expect(nested).toEqual([
      { connection_id: 'conn-1', connection_name: 'LM Studio', model_id: 'qwen3-emb', label: 'Qwen3 Embedding' },
      { connection_id: 'conn-1', connection_name: 'LM Studio', model_id: 'bge-m3', label: 'bge-m3' },
    ]);

    const flat = flattenMediaCandidates([
      { connection_id: 'c1', connection_name: 'Local', model_id: 'asr-1', label: 'ASR 1' },
      { connection_id: 'c2', name: 'Bad' },
    ]);
    expect(flat).toEqual([
      { connection_id: 'c1', connection_name: 'Local', model_id: 'asr-1', label: 'ASR 1' },
    ]);
  });

  it('normalizes assigned model IDs cleanly', () => {
    expect(normalizeAssignedModelId({ purpose: 'embedding', upstream_model: 'qwen3-emb' })).toBe('qwen3-emb');
    expect(normalizeAssignedModelId({ purpose: 'embedding', model: 'provider:uuid-123:text-embedding-qwen3' })).toBe(
      'text-embedding-qwen3',
    );
    expect(normalizeAssignedModelId({ purpose: 'embedding', model_id: 'm1' })).toBe('m1');
    expect(normalizeAssignedModelId({ purpose: 'embedding' })).toBe('');
  });
});
