export type ThemePreset = 'auto-scene' | 'paper' | 'sepia' | 'editorial' | 'ink' | 'forest';
export type SceneId = 'dawn' | 'daylight' | 'dusk' | 'night';
export type ResolvedThemePreset = Exclude<ThemePreset, 'auto-scene'>;
export type SceneOverride = 'auto' | SceneId;

export interface ThemeMeta {
  id: ThemePreset;
  name: string;
  subtitle: string;
  dark: boolean;
  swatchCanvas: string;
  swatchPaper: string;
  swatchAccent: string;
}

export interface SceneMeta {
  id: SceneId;
  name: string;
  hoursLabel: string;
  greeting: string;
  subtitle: string;
  badge: string;
  dark: boolean;
}

export const THEME_PRESETS: ThemeMeta[] = [
  {
    id: 'auto-scene',
    name: '随光流转',
    subtitle: '随晨昏自动切换场景',
    dark: false,
    swatchCanvas: '#efeae0',
    swatchPaper: '#f8f5ef',
    swatchAccent: '#24465e',
  },
  {
    id: 'paper',
    name: '素笺',
    subtitle: '暖白宣纸与黛青',
    dark: false,
    swatchCanvas: '#f1ebe0',
    swatchPaper: '#f8f3ea',
    swatchAccent: '#24465e',
  },
  {
    id: 'sepia',
    name: '羊皮',
    subtitle: '米黄纸面护眼长读',
    dark: false,
    swatchCanvas: '#eadec4',
    swatchPaper: '#f4ecd8',
    swatchAccent: '#7c5222',
  },
  {
    id: 'editorial',
    name: '清瓷',
    subtitle: '清爽杂志冷白',
    dark: false,
    swatchCanvas: '#f5f7fa',
    swatchPaper: '#ffffff',
    swatchAccent: '#2b4a78',
  },
  {
    id: 'ink',
    name: '墨夜',
    subtitle: '低眩光炭黑书房',
    dark: true,
    swatchCanvas: '#101215',
    swatchPaper: '#16181c',
    swatchAccent: '#2f6b94',
  },
  {
    id: 'forest',
    name: '松烟',
    subtitle: '深邃松林夜读',
    dark: true,
    swatchCanvas: '#0e1411',
    swatchPaper: '#141c18',
    swatchAccent: '#2a6b52',
  },
];

export const SCENES: Record<SceneId, SceneMeta> = {
  dawn: {
    id: 'dawn',
    name: '晨曦',
    hoursLabel: '05:00–10:00',
    greeting: '早安',
    subtitle: '薄雾初散，适合整理今日思路与短笺。',
    badge: '晨曦 · 轻雾纸面',
    dark: false,
  },
  daylight: {
    id: 'daylight',
    name: '清昼',
    hoursLabel: '10:00–17:00',
    greeting: '见字如面',
    subtitle: '光线澄澈，适合深度阅读与资料归档。',
    badge: '清昼 · 澄净宣纸',
    dark: false,
  },
  dusk: {
    id: 'dusk',
    name: '暮色',
    hoursLabel: '17:00–21:00',
    greeting: '傍晚好',
    subtitle: '余晖渐暖，放慢节奏回顾摘录与录音。',
    badge: '暮色 · 温润暖纸',
    dark: false,
  },
  night: {
    id: 'night',
    name: '墨夜',
    hoursLabel: '21:00–05:00',
    greeting: '夜深了',
    subtitle: '低眩光炭墨灯影，静心阅读不刺眼。',
    badge: '墨夜 · 柔光炭黑',
    dark: true,
  },
};

export const THEME_PRESET_KEY = 'workbench-preset';
export const SCENE_OVERRIDE_KEY = 'wb-scene-override';
export const PAPER_TEXTURE_KEY = 'wb-paper-texture';
export const HOME_COVER_KEY = 'wb-home-cover';

export function resolveSceneForHour(hour: number): SceneId {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 5 && h < 10) return 'dawn';
  if (h >= 10 && h < 17) return 'daylight';
  if (h >= 17 && h < 21) return 'dusk';
  return 'night';
}

export function getSavedPreset(): ThemePreset {
  try {
    const raw = localStorage.getItem(THEME_PRESET_KEY);
    if (
      raw === 'auto-scene' ||
      raw === 'paper' ||
      raw === 'sepia' ||
      raw === 'editorial' ||
      raw === 'ink' ||
      raw === 'forest'
    ) {
      return raw;
    }
    // Migrate legacy theme key seamlessly
    const legacy = localStorage.getItem('workbench-theme');
    if (legacy === 'dark') return 'ink';
    if (legacy === 'light') return 'paper';
  } catch {
    // ignore storage errors
  }
  return 'auto-scene';
}

