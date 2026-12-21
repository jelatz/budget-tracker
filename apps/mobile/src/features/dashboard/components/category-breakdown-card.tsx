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

export function CategoryBreakdownCard({
  todayExpenseMinor,
  monthExpenseMinor,
  categories,
  budget,
  monthOverMonth,
  currency = DEFAULT_CURRENCY,
  onEditBudget,
  onManageCategoryBudgets,
  onSelectCategory,
  onViewAllSpending,
}: CategoryBreakdownCardProps) {
  const theme = useTheme();
  const topCategories = categories.slice(0, 4);
  const budgetTier = budget ? getBudgetHealthTier(budget) : null;
  const budgetBarClass =
    budgetTier === 'over'
      ? 'bg-ledger-terracotta dark:bg-ledger-terracotta-dark'
      : budgetTier === 'caution'
        ? 'bg-ledger-ochre dark:bg-ledger-ochre-dark'
        : 'bg-ledger-pine dark:bg-ledger-pine-dark';
  const budgetStatusTextClass =
    budgetTier === 'over'
      ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
      : budgetTier === 'caution'
        ? 'text-ledger-ochre dark:text-ledger-ochre-dark'
        : 'text-ledger-pine dark:text-ledger-pine-dark';

  return (
    <View className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark p-4 gap-3.5">
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-row items-center gap-2">
          <AppIcon name="expenses" size={16} color={theme.primary} />
          <ThemedText className="text-sm font-bold text-ledger-ink dark:text-ledger-ink-dark">
            Day-to-Day Spending
          </ThemedText>
        </View>

        <Pressable
          onPress={onViewAllSpending}
          accessibilityRole="button"
          accessibilityLabel="View full spending ledger"
          className="min-h-[44px] px-2 justify-center"
        >
          <ThemedText className="text-xs font-bold text-brand-500 dark:text-brand-400">
            Full Ledger
          </ThemedText>
        </Pressable>
      </View>

      {/* Today vs This Month Pair */}
      <View className="flex-row gap-2.5">
        <View className="flex-1 p-3 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark">
          <ThemedText className="text-[11px] font-bold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
            Spent Today
          </ThemedText>
          <ThemedText
            numeric
            style={TABULAR_NUMS_STYLE}
            className="text-lg font-extrabold text-ledger-ink dark:text-ledger-ink-dark mt-0.5"
          >
            {formatMinorUnits(todayExpenseMinor, currency)}
          </ThemedText>
        </View>

        <View className="flex-1 p-3 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark">
          <ThemedText className="text-[11px] font-bold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
            Spent This Month
          </ThemedText>
          <ThemedText
            numeric
            style={TABULAR_NUMS_STYLE}
            className="text-lg font-extrabold text-ledger-terracotta dark:text-ledger-terracotta-dark mt-0.5"
          >
            {formatMinorUnits(monthExpenseMinor, currency)}
          </ThemedText>
          {monthOverMonth &&
          monthOverMonth.previousExpenseMinor > 0 &&
          monthOverMonth.expenseDeltaPercent !== null ? (
            <ThemedText
              numeric
              style={TABULAR_NUMS_STYLE}
              className={`text-[11px] font-semibold mt-0.5 ${
                monthOverMonth.direction === 'up'
                  ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                  : monthOverMonth.direction === 'down'
                    ? 'text-ledger-pine dark:text-ledger-pine-dark'
                    : 'text-ledger-ink-muted dark:text-ledger-ink-dark-muted'
              }`}
            >
              {monthOverMonth.direction === 'flat'
                ? `Same as ${formatMonthShortLabel(monthOverMonth.previousPeriod)}`
                : `${monthOverMonth.expenseDeltaPercent > 0 ? '+' : ''}${monthOverMonth.expenseDeltaPercent}% vs ${formatMonthShortLabel(monthOverMonth.previousPeriod)}`}
            </ThemedText>
          ) : null}
        </View>
      </View>

      {/* Monthly Budget Progress */}
      {budget ? (
        <View className="p-3 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark gap-2">
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-1 min-w-0">
              <ThemedText className="text-[11px] font-bold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                Monthly Budget
              </ThemedText>
              <ThemedText
                numeric
                style={TABULAR_NUMS_STYLE}
                className="text-xs font-semibold text-ledger-ink dark:text-ledger-ink-dark mt-0.5"
              >
                {formatMinorUnits(budget.spentMinor, currency)} of{' '}
                {formatMinorUnits(budget.budgetMinor, currency)}
              </ThemedText>
            </View>

            <View className="flex-row items-center gap-1.5">
              {onManageCategoryBudgets ? (
                <Pressable
                  onPress={onManageCategoryBudgets}
                  accessibilityRole="button"
                  accessibilityLabel="Manage category budget caps"
                  hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                  className="min-h-[44px] px-2.5 rounded-lg bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
                >
                  <ThemedText className="text-xs font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                    Caps
                  </ThemedText>
                </Pressable>
              ) : null}

              {onEditBudget ? (
                <Pressable
                  onPress={onEditBudget}
                  accessibilityRole="button"
                  accessibilityLabel="Edit monthly budget"
                  hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                  className="min-h-[44px] px-3 rounded-lg bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
                >
                  <ThemedText className="text-xs font-bold text-brand-500 dark:text-brand-400">
                    Edit
                  </ThemedText>
                </Pressable>
              ) : null}
            </View>
          </View>

          <View className="h-2 rounded-full bg-ledger-surface dark:bg-ledger-surface-dark overflow-hidden border border-ledger-border dark:border-ledger-border-dark">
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
              className={`text-xs font-bold ${budgetStatusTextClass}`}
            >
              {budget.isOverBudget
                ? `${formatMinorUnits(Math.abs(budget.remainingMinor), currency)} over`
                : `${formatMinorUnits(budget.remainingMinor, currency)} left`}
            </ThemedText>
            <ThemedText
              numeric
              style={TABULAR_NUMS_STYLE}
              className="text-xs font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
            >
              {budget.utilizationPercent}%
            </ThemedText>
          </View>
        </View>
      ) : null}

      {/* Top Categories */}
      {topCategories.length === 0 ? (
        <View className="p-3 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark">
          <ThemedText className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary text-center">
            No expenses logged this month yet. Tap + below to record your first spend.
          </ThemedText>
        </View>
      ) : (
        <View className="gap-2">
          {topCategories.map((cat) => {
            const budgetMinor =
              typeof cat.budgetMinor === 'number' ? cat.budgetMinor : null;
            const utilizationPercent =
              typeof cat.utilizationPercent === 'number'
                ? cat.utilizationPercent
                : null;
            const hasCap = budgetMinor !== null && utilizationPercent !== null;
            const catTier =
              utilizationPercent !== null
                ? getBudgetHealthTier({
                    utilizationPercent,
                    isOverBudget: Boolean(cat.isOverBudget),
                  })
                : null;
            const catBarClass =
              catTier === 'over'
                ? 'bg-ledger-terracotta dark:bg-ledger-terracotta-dark'
                : catTier === 'caution'
                  ? 'bg-ledger-ochre dark:bg-ledger-ochre-dark'
                  : 'bg-ledger-pine dark:bg-ledger-pine-dark';
            const catTextClass =
              catTier === 'over'
                ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                : catTier === 'caution'
                  ? 'text-ledger-ochre dark:text-ledger-ochre-dark'
                  : 'text-ledger-ink dark:text-ledger-ink-dark';

            return (
              <Pressable
                key={cat.categoryId}
                onPress={() => onSelectCategory?.(cat.categoryId)}
                accessibilityRole="button"
                accessibilityLabel={`${cat.name}: ${formatMinorUnits(
                  cat.amountMinor,
                  currency,
                )}${
                  budgetMinor !== null
                    ? ` of ${formatMinorUnits(budgetMinor, currency)} cap`
                    : ''
                }`}
                className="min-h-[44px] justify-center gap-1 active:opacity-80"
              >
                <View className="flex-row items-center justify-between gap-2">
                  <View className="flex-row items-center gap-2 flex-1 min-w-0">
                    <View
                      className="w-2.5 h-2.5 rounded-full"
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
                    className={`text-xs font-bold ${catTextClass}`}
                  >
                    {budgetMinor !== null
                      ? `${formatMinorUnits(cat.amountMinor, currency)} / ${formatMinorUnits(budgetMinor, currency)}`
                      : `${formatMinorUnits(cat.amountMinor, currency)} (${cat.percentage}%)`}
                  </ThemedText>
                </View>

                <View className="h-1.5 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark overflow-hidden">
                  {hasCap && utilizationPercent !== null ? (
                    <View
                      className={`h-full rounded-full ${catBarClass}`}
                      style={{
                        width: `${Math.min(100, Math.max(4, utilizationPercent))}%`,
                      }}
                    />
                  ) : (
                    <View
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, Math.max(4, cat.percentage))}%`,
                        backgroundColor: cat.color,
                      }}
                    />
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}
