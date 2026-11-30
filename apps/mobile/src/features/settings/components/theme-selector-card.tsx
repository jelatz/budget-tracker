import { Pressable, View } from 'react-native';

import { ThemedText } from '@/common/components/themed-text';
import { Colors } from '@/common/constants/theme';
import {
  useThemePreference,
  type ThemePreference,
} from '@/common/context/theme-context';
import { useTheme } from '@/common/hooks/use-theme';

type ThemeOption = {
  value: ThemePreference;
  label: string;
  description: string;
};

const THEME_OPTIONS: readonly ThemeOption[] = [
  {
    value: 'light',
    label: 'Light',
    description: 'Default white theme',
  },
  {
    value: 'dark',
    label: 'Dark',
    description: 'Dark slate theme',
  },
  {
    value: 'system',
    label: 'System',
    description: 'Follow device appearance',
  },
];

function formatActiveThemeLabel(
  preference: ThemePreference,
  resolvedScheme: 'light' | 'dark',
): string {
  if (preference === 'light') {
    return 'Active theme: Light';
  }
  if (preference === 'dark') {
    return 'Active theme: Dark';
  }
  return `Active theme: System (${resolvedScheme === 'dark' ? 'Dark' : 'Light'})`;
}

function ThemePreviewSwatch({
  option,
  borderColor,
}: {
  option: ThemePreference;
  borderColor: string;
}) {
  if (option === 'system') {
    return (
      <View
        className="w-10 h-10 rounded-xl overflow-hidden flex-row border shrink-0"
        style={{ borderColor }}>
        <View
          className="flex-1 h-full items-center justify-center"
          style={{ backgroundColor: Colors.light.background }}>
          <View
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: Colors.light.primary }}
          />
        </View>
        <View
          className="flex-1 h-full items-center justify-center"
          style={{ backgroundColor: Colors.dark.background }}>
          <View
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: Colors.dark.primary }}
          />
        </View>
      </View>
    );
  }

  const palette = option === 'dark' ? Colors.dark : Colors.light;

  return (
    <View
      className="w-10 h-10 rounded-xl border items-center justify-center shrink-0"
      style={{
        backgroundColor: palette.background,
        borderColor: palette.border,
      }}>
      <View
        className="w-4 h-4 rounded-full"
        style={{ backgroundColor: palette.primary }}
      />
    </View>
  );
}

export function ThemeSelectorCard() {
  const theme = useTheme();
  const { preference, resolvedScheme, setPreference } = useThemePreference();

  return (
    <View className="p-5 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark gap-4">
      <View className="gap-1">
        <ThemedText className="text-base font-bold text-ledger-ink dark:text-ledger-ink-dark">
          Appearance
        </ThemedText>
        <ThemedText className="text-xs leading-4 text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
          Choose your preferred color theme. Defaults to white.
        </ThemedText>
      </View>

      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Theme selection"
        className="gap-2.5">
        {THEME_OPTIONS.map((option) => {
          const isSelected = preference === option.value;

          return (
            <Pressable
              key={option.value}
              onPress={() => setPreference(option.value)}
              accessibilityRole="radio"
              accessibilityLabel={`${option.label} theme`}
              accessibilityState={{ selected: isSelected }}
              className={`min-h-[56px] px-3.5 py-3 rounded-xl border flex-row items-center justify-between gap-3 active:opacity-80 ${
                isSelected
                  ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                  : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
              }`}>
              <View className="flex-row items-center gap-3 flex-1 min-w-0">
                <ThemePreviewSwatch
                  option={option.value}
                  borderColor={isSelected ? theme.primary : theme.borderStrong}
                />
                <View className="flex-1 min-w-0 gap-0.5">
                  <ThemedText
                    className={`text-sm font-semibold ${
                      isSelected
                        ? 'text-brand-600 dark:text-brand-300'
                        : 'text-ledger-ink dark:text-ledger-ink-dark'
                    }`}>
                    {option.label}
                  </ThemedText>
                  <ThemedText className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                    {option.description}
                  </ThemedText>
                </View>
              </View>

              {isSelected ? (
                <View className="px-2.5 py-1 rounded-full bg-brand-500 dark:bg-brand-400 shrink-0">
                  <ThemedText className="text-[11px] font-bold text-ledger-canvas dark:text-ledger-canvas-dark">
                    Active
                  </ThemedText>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>

      <View className="pt-2.5 border-t border-ledger-border dark:border-ledger-border-dark">
        <ThemedText className="text-xs font-medium text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
          {formatActiveThemeLabel(preference, resolvedScheme)}
        </ThemedText>
      </View>
    </View>
  );
}
