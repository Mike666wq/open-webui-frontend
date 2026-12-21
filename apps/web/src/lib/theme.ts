export type ThemePreset =
  | 'auto-scene'
  | 'paper'
  | 'sakura'
  | 'jade'
  | 'palace'
  | 'sepia'
  | 'editorial'
  | 'aurora'
  | 'lavender'
  | 'ink'
  | 'forest'
  | 'ocean'
  | 'espresso'
  | 'cyber'
  | 'oled';

export type SceneId = 'dawn' | 'daylight' | 'dusk' | 'night';
export type ResolvedThemePreset = Exclude<ThemePreset, 'auto-scene'>;
export type SceneOverride = 'auto' | SceneId;

export type ThemeCategory = '自然昼夜' | '东方雅韵' | '复古书斋' | '现代质感' | '极客暗夜';

export interface ThemeMeta {
  id: ThemePreset;
  name: string;
  subtitle: string;
  category: ThemeCategory;
  ornamentGlyph: string;
  dark: boolean;
  swatchCanvas: string;
  swatchPaper: string;
  swatchAccent: string;
  swatchAccentFg?: string;
  swatchOrnament: string;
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
    category: '自然昼夜',
    ornamentGlyph: '✦',
    dark: false,
    swatchCanvas: '#efeae0',
    swatchPaper: '#f8f5ef',
    swatchAccent: '#24465e',
    swatchOrnament: '#c27b4b',
  },
  {
    id: 'paper',
    name: '素笺水墨',
    subtitle: '宣纸黛青与朱砂印',
    category: '东方雅韵',
    ornamentGlyph: '印',
    dark: false,
    swatchCanvas: '#f3ede2',
    swatchPaper: '#faf7f0',
    swatchAccent: '#24465e',
    swatchOrnament: '#a93226',
  },
  {
    id: 'sakura',
    name: '樱落和纸',
    subtitle: '春樱淡粉与青海波',
    category: '东方雅韵',
    ornamentGlyph: '❀',
    dark: false,
    swatchCanvas: '#f8eef1',
    swatchPaper: '#fffafc',
    swatchAccent: '#9a2d53',
    swatchOrnament: '#b8426b',
  },
  {
    id: 'sepia',
    name: '羊皮古卷',
    subtitle: '复古手账与暖金纹',
    category: '复古书斋',
    ornamentGlyph: '❖',
    dark: false,
    swatchCanvas: '#eadec4',
    swatchPaper: '#f5edd9',
    swatchAccent: '#7a4c1d',
    swatchOrnament: '#7f5019',
  },
  {
    id: 'editorial',
    name: '清瓷画报',
    subtitle: '瑞士杂志冷白格线',
    category: '现代质感',
    ornamentGlyph: '▪',
    dark: false,
    swatchCanvas: '#f3f5f9',
    swatchPaper: '#ffffff',
    swatchAccent: '#254880',
    swatchOrnament: '#254880',
  },
  {
    id: 'aurora',
    name: '轻雾流光',
    subtitle: '柔和极光轻拟态',
    category: '现代质感',
    ornamentGlyph: '✧',
    dark: false,
    swatchCanvas: '#eef1fa',
    swatchPaper: '#ffffff',
    swatchAccent: '#4b42a6',
    swatchOrnament: '#6d5ce7',
  },
  {
    id: 'ink',
    name: '星夜墨韵',
    subtitle: '静谧星轨炭墨夜读',
    category: '东方雅韵',
    ornamentGlyph: '☾',
    dark: true,
    swatchCanvas: '#0f1218',
    swatchPaper: '#161a23',
    swatchAccent: '#2d6a96',
    swatchOrnament: '#8cb8dc',
  },
  {
    id: 'forest',
    name: '松烟竹影',
    subtitle: '深邃翠竹萤火夜读',
    category: '自然昼夜',
    ornamentGlyph: '❖',
    dark: true,
    swatchCanvas: '#0d1511',
    swatchPaper: '#131e18',
    swatchAccent: '#256d50',
    swatchOrnament: '#6ec49e',
  },
  {
    id: 'espresso',
    name: '暖灯书斋',
    subtitle: '深夜咖啡馆胡桃木',
    category: '复古书斋',
    ornamentGlyph: '◆',
    dark: true,
    swatchCanvas: '#15110e',
    swatchPaper: '#1e1814',
    swatchAccent: '#995013',
    swatchOrnament: '#d9974c',
  },
  {
    id: 'cyber',
    name: '霓虹终端',
    subtitle: '暗夜网格与青磷微光',
    category: '极客暗夜',
    ornamentGlyph: '⌘',
    dark: true,
    swatchCanvas: '#0a0d16',
    swatchPaper: '#111626',
    swatchAccent: '#0c6e91',
    swatchOrnament: '#38bdf8',
  },
  {
    id: 'jade',
    name: '青绿山水',
    subtitle: '石青石绿千里江山',
    category: '东方雅韵',
    ornamentGlyph: '山',
    dark: false,
    swatchCanvas: '#e5efe8',
    swatchPaper: '#f6faf7',
    swatchAccent: '#14665c',
    swatchOrnament: '#1d7569',
  },
  {
    id: 'palace',
    name: '朱墙金瓦',
    subtitle: '宫墙朱红与琉璃金',
    category: '东方雅韵',
    ornamentGlyph: '檐',
    dark: false,
    swatchCanvas: '#f4e8de',
    swatchPaper: '#fcf7f2',
    swatchAccent: '#9e2a25',
    swatchOrnament: '#875c0f',
  },
  {
    id: 'lavender',
    name: '薰衣草田',
    subtitle: '紫雾花田与暮光',
    category: '现代质感',
    ornamentGlyph: '✿',
    dark: false,
    swatchCanvas: '#f0ecf8',
    swatchPaper: '#fbf9ff',
    swatchAccent: '#6244ab',
    swatchOrnament: '#7c5cc4',
  },
  {
    id: 'ocean',
    name: '深海潮汐',
    subtitle: '幽蓝潮声与浮光',
    category: '现代质感',
    ornamentGlyph: '≈',
    dark: true,
    swatchCanvas: '#081320',
    swatchPaper: '#0e1d30',
    swatchAccent: '#0e6f91',
    swatchOrnament: '#2dd4bf',
  },
  {
    id: 'oled',
    name: '纯黑极简',
    subtitle: 'OLED 纯黑高对比',
    category: '极客暗夜',
    ornamentGlyph: '○',
    dark: true,
    swatchCanvas: '#000000',
    swatchPaper: '#050505',
    swatchAccent: '#e5e7eb',
    swatchAccentFg: '#000000',
    swatchOrnament: '#d4d4d4',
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

export const THEME_PRESET_IDS: ThemePreset[] = THEME_PRESETS.map((t) => t.id);

export const THEME_PRESET_KEY = 'workbench-preset';
export const SCENE_OVERRIDE_KEY = 'wb-scene-override';
export const PAPER_TEXTURE_KEY = 'wb-paper-texture';
export const HOME_COVER_KEY = 'wb-home-cover';

export function getThemeMeta(preset: ThemePreset): ThemeMeta {
  return THEME_PRESETS.find((t) => t.id === preset) || THEME_PRESETS[0];
}

export function resolveSceneForHour(hour: number): SceneId {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 5 && h < 10) return 'dawn';
  if (h >= 10 && h < 17) return 'daylight';
  if (h >= 17 && h < 21) return 'dusk';
  return 'night';
}

