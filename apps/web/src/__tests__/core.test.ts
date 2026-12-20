import { describe, expect, it, beforeEach } from 'vitest';
import { extractErrorMessage } from '../api/client';
import {
  extractNoteMarkdown,
  formatBytes,
  formatDuration,
  getRecordingStateMeta,
  getServicePhaseMeta,
  normalizeServicePhase,
  renderMarkdown,
} from '../lib/format';
import { applyTheme, getSavedTheme, resolveTheme, saveTheme } from '../lib/theme';
import { resolveSearchUrl } from '../components/CommandPalette';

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
