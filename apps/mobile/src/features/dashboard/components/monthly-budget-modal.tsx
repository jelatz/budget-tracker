import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  DEFAULT_CURRENCY,
  formatMinorUnits,
  MAX_SAFE_MONEY_MINOR,
} from '@repo/contracts';

import { AppIcon } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';
import { getUserErrorMessage } from '@/common/lib/error-message';
import { useUpdateMonthlyBudget } from '@/features/transactions/hooks/use-transactions';
import {
  formatMinorForBudgetInput,
  parseMonthlyBudgetInput,
} from '../lib/budget-input';

export interface MonthlyBudgetModalProps {
  visible: boolean;
  currentBudgetMinor: number;
  currency?: string;
  onClose: () => void;
  onSaved?: (message: string) => void;
}

const QUICK_ADJUSTMENTS = [
  { label: '-5,000', deltaMinor: -500_000 },
  { label: '+5,000', deltaMinor: 500_000 },
  { label: '+10,000', deltaMinor: 1_000_000 },
] as const;

export function MonthlyBudgetModal({
  visible,
  currentBudgetMinor,
  currency = DEFAULT_CURRENCY,
  onClose,
  onSaved,
}: MonthlyBudgetModalProps) {
  const theme = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const modalWidth = Math.min(Math.max(windowWidth - 32, 280), 440);
  const updateBudgetMutation = useUpdateMonthlyBudget();

  const [amountInput, setAmountInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const submitInFlightRef = useRef(false);

  useEffect(() => {
    if (visible) {
      setAmountInput(formatMinorForBudgetInput(currentBudgetMinor));
      setErrorMsg(null);
    }
  }, [visible, currentBudgetMinor]);

  const handleAdjust = (deltaMinor: number) => {
    const parsed = parseMonthlyBudgetInput(amountInput);
    const baseMinor = parsed.ok ? parsed.minor : currentBudgetMinor;
    const nextMinor = Math.min(
      MAX_SAFE_MONEY_MINOR,
      Math.max(100, baseMinor + deltaMinor),
    );
    setAmountInput(formatMinorForBudgetInput(nextMinor));
    setErrorMsg(null);
  };

  const handleSave = async () => {
    if (submitInFlightRef.current) {
      return;
    }
    const parsed = parseMonthlyBudgetInput(amountInput);
    if (!parsed.ok) {
      setErrorMsg(parsed.error);
      return;
    }

    submitInFlightRef.current = true;
    setErrorMsg(null);
    try {
      await updateBudgetMutation.mutateAsync(parsed.minor);
      onSaved?.(
        `Monthly budget target updated to ${formatMinorUnits(parsed.minor, currency)}.`,
      );
      onClose();
    } catch (error: unknown) {
      setErrorMsg(
        getUserErrorMessage(error, 'Failed to update monthly budget target.'),
      );
    } finally {
      submitInFlightRef.current = false;
    }
  };

  const isPending = updateBudgetMutation.isPending;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={isPending ? undefined : onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        className="flex-1 bg-black/45 justify-center items-center px-4"
      >
        <Pressable
          onPress={isPending ? undefined : onClose}
          accessibilityRole="button"
          accessibilityLabel="Close monthly budget dialog"
          className="absolute inset-0"
        />

        <View
          style={{ width: modalWidth }}
          className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden max-h-[90%]"
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ padding: 20, gap: 16 }}
          >
            <View className="flex-row items-start justify-between gap-3">
              <View className="flex-1 gap-1">
                <ThemedText
                  accessibilityRole="header"
                  className="text-base font-extrabold text-ledger-ink dark:text-ledger-ink-dark"
                >
                  Monthly Budget Target
                </ThemedText>
                <ThemedText className="text-xs leading-4 text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                  Set your spending cap for day-to-day expenses each month ({currency}).
                </ThemedText>
              </View>

              <Pressable
                onPress={onClose}
                disabled={isPending}
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 items-center justify-center rounded-xl active:opacity-75"
              >
                <AppIcon name="close" size={18} color={theme.textSecondary} />
              </Pressable>
            </View>

            <View className="gap-2">
              <ThemedText className="text-xs font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                Target amount ({currency})
              </ThemedText>
              <TextInput
                value={amountInput}
                onChangeText={(text) => {
                  setAmountInput(text);
                  if (errorMsg) setErrorMsg(null);
                }}
                keyboardType="decimal-pad"
                placeholder="e.g. 25000"
                placeholderTextColor={theme.textMuted}
                editable={!isPending}
                returnKeyType="done"
                onSubmitEditing={() => {
                  void handleSave();
                }}
                accessibilityLabel="Monthly budget target amount"
                style={[
                  TABULAR_NUMS_STYLE,
                  {
                    color: theme.text,
                    borderColor: errorMsg ? theme.negative : theme.borderStrong,
                    backgroundColor: theme.backgroundElement,
                  },
                ]}
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl border text-lg font-bold"
              />

              {errorMsg ? (
                <View className="px-3 py-2 rounded-xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-terracotta/40 dark:border-ledger-terracotta-dark/40">
                  <ThemedText
                    accessibilityRole="alert"
                    className="text-xs font-medium text-ledger-terracotta dark:text-ledger-terracotta-dark"
                  >
                    {errorMsg}
                  </ThemedText>
                </View>
              ) : null}
            </View>

            <View className="flex-row flex-wrap gap-2">
              {QUICK_ADJUSTMENTS.map((item) => (
                <Pressable
                  key={item.label}
                  onPress={() => handleAdjust(item.deltaMinor)}
                  disabled={isPending}
                  accessibilityRole="button"
                  accessibilityLabel={`Adjust budget by ${item.label}`}
                  className="min-h-[44px] px-3.5 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
                >
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className="text-xs font-semibold text-ledger-ink dark:text-ledger-ink-dark"
                  >
                    {item.label}
                  </ThemedText>
                </Pressable>
              ))}
            </View>

            <View className="flex-row items-center gap-2.5 pt-2">
              <Pressable
                onPress={onClose}
                disabled={isPending}
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
              >
                <ThemedText className="text-sm font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                  Cancel
                </ThemedText>
              </Pressable>

              <Pressable
                onPress={() => {
                  void handleSave();
                }}
                disabled={isPending}
                accessibilityRole="button"
                accessibilityLabel="Save monthly budget target"
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-brand-500 dark:bg-brand-400 items-center justify-center flex-row gap-2 active:opacity-90 disabled:opacity-60"
              >
                {isPending ? (
                  <ActivityIndicator size="small" color={theme.onPrimary} />
                ) : null}
                <ThemedText className="text-sm font-bold text-ledger-canvas dark:text-brand-900">
                  {isPending ? 'Saving…' : 'Save Target'}
                </ThemedText>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
