import React from 'react';
import { Pressable, View } from 'react-native';
import {
  DEFAULT_CURRENCY,
  formatMinorUnits,
  type BudgetSummary,
  type CategorySpendItem,
  type MonthOverMonthSummary,
} from '@repo/contracts';

import { AppIcon } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';
import { getBudgetHealthTier } from '../lib/budget-input';

export interface CategoryBreakdownCardProps {
  todayExpenseMinor: number;
  monthExpenseMinor: number;
  categories: readonly CategorySpendItem[];
  budget?: BudgetSummary;
  monthOverMonth?: MonthOverMonthSummary;
  currency?: string;
  monthLabel?: string;
  onEditBudget?: () => void;
  onManageCategoryBudgets?: () => void;
  onSelectCategory?: (categoryId: string) => void;
  onViewAllSpending: () => void;
}

function formatMonthShortLabel(period: string): string {
  const [yearStr, monthStr] = period.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    return period;
  }
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, {
    month: 'short',
  });
}

function getDefaultMonthSpendingLabel(): string {
  const monthName = new Date().toLocaleDateString(undefined, {
    month: 'long',
  });
  return `${monthName} Spending`;
}

export function CategoryBreakdownCard({
  todayExpenseMinor: _todayExpenseMinor,
  monthExpenseMinor,
  categories,
  budget,
  monthOverMonth,
  currency = DEFAULT_CURRENCY,
  monthLabel,
  onEditBudget,
  onManageCategoryBudgets,
  onSelectCategory,
  onViewAllSpending,
}: CategoryBreakdownCardProps) {
  const theme = useTheme();
  const topCategories = categories.slice(0, 4);
  const sectionLabel = monthLabel ?? getDefaultMonthSpendingLabel();
  const budgetTier = budget ? getBudgetHealthTier(budget) : null;
  const budgetBarClass =
    budgetTier === 'over'
      ? 'bg-ledger-terracotta dark:bg-ledger-terracotta-dark'
      : budgetTier === 'caution'
        ? 'bg-ledger-ochre dark:bg-ledger-ochre-dark'
        : 'bg-brand-500 dark:bg-brand-400';
  const budgetStatusTextClass =
    budgetTier === 'over'
      ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
      : budgetTier === 'caution'
        ? 'text-ledger-ochre dark:text-ledger-ochre-dark'
        : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary';

  const hasMoMDelta = Boolean(
    monthOverMonth &&
      monthOverMonth.previousExpenseMinor > 0 &&
      monthOverMonth.expenseDeltaPercent !== null,
  );

  return (
    <View className="gap-2">
      {/* Quiet Section Label Outside Sheet */}
      <ThemedText className="text-[13px] font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary px-1">
        {sectionLabel}
      </ThemedText>

      {/* Single Flat Grouped Sheet */}
      <View className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden">
        {/* Top Summary Block */}
        <View className="p-4 gap-2.5">
          <View className="flex-row flex-wrap items-center justify-between gap-2">
            <View className="flex-1 min-w-[130px] gap-0.5">
              <ThemedText
                numeric
                style={TABULAR_NUMS_STYLE}
                className="text-xl font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark"
              >
                {formatMinorUnits(monthExpenseMinor, currency)}
              </ThemedText>
              {hasMoMDelta && monthOverMonth && monthOverMonth.expenseDeltaPercent !== null ? (
                <ThemedText
                  numeric
                  style={TABULAR_NUMS_STYLE}
                  className={`text-xs font-medium ${
                    monthOverMonth.direction === 'up'
                      ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                      : monthOverMonth.direction === 'down'
                        ? 'text-ledger-pine dark:text-ledger-pine-dark'
                        : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                  }`}
                >
                  {monthOverMonth.direction === 'flat'
                    ? `Same as ${formatMonthShortLabel(monthOverMonth.previousPeriod)}`
                    : `${monthOverMonth.expenseDeltaPercent > 0 ? '+' : ''}${monthOverMonth.expenseDeltaPercent}% vs ${formatMonthShortLabel(monthOverMonth.previousPeriod)}`}
                </ThemedText>
              ) : null}
            </View>

            <View className="flex-row items-center gap-1.5 shrink-0">
              {budget ? (
                onEditBudget ? (
                  <Pressable
                    onPress={onEditBudget}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit monthly budget cap, currently ${formatMinorUnits(budget.budgetMinor, currency)}`}
                    className="min-h-[44px] px-2.5 rounded-full justify-center active:bg-ledger-subtle dark:active:bg-ledger-subtle-dark"
                  >
                    <ThemedText
                      numeric
                      style={TABULAR_NUMS_STYLE}
                      className="text-xs font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                    >
                      of {formatMinorUnits(budget.budgetMinor, currency)} cap
                    </ThemedText>
                  </Pressable>
                ) : (
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className="text-xs font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary px-1"
                  >
                    of {formatMinorUnits(budget.budgetMinor, currency)} cap
                  </ThemedText>
                )
              ) : null}

              {onManageCategoryBudgets ? (
                <Pressable
                  onPress={onManageCategoryBudgets}
                  accessibilityRole="button"
                  accessibilityLabel="Manage category budget caps"
                  className="min-h-[44px] px-3.5 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center active:opacity-75"
                >
                  <ThemedText className="text-xs font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                    Caps
                  </ThemedText>
                </Pressable>
              ) : null}
            </View>
          </View>

          {budget ? (
            <View className="gap-1.5">
              <View className="h-1.5 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark overflow-hidden">
                <View
                  className={`h-full rounded-full ${budgetBarClass}`}
                  style={{
                    width: `${Math.min(100, Math.max(0, budget.utilizationPercent))}%`,
                  }}
                />
              </View>
              <View className="flex-row items-center justify-between gap-2">
                <ThemedText
                  numeric
                  style={TABULAR_NUMS_STYLE}
                  className={`text-xs font-medium ${budgetStatusTextClass}`}
                >
                  {budget.isOverBudget
                    ? `${formatMinorUnits(Math.abs(budget.remainingMinor), currency)} over`
                    : `${formatMinorUnits(budget.remainingMinor, currency)} left`}
                </ThemedText>
                <ThemedText
                  numeric
                  style={TABULAR_NUMS_STYLE}
                  className="text-xs font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                >
                  {budget.utilizationPercent}%
                </ThemedText>
              </View>
            </View>
          ) : null}
        </View>

        {/* Category Rows */}
        {topCategories.length === 0 ? (
          <>
            <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />
            <View className="min-h-[52px] px-4 py-3 justify-center">
              <ThemedText className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                No expenses logged this month yet.
              </ThemedText>
            </View>
          </>
        ) : (
          topCategories.map((cat) => {
            const budgetMinor =
              typeof cat.budgetMinor === 'number' ? cat.budgetMinor : null;
            const utilizationPercent =
              typeof cat.utilizationPercent === 'number'
                ? cat.utilizationPercent
                : null;
            const catTier =
              utilizationPercent !== null
                ? getBudgetHealthTier({
                    utilizationPercent,
                    isOverBudget: Boolean(cat.isOverBudget),
                  })
                : null;
            const catAmountClass =
              catTier === 'over'
                ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                : catTier === 'caution'
                  ? 'text-ledger-ochre dark:text-ledger-ochre-dark'
                  : 'text-ledger-ink dark:text-ledger-ink-dark';

            return (
              <React.Fragment key={cat.categoryId}>
                <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />
                <Pressable
                  onPress={() => onSelectCategory?.(cat.categoryId)}
                  disabled={!onSelectCategory}
                  accessibilityRole="button"
                  accessibilityLabel={`${cat.name}: ${formatMinorUnits(
                    cat.amountMinor,
                    currency,
                  )}${
                    budgetMinor !== null
                      ? ` of ${formatMinorUnits(budgetMinor, currency)} cap`
                      : ''
                  }`}
                  className="min-h-[52px] px-4 py-2.5 flex-row items-center justify-between gap-3 active:bg-ledger-subtle dark:active:bg-ledger-subtle-dark"
                >
                  <View className="flex-row items-center gap-3 flex-1 min-w-0">
                    <View
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <ThemedText
                      className="text-sm font-medium text-ledger-ink dark:text-ledger-ink-dark"
                      numberOfLines={1}
                    >
                      {cat.name}
                    </ThemedText>
                  </View>

                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className={`text-sm font-semibold shrink-0 ${catAmountClass}`}
                  >
                    {budgetMinor !== null
                      ? `${formatMinorUnits(cat.amountMinor, currency)} / ${formatMinorUnits(budgetMinor, currency)}`
                      : formatMinorUnits(cat.amountMinor, currency)}
                  </ThemedText>
                </Pressable>
              </React.Fragment>
            );
          })
        )}

        {/* Footer Row */}
        <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />
        <Pressable
          onPress={onViewAllSpending}
          accessibilityRole="button"
          accessibilityLabel="View activity"
          className="min-h-[48px] px-4 flex-row items-center justify-between active:bg-ledger-subtle dark:active:bg-ledger-subtle-dark"
        >
          <ThemedText className="text-sm font-semibold text-brand-500 dark:text-brand-400">
            View activity
          </ThemedText>
          <AppIcon name="chevronRight" size={16} color={theme.primary} />
        </Pressable>
      </View>
    </View>
  );
}
