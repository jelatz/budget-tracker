import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { ThemedText } from '@/common/components/themed-text';
import { BottomTabInset, WebMaxPageWidth } from '@/common/constants/theme';
import { useRequireAuth } from '@/common/hooks/use-require-auth';
import { useTheme } from '@/common/hooks/use-theme';
import { ChangePasswordCard } from '../components/change-password-card';
import { MonthlyBudgetCard } from '../components/monthly-budget-card';
import { SyncQueueCard } from '../components/sync-queue-card';
import { ThemeSelectorCard } from '../components/theme-selector-card';

export function SettingsScreen() {
  const { isAuthenticated, user } = useRequireAuth();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isDesktopWeb = Platform.OS === 'web' && width >= 768;

  if (!isAuthenticated) {
    return null;
  }

  return (
    <View
      className="flex-1 bg-ledger-canvas dark:bg-ledger-canvas-dark"
      style={{ backgroundColor: theme.background }}>
      <SafeAreaView className="flex-1" edges={['top', 'left', 'right']}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          className="flex-1">
          {!isDesktopWeb && (
            <View className="px-4 py-3 border-b border-ledger-border dark:border-ledger-border-dark bg-ledger-surface dark:bg-ledger-surface-dark">
              <View className="flex-row items-center justify-between gap-2">
                <Pressable
                  onPress={() => {
                    if (router.canGoBack()) {
                      router.back();
                    } else {
                      router.replace('/dashboard');
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Go back"
                  className="min-h-[44px] px-3.5 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark active:opacity-75 items-center justify-center">
                  <ThemedText className="text-xs font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                    Back
                  </ThemedText>
                </Pressable>

                <View className="items-center flex-1 px-1">
                  <ThemedText
                    accessibilityRole="header"
                    className="text-base font-extrabold text-ledger-ink dark:text-ledger-ink-dark text-center"
                    numberOfLines={1}>
                    Settings
                  </ThemedText>
                  <ThemedText
                    className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary text-center"
                    numberOfLines={1}>
                    Budget, theme &amp; security
                  </ThemedText>
                </View>

                <View className="w-16" />
              </View>
            </View>
          )}

          <ScrollView
            className="flex-1"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              width: '100%',
              paddingHorizontal: 16,
              paddingTop: 16,
              paddingBottom: Math.max(96, BottomTabInset + 32),
              gap: 18,
              ...(Platform.OS === 'web'
                ? { maxWidth: WebMaxPageWidth, alignSelf: 'center' as const }
                : {}),
            }}
            showsVerticalScrollIndicator={false}>
            {isDesktopWeb && (
              <View className="gap-0.5">
                <ThemedText
                  accessibilityRole="header"
                  className="text-[28px] leading-9 font-extrabold tracking-tight text-ledger-ink dark:text-ledger-ink-dark">
                  Settings
                </ThemedText>
                <ThemedText className="text-sm text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                  Manage monthly budget, appearance, and account security
                </ThemedText>
              </View>
            )}

            <View className="p-5 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark gap-1.5">
              <ThemedText className="text-base font-bold text-ledger-ink dark:text-ledger-ink-dark">
                Account
              </ThemedText>
              <ThemedText className="text-sm font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                {user?.name ?? 'Signed in user'}
              </ThemedText>
              <ThemedText className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                {user?.email ?? ''}
              </ThemedText>
            </View>

            <MonthlyBudgetCard />

            <SyncQueueCard />

            <ThemeSelectorCard />

            <ChangePasswordCard />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
