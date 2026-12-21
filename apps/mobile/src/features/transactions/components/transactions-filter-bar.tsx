import React from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import {
  formatMinorUnits,
  formatPeriodMonthLabel,
  getAccountTypeLabel,
  shiftPeriodMonth,
  type Account,
  type PeriodMonth,
} from '@repo/contracts';

import { AppIcon } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';
import {
  FILTER_OPTIONS,
  type FilterType,
} from '../lib/transactions-screen-helpers';

export interface TransactionsSummaryKpis {
  spentTodayMinor: number;
  spentMonthMinor: number;
  incomeMonthMinor: number;
  netMonthMinor: number;
}

export interface CategoryBreakdownItem {
  categoryId: string;
  name: string;
  color: string;
  amountMinor: number;
  sharePercent: number;
}

export interface AvailableMonthItem {
  periodMonth: PeriodMonth;
  count: number;
}

export interface TransactionsFilterBarProps {
  isWide: boolean;
  isCurrentMonth: boolean;
  currentMonth: PeriodMonth;
  selectedMonth: PeriodMonth;
  selectedMonthLongLabel: string;
  selectedMonthShortLabel: string;
  availableMonths: readonly AvailableMonthItem[];
  canGoNextMonth: boolean;
  summaryKpis: TransactionsSummaryKpis;
  summaryCurrency: string;
  categoryBreakdown: readonly CategoryBreakdownItem[];
  categoryFilter: string;
  searchQuery: string;
  filter: FilterType;
  accounts: readonly Account[];
  accountFilter: string;
  selectedAccountName: string;
  onChangeSelectedMonth: (month: PeriodMonth | ((prev: PeriodMonth) => PeriodMonth)) => void;
  onChangeCategoryFilter: (next: string | ((prev: string) => string)) => void;
  onChangeSearchQuery: (next: string) => void;
  onChangeFilter: (next: FilterType) => void;
  onChangeAccountFilter: (next: string | ((prev: string) => string)) => void;
}

