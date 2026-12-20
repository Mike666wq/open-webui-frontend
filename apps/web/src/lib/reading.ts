import { apiRequest } from '../api/client';

export type ReadingFontFamily = 'serif' | 'sans' | 'mono';
export type ReadingMeasure = 'narrow' | 'standard' | 'wide' | 'full';

export interface ReadingPrefs {
  fontFamily: ReadingFontFamily;
  fontSize: number;
  lineHeight: number;
  measure: ReadingMeasure;
}

export const READING_FONT_SIZES = [15, 16, 17, 18, 20, 22] as const;
export const READING_LINE_HEIGHTS = [1.6, 1.85, 2.05] as const;
export const READING_MEASURE_PX: Record<ReadingMeasure, string> = {
  narrow: '680px',
  standard: '760px',
  wide: '920px',
  full: '100%',
};

export const FONT_STACKS: Record<ReadingFontFamily, string> = {
  serif: "'Songti SC', 'STSong', 'Noto Serif SC', 'Source Han Serif SC', Georgia, Cambria, serif",
  sans: "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans CJK SC', 'Segoe UI', sans-serif",
  mono: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Noto Sans Mono CJK SC', monospace",
};

export const DEFAULT_READING_PREFS: ReadingPrefs = {
  fontFamily: 'serif',
  fontSize: 18,
  lineHeight: 1.85,
  measure: 'standard',
};

const PREFS_KEY = 'wb-reading-prefs';
const LAST_READ_KEY = 'wb-last-read';
const LOCAL_POS_PREFIX = 'wb-read-pos:';

export function getSavedReadingPrefs(): ReadingPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_READING_PREFS;
    const parsed = JSON.parse(raw) as Partial<ReadingPrefs>;
    return {
      fontFamily:
        parsed.fontFamily === 'sans' || parsed.fontFamily === 'mono' || parsed.fontFamily === 'serif'
          ? parsed.fontFamily
          : DEFAULT_READING_PREFS.fontFamily,
      fontSize:
        typeof parsed.fontSize === 'number' && parsed.fontSize >= 14 && parsed.fontSize <= 24
          ? parsed.fontSize
          : DEFAULT_READING_PREFS.fontSize,
      lineHeight:
        typeof parsed.lineHeight === 'number' && parsed.lineHeight >= 1.4 && parsed.lineHeight <= 2.3
          ? parsed.lineHeight
          : DEFAULT_READING_PREFS.lineHeight,
      measure:
        parsed.measure === 'narrow' ||
        parsed.measure === 'standard' ||
        parsed.measure === 'wide' ||
        parsed.measure === 'full'
          ? parsed.measure
          : DEFAULT_READING_PREFS.measure,
    };
  } catch {
    return DEFAULT_READING_PREFS;
  }
}

export function applyReadingPrefs(prefs: ReadingPrefs): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  root.setProperty('--wb-read-font', FONT_STACKS[prefs.fontFamily]);
  root.setProperty('--wb-read-size', `${prefs.fontSize}px`);
  root.setProperty('--wb-read-lh', String(prefs.lineHeight));
  root.setProperty('--wb-read-measure', READING_MEASURE_PX[prefs.measure]);
}

export function saveReadingPrefs(prefs: ReadingPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
  applyReadingPrefs(prefs);
}

export interface LastReadRecord {
  kind: 'note' | 'knowledge_file';
  id: string;
  knowledgeId?: string;
  title: string;
  url: string;
  progress: number;
  updatedAt: number;
}

export function getLastRead(): LastReadRecord | null {
  try {
    const raw = localStorage.getItem(LAST_READ_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LastReadRecord;
    return parsed && parsed.id && parsed.url ? parsed : null;
  } catch {
    return null;
  }
}

export function saveLastRead(record: LastReadRecord): void {
  try {
    localStorage.setItem(LAST_READ_KEY, JSON.stringify(record));
  } catch {
    // ignore
  }
}

export function getLocalReadProgress(kind: 'note' | 'file', resourceId: string): number {
  try {
    const raw = localStorage.getItem(`${LOCAL_POS_PREFIX}${kind}:${resourceId}`);
    const val = raw ? Number(raw) : 0;
    return Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0;
  } catch {
    return 0;
  }
}

export function saveLocalReadProgress(kind: 'note' | 'file', resourceId: string, progress: number): void {
  try {
    localStorage.setItem(
      `${LOCAL_POS_PREFIX}${kind}:${resourceId}`,
      String(Math.max(0, Math.min(1, Number(progress.toFixed(4))))),
    );
  } catch {
    // ignore
  }
}

const serverUpdatedAtCache = new Map<string, number>();

export async function syncReadingProgressToServer(
  kind: 'note' | 'file',
  resourceId: string,
  progress: number,
  pageId = 'default',
): Promise<void> {
  const clamped = Math.max(0, Math.min(1, Number(progress.toFixed(4))));
  saveLocalReadProgress(kind, resourceId, clamped);
  const key = `${kind}:${resourceId}:${pageId}`;
  const query = kind === 'note' ? `?page_id=${encodeURIComponent(pageId)}` : '';
  try {
    if (!serverUpdatedAtCache.has(key)) {
      const existing = await apiRequest<{ progress: number | null; updated_at: number }>(
        `/api/v1/reading-progress/${kind}/${encodeURIComponent(resourceId)}${query}`,
        { skipAuthEvent: true },
      );
      serverUpdatedAtCache.set(key, Number(existing?.updated_at || 0));
    }
    const expected = serverUpdatedAtCache.get(key) || 0;
    const saved = await apiRequest<{ progress: number; updated_at: number }>(
      `/api/v1/reading-progress/${kind}/${encodeURIComponent(resourceId)}${query}`,
      {
        method: 'PUT',
        body: { progress: clamped, expected_updated_at: expected },
        skipAuthEvent: true,
      },
    );
    if (saved?.updated_at) serverUpdatedAtCache.set(key, saved.updated_at);
  } catch {
    // Reading progress sync is best-effort and never interrupts reading.
    serverUpdatedAtCache.delete(key);
  }
}
