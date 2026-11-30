import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { getItemSync, setItemSync } from '@/common/lib/kv-storage';
import {
  applyColorScheme,
  getSystemColorScheme,
  subscribeSystemColorScheme,
  type ResolvedColorScheme,
  type ThemePreference,
} from '@/common/lib/theme-sync';

export type { ResolvedColorScheme, ThemePreference };

export const THEME_PREFERENCE_STORAGE_KEY = 'bt.theme.preference.v1';

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

export type ThemePreferenceContextValue = {
  preference: ThemePreference;
  resolvedScheme: ResolvedColorScheme;
  setPreference: (next: ThemePreference) => void;
};

const ThemePreferenceContext = createContext<ThemePreferenceContextValue | undefined>(
  undefined,
);

export function ThemePreferenceProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>('light');
  const [systemScheme, setSystemScheme] = useState<ResolvedColorScheme>('light');

  useEffect(() => {
    const stored = getItemSync(THEME_PREFERENCE_STORAGE_KEY);
    if (isThemePreference(stored)) {
      setPreferenceState(stored);
    }

    setSystemScheme(getSystemColorScheme());
    return subscribeSystemColorScheme((next) => {
      setSystemScheme(next);
    });
  }, []);

  const resolvedScheme: ResolvedColorScheme =
    preference === 'system' ? systemScheme : preference;

  useEffect(() => {
    applyColorScheme(preference, resolvedScheme);
  }, [preference, resolvedScheme]);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    setItemSync(THEME_PREFERENCE_STORAGE_KEY, next);
  }, []);

  const value = useMemo<ThemePreferenceContextValue>(
    () => ({
      preference,
      resolvedScheme,
      setPreference,
    }),
    [preference, resolvedScheme, setPreference],
  );

  return (
    <ThemePreferenceContext.Provider value={value}>
      {children}
    </ThemePreferenceContext.Provider>
  );
}

export function useThemePreference(): ThemePreferenceContextValue {
  const context = useContext(ThemePreferenceContext);
  if (!context) {
    throw new Error('useThemePreference must be used within a ThemePreferenceProvider');
  }
  return context;
}

export function useOptionalResolvedColorScheme(): ResolvedColorScheme {
  const context = useContext(ThemePreferenceContext);
  return context?.resolvedScheme ?? 'light';
}
