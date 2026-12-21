import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  type Category,
} from '@repo/contracts';

import { AppIcon } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';
import { getUserErrorMessage } from '@/common/lib/error-message';
import { useUpdateCategoryBudget } from '@/features/transactions/hooks/use-transactions';
import {
  formatMinorForBudgetInput,
  parseMonthlyBudgetInput,
} from '../lib/budget-input';

export interface CategoryBudgetsModalProps {
  visible: boolean;
  categories: readonly Category[];
  currency?: string;
  onClose: () => void;
  onSaved?: (message: string) => void;
}

export function CategoryBudgetsModal({
  visible,
  categories,
  currency = DEFAULT_CURRENCY,
  onClose,
  onSaved,
}: CategoryBudgetsModalProps) {
  const theme = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const modalWidth = Math.min(Math.max(windowWidth - 32, 280), 480);
  const updateCategoryBudgetMutation = useUpdateCategoryBudget();

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'EXPENSE'),
    [categories],
  );

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [amountInput, setAmountInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const submitInFlightRef = useRef(false);
  const wasVisibleRef = useRef(false);

  const selectedCategory = useMemo(
    () => expenseCategories.find((c) => c.id === selectedId) ?? null,
    [expenseCategories, selectedId],
  );

  useEffect(() => {
    const justOpened = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (!justOpened) {
      return;
    }
    setErrorMsg(null);
    if (expenseCategories.length === 0) {
      setSelectedId(null);
      setAmountInput('');
      return;
    }
    const first = expenseCategories[0];
    setSelectedId(first.id);
    setAmountInput(
      typeof first.monthlyBudgetMinor === 'number'
        ? formatMinorForBudgetInput(first.monthlyBudgetMinor)
        : '',
    );
  }, [visible, expenseCategories]);

  const handleSelectCategory = (cat: Category) => {
    setSelectedId(cat.id);
    setAmountInput(
      typeof cat.monthlyBudgetMinor === 'number'
        ? formatMinorForBudgetInput(cat.monthlyBudgetMinor)
        : '',
    );
    setErrorMsg(null);
  };

  const handleSave = async () => {
    if (!selectedCategory || submitInFlightRef.current) {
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
      await updateCategoryBudgetMutation.mutateAsync({
        categoryId: selectedCategory.id,
        monthlyBudgetMinor: parsed.minor,
      });
      onSaved?.(
        `Set ${selectedCategory.name} cap to ${formatMinorUnits(parsed.minor, currency)}.`,
      );
    } catch (error: unknown) {
      setErrorMsg(
        getUserErrorMessage(error, 'Failed to save category budget cap.'),
      );
    } finally {
      submitInFlightRef.current = false;
    }
  };

  const handleClear = async () => {
    if (!selectedCategory || submitInFlightRef.current) {
      return;
    }
    submitInFlightRef.current = true;
    setErrorMsg(null);
    try {
      await updateCategoryBudgetMutation.mutateAsync({
        categoryId: selectedCategory.id,
        monthlyBudgetMinor: null,
      });
      setAmountInput('');
      onSaved?.(`Cleared monthly cap for ${selectedCategory.name}.`);
    } catch (error: unknown) {
      setErrorMsg(
        getUserErrorMessage(error, 'Failed to clear category budget cap.'),
      );
    } finally {
      submitInFlightRef.current = false;
    }
  };

  const isPending = updateCategoryBudgetMutation.isPending;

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
          accessibilityLabel="Close category budgets dialog"
          className="absolute inset-0"
        />

        <View
          style={{ width: modalWidth }}
          className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden max-h-[88%]"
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
                  Category Monthly Caps
                </ThemedText>
                <ThemedText className="text-xs leading-4 text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                  Pick an expense category to set or clear its monthly spending cap ({currency}).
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

            {expenseCategories.length === 0 ? (
              <View className="p-4 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark">
                <ThemedText className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary text-center">
                  No expense categories yet. Add one when logging a spend.
                </ThemedText>
              </View>
            ) : (
              <>
                <View className="gap-2">
                  {expenseCategories.map((cat) => {
                    const isSelected = cat.id === selectedCategory?.id;
                    const hasCap = typeof cat.monthlyBudgetMinor === 'number';
                    return (
                      <Pressable
                        key={cat.id}
                        onPress={() => handleSelectCategory(cat)}
                        disabled={isPending}
                        accessibilityRole="radio"
                        accessibilityLabel={`${cat.name}: ${
                          hasCap
                            ? formatMinorUnits(cat.monthlyBudgetMinor!, currency)
                            : 'No cap'
                        }`}
                        accessibilityState={{ selected: isSelected }}
                        className={`min-h-[44px] px-3 py-2.5 rounded-xl border flex-row items-center justify-between gap-2 active:opacity-80 ${
                          isSelected
                            ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                            : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                        }`}
                      >
                        <View className="flex-row items-center gap-2 flex-1 min-w-0">
                          <View
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: cat.color }}
                          />
                          <ThemedText
                            className="text-xs font-semibold text-ledger-ink dark:text-ledger-ink-dark"
                            numberOfLines={1}
                          >
                            {cat.name}
                          </ThemedText>
                        </View>
                        <ThemedText
                          numeric
                          style={TABULAR_NUMS_STYLE}
                          className={`text-xs font-semibold ${
                            hasCap
                              ? 'text-brand-500 dark:text-brand-400'
                              : 'text-ledger-ink-muted dark:text-ledger-ink-dark-muted'
                          }`}
                        >
                          {hasCap
                            ? formatMinorUnits(cat.monthlyBudgetMinor!, currency)
                            : 'No cap'}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>

                {selectedCategory ? (
                  <View className="p-3.5 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark gap-3">
                    <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
                      Monthly cap for {selectedCategory.name}
                    </ThemedText>

                    <TextInput
                      value={amountInput}
                      onChangeText={(text) => {
                        setAmountInput(text);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      keyboardType="decimal-pad"
                      placeholder="e.g. 5000"
                      placeholderTextColor={theme.textMuted}
                      editable={!isPending}
                      returnKeyType="done"
                      onSubmitEditing={() => {
                        void handleSave();
                      }}
                      accessibilityLabel={`Monthly cap for ${selectedCategory.name}`}
                      style={[
                        TABULAR_NUMS_STYLE,
                        {
                          color: theme.text,
                          borderColor: errorMsg ? theme.negative : theme.borderStrong,
                          backgroundColor: theme.surface,
                        },
                      ]}
                      className="min-h-[44px] px-3 py-2 rounded-xl border text-base font-bold"
                    />

                    {errorMsg ? (
                      <ThemedText
                        accessibilityRole="alert"
                        className="text-xs font-medium text-ledger-terracotta dark:text-ledger-terracotta-dark"
                      >
                        {errorMsg}
                      </ThemedText>
                    ) : null}

                    <View className="flex-row items-center gap-2">
                      {typeof selectedCategory.monthlyBudgetMinor === 'number' ? (
                        <Pressable
                          onPress={() => {
                            void handleClear();
                          }}
                          disabled={isPending}
                          accessibilityRole="button"
                          accessibilityLabel={`Clear cap for ${selectedCategory.name}`}
                          className="min-h-[44px] px-3.5 rounded-xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-terracotta/40 dark:border-ledger-terracotta-dark/40 items-center justify-center active:opacity-80 disabled:opacity-60"
                        >
                          <ThemedText className="text-xs font-bold text-ledger-terracotta dark:text-ledger-terracotta-dark">
                            Clear Cap
                          </ThemedText>
                        </Pressable>
                      ) : null}

                      <Pressable
                        onPress={() => {
                          void handleSave();
                        }}
                        disabled={isPending}
                        accessibilityRole="button"
                        accessibilityLabel={`Save cap for ${selectedCategory.name}`}
                        className="flex-1 min-h-[44px] px-4 rounded-xl bg-brand-500 dark:bg-brand-400 items-center justify-center flex-row gap-2 active:opacity-90 disabled:opacity-60"
                      >
                        {isPending ? (
                          <ActivityIndicator size="small" color={theme.onPrimary} />
                        ) : null}
                        <ThemedText className="text-xs font-bold text-ledger-canvas dark:text-brand-900">
                          {isPending ? 'Saving…' : 'Save Cap'}
                        </ThemedText>
                      </Pressable>
                    </View>
                  </View>
                ) : null}
              </>
            )}

            <Pressable
              onPress={onClose}
              disabled={isPending}
              accessibilityRole="button"
              accessibilityLabel="Done"
              className="w-full min-h-[44px] px-4 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
            >
              <ThemedText className="text-sm font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                Done
              </ThemedText>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