export function getSavedPreset(): ThemePreset {
  try {
    const raw = localStorage.getItem(THEME_PRESET_KEY) as ThemePreset | null;
    if (raw && THEME_PRESET_IDS.includes(raw)) {
      return raw;
    }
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
  if (
    preset === 'ink' ||
    preset === 'forest' ||
    preset === 'espresso' ||
    preset === 'cyber' ||
    preset === 'ocean' ||
    preset === 'oled'
  )
    return true;
  if (preset === 'auto-scene') return SCENES[scene].dark;
  return false;
}

export function getThemeColorHex(preset: ThemePreset, scene: SceneId): string {
  switch (preset) {
    case 'ink':
      return '#0f1218';
    case 'forest':
      return '#0d1511';
    case 'espresso':
      return '#15110e';
    case 'cyber':
      return '#0a0d16';
    case 'ocean':
      return '#081320';
    case 'oled':
      return '#000000';
    case 'jade':
      return '#e5efe8';
    case 'palace':
      return '#f4e8de';
    case 'lavender':
      return '#f0ecf8';
    case 'sepia':
      return '#eadec4';
    case 'sakura':
      return '#f8eef1';
    case 'editorial':
      return '#f3f5f9';
    case 'aurora':
      return '#eef1fa';
    case 'paper':
      return '#f3ede2';
    case 'auto-scene':
    default:
      switch (scene) {
        case 'dawn':
          return '#f2ede4';
        case 'daylight':
          return '#efeae0';
        case 'dusk':
          return '#ebe0cf';
        case 'night':
        default:
          return '#0f1218';
      }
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
  if (
    p === 'ink' ||
    p === 'forest' ||
    p === 'espresso' ||
    p === 'cyber' ||
    p === 'ocean' ||
    p === 'oled'
  )
    return 'dark';
  if (
    p === 'paper' ||
    p === 'sakura' ||
    p === 'jade' ||
    p === 'palace' ||
    p === 'sepia' ||
    p === 'editorial' ||
    p === 'aurora' ||
    p === 'lavender'
  )
    return 'light';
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
