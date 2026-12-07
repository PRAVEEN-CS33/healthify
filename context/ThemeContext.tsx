import { getThemeMode, setThemeMode, subscribeTheme, ThemeMode } from '@/constants/theme';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { Appearance } from 'react-native';

const STORAGE_KEY = '@theme_mode';

/** What the user picked: a fixed theme, or follow the phone's setting. */
export type ThemePreference = ThemeMode | 'system';

type ThemeCtx = {
  /** The theme actually shown (system resolved to light or dark). */
  mode: ThemeMode;
  isDark: boolean;
  /** The user's choice, including 'system'. */
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
  setMode: (m: ThemeMode) => void;
  toggle: () => void;
};

const Ctx = createContext<ThemeCtx | null>(null);

const systemMode = (): ThemeMode => (Appearance.getColorScheme() === 'dark' ? 'dark' : 'light');

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
  const [mode, setModeState] = useState<ThemeMode>(getThemeMode());
  const [preference, setPreferenceState] = useState<ThemePreference>('light');
  const [ready, setReady] = useState(false);

  const apply = useCallback((m: ThemeMode) => { setThemeMode(m); setModeState(m); }, []);

  // Restore the saved choice before first paint to avoid a light flash.
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then(v => {
        const p: ThemePreference = v === 'dark' || v === 'light' || v === 'system' ? v : 'light';
        setPreferenceState(p);
        apply(p === 'system' ? systemMode() : p);
      })
      .catch(() => { })
      .finally(() => setReady(true));
  }, [apply]);

  // Follow the phone's light/dark setting live while 'system' is chosen.
  useEffect(() => {
    if (preference !== 'system') return;
    apply(systemMode());
    const sub = Appearance.addChangeListener(({ colorScheme }) => apply(colorScheme === 'dark' ? 'dark' : 'light'));
    return () => sub.remove();
  }, [preference, apply]);

  // Keep React state in step with the synchronous store (and vice versa).
  useEffect(() => subscribeTheme(() => setModeState(getThemeMode())), []);

  const setPreference = useCallback((p: ThemePreference) => {
    setPreferenceState(p);
    apply(p === 'system' ? systemMode() : p);
    AsyncStorage.setItem(STORAGE_KEY, p).catch(() => { });
  }, [apply]);
  const setMode = useCallback((m: ThemeMode) => setPreference(m), [setPreference]);
  const toggle = useCallback(() => setPreference(getThemeMode() === 'dark' ? 'light' : 'dark'), [setPreference]);

  if (!ready) return null;
  return (
    <Ctx.Provider value={{ mode, isDark: mode === 'dark', preference, setPreference, setMode, toggle }}>
      {children}
    </Ctx.Provider>
  );
};

/** Subscribe a screen to theme changes (call once near the top of a screen component). */
export const useTheme = () => {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
};
