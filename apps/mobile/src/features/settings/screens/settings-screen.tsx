import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppIcon } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { BottomTabInset, WebMaxPageWidth } from '@/common/constants/theme';
import { useRequireAuth } from '@/common/hooks/use-require-auth';
import { useTheme } from '@/common/hooks/use-theme';
import { BackupDataModal } from '@/features/accounts/components/backup-data-modal';
import { ChangePasswordCard } from '../components/change-password-card';
import { MonthlyBudgetCard } from '../components/monthly-budget-card';
import { SyncQueueCard } from '../components/sync-queue-card';
import { ThemeSelectorCard } from '../components/theme-selector-card';

export function SettingsScreen() {
  const { isAuthenticated, user } = useRequireAuth();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const [backupModalOpen, setBackupModalOpen] = useState(false);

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
          <ScrollView
            className="flex-1"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              width: '100%',
              paddingHorizontal: 16,
              paddingTop: isDesktop ? 24 : 12,
              paddingBottom: Math.max(96, BottomTabInset + 32),
              gap: 20,
              ...(Platform.OS === 'web'
                ? { maxWidth: WebMaxPageWidth, alignSelf: 'center' as const }
                : {}),
            }}
            showsVerticalScrollIndicator={false}>
            {isDesktop ? (
              <View className="gap-0.5">
                <ThemedText
                  accessibilityRole="header"
                  className="text-2xl font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark">
                  Settings
                </ThemedText>
                <ThemedText className="text-sm text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                  Manage monthly budget, backups, appearance, and security
                </ThemedText>
              </View>
            ) : null}

            <View className="gap-2">
              <ThemedText className="text-[13px] font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary px-1">
                Account
              </ThemedText>
              <View className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden">
                <View className="px-4 py-3.5 gap-0.5">
                  <ThemedText className="text-[15px] font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                    {user?.name ?? 'Signed in user'}
                  </ThemedText>
                  {user?.email ? (
                    <ThemedText className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                      {user.email}
                    </ThemedText>
                  ) : null}
                </View>

                <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />

                <Pressable
                  onPress={() => setBackupModalOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Backup and Restore Data"
                  className="min-h-[56px] px-4 py-3 flex-row items-center justify-between gap-3 active:bg-ledger-selected/50 dark:active:bg-ledger-selected-dark/50">
                  <View className="flex-row items-center gap-3 flex-1 min-w-0">
                    <View className="w-9 h-9 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center shrink-0">
                      <AppIcon name="portability" size={18} color={theme.textSecondary} />
                    </View>
                    <View className="flex-1 min-w-0">
                      <ThemedText className="text-[15px] font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                        Backup &amp; Restore
                      </ThemedText>
                      <ThemedText className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                        Export CSV or JSON snapshots
                      </ThemedText>
                    </View>
                  </View>
                  <AppIcon name="chevronRight" size={18} color={theme.textMuted} />
                </Pressable>
              </View>
            </View>

            <MonthlyBudgetCard />

            <SyncQueueCard />

            <ThemeSelectorCard />

            <ChangePasswordCard />
          </ScrollView>
        </KeyboardAvoidingView>

        <BackupDataModal
          visible={backupModalOpen}
          onClose={() => setBackupModalOpen(false)}
        />
      </SafeAreaView>
    </View>
  );
}
