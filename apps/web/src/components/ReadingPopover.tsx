import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Palette, Type, X } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { SCENES, THEME_PRESETS, type SceneId, type SceneOverride } from '../lib/theme';
import {
  READING_FONT_SIZES,
  READING_LINE_HEIGHTS,
  type ReadingFontFamily,
  type ReadingMeasure,
} from '../lib/reading';

const SCENE_OPTIONS: Array<{ id: SceneOverride; label: string }> = [
  { id: 'auto', label: '自动' },
  { id: 'dawn', label: '晨曦' },
  { id: 'daylight', label: '清昼' },
  { id: 'dusk', label: '暮色' },
  { id: 'night', label: '墨夜' },
];

const FONT_OPTIONS: Array<{ id: ReadingFontFamily; label: string }> = [
  { id: 'serif', label: '衬线' },
  { id: 'sans', label: '无衬线' },
  { id: 'mono', label: '等宽' },
];

const LH_OPTIONS: Array<{ value: (typeof READING_LINE_HEIGHTS)[number]; label: string }> = [
  { value: 1.6, label: '紧凑' },
  { value: 1.85, label: '舒适' },
  { value: 2.05, label: '宽松' },
];

const MEASURE_OPTIONS: Array<{ id: ReadingMeasure; label: string }> = [
  { id: 'narrow', label: '680' },
  { id: 'standard', label: '760' },
  { id: 'wide', label: '920' },
  { id: 'full', label: '全宽' },
];

