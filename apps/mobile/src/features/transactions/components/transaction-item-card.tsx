import React from 'react';
import { Pressable, View } from 'react-native';
import {
  formatMinorUnits,
  type Account,
  type Category,
  type Transaction,
} from '@repo/contracts';

import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { formatTxDate } from '../lib/transactions-screen-helpers';

export interface TransactionItemCardProps {
  transaction: Transaction;
  categoryLookup: ReadonlyMap<string, Category>;
  accountLookup: ReadonlyMap<string, Account>;
  isConfirmingDelete: boolean;
  isDeleting: boolean;
  onEdit: () => void;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
}

export function TransactionItemCard({
  transaction: tx,
  categoryLookup,
  accountLookup,
  isConfirmingDelete,
  isDeleting,
  onEdit,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: TransactionItemCardProps) {
  const fromAccount = accountLookup.get(tx.accountId);
  const toAccount = tx.toAccountId ? accountLookup.get(tx.toAccountId) : undefined;

  let amountPrefix = '- ';
  let amountColorClass = 'text-ledger-terracotta dark:text-ledger-terracotta-dark';

  if (tx.type === 'INCOME') {
    amountPrefix = '+ ';
    amountColorClass = 'text-ledger-pine dark:text-ledger-pine-dark';
  } else if (tx.type === 'TRANSFER') {
    amountPrefix = '';
    amountColorClass = 'text-ledger-teal dark:text-ledger-teal-dark';
  }

  const formattedAmount = `${amountPrefix}${formatMinorUnits(
    tx.amountMinor,
    tx.currency,
  )}`;

  const isTransfer = tx.type === 'TRANSFER';
  const categoryName = tx.categoryId
    ? (categoryLookup.get(tx.categoryId)?.name ?? 'Uncategorized')
    : 'Uncategorized';

  const title = isTransfer
    ? `${fromAccount?.name ?? 'Account'} -> ${toAccount?.name ?? 'Account'}`
    : tx.merchant?.trim() || categoryName;

  const metadataLine = isTransfer
    ? `Transfer · ${formatTxDate(tx.occurredAt)}`
    : `${categoryName} · ${fromAccount?.name ?? 'Account'} · ${formatTxDate(tx.occurredAt)}`;

  return (
    <View className="flex-1 justify-between rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark p-4 gap-3">
      <View className="gap-1.5">
        <View className="flex-row items-start justify-between gap-2.5">
          <ThemedText
            className="flex-1 min-w-0 text-sm font-bold text-ledger-ink dark:text-ledger-ink-dark"
            numberOfLines={1}
          >
            {title}
          </ThemedText>

          <ThemedText
            numeric
            style={TABULAR_NUMS_STYLE}
            className={`shrink-0 text-base font-extrabold tracking-tight ${amountColorClass}`}
            numberOfLines={1}
          >
            {formattedAmount}
          </ThemedText>
        </View>

        <ThemedText
          numeric
          className="text-xs font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
          numberOfLines={2}
        >
          {metadataLine}
        </ThemedText>

        {tx.note ? (
          <ThemedText
            className="text-xs text-ledger-ink-muted dark:text-ledger-ink-dark-muted"
            numberOfLines={2}
          >
            {tx.note}
          </ThemedText>
        ) : null}

        {tx.commitmentId ? (
          <View className="self-start mt-0.5 px-2.5 py-0.5 rounded-full bg-ledger-teal-soft dark:bg-ledger-teal-dark-soft border border-ledger-border dark:border-ledger-border-dark">
            <ThemedText className="text-[11px] font-semibold text-ledger-teal dark:text-ledger-teal-dark">
              Obligation Payment
            </ThemedText>
          </View>
        ) : null}
      </View>

      {/* Action Row: Edit & Inline Two-Step Delete */}
      <View className="border-t border-ledger-border dark:border-ledger-border-dark pt-2.5 flex-row flex-wrap items-center justify-end gap-2">
        <Pressable
          onPress={onEdit}
          disabled={isDeleting}
          accessibilityRole="button"
          accessibilityLabel={`Edit entry ${title}`}
          className="min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
        >
          <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
            Edit
          </ThemedText>
        </Pressable>

        {isConfirmingDelete ? (
          <>
            <Pressable
              onPress={onCancelDelete}
              disabled={isDeleting}
              accessibilityRole="button"
              accessibilityLabel="Cancel delete"
              className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
            >
              <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
                Cancel
              </ThemedText>
            </Pressable>

            <Pressable
              onPress={onConfirmDelete}
              disabled={isDeleting}
              accessibilityRole="button"
              accessibilityLabel="Confirm delete"
              className={`min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-xl bg-ledger-terracotta dark:bg-ledger-terracotta-dark items-center justify-center active:opacity-85 ${
                isDeleting ? 'opacity-60' : ''
              }`}
            >
              <ThemedText className="text-xs font-bold text-ledger-canvas dark:text-ledger-canvas-dark">
                {isDeleting ? 'Deleting...' : 'Confirm'}
              </ThemedText>
            </Pressable>
          </>
        ) : (
          <Pressable
            onPress={onRequestDelete}
            accessibilityRole="button"
            accessibilityLabel={`Delete entry ${title}`}
            className="min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
          >
            <ThemedText className="text-xs font-bold text-ledger-terracotta dark:text-ledger-terracotta-dark">
              Delete
            </ThemedText>
          </Pressable>
        )}
      </View>
    </View>
  );
}
