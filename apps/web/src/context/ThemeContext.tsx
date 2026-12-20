import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  applyThemeState,
  getEffectiveScene,
  getSavedHomeCover,
  getSavedPaperTexture,
  getSavedPreset,
  getSavedSceneOverride,
  saveHomeCover,
  savePaperTexture,
  savePreset,
  saveSceneOverride,
  type SceneId,
  type SceneOverride,
  type ThemeMode,
  type ThemePreset,
} from '../lib/theme';
import {
  applyReadingPrefs,
  getSavedReadingPrefs,
  saveReadingPrefs,
  type ReadingPrefs,
} from '../lib/reading';

interface ThemeContextValue {
  preset: ThemePreset;
  sceneOverride: SceneOverride;
  scene: SceneId;
  resolved: 'light' | 'dark';
  paperTexture: boolean;
  homeCover: string | null;
  readingPrefs: ReadingPrefs;
  setPreset: (preset: ThemePreset) => void;
  setSceneOverride: (override: SceneOverride) => void;
  setPaperTexture: (enabled: boolean) => void;
  setHomeCover: (dataUrl: string | null) => void;
  updateReadingPrefs: (patch: Partial<ReadingPrefs>) => void;
  // Backward-compatible shims
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  cycleMode: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preset, setPresetState] = useState<ThemePreset>(() => getSavedPreset());
  const [sceneOverride, setSceneOverrideState] = useState<SceneOverride>(() => getSavedSceneOverride());
  const [paperTexture, setPaperTextureState] = useState<boolean>(() => getSavedPaperTexture());
  const [homeCover, setHomeCoverState] = useState<string | null>(() => getSavedHomeCover());
  const [readingPrefs, setReadingPrefsState] = useState<ReadingPrefs>(() => getSavedReadingPrefs());

  const [{ scene, resolved }, setApplied] = useState<{ scene: SceneId; resolved: 'light' | 'dark' }>(() =>
    applyThemeState(getSavedPreset(), getSavedSceneOverride(), getSavedPaperTexture()),
  );

  useEffect(() => {
    setApplied(applyThemeState(preset, sceneOverride, paperTexture));
  }, [preset, sceneOverride, paperTexture]);

  useEffect(() => {
    applyReadingPrefs(readingPrefs);
  }, [readingPrefs]);

  // Periodically check the clock so `auto-scene` transitions seamlessly as the day shifts.
  useEffect(() => {
    if (preset !== 'auto-scene' || sceneOverride !== 'auto') return;
    const timer = setInterval(() => {
      const nextScene = getEffectiveScene('auto');
      if (nextScene !== scene) {
        setApplied(applyThemeState(preset, 'auto', paperTexture));
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [preset, sceneOverride, scene, paperTexture]);

  const setPreset = useCallback((next: ThemePreset) => {
    savePreset(next);
    setPresetState(next);
  }, []);

  const setSceneOverride = useCallback((next: SceneOverride) => {
    saveSceneOverride(next);
    setSceneOverrideState(next);
  }, []);

  const setPaperTexture = useCallback((enabled: boolean) => {
    savePaperTexture(enabled);
    setPaperTextureState(enabled);
  }, []);

  const setHomeCover = useCallback((dataUrl: string | null) => {
    saveHomeCover(dataUrl);
    setHomeCoverState(dataUrl);
  }, []);

  const updateReadingPrefs = useCallback((patch: Partial<ReadingPrefs>) => {
    setReadingPrefsState((prev) => {
      const next = { ...prev, ...patch };
      saveReadingPrefs(next);
      return next;
    });
  }, []);

  const mode: ThemeMode = preset === 'auto-scene' ? 'system' : resolved;

  const setMode = useCallback(
    (next: ThemeMode) => {
      if (next === 'system') setPreset('auto-scene');
      else if (next === 'dark') setPreset('ink');
      else setPreset('paper');
    },
    [setPreset],
  );

  const cycleMode = useCallback(() => {
    const order: ThemePreset[] = ['auto-scene', 'paper', 'sepia', 'editorial', 'ink', 'forest'];
    const idx = order.indexOf(preset);
    setPreset(order[(idx + 1) % order.length]);
  }, [preset, setPreset]);

  return (
    <ThemeContext.Provider
      value={{
        preset,
        sceneOverride,
        scene,
        resolved,
        paperTexture,
        homeCover,
        readingPrefs,
        setPreset,
        setSceneOverride,
        setPaperTexture,
        setHomeCover,
        updateReadingPrefs,
        mode,
        setMode,
        cycleMode,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
