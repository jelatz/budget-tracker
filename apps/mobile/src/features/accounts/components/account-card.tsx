import React from 'react';
import { Pressable, View } from 'react-native';
import {
  formatMinorUnits,
  type Account,
  type AccountType,
} from '@repo/contracts';

import { AppIcon, type AppIconName } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';

export function getAccountRowIconName(accountType: AccountType): AppIconName {
  switch (accountType) {
    case 'BANK':
      return 'loan';
    case 'E_WALLET':
      return 'wallet';
    case 'CASH':
      return 'expenses';
    case 'CREDIT_CARD':
      return 'creditCard';
  }
}

export interface AccountCardProps {
  account: Account;
  onPress?: (account: Account) => void;
  onEdit?: (account: Account) => void;
  onSetBalance?: (account: Account) => void;
}

export function AccountCard({
  account,
  onPress,
  onEdit,
  onSetBalance,
}: AccountCardProps) {
  const theme = useTheme();
  const formattedBalance = formatMinorUnits(account.balanceMinor, account.currency);
  const handlePress = onPress ?? onEdit ?? onSetBalance;

  return (
    <Pressable
      onPress={handlePress ? () => handlePress(account) : undefined}
      disabled={!handlePress}
      accessibilityRole="button"
      accessibilityLabel={`${account.name}, ${formattedBalance}`}
      accessibilityHint="Opens account actions"
      className="min-h-[60px] px-4 py-3 flex-row items-center justify-between gap-3 active:bg-ledger-selected/50 dark:active:bg-ledger-selected-dark/50"
    >
      <View className="flex-row items-center gap-3 flex-1 min-w-0">
        <View className="w-10 h-10 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center shrink-0">
          <AppIcon
            name={getAccountRowIconName(account.accountType)}
            size={18}
            color={theme.text}
          />
        </View>

        <ThemedText
          className="text-[15px] font-semibold text-ledger-ink dark:text-ledger-ink-dark flex-1"
          numberOfLines={1}
        >
          {account.name}
        </ThemedText>
      </View>

      <View className="flex-row items-center gap-2 shrink-0">
        <ThemedText
          numeric
          style={TABULAR_NUMS_STYLE}
          className="text-[15px] font-semibold text-ledger-ink dark:text-ledger-ink-dark"
        >
          {formattedBalance}
        </ThemedText>
        <AppIcon name="chevronRight" size={16} color={theme.textMuted} />
      </View>
    </Pressable>
  );
}
