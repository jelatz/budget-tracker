import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DEFAULT_CURRENCY,
  DEFAULT_CURRENCY_SYMBOL,
  type Account,
} from '@repo/contracts';

import { AppIcon } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';
import {
  parseUnsignedBalanceInput,
  type BalanceSign,
} from '../lib/accounts-screen-helpers';

export interface SetBalanceModalProps {
  account: Account | null;
  value: string;
  sign: BalanceSign;
  error: string | null;
  isPending: boolean;
  onChangeValue: (next: string) => void;
  onChangeSign: (next: BalanceSign) => void;
  onClearError: () => void;
  onClose: () => void;
  onConfirm: () => void;
}

export function SetBalanceModal({
  account,
  value,
  sign,
  error,
  isPending,
  onChangeValue,
  onChangeSign,
  onClearError,
  onClose,
  onConfirm,
}: SetBalanceModalProps) {
  const theme = useTheme();

  return (
    <Modal
      visible={account !== null}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!isPending) onClose();
      }}
    >
      <SafeAreaView
        className="flex-1 bg-black/50"
        edges={['top', 'bottom', 'left', 'right']}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
          className="flex-1 items-center justify-center p-4"
        >
          <Pressable
            onPress={() => {
              if (!isPending) onClose();
            }}
            accessibilityRole="button"
            accessibilityLabel="Close dialog"
            className="absolute inset-0"
          />
          <View className="relative z-10 w-full max-w-[400px] rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark p-5 gap-4">
            <View className="flex-row items-center justify-between">
              <View className="flex-1">
                <ThemedText className="text-lg font-bold text-ledger-ink dark:text-ledger-ink-dark">
                  Set Balance
                </ThemedText>
                <ThemedText className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                  {account?.name}
                </ThemedText>
              </View>
              <Pressable
                onPress={onClose}
                disabled={isPending}
                accessibilityRole="button"
                accessibilityLabel="Close dialog"
                className="min-h-[44px] min-w-[44px] rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center"
              >
                <AppIcon name="close" size={18} color={theme.textSecondary} />
              </Pressable>
            </View>

            {error ? (
              <ThemedText
                accessibilityRole="alert"
                className="text-xs font-semibold text-ledger-terracotta dark:text-ledger-terracotta-dark"
              >
                {error}
              </ThemedText>
            ) : null}

            <View className="gap-2">
              <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                {account?.accountType === 'CREDIT_CARD'
                  ? `Outstanding Card Balance (${account.currency})`
                  : `Exact Actual Balance (${account?.currency ?? DEFAULT_CURRENCY})`}
              </ThemedText>

              {account?.accountType === 'CREDIT_CARD' ? (
                <View className="flex-row gap-2">
                  <Pressable
                    onPress={() => onChangeSign('-')}
                    disabled={isPending}
                    accessibilityRole="button"
                    accessibilityLabel="Balance owed (negative)"
                    accessibilityState={{ selected: sign === '-' }}
                    className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl border items-center justify-center ${
                      sign === '-'
                        ? 'bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border-ledger-terracotta dark:border-ledger-terracotta-dark'
                        : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                    }`}
                  >
                    <ThemedText
                      className={`text-xs font-bold ${
                        sign === '-'
                          ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                          : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                      }`}
                    >
                      Owed (−)
                    </ThemedText>
                  </Pressable>
                  <Pressable
                    onPress={() => onChangeSign('+')}
                    disabled={isPending}
                    accessibilityRole="button"
                    accessibilityLabel="Overpaid credit surplus (positive)"
                    accessibilityState={{ selected: sign === '+' }}
                    className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl border items-center justify-center ${
                      sign === '+'
                        ? 'bg-ledger-pine-soft dark:bg-ledger-pine-dark-soft border-ledger-pine dark:border-ledger-pine-dark'
                        : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                    }`}
                  >
                    <ThemedText
                      className={`text-xs font-bold ${
                        sign === '+'
                          ? 'text-ledger-pine dark:text-ledger-pine-dark'
                          : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                      }`}
                    >
                      Overpaid (+)
                    </ThemedText>
                  </Pressable>
                </View>
              ) : null}

              <View className="flex-row items-center gap-2">
                <View className="flex-1 h-12 px-4 rounded-xl bg-ledger-canvas dark:bg-ledger-subtle-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark flex-row items-center">
                  <ThemedText
                    style={TABULAR_NUMS_STYLE}
                    className={`text-base font-bold mr-2 ${
                      sign === '-'
                        ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                        : 'text-ledger-ink-muted dark:text-ledger-ink-dark-muted'
                    }`}
                  >
                    {sign === '-' ? '-' : ''}
                    {DEFAULT_CURRENCY_SYMBOL}
                  </ThemedText>
                  <TextInput
                    value={value}
                    onChangeText={(text) => {
                      const { text: nextText, signOverride } =
                        parseUnsignedBalanceInput(text);
                      onChangeValue(nextText);
                      if (signOverride) onChangeSign(signOverride);
                      if (error) onClearError();
                    }}
                    keyboardType="decimal-pad"
                    inputMode="decimal"
                    placeholder="0.00"
                    placeholderTextColor={theme.textMuted}
                    accessibilityLabel="Account balance amount"
                    editable={!isPending}
                    style={TABULAR_NUMS_STYLE}
                    className="flex-1 h-full text-base font-bold text-ledger-ink dark:text-ledger-ink-dark"
                  />
                </View>

                {account?.accountType !== 'CREDIT_CARD' ? (
                  <Pressable
                    onPress={() => onChangeSign(sign === '-' ? '+' : '-')}
                    disabled={isPending}
                    accessibilityRole="button"
                    accessibilityLabel={
                      sign === '-'
                        ? 'Switch to positive balance'
                        : 'Toggle negative balance'
                    }
                    className={`min-h-[44px] min-w-[44px] px-3 rounded-xl border items-center justify-center ${
                      sign === '-'
                        ? 'bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border-ledger-terracotta dark:border-ledger-terracotta-dark'
                        : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                    }`}
                  >
                    <ThemedText
                      className={`text-sm font-extrabold ${
                        sign === '-'
                          ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                          : 'text-ledger-ink dark:text-ledger-ink-dark'
                      }`}
                    >
                      +/−
                    </ThemedText>
                  </Pressable>
                ) : null}
              </View>

              {account?.accountType === 'CREDIT_CARD' ? (
                <ThemedText className="text-[11px] text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                  Type the positive amount you owe (e.g. 5200) — Owed (−) stores it as{' '}
                  -5,200.00 automatically. Tracked Card Installments are added on top.
                </ThemedText>
              ) : null}
            </View>

            <View className="flex-row gap-2.5">
              <Pressable
                onPress={onClose}
                disabled={isPending}
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                className="flex-1 min-h-[44px] rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center"
              >
                <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
                  Cancel
                </ThemedText>
              </Pressable>
              <Pressable
                onPress={onConfirm}
                disabled={isPending}
                accessibilityRole="button"
                accessibilityLabel="Save Balance"
                className="flex-1 min-h-[44px] rounded-xl bg-brand-500 dark:bg-brand-400 items-center justify-center"
              >
                {isPending ? (
                  <ActivityIndicator size="small" color={theme.onPrimary} />
                ) : (
                  <ThemedText className="text-xs font-bold text-ledger-canvas dark:text-brand-900">
                    Update Balance
                  </ThemedText>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
