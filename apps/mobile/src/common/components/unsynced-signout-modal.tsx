import React from 'react';
import { ActivityIndicator, Modal, Pressable, View } from 'react-native';

import { AppIcon } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { useTheme } from '@/common/hooks/use-theme';
import { formatUnsyncedChangesLabel } from '@/features/auth/lib/signout-guard';

export interface UnsyncedSignOutModalProps {
  visible: boolean;
  pendingCount: number;
  isSyncing: boolean;
  errorMessage: string | null;
  onSyncAndSignOut: () => void;
  onDiscardAndSignOut: () => void;
  onCancel: () => void;
}

export function UnsyncedSignOutModal({
  visible,
  pendingCount,
  isSyncing,
  errorMessage,
  onSyncAndSignOut,
  onDiscardAndSignOut,
  onCancel,
}: UnsyncedSignOutModalProps) {
  const theme = useTheme();
  const hasPendingChanges = pendingCount > 0;
  const label = formatUnsyncedChangesLabel(pendingCount);
  const title = hasPendingChanges
    ? `${label} not synced`
    : 'Cloud sync issue detected';
  const description = hasPendingChanges
    ? 'Signing out now will permanently remove your local offline edits from this device. Sync first to keep them safe in the cloud.'
    : 'The last sync reported an error. Review the message below or retry sync before signing out.';
  const destructiveLabel = hasPendingChanges
    ? 'Discard & Sign Out'
    : 'Sign Out Anyway';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={isSyncing ? undefined : onCancel}
    >
      <View className="flex-1 bg-black/45 items-center justify-center px-4">
        <Pressable
          onPress={isSyncing ? undefined : onCancel}
          accessibilityRole="button"
          accessibilityLabel="Stay signed in"
          className="absolute inset-0"
        />

        <View className="w-full max-w-[420px] rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark p-5 gap-4">
          <View className="flex-row items-start gap-3">
            <View className="w-10 h-10 rounded-xl bg-ledger-ochre-soft dark:bg-ledger-ochre-dark-soft items-center justify-center shrink-0">
              <AppIcon name="warning" size={20} color={theme.warning} />
            </View>
            <View className="flex-1 gap-1">
              <ThemedText
                accessibilityRole="header"
                className="text-base font-extrabold text-ledger-ink dark:text-ledger-ink-dark"
              >
                {title}
              </ThemedText>
              <ThemedText className="text-xs leading-5 text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                {description}
              </ThemedText>
            </View>
          </View>

          {errorMessage ? (
            <View className="px-3 py-2.5 rounded-xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-terracotta/40 dark:border-ledger-terracotta-dark/40">
              <ThemedText
                accessibilityRole="alert"
                className="text-xs font-medium text-ledger-terracotta dark:text-ledger-terracotta-dark"
              >
                {errorMessage}
              </ThemedText>
            </View>
          ) : null}

          <View className="gap-2">
            <Pressable
              onPress={onSyncAndSignOut}
              disabled={isSyncing}
              accessibilityRole="button"
              accessibilityLabel="Sync and sign out"
              className="w-full min-h-[44px] px-4 rounded-xl bg-brand-500 dark:bg-brand-400 items-center justify-center flex-row gap-2 active:opacity-90 disabled:opacity-70"
            >
              {isSyncing ? (
                <ActivityIndicator size="small" color={theme.onPrimary} />
              ) : (
                <AppIcon name="sync" size={16} color={theme.onPrimary} />
              )}
              <ThemedText className="text-sm font-bold text-ledger-canvas dark:text-brand-900">
                {isSyncing ? 'Syncing…' : 'Sync & Sign Out'}
              </ThemedText>
            </Pressable>

            <Pressable
              onPress={onDiscardAndSignOut}
              disabled={isSyncing}
              accessibilityRole="button"
              accessibilityLabel={
                hasPendingChanges
                  ? 'Discard unsynced changes and sign out'
                  : 'Sign out anyway'
              }
              className="w-full min-h-[44px] px-4 rounded-xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-terracotta/40 dark:border-ledger-terracotta-dark/40 items-center justify-center active:opacity-80 disabled:opacity-50"
            >
              <ThemedText className="text-sm font-semibold text-ledger-terracotta dark:text-ledger-terracotta-dark">
                {destructiveLabel}
              </ThemedText>
            </Pressable>

            <Pressable
              onPress={onCancel}
              disabled={isSyncing}
              accessibilityRole="button"
              accessibilityLabel="Stay signed in"
              className="w-full min-h-[44px] px-4 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-80 disabled:opacity-50"
            >
              <ThemedText className="text-sm font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                Stay Signed In
              </ThemedText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
