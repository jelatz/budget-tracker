import React, { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { AppIcon } from '@/common/components/app-icon';
import { useFeedback } from '@/common/components/feedback-provider';
import { ThemedText } from '@/common/components/themed-text';
import { useTheme } from '@/common/hooks/use-theme';
import { TRANSACTION_KEYS } from '@/features/transactions/hooks/use-transactions';
import {
  discardPendingMutation,
  getPendingMutationsSnapshot,
  syncNow,
  useSyncStatus,
} from '@/features/transactions/sync-engine';
import { formatMutationTypeLabel } from '../lib/sync-queue-labels';

function formatTimestamp(iso: string | null): string {
  if (!iso) {
    return 'Not synced yet';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return 'Unknown time';
  }
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function SyncQueueCard() {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useFeedback();
  const status = useSyncStatus();

  const [expanded, setExpanded] = useState(false);
  const [confirmDiscardId, setConfirmDiscardId] = useState<string | null>(null);

  const pendingItems = expanded || status.pendingCount > 0
    ? getPendingMutationsSnapshot()
    : [];
  const isSyncing = status.phase === 'syncing';

  const statusLabel =
    status.phase === 'syncing'
      ? 'Syncing…'
      : status.phase === 'offline'
        ? 'Offline'
        : status.phase === 'error'
          ? 'Sync issue'
          : status.phase === 'synced'
            ? 'Cloud Synced'
            : 'Ready';

  const statusBadgeClass =
    status.phase === 'error'
      ? 'bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border-ledger-terracotta/40 dark:border-ledger-terracotta-dark/40'
      : status.phase === 'offline'
        ? 'bg-ledger-ochre-soft dark:bg-ledger-ochre-dark-soft border-ledger-border dark:border-ledger-border-dark'
        : status.phase === 'synced'
          ? 'bg-ledger-pine-soft dark:bg-ledger-pine-dark-soft border-ledger-border dark:border-ledger-border-dark'
          : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark';

  const statusTextClass =
    status.phase === 'error'
      ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
      : status.phase === 'offline'
        ? 'text-ledger-ochre dark:text-ledger-ochre-dark'
        : status.phase === 'synced'
          ? 'text-ledger-pine dark:text-ledger-pine-dark'
          : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary';

  const handleSyncNow = async () => {
    try {
      await syncNow();
      queryClient.invalidateQueries({ queryKey: TRANSACTION_KEYS.all });
    } catch {
      showError('Unable to sync right now.');
    }
  };

  const handleConfirmDiscard = (opId: string, label: string) => {
    const removed = discardPendingMutation(opId);
    setConfirmDiscardId(null);
    if (removed) {
      queryClient.invalidateQueries({ queryKey: TRANSACTION_KEYS.all });
      showSuccess(`Discarded queued change: ${label}.`);
    }
  };

  return (
    <View className="p-5 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark gap-3.5">
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1 gap-1">
          <ThemedText className="text-base font-bold text-ledger-ink dark:text-ledger-ink-dark">
            Sync Queue
          </ThemedText>
          <ThemedText className="text-xs leading-4 text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
            Review offline changes waiting to upload to the cloud.
          </ThemedText>
        </View>

        <View className={`px-2.5 py-1 rounded-full border ${statusBadgeClass}`}>
          <ThemedText className={`text-[11px] font-bold ${statusTextClass}`}>
            {statusLabel}
          </ThemedText>
        </View>
      </View>

      <View className="flex-row flex-wrap items-center justify-between gap-3">
        <View className="gap-0.5">
          <ThemedText className="text-xs font-semibold text-ledger-ink dark:text-ledger-ink-dark">
            {status.pendingCount === 0
              ? 'All changes synced'
              : status.pendingCount === 1
                ? '1 change waiting to sync'
                : `${status.pendingCount} changes waiting to sync`}
          </ThemedText>
          <ThemedText className="text-[11px] text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
            Last synced: {formatTimestamp(status.lastSyncedAt)}
          </ThemedText>
        </View>

        <Pressable
          onPress={() => {
            void handleSyncNow();
          }}
          disabled={isSyncing}
          accessibilityRole="button"
          accessibilityLabel="Sync now"
          className="min-h-[44px] px-4 rounded-xl bg-brand-50 dark:bg-brand-950 border border-brand-500 dark:border-brand-400 flex-row items-center justify-center gap-2 active:opacity-80 disabled:opacity-60"
        >
          {isSyncing ? (
            <ActivityIndicator size="small" color={theme.primary} />
          ) : (
            <AppIcon name="sync" size={14} color={theme.primary} />
          )}
          <ThemedText className="text-xs font-bold text-brand-500 dark:text-brand-400">
            {isSyncing ? 'Syncing…' : 'Sync Now'}
          </ThemedText>
        </Pressable>
      </View>

      {status.errorMessage ? (
        <View className="px-3 py-2.5 rounded-xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-terracotta/40 dark:border-ledger-terracotta-dark/40">
          <ThemedText
            accessibilityRole="alert"
            className="text-xs font-medium text-ledger-terracotta dark:text-ledger-terracotta-dark"
          >
            {status.errorMessage}
          </ThemedText>
        </View>
      ) : null}

      {status.pendingCount > 0 ? (
        <View className="gap-2 pt-1 border-t border-ledger-border dark:border-ledger-border-dark">
          <Pressable
            onPress={() => {
              setExpanded((prev) => !prev);
              setConfirmDiscardId(null);
            }}
            accessibilityRole="button"
            accessibilityLabel={expanded ? 'Hide queued changes' : 'View queued changes'}
            className="min-h-[44px] flex-row items-center justify-between active:opacity-75"
          >
            <ThemedText className="text-xs font-bold text-brand-500 dark:text-brand-400">
              {expanded ? 'Hide queued changes' : `View queued changes (${pendingItems.length})`}
            </ThemedText>
            <AppIcon
              name={expanded ? 'chevronUp' : 'chevronDown'}
              size={14}
              color={theme.primary}
            />
          </Pressable>

          {expanded ? (
            <View className="gap-2">
              {pendingItems.map((item) => {
                const label = formatMutationTypeLabel(item.type);
                const confirming = confirmDiscardId === item.opId;
                return (
                  <View
                    key={item.opId}
                    className="p-3 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark flex-row flex-wrap items-center justify-between gap-2"
                  >
                    <View className="flex-1 min-w-[140px] gap-0.5">
                      <ThemedText className="text-xs font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                        {label}
                      </ThemedText>
                      <ThemedText className="text-[11px] text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                        Queued {formatTimestamp(item.clientTimestamp)}
                      </ThemedText>
                    </View>

                    {confirming ? (
                      <View className="flex-row items-center gap-1.5">
                        <Pressable
                          onPress={() => setConfirmDiscardId(null)}
                          accessibilityRole="button"
                          accessibilityLabel="Cancel discard"
                          className="min-h-[44px] px-3 rounded-lg bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
                        >
                          <ThemedText className="text-xs font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                            Cancel
                          </ThemedText>
                        </Pressable>
                        <Pressable
                          onPress={() => handleConfirmDiscard(item.opId, label)}
                          disabled={isSyncing}
                          accessibilityRole="button"
                          accessibilityLabel={`Confirm discard ${label}`}
                          className="min-h-[44px] px-3 rounded-lg bg-ledger-terracotta dark:bg-ledger-terracotta-dark items-center justify-center active:opacity-80 disabled:opacity-50"
                        >
                          <ThemedText className="text-xs font-bold text-ledger-canvas dark:text-ledger-canvas-dark">
                            Confirm
                          </ThemedText>
                        </Pressable>
                      </View>
                    ) : (
                      <Pressable
                        onPress={() => setConfirmDiscardId(item.opId)}
                        disabled={isSyncing}
                        accessibilityRole="button"
                        accessibilityLabel={`Discard queued change ${label}`}
                        className="min-h-[44px] px-3 rounded-lg bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-terracotta/40 dark:border-ledger-terracotta-dark/40 items-center justify-center active:opacity-75 disabled:opacity-50"
                      >
                        <ThemedText className="text-xs font-semibold text-ledger-terracotta dark:text-ledger-terracotta-dark">
                          Discard
                        </ThemedText>
                      </Pressable>
                    )}
                  </View>
                );
              })}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
