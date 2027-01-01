/**
 * Crisp White & Neutral Slate design tokens for light and dark themes.
 */

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#0F172A',
    textSecondary: '#475569',
    textMuted: '#64748B',
    background: '#F7F8FA',
    surface: '#FFFFFF',
    backgroundElement: '#F1F4F8',
    backgroundSelected: '#E5EAF1',
    border: '#EAEEF4',
    borderStrong: '#CBD5E1',
    actionPrimary: '#111827',
    onActionPrimary: '#FFFFFF',
    primary: '#2563EB',
    onPrimary: '#FFFFFF',
    primarySoft: '#EFF6FF',
    positive: '#047857',
    positiveSoft: '#ECFDF5',
    negative: '#DC2626',
    negativeSoft: '#FEF2F2',
    warning: '#B45309',
    warningSoft: '#FFFBEB',
    info: '#0369A1',
    infoSoft: '#F0F9FF',
  },
  dark: {
    text: '#F8FAFC',
    textSecondary: '#94A3B8',
    textMuted: '#64748B',
    background: '#0A0D12',
    surface: '#121721',
    backgroundElement: '#1A2130',
    backgroundSelected: '#232C3D',
    border: '#1E2633',
    borderStrong: '#334155',
    actionPrimary: '#F8FAFC',
    onActionPrimary: '#0A0D12',
    primary: '#60A5FA',
    onPrimary: '#0A0D12',
    primarySoft: '#14233C',
    positive: '#34D399',
    positiveSoft: '#0D281E',
    negative: '#F87171',
    negativeSoft: '#2D1417',
    warning: '#FBBF24',
    warningSoft: '#2A1F0B',
    info: '#38BDF8',
    infoSoft: '#0C2233',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const TABULAR_NUMS_STYLE = {
  fontVariant: ['tabular-nums'] as const,
};

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
export const WebMaxPageWidth = 1152;
