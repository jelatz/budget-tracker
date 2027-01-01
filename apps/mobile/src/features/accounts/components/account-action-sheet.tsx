import React from 'react';
import {
  Modal,
  Pressable,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  formatCreditCardDueScheduleLabel,
  formatMinorUnits,
  type Account,
} from '@repo/contracts';

import { AppIcon, type AppIconName } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';
import { getTypeConfig } from '../lib/accounts-screen-helpers';
import { getAccountRowIconName } from './account-card';

export interface AccountActionSheetProps {
  account: Account | null;
  onClose: () => void;
  onUpdateBalance: (account: Account) => void;
  onViewActivity: (account: Account) => void;
  onEditAccount: (account: Account) => void;
}

interface ActionRowProps {
  icon: AppIconName;
  label: string;
  onPress: () => void;
}

function ActionRow({ icon, label, onPress }: ActionRowProps) {
  const theme = useTheme();

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="min-h-[52px] px-4 py-3 flex-row items-center justify-between gap-3 active:bg-ledger-selected/50 dark:active:bg-ledger-selected-dark/50"
    >
      <View className="flex-row items-center gap-3 flex-1 min-w-0">
        <View className="w-8 h-8 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center shrink-0">
          <AppIcon name={icon} size={16} color={theme.text} />
        </View>
        <ThemedText className="text-[15px] font-medium text-ledger-ink dark:text-ledger-ink-dark">
          {label}
        </ThemedText>
      </View>
      <AppIcon name="chevronRight" size={16} color={theme.textMuted} />
    </Pressable>
  );
}

export function AccountActionSheet({
  account,
  onClose,
  onUpdateBalance,
  onViewActivity,
  onEditAccount,
}: AccountActionSheetProps) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const typeConfig = account ? getTypeConfig(account.accountType) : null;
  const dueScheduleLabel =
    account && account.accountType === 'CREDIT_CARD'
      ? formatCreditCardDueScheduleLabel(account)
      : null;

  const subtitleParts: string[] = [];
  if (typeConfig) subtitleParts.push(typeConfig.label);
  if (dueScheduleLabel) subtitleParts.push(dueScheduleLabel);

  const creditDetails: string[] = [];
  if (account?.accountType === 'CREDIT_CARD') {
    if (typeof account.creditLimitMinor === 'number') {
      creditDetails.push(
        `Limit ${formatMinorUnits(account.creditLimitMinor, account.currency)}`,
      );
    }
    if (typeof account.monthlyPaymentTargetMinor === 'number') {
      creditDetails.push(
        `Target ${formatMinorUnits(account.monthlyPaymentTargetMinor, account.currency)}/mo`,
      );
    }
  }

  return (
    <Modal
      visible={account !== null}
      transparent
      animationType={isDesktop ? 'fade' : 'slide'}
      onRequestClose={onClose}
    >
      <View
        className={`flex-1 bg-black/50 ${
          isDesktop ? 'items-center justify-center p-4' : 'justify-end'
        }`}
      >
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close account options"
          className="absolute inset-0"
        />

        {account ? (
          <SafeAreaView
            edges={isDesktop ? [] : ['bottom', 'left', 'right']}
            className={`relative z-10 w-full bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark ${
              isDesktop
                ? 'max-w-[400px] rounded-2xl'
                : 'rounded-t-3xl border-b-0'
            }`}
          >
            <View className="px-5 pt-3 pb-5 gap-5">
              {!isDesktop ? (
                <View className="w-9 h-1 rounded-full bg-ledger-border-strong dark:bg-ledger-border-strong-dark self-center mb-1" />
              ) : null}

              {/* Account summary header */}
              <View className="gap-3">
                <View className="flex-row items-center gap-3">
                  <View className="w-10 h-10 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center shrink-0">
                    <AppIcon
                      name={getAccountRowIconName(account.accountType)}
                      size={18}
                      color={theme.text}
                    />
                  </View>

                  <View className="flex-1 min-w-0 gap-0.5">
                    <ThemedText
                      className="text-[17px] font-bold text-ledger-ink dark:text-ledger-ink-dark"
                      numberOfLines={1}
                    >
                      {account.name}
                    </ThemedText>
                    <ThemedText
                      className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                      numberOfLines={2}
                    >
                      {subtitleParts.join(' · ')}
                    </ThemedText>
                  </View>

                  {isDesktop ? (
                    <Pressable
                      onPress={onClose}
                      accessibilityRole="button"
                      accessibilityLabel="Close"
                      className="w-11 h-11 min-w-[44px] min-h-[44px] -mr-2 rounded-full items-center justify-center active:opacity-70"
                    >
                      <AppIcon name="close" size={18} color={theme.textSecondary} />
                    </Pressable>
                  ) : null}
                </View>

                <View className="gap-0.5 pt-1">
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className="text-[30px] leading-[36px] font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark"
                  >
                    {formatMinorUnits(account.balanceMinor, account.currency)}
                  </ThemedText>
                  {creditDetails.length > 0 ? (
                    <ThemedText
                      numeric
                      style={TABULAR_NUMS_STYLE}
                      className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                    >
                      {creditDetails.join(' · ')}
                    </ThemedText>
                  ) : null}
                </View>
              </View>

              {/* Action list */}
              <View className="rounded-2xl border border-ledger-border dark:border-ledger-border-dark overflow-hidden">
                <ActionRow
                  icon="reconcile"
                  label="Update Balance"
                  onPress={() => {
                    const target = account;
                    onClose();
                    onUpdateBalance(target);
                  }}
                />
                <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-[60px]" />
                <ActionRow
                  icon="history"
                  label="View Activity"
                  onPress={() => {
                    const target = account;
                    onClose();
                    onViewActivity(target);
                  }}
                />
                <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-[60px]" />
                <ActionRow
                  icon="edit"
                  label="Edit Account"
                  onPress={() => {
                    const target = account;
                    onClose();
                    onEditAccount(target);
                  }}
                />
              </View>

              {/* Cancel */}
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                className="min-h-[44px] rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center active:opacity-75"
              >
                <ThemedText className="text-[15px] font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                  Cancel
                </ThemedText>
              </Pressable>
            </View>
          </SafeAreaView>
        ) : null}
      </View>
    </Modal>
  );
}
