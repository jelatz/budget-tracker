import { Appearance } from 'react-native';
import { colorScheme } from 'nativewind';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedColorScheme = 'light' | 'dark';

export function getSystemColorScheme(): ResolvedColorScheme {
  return Appearance.getColorScheme() === 'dark' ? 'dark' : 'light';
}

export function subscribeSystemColorScheme(
  listener: (scheme: ResolvedColorScheme) => void,
): () => void {
  const subscription = Appearance.addChangeListener(({ colorScheme: next }) => {
    listener(next === 'dark' ? 'dark' : 'light');
  });

  return () => {
    subscription.remove();
  };
}

export function applyColorScheme(
  preference: ThemePreference,
  _resolved: ResolvedColorScheme,
): void {
  try {
    colorScheme.set(preference);
  } catch (_error: unknown) {
    // Ignore NativeWind color scheme sync errors
  }
}
