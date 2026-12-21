import React, { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { DEFAULT_CURRENCY, formatMinorUnits } from '@repo/contracts';

import { useFeedback } from '@/common/components/feedback-provider';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';
import { CategoryBudgetsModal } from '@/features/dashboard/components/category-budgets-modal';
import { MonthlyBudgetModal } from '@/features/dashboard/components/monthly-budget-modal';
import {
  useAccounts,
  useAllCategories,
  useSmartDefaults,
} from '@/features/transactions/hooks/use-transactions';

export function MonthlyBudgetCard() {
  const theme = useTheme();
  const { showSuccess } = useFeedback();
  const smartDefaultsQuery = useSmartDefaults();
  const { data: accounts = [] } = useAccounts();
  const { categories } = useAllCategories();
  const [modalOpen, setModalOpen] = useState(false);
  const [categoryCapsOpen, setCategoryCapsOpen] = useState(false);

  const currency = accounts[0]?.currency ?? DEFAULT_CURRENCY;
  const currentBudgetMinor = smartDefaultsQuery.data?.monthlyBudgetMinor ?? 250000;

  return (
    <View className="p-5 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark gap-3.5">
      <View className="gap-1">
        <ThemedText className="text-base font-bold text-ledger-ink dark:text-ledger-ink-dark">
          Monthly Budget
        </ThemedText>
        <ThemedText className="text-xs leading-4 text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
          Target cap for monthly day-to-day spending on your Home dashboard.
        </ThemedText>
      </View>

      {smartDefaultsQuery.isLoading ? (
        <View className="py-3 flex-row items-center gap-2.5">
          <ActivityIndicator size="small" color={theme.primary} />
          <ThemedText className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
            Loading budget target…
          </ThemedText>
        </View>
      ) : smartDefaultsQuery.isError ? (
        <View className="p-3 rounded-xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-border dark:border-ledger-border-dark flex-row items-center justify-between gap-3">
          <ThemedText className="flex-1 text-xs font-medium text-ledger-terracotta dark:text-ledger-terracotta-dark">
            Could not load monthly budget target.
          </ThemedText>
          <Pressable
            onPress={() => {
              void smartDefaultsQuery.refetch();
            }}
            accessibilityRole="button"
            accessibilityLabel="Retry loading monthly budget"
            className="min-h-[44px] px-3.5 rounded-xl bg-ledger-terracotta dark:bg-ledger-terracotta-dark items-center justify-center active:opacity-80"
          >
            <ThemedText className="text-xs font-bold text-ledger-canvas dark:text-ledger-canvas-dark">
              Retry
            </ThemedText>
          </Pressable>
        </View>
      ) : (
        <View className="flex-row flex-wrap items-center justify-between gap-3">
          <View className="gap-0.5">
            <ThemedText className="text-[11px] font-bold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
              Current Target
            </ThemedText>
            <ThemedText
              numeric
              style={TABULAR_NUMS_STYLE}
              className="text-xl font-extrabold text-ledger-ink dark:text-ledger-ink-dark"
            >
              {formatMinorUnits(currentBudgetMinor, currency)}
            </ThemedText>
          </View>

          <View className="flex-row flex-wrap items-center gap-2">
            <Pressable
              onPress={() => setCategoryCapsOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Manage category budget caps"
              className="min-h-[44px] px-3.5 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-80"
            >
              <ThemedText className="text-xs font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                Category Caps
              </ThemedText>
            </Pressable>

            <Pressable
              onPress={() => setModalOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Edit monthly budget target"
              className="min-h-[44px] px-4 rounded-xl bg-brand-50 dark:bg-brand-950 border border-brand-500 dark:border-brand-400 items-center justify-center active:opacity-80"
            >
              <ThemedText className="text-xs font-bold text-brand-500 dark:text-brand-400">
                Edit Target
              </ThemedText>
            </Pressable>
          </View>
        </View>
      )}

      <MonthlyBudgetModal
        visible={modalOpen}
        currentBudgetMinor={currentBudgetMinor}
        currency={currency}
        onClose={() => setModalOpen(false)}
        onSaved={showSuccess}
      />

      <CategoryBudgetsModal
        visible={categoryCapsOpen}
        categories={categories}
        currency={currency}
        onClose={() => setCategoryCapsOpen(false)}
        onSaved={showSuccess}
      />
    </View>
  );
}
