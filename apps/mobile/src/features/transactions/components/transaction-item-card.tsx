import React from 'react';
import { Pressable, View } from 'react-native';
import {
  formatMinorUnits,
  type Account,
  type Category,
  type Transaction,
  type TransactionType,
} from '@repo/contracts';

import { AppIcon, type AppIconName } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';

export interface TransactionItemCardProps {
  transaction: Transaction;
  categoryLookup: ReadonlyMap<string, Category>;
  accountLookup: ReadonlyMap<string, Account>;
  onPress?: () => void;
  isConfirmingDelete?: boolean;
  isDeleting?: boolean;
  onEdit?: () => void;
  onRequestDelete?: () => void;
  onCancelDelete?: () => void;
  onConfirmDelete?: () => void;
}

function resolveTransactionIcon(
  type: TransactionType,
  categoryName: string,
  categoryId: string | null | undefined,
): AppIconName {
  if (type === 'INCOME') {
    return 'arrowDown';
  }
  if (type === 'TRANSFER') {
    return 'transfer';
  }

  const descriptor = `${categoryName} ${categoryId ?? ''}`.toLowerCase();
  if (/loan|debt|credit|mortgage|installment/.test(descriptor)) {
    return 'loan';
  }
  if (/bill|util|electric|water|internet|rent|phone|subscription|receipt/.test(descriptor)) {
    return 'receipt';
  }
  if (/save|vault|invest|fund/.test(descriptor)) {
    return 'vault';
  }
  if (/food|grocer|dining|coffee|eat|meal|merchant|shop/.test(descriptor)) {
    return 'merchant';
  }
  return 'expenses';
}

export function TransactionItemCard({
  transaction: tx,
  categoryLookup,
  accountLookup,
  onPress,
  onEdit,
}: TransactionItemCardProps) {
  const theme = useTheme();
  const fromAccount = accountLookup.get(tx.accountId);
  const toAccount = tx.toAccountId ? accountLookup.get(tx.toAccountId) : undefined;
  const isTransfer = tx.type === 'TRANSFER';
  const categoryName = tx.categoryId
    ? (categoryLookup.get(tx.categoryId)?.name ?? 'Uncategorized')
    : 'Uncategorized';

  const title = isTransfer
    ? `${fromAccount?.name ?? 'Account'} → ${toAccount?.name ?? 'Account'}`
    : tx.merchant?.trim() || categoryName;

  const baseSubtitle = isTransfer ? 'Transfer' : (fromAccount?.name ?? 'Account');
  const subtitle = tx.commitmentId ? `${baseSubtitle} · Obligation` : baseSubtitle;

  let amountPrefix = '-';
  let amountColorClass = 'text-ledger-ink dark:text-ledger-ink-dark';

  if (tx.type === 'INCOME') {
    amountPrefix = '+';
    amountColorClass = 'text-ledger-pine dark:text-ledger-pine-dark';
  } else if (tx.type === 'TRANSFER') {
    amountPrefix = '';
    amountColorClass = 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary';
  }

  const formattedAmount = `${amountPrefix}${formatMinorUnits(
    tx.amountMinor,
    tx.currency,
  )}`;

  const iconName = resolveTransactionIcon(tx.type, categoryName, tx.categoryId);
  const handlePress = onPress ?? onEdit;

  return (
    <Pressable
      onPress={handlePress}
      disabled={!handlePress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${formattedAmount}, ${subtitle}`}
      className="min-h-[60px] px-4 py-3 flex-row items-center justify-between gap-3 active:bg-ledger-selected/50 dark:active:bg-ledger-selected-dark/50"
    >
      <View className="flex-row items-center gap-3 flex-1 min-w-0">
        <View className="w-10 h-10 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center shrink-0">
          <AppIcon name={iconName} size={18} color={theme.text} />
        </View>

        <View className="flex-1 min-w-0 gap-0.5">
          <ThemedText
            className="text-[15px] font-semibold text-ledger-ink dark:text-ledger-ink-dark"
            numberOfLines={1}
          >
            {title}
          </ThemedText>
          <ThemedText
            className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
            numberOfLines={1}
          >
            {subtitle}
          </ThemedText>
        </View>
      </View>

      <ThemedText
        numeric
        style={TABULAR_NUMS_STYLE}
        className={`shrink-0 text-[15px] font-semibold ${amountColorClass}`}
        numberOfLines={1}
      >
        {formattedAmount}
      </ThemedText>
    </Pressable>
  );
}
