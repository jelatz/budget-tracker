import React from 'react';
import { Pressable, View } from 'react-native';
import {
  formatCreditCardDueScheduleLabel,
  formatMinorUnits,
  type Account,
} from '@repo/contracts';

import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { getTypeConfig } from '../lib/accounts-screen-helpers';

export interface AccountCardProps {
  account: Account;
  onEdit: (account: Account) => void;
  onSetBalance: (account: Account) => void;
}

export function AccountCard({ account, onEdit, onSetBalance }: AccountCardProps) {
  const formattedBalance = formatMinorUnits(account.balanceMinor, account.currency);
  const typeConfig = getTypeConfig(account.accountType);
  const isNegative = account.balanceMinor < 0;
  const dueScheduleLabel =
    account.accountType === 'CREDIT_CARD'
      ? formatCreditCardDueScheduleLabel(account)
      : null;

  return (
    <View className="flex-1 justify-between p-4 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark gap-3">
      <View className="gap-3">
        <View className="flex-row items-center gap-3">
          <View className="w-11 h-11 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center shrink-0">
            <ThemedText className="text-xl">{account.icon}</ThemedText>
          </View>

          <View className="flex-1 min-w-0 gap-0.5">
            <ThemedText
              className="text-base font-bold text-ledger-ink dark:text-ledger-ink-dark"
              numberOfLines={1}
            >
              {account.name}
            </ThemedText>

            <View className="flex-row items-center gap-1.5 flex-wrap">
              <View className="px-2 py-0.5 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark">
                <ThemedText className="text-[11px] font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                  {typeConfig.label}
                </ThemedText>
              </View>
              {dueScheduleLabel ? (
                <ThemedText className="text-[11px] text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                  {dueScheduleLabel}
                </ThemedText>
              ) : null}
            </View>
          </View>
        </View>

        <View className="pt-2 border-t border-ledger-border dark:border-ledger-border-dark gap-1">
          <View className="flex-row items-baseline justify-between gap-2">
            <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
              Balance
            </ThemedText>
            <ThemedText
              numeric
              style={TABULAR_NUMS_STYLE}
              className={`text-lg font-extrabold ${
                isNegative
                  ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                  : 'text-ledger-ink dark:text-ledger-ink-dark'
              }`}
            >
              {formattedBalance}
            </ThemedText>
          </View>

          {account.accountType === 'CREDIT_CARD' &&
          (typeof account.creditLimitMinor === 'number' ||
            typeof account.monthlyPaymentTargetMinor === 'number') ? (
            <View className="flex-row items-center justify-between gap-2 flex-wrap">
              <ThemedText
                numeric
                style={TABULAR_NUMS_STYLE}
                className="text-[11px] text-ledger-ink-muted dark:text-ledger-ink-dark-muted"
              >
                {typeof account.creditLimitMinor === 'number'
                  ? `Limit ${formatMinorUnits(account.creditLimitMinor, account.currency)}`
                  : ''}
              </ThemedText>
              <ThemedText
                numeric
                style={TABULAR_NUMS_STYLE}
                className="text-[11px] font-semibold text-ledger-teal dark:text-ledger-teal-dark"
              >
                {typeof account.monthlyPaymentTargetMinor === 'number'
                  ? `Paydown ${formatMinorUnits(account.monthlyPaymentTargetMinor, account.currency)}/mo`
                  : ''}
              </ThemedText>
            </View>
          ) : null}
        </View>
      </View>

      <View className="flex-row gap-2 pt-1">
        <Pressable
          onPress={() => onSetBalance(account)}
          accessibilityRole="button"
          accessibilityLabel={`Set balance for ${account.name}`}
          className="flex-1 min-h-[44px] px-3 rounded-xl bg-brand-50 dark:bg-brand-950 border border-brand-200 dark:border-ledger-border-dark items-center justify-center active:opacity-80"
        >
          <ThemedText className="text-xs font-bold text-brand-500 dark:text-brand-400">
            Set Balance
          </ThemedText>
        </Pressable>

        <Pressable
          onPress={() => onEdit(account)}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${account.name}`}
          className="min-h-[44px] px-4 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
        >
          <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
            Edit
          </ThemedText>
        </Pressable>
      </View>
    </View>
  );
}
