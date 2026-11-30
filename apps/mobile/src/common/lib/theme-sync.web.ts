import { colorScheme } from 'nativewind';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedColorScheme = 'light' | 'dark';

export function getSystemColorScheme(): ResolvedColorScheme {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function subscribeSystemColorScheme(
  listener: (scheme: ResolvedColorScheme) => void,
): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }

  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const handleChange = (event: MediaQueryListEvent) => {
    listener(event.matches ? 'dark' : 'light');
  };

  mq.addEventListener('change', handleChange);

  return () => {
    mq.removeEventListener('change', handleChange);
  };
}

export function applyColorScheme(
  _preference: ThemePreference,
  resolved: ResolvedColorScheme,
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  document.documentElement.style.colorScheme = resolved;
  document.documentElement.classList.toggle('dark', resolved === 'dark');

  const themeColor = resolved === 'dark' ? '#090B10' : '#FFFFFF';
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    meta.setAttribute('content', themeColor);
  });

  try {
    colorScheme.set(resolved);
  } catch (_error: unknown) {
    // Ignore NativeWind color scheme sync errors
  }
}