export function TransactionsFilterBar({
  isWide,
  isCurrentMonth,
  currentMonth,
  selectedMonth,
  selectedMonthLongLabel,
  selectedMonthShortLabel,
  availableMonths,
  canGoNextMonth,
  summaryKpis,
  summaryCurrency,
  categoryBreakdown,
  categoryFilter,
  searchQuery,
  filter,
  accounts,
  accountFilter,
  selectedAccountName,
  onChangeSelectedMonth,
  onChangeCategoryFilter,
  onChangeSearchQuery,
  onChangeFilter,
  onChangeAccountFilter,
}: TransactionsFilterBarProps) {
  const theme = useTheme();

  return (
    <>
      {/* Summary Strip: Today (or Monthly Net), Spent, Income */}
      <View className="flex-row flex-wrap gap-3 mb-4">
        <View
          className={`${
            isWide ? 'flex-1 min-w-[180px]' : 'w-[48%]'
          } p-3.5 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark`}
        >
          <ThemedText className="text-[11px] font-bold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
            {isCurrentMonth ? 'Spent Today' : `Net (${selectedMonthShortLabel})`}
          </ThemedText>
          <ThemedText
            numeric
            style={TABULAR_NUMS_STYLE}
            className={`text-base sm:text-lg font-extrabold mt-1 ${
              isCurrentMonth || summaryKpis.netMonthMinor < 0
                ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                : 'text-ledger-pine dark:text-ledger-pine-dark'
            }`}
            numberOfLines={1}
          >
            {isCurrentMonth
              ? formatMinorUnits(summaryKpis.spentTodayMinor, summaryCurrency)
              : summaryKpis.netMonthMinor >= 0
                ? `+${formatMinorUnits(summaryKpis.netMonthMinor, summaryCurrency)}`
                : formatMinorUnits(summaryKpis.netMonthMinor, summaryCurrency)}
          </ThemedText>
        </View>

        <View
          className={`${
            isWide ? 'flex-1 min-w-[180px]' : 'w-[48%]'
          } p-3.5 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark`}
        >
          <ThemedText className="text-[11px] font-bold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
            {isCurrentMonth ? 'Spent This Month' : `Spent (${selectedMonthShortLabel})`}
          </ThemedText>
          <ThemedText
            numeric
            style={TABULAR_NUMS_STYLE}
            className="text-base sm:text-lg font-extrabold text-ledger-ink dark:text-ledger-ink-dark mt-1"
            numberOfLines={1}
          >
            {formatMinorUnits(summaryKpis.spentMonthMinor, summaryCurrency)}
          </ThemedText>
        </View>

        <View
          className={`${
            isWide ? 'flex-1 min-w-[180px]' : 'w-full'
          } p-3.5 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark`}
        >
          <ThemedText className="text-[11px] font-bold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
            {isCurrentMonth ? 'Income This Month' : `Income (${selectedMonthShortLabel})`}
          </ThemedText>
          <ThemedText
            numeric
            style={TABULAR_NUMS_STYLE}
            className="text-base sm:text-lg font-extrabold text-ledger-pine dark:text-ledger-pine-dark mt-1"
            numberOfLines={1}
          >
            +{formatMinorUnits(summaryKpis.incomeMonthMinor, summaryCurrency)}
          </ThemedText>
        </View>
      </View>

      {/* Month Filter Stepper & Quick-Jump Month Chips */}
      <View className="p-3 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark mb-4 gap-2.5">
        <View className="flex-row items-center justify-between gap-2">
          <Pressable
            onPress={() => onChangeSelectedMonth((prev) => shiftPeriodMonth(prev, -1))}
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
          >
            <AppIcon name="chevronLeft" size={18} color={theme.text} />
          </Pressable>

          {isCurrentMonth ? (
            <View className="flex-1 min-h-[44px] px-2 items-center justify-center">
              <View className="flex-row items-center gap-1.5">
                <AppIcon name="calendar" size={14} color={theme.textSecondary} />
                <ThemedText
                  numberOfLines={1}
                  className="text-sm font-extrabold text-ledger-ink dark:text-ledger-ink-dark"
                >
                  {selectedMonthLongLabel}
                </ThemedText>
              </View>
              <ThemedText className="text-[11px] font-semibold text-ledger-pine dark:text-ledger-pine-dark">
                Current Month
              </ThemedText>
            </View>
          ) : (
            <Pressable
              onPress={() => onChangeSelectedMonth(currentMonth)}
              accessibilityRole="button"
              accessibilityLabel="Jump to current month"
              className="flex-1 min-h-[44px] px-2 items-center justify-center rounded-xl active:opacity-75"
            >
              <View className="flex-row items-center gap-1.5">
                <AppIcon name="calendar" size={14} color={theme.textSecondary} />
                <ThemedText
                  numberOfLines={1}
                  className="text-sm font-extrabold text-ledger-ink dark:text-ledger-ink-dark"
                >
                  {selectedMonthLongLabel}
                </ThemedText>
              </View>
              <ThemedText className="text-[11px] font-bold text-brand-500 dark:text-brand-400">
                Tap for Current Month
              </ThemedText>
            </Pressable>
          )}

          <Pressable
            onPress={() => onChangeSelectedMonth((prev) => shiftPeriodMonth(prev, 1))}
            disabled={!canGoNextMonth}
            accessibilityRole="button"
            accessibilityLabel="Next month"
            accessibilityState={{ disabled: !canGoNextMonth }}
            className={`min-h-[44px] min-w-[44px] rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center ${
              canGoNextMonth ? 'active:opacity-75' : 'opacity-40'
            }`}
          >
            <AppIcon
              name="chevronRight"
              size={18}
              color={canGoNextMonth ? theme.text : theme.textMuted}
            />
          </Pressable>
        </View>

        {availableMonths.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="py-0.5"
          >
            {availableMonths.map((item) => {
              const isSelected = selectedMonth === item.periodMonth;
              const shortLabel = formatPeriodMonthLabel(item.periodMonth, 'short');
              return (
                <Pressable
                  key={item.periodMonth}
                  onPress={() => onChangeSelectedMonth(item.periodMonth)}
                  accessibilityRole="button"
                  accessibilityLabel={`Show entries for ${formatPeriodMonthLabel(
                    item.periodMonth,
                    'long',
                  )} (${item.count})`}
                  accessibilityState={{ selected: isSelected }}
                  className={`min-h-[44px] px-3.5 py-2 rounded-full border mr-2 flex-row items-center justify-center gap-1.5 active:opacity-80 ${
                    isSelected
                      ? 'bg-brand-500 dark:bg-brand-400 border-brand-500 dark:border-brand-400'
                      : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                  }`}
                >
                  <ThemedText
                    className={`text-xs font-bold ${
                      isSelected
                        ? 'text-ledger-canvas dark:text-brand-900'
                        : 'text-ledger-ink dark:text-ledger-ink-dark'
                    }`}
                  >
                    {shortLabel}
                  </ThemedText>
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className={`text-[11px] font-semibold ${
                      isSelected
                        ? 'text-ledger-canvas dark:text-brand-900 opacity-90'
                        : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                    }`}
                  >
                    · {item.count}
                  </ThemedText>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      {/* Interactive Category Breakdown Pills */}
      {categoryBreakdown.length > 0 && (
        <View className="p-4 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark mb-4 gap-2.5">
          <View className="flex-row items-center justify-between">
            <ThemedText className="text-[11px] font-bold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
              Where Money Went ({selectedMonthShortLabel})
            </ThemedText>
            {categoryFilter !== 'ALL' ? (
              <Pressable
                onPress={() => onChangeCategoryFilter('ALL')}
                accessibilityRole="button"
                accessibilityLabel="Clear category filter"
                className="min-h-[44px] px-2.5 justify-center"
              >
                <ThemedText className="text-xs font-bold text-brand-500 dark:text-brand-400">
                  Show All
                </ThemedText>
              </Pressable>
            ) : null}
          </View>

          <View className="flex-row flex-wrap gap-2">
            {categoryBreakdown.map((item) => {
              const isSelected = categoryFilter === item.categoryId;
              return (
                <Pressable
                  key={item.categoryId}
                  onPress={() =>
                    onChangeCategoryFilter((prev) =>
                      prev === item.categoryId ? 'ALL' : item.categoryId,
                    )
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`Filter by ${item.name}`}
                  accessibilityState={{ selected: isSelected }}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border flex-row items-center gap-2 ${
                    isSelected
                      ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                      : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark active:opacity-80'
                  }`}
                >
                  <View
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  <ThemedText
                    className={`text-xs font-semibold ${
                      isSelected
                        ? 'text-brand-500 dark:text-brand-400'
                        : 'text-ledger-ink dark:text-ledger-ink-dark'
                    }`}
                  >
                    {item.name}
                  </ThemedText>
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className="text-xs font-bold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                  >
                    {formatMinorUnits(item.amountMinor, summaryCurrency)} · {item.sharePercent}%
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {/* Search Bar */}
      <View className="flex-row items-center gap-2 mb-3">
        <TextInput
          value={searchQuery}
          onChangeText={onChangeSearchQuery}
          placeholder="Search store, category, account, or note..."
          placeholderTextColor={theme.textMuted}
          accessibilityLabel="Search entries"
          autoCapitalize="none"
          autoCorrect={false}
          className="flex-1 h-12 px-4 rounded-xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark text-ledger-ink dark:text-ledger-ink-dark text-sm"
        />
        {searchQuery.trim().length > 0 ? (
          <Pressable
            onPress={() => onChangeSearchQuery('')}
            accessibilityRole="button"
            accessibilityLabel="Clear search query"
            className="min-h-[44px] px-4 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
          >
            <ThemedText className="text-xs font-bold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
              Clear
            </ThemedText>
          </Pressable>
        ) : null}
      </View>

      {/* Type Filter Pills */}
      <View className="flex-row flex-wrap gap-2 mb-4">
        {FILTER_OPTIONS.map((opt) => {
          const isActive = filter === opt.key;
          return (
            <Pressable
              key={opt.key}
              onPress={() => onChangeFilter(opt.key)}
              accessibilityRole="button"
              accessibilityLabel={`Filter by ${opt.label}`}
              accessibilityState={{ selected: isActive }}
              className={`min-h-[44px] px-4 py-2 rounded-full items-center justify-center active:opacity-80 ${
                isActive
                  ? 'bg-brand-500 dark:bg-brand-400'
                  : 'bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark'
              }`}
            >
              <ThemedText
                className={`text-xs font-bold ${
                  isActive
                    ? 'text-ledger-canvas dark:text-brand-900'
                    : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                }`}
              >
                {opt.label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>

      {/* Horizontal Accounts Filter Strip */}
      <View className="mb-4">
        <ThemedText className="text-[11px] font-bold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted mb-2">
          Filter by Account
        </ThemedText>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="py-1"
        >
          {accounts.map((account) => {
            const formatted = formatMinorUnits(
              account.balanceMinor,
              account.currency,
            );
            const isSelected = accountFilter === account.id;
            return (
              <Pressable
                key={account.id}
                onPress={() =>
                  onChangeAccountFilter((prev) =>
                    prev === account.id ? 'ALL' : account.id,
                  )
                }
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`Filter by ${account.name} (${getAccountTypeLabel(
                  account.accountType,
                )}), balance ${formatted}`}
                className={`min-w-[155px] min-h-[44px] py-3 px-4 rounded-2xl border mr-2.5 active:opacity-80 ${
                  isSelected
                    ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                    : 'bg-ledger-surface dark:bg-ledger-surface-dark border-ledger-border dark:border-ledger-border-dark'
                }`}
              >
                <ThemedText
                  className="text-xs font-semibold text-ledger-ink dark:text-ledger-ink-dark mb-0.5"
                  numberOfLines={1}
                >
                  {account.name}
                </ThemedText>
                <ThemedText className="text-[11px] font-bold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted mb-1">
                  {getAccountTypeLabel(account.accountType)}
                </ThemedText>
                <ThemedText
                  numeric
                  style={TABULAR_NUMS_STYLE}
                  className="text-base font-bold text-ledger-ink dark:text-ledger-ink-dark"
                >
                  {formatted}
                </ThemedText>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Active Account Filter Pill */}
      {accountFilter !== 'ALL' ? (
        <View className="flex-row items-center mb-4">
          <Pressable
            onPress={() => onChangeAccountFilter('ALL')}
            accessibilityRole="button"
            accessibilityLabel={`Clear account filter for ${selectedAccountName}`}
            className="min-h-[44px] px-4 py-2 rounded-full bg-brand-50 dark:bg-brand-950 border border-brand-500 dark:border-brand-400 active:opacity-80 items-center justify-center"
          >
            <ThemedText className="text-xs font-bold text-brand-700 dark:text-brand-300">
              Account: {selectedAccountName} · Clear
            </ThemedText>
          </Pressable>
        </View>
      ) : null}
    </>
  );
}