interface PopoverPos {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

export function ReadingPopover({
  label = '主题与排版',
  compact = false,
  align = 'right',
}: {
  label?: string;
  compact?: boolean;
  align?: 'left' | 'right';
}) {
  const {
    preset,
    sceneOverride,
    scene,
    paperTexture,
    readingPrefs,
    setPreset,
    setSceneOverride,
    setPaperTexture,
    updateReadingPrefs,
  } = useTheme();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<PopoverPos>({ top: 56, left: 12, width: 320, maxHeight: 520 });

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const width = Math.min(360, Math.max(264, vw - margin * 2));
    const maxHeight = Math.max(260, vh - margin * 2);
    const rect = trigger.getBoundingClientRect();
    const measuredH = Math.min(panelRef.current?.offsetHeight || 560, maxHeight);

    let left = align === 'left' ? rect.left : rect.right - width;
    if (left + width > vw - margin) left = vw - margin - width;
    if (left < margin) left = margin;

    const spaceBelow = vh - rect.bottom - margin - 8;
    const spaceAbove = rect.top - margin - 8;
    let top: number;
    if (spaceBelow >= measuredH || spaceBelow >= spaceAbove) {
      top = Math.min(rect.bottom + 8, vh - margin - measuredH);
    } else {
      top = Math.max(margin, rect.top - measuredH - 8);
    }
    top = Math.max(margin, Math.min(top, vh - margin - Math.min(measuredH, maxHeight)));

    setPos({ top: Math.round(top), left: Math.round(left), width: Math.round(width), maxHeight: Math.round(maxHeight) });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = requestAnimationFrame(updatePosition);
    return () => cancelAnimationFrame(raf);
  }, [open, preset, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  const sizeIdx = READING_FONT_SIZES.indexOf(readingPrefs.fontSize as (typeof READING_FONT_SIZES)[number]);

  const dialog = open && typeof document !== 'undefined'
    ? createPortal(
        <div
          ref={panelRef}
          role="dialog"
          aria-label="主题与阅读排版设置"
          className="wb-card fixed z-[70] overflow-y-auto p-4"
          style={{
            top: pos.top,
            left: pos.left,
            width: pos.width,
            maxHeight: pos.maxHeight,
            boxShadow: 'var(--wb-shadow-md)',
          }}
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold" style={{ color: 'var(--wb-ink)' }}>
              主题场景
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="wb-btn wb-btn-ghost p-1"
              aria-label="关闭"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {THEME_PRESETS.map((item) => {
              const active = preset === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPreset(item.id)}
                  className="flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition"
                  style={{
                    borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                    backgroundColor: active ? 'var(--wb-accent-soft)' : 'var(--wb-surface-subtle)',
                  }}
                >
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold"
                    style={{
                      background: `linear-gradient(135deg, ${item.swatchPaper} 50%, ${item.swatchCanvas} 50%)`,
                      borderColor: active ? item.swatchOrnament : 'var(--wb-border-strong)',
                    }}
                  >
                    <span
                      className="flex h-3.5 w-3.5 items-center justify-center rounded-full text-[8px] text-white"
                      style={{ backgroundColor: item.swatchAccent }}
                    >
                      {item.id === 'paper' ? '' : ''}
                    </span>
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1 truncate text-xs font-semibold" style={{ color: 'var(--wb-ink)' }}>
                      <span style={{ color: item.swatchOrnament }} className="text-[10px] leading-none">{item.ornamentGlyph}</span>
                      <span className="truncate">{item.name}</span>
                    </span>
                    <span className="block truncate text-[10px]" style={{ color: 'var(--wb-ink-muted)' }}>
                      {item.id === 'auto-scene' ? `${SCENES[scene].name} · 自动` : item.category}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {preset === 'auto-scene' && (
            <div className="mt-3">
              <p className="mb-1.5 text-[11px]" style={{ color: 'var(--wb-ink-muted)' }}>
                时辰场景预览（当前：{SCENES[scene].name} · {SCENES[scene].hoursLabel}）
              </p>
              <div className="flex flex-wrap gap-1">
                {SCENE_OPTIONS.map((opt) => {
                  const active = sceneOverride === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSceneOverride(opt.id as SceneOverride | SceneId)}
                      className="rounded-md border px-2 py-1 text-[11px] font-medium"
                      style={{
                        borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                        backgroundColor: active ? 'var(--wb-accent-soft)' : 'transparent',
                        color: active ? 'var(--wb-accent-ink)' : 'var(--wb-ink-secondary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <label className="mt-3 flex items-center justify-between border-t pt-3 text-xs" style={{ borderColor: 'var(--wb-border)', color: 'var(--wb-ink-secondary)' }}>
            <span>画布暗纹与书页装饰</span>
            <input
              type="checkbox"
              checked={paperTexture}
              onChange={(e) => setPaperTexture(e.target.checked)}
            />
          </label>

          <div className="mt-3 space-y-3 border-t pt-3" style={{ borderColor: 'var(--wb-border)' }}>
            <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--wb-ink)' }}>
              <Type className="h-3.5 w-3.5" />
              阅读排版
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>字体</span>
              <div className="inline-flex rounded-lg border p-0.5" style={{ borderColor: 'var(--wb-border)' }}>
                {FONT_OPTIONS.map((opt) => {
                  const active = readingPrefs.fontFamily === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateReadingPrefs({ fontFamily: opt.id })}
                      className="rounded-md px-2 py-1 text-xs font-medium"
                      style={{
                        backgroundColor: active ? 'var(--wb-accent-soft)' : 'transparent',
                        color: active ? 'var(--wb-accent-ink)' : 'var(--wb-ink-secondary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>字号</span>
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  className="wb-btn wb-btn-secondary wb-btn-sm px-2.5"
                  disabled={sizeIdx <= 0}
                  onClick={() => updateReadingPrefs({ fontSize: READING_FONT_SIZES[Math.max(0, sizeIdx - 1)] })}
                >
                  A-
                </button>
                <span className="w-11 text-center text-xs font-semibold tabular-nums">{readingPrefs.fontSize}px</span>
                <button
                  type="button"
                  className="wb-btn wb-btn-secondary wb-btn-sm px-2.5"
                  disabled={sizeIdx === READING_FONT_SIZES.length - 1}
                  onClick={() =>
                    updateReadingPrefs({
                      fontSize: READING_FONT_SIZES[Math.min(READING_FONT_SIZES.length - 1, (sizeIdx < 0 ? 3 : sizeIdx) + 1)],
                    })
                  }
                >
                  A+
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>行距</span>
              <div className="inline-flex rounded-lg border p-0.5" style={{ borderColor: 'var(--wb-border)' }}>
                {LH_OPTIONS.map((opt) => {
                  const active = Math.abs(readingPrefs.lineHeight - opt.value) < 0.01;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updateReadingPrefs({ lineHeight: opt.value })}
                      className="rounded-md px-2 py-1 text-xs font-medium"
                      style={{
                        backgroundColor: active ? 'var(--wb-accent-soft)' : 'transparent',
                        color: active ? 'var(--wb-accent-ink)' : 'var(--wb-ink-secondary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs" style={{ color: 'var(--wb-ink-muted)' }}>版心</span>
              <div className="inline-flex rounded-lg border p-0.5" style={{ borderColor: 'var(--wb-border)' }}>
                {MEASURE_OPTIONS.map((opt) => {
                  const active = readingPrefs.measure === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateReadingPrefs({ measure: opt.id })}
                      className="rounded-md px-2 py-1 text-xs font-medium"
                      style={{
                        backgroundColor: active ? 'var(--wb-accent-soft)' : 'transparent',
                        color: active ? 'var(--wb-accent-ink)' : 'var(--wb-ink-secondary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <div className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`wb-btn wb-btn-secondary wb-btn-sm ${compact ? 'px-2' : ''}`}
        aria-expanded={open}
        aria-label={label}
        title={label}
      >
        <Palette className="h-3.5 w-3.5" />
        {!compact && <span className="hidden sm:inline">{label}</span>}
      </button>
      {dialog}
    </div>
  );
}