export function getSavedSceneOverride(): SceneOverride {
  try {
    const raw = localStorage.getItem(SCENE_OVERRIDE_KEY);
    if (raw === 'auto' || raw === 'dawn' || raw === 'daylight' || raw === 'dusk' || raw === 'night') {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'auto';
}

export function getSavedPaperTexture(): boolean {
  try {
    const raw = localStorage.getItem(PAPER_TEXTURE_KEY);
    if (raw === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

export function getSavedHomeCover(): string | null {
  try {
    const raw = localStorage.getItem(HOME_COVER_KEY);
    return raw && raw.startsWith('data:image/') ? raw : null;
  } catch {
    return null;
  }
}

export function getEffectiveScene(override: SceneOverride, date = new Date()): SceneId {
  return override === 'auto' ? resolveSceneForHour(date.getHours()) : override;
}

export function isPresetDark(preset: ThemePreset, scene: SceneId): boolean {
  if (preset === 'ink' || preset === 'forest') return true;
  if (preset === 'auto-scene') return SCENES[scene].dark;
  return false;
}

export function getThemeColorHex(preset: ThemePreset, scene: SceneId): string {
  if (preset === 'ink') return '#101215';
  if (preset === 'forest') return '#0e1411';
  if (preset === 'sepia') return '#eadec4';
  if (preset === 'editorial') return '#f5f7fa';
  if (preset === 'paper') return '#f1ebe0';
  switch (scene) {
    case 'dawn':
      return '#f2ede4';
    case 'daylight':
      return '#efeae0';
    case 'dusk':
      return '#ebe0cf';
    case 'night':
    default:
      return '#101215';
  }
}

export function applyThemeState(
  preset: ThemePreset,
  sceneOverride: SceneOverride,
  paperTexture: boolean,
): { scene: SceneId; resolved: 'light' | 'dark' } {
  const scene = getEffectiveScene(sceneOverride);
  const dark = isPresetDark(preset, scene);
  const resolved: 'light' | 'dark' = dark ? 'dark' : 'light';
  if (typeof document !== 'undefined') {
    const el = document.documentElement;
    el.classList.toggle('dark', dark);
    el.dataset.theme = resolved;
    el.dataset.preset = preset;
    el.dataset.scene = scene;
    el.dataset.texture = paperTexture ? 'on' : 'off';
    const meta = document.getElementById('theme-color-meta');
    if (meta) meta.setAttribute('content', getThemeColorHex(preset, scene));
  }
  return { scene, resolved };
}

export function savePreset(preset: ThemePreset): void {
  try {
    localStorage.setItem(THEME_PRESET_KEY, preset);
  } catch {
    // ignore
  }
}

export function saveSceneOverride(override: SceneOverride): void {
  try {
    localStorage.setItem(SCENE_OVERRIDE_KEY, override);
  } catch {
    // ignore
  }
}

export function savePaperTexture(enabled: boolean): void {
  try {
    localStorage.setItem(PAPER_TEXTURE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore
  }
}

export function saveHomeCover(dataUrl: string | null): void {
  try {
    if (dataUrl) localStorage.setItem(HOME_COVER_KEY, dataUrl);
    else localStorage.removeItem(HOME_COVER_KEY);
  } catch {
    // ignore quota errors
  }
}

/**
 * Downscale a user-selected image client-side into a lightweight JPEG data URL
 * (max 1400px wide, q=0.78) so it stays tiny and instant inside localStorage.
 */
export async function compressCoverImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('无法解析该图片格式'));
      img.onload = () => {
        const maxW = 1400;
        const maxH = 600;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        const scale = Math.min(1, maxW / w, maxH / h);
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('浏览器不支持画布压缩'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

// Legacy compatibility exports for existing unit tests / callers
export type ThemeMode = 'system' | 'light' | 'dark';
export function getSavedTheme(): ThemeMode {
  const p = getSavedPreset();
  if (p === 'ink' || p === 'forest') return 'dark';
  if (p === 'paper' || p === 'sepia' || p === 'editorial') return 'light';
  return 'system';
}
export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  return resolveSceneForHour(new Date().getHours()) === 'night' ? 'dark' : 'light';
}
export function applyTheme(mode: ThemeMode): 'light' | 'dark' {
  const preset: ThemePreset = mode === 'dark' ? 'ink' : mode === 'light' ? 'paper' : 'auto-scene';
  return applyThemeState(preset, 'auto', getSavedPaperTexture()).resolved;
}
export function saveTheme(mode: ThemeMode): 'light' | 'dark' {
  const preset: ThemePreset = mode === 'dark' ? 'ink' : mode === 'light' ? 'paper' : 'auto-scene';
  savePreset(preset);
  return applyThemeState(preset, 'auto', getSavedPaperTexture()).resolved;
}
