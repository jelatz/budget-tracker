import React, { useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import {
  formatMinorUnits,
  formatPeriodMonthLabel,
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
  onResetFilters?: () => void;
}

export function TransactionsFilterBar({
  isCurrentMonth,
  currentMonth,
  selectedMonth,
  selectedMonthLongLabel,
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
  onResetFilters,
}: TransactionsFilterBarProps) {
  const theme = useTheme();
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);

  const hasSearchFilter = searchQuery.trim().length > 0;
  const hasAccountFilter = accountFilter !== 'ALL';
  const hasCategoryFilter = categoryFilter !== 'ALL';
  const hasSecondaryFilter = hasSearchFilter || hasAccountFilter || hasCategoryFilter;
  const hasAnyFilter = hasSecondaryFilter || filter !== 'ALL';

  const selectedCategoryName =
    hasCategoryFilter
      ? (categoryBreakdown.find((item) => item.categoryId === categoryFilter)?.name ??
        'Category')
      : '';

  const formattedNetMonth =
    summaryKpis.netMonthMinor >= 0
      ? `+${formatMinorUnits(summaryKpis.netMonthMinor, summaryCurrency)}`
      : formatMinorUnits(summaryKpis.netMonthMinor, summaryCurrency);

  const heroSubLine = isCurrentMonth
    ? `Today ${formatMinorUnits(summaryKpis.spentTodayMinor, summaryCurrency)} · Income ${formatMinorUnits(summaryKpis.incomeMonthMinor, summaryCurrency)}`
    : `Net ${formattedNetMonth} · Income ${formatMinorUnits(summaryKpis.incomeMonthMinor, summaryCurrency)}`;

  const handleClearAll = () => {
    if (onResetFilters) {
      onResetFilters();
      return;
    }
    onChangeFilter('ALL');
    onChangeAccountFilter('ALL');
    onChangeCategoryFilter('ALL');
    onChangeSearchQuery('');
  };

  return (
    <View className="gap-4 mb-5">
      {/* Compact Centered Month Switcher */}
      <View className="flex-row items-center justify-center gap-2">
        <Pressable
          onPress={() => onChangeSelectedMonth((prev) => shiftPeriodMonth(prev, -1))}
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          className="w-11 h-11 rounded-full items-center justify-center active:bg-ledger-subtle dark:active:bg-ledger-subtle-dark"
        >
          <AppIcon name="chevronLeft" size={18} color={theme.text} />
        </Pressable>

        {isCurrentMonth ? (
          <View className="min-h-[44px] px-3 items-center justify-center">
            <ThemedText
              numberOfLines={1}
              className="text-[15px] font-semibold text-ledger-ink dark:text-ledger-ink-dark"
            >
              {selectedMonthLongLabel}
            </ThemedText>
          </View>
        ) : (
          <Pressable
            onPress={() => onChangeSelectedMonth(currentMonth)}
            accessibilityRole="button"
            accessibilityLabel={`Viewing ${selectedMonthLongLabel}. Tap to jump to current month.`}
            className="min-h-[44px] px-3 rounded-full items-center justify-center active:bg-ledger-subtle dark:active:bg-ledger-subtle-dark"
          >
            <ThemedText
              numberOfLines={1}
              className="text-[15px] font-semibold text-ledger-ink dark:text-ledger-ink-dark"
            >
              {selectedMonthLongLabel}
            </ThemedText>
            <ThemedText className="text-[11px] font-semibold text-brand-500 dark:text-brand-400">
              Back to current
            </ThemedText>
          </Pressable>
        )}

        <Pressable
          onPress={() => onChangeSelectedMonth((prev) => shiftPeriodMonth(prev, 1))}
          disabled={!canGoNextMonth}
          accessibilityRole="button"
          accessibilityLabel="Next month"
          accessibilityState={{ disabled: !canGoNextMonth }}
          className={`w-11 h-11 rounded-full items-center justify-center ${
            canGoNextMonth
              ? 'active:bg-ledger-subtle dark:active:bg-ledger-subtle-dark'
              : 'opacity-40'
          }`}
        >
          <AppIcon
            name="chevronRight"
            size={18}
            color={canGoNextMonth ? theme.text : theme.textMuted}
          />
        </Pressable>
      </View>

      {/* Open-Canvas Spending Hero */}
      <View className="items-center gap-1 pt-1 pb-1">
        <View className="flex-row items-baseline justify-center gap-2">
          <ThemedText
            numeric
            style={TABULAR_NUMS_STYLE}
            className="text-[36px] leading-[42px] font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark"
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {formatMinorUnits(summaryKpis.spentMonthMinor, summaryCurrency)}
          </ThemedText>
          <ThemedText className="text-sm font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
            spent
          </ThemedText>
        </View>

        <ThemedText
          numeric
          style={TABULAR_NUMS_STYLE}
          className="text-[13px] font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary text-center"
          numberOfLines={1}
        >
          {heroSubLine}
        </ThemedText>
      </View>

      {/* Compact Type Filter Row + Search Toggle */}
      <View className="flex-row items-center gap-2">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="flex-1"
          contentContainerClassName="flex-row items-center gap-2 pr-1"
        >
          {FILTER_OPTIONS.map((opt) => {
            const isActive = filter === opt.key;
            return (
              <Pressable
                key={opt.key}
                onPress={() => onChangeFilter(opt.key)}
                accessibilityRole="button"
                accessibilityLabel={`Filter by ${opt.label}`}
                accessibilityState={{ selected: isActive }}
                className={`min-h-[44px] px-4 rounded-full items-center justify-center active:opacity-80 ${
                  isActive
                    ? 'bg-ledger-action dark:bg-ledger-action-dark'
                    : 'bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark'
                }`}
              >
                <ThemedText
                  className={`text-[13px] font-semibold ${
                    isActive
                      ? 'text-ledger-on-action dark:text-ledger-on-action-dark'
                      : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                  }`}
                >
                  {opt.label}
                </ThemedText>
              </Pressable>
            );
          })}
        </ScrollView>

        <Pressable
          onPress={() => setIsFilterPanelOpen((prev) => !prev)}
          accessibilityRole="button"
          accessibilityLabel={
            isFilterPanelOpen ? 'Hide search and filters' : 'Show search and filters'
          }
          accessibilityState={{ expanded: isFilterPanelOpen }}
          className={`w-11 h-11 rounded-full border items-center justify-center shrink-0 active:opacity-80 ${
            isFilterPanelOpen
              ? 'bg-ledger-action dark:bg-ledger-action-dark border-ledger-action dark:border-ledger-action-dark'
              : 'bg-ledger-surface dark:bg-ledger-surface-dark border-ledger-border dark:border-ledger-border-dark'
          }`}
        >
          <AppIcon
            name="search"
            size={18}
            color={isFilterPanelOpen ? theme.onActionPrimary : theme.text}
          />
          {hasSecondaryFilter ? (
            <View className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-brand-500 dark:bg-brand-400" />
          ) : null}
        </Pressable>
      </View>

      {/* Active Secondary Filter Chips Strip (when panel is collapsed) */}
      {!isFilterPanelOpen && hasSecondaryFilter ? (
        <View className="flex-row flex-wrap items-center gap-2">
          {hasSearchFilter ? (
            <Pressable
              onPress={() => onChangeSearchQuery('')}
              accessibilityRole="button"
              accessibilityLabel={`Clear search filter ${searchQuery.trim()}`}
              className="min-h-[44px] px-3.5 rounded-full bg-brand-50 dark:bg-brand-950 border border-brand-200 dark:border-brand-800 flex-row items-center gap-1.5 active:opacity-80"
            >
              <ThemedText
                className="text-xs font-semibold text-brand-700 dark:text-brand-300"
                numberOfLines={1}
              >
                &ldquo;{searchQuery.trim()}&rdquo;
              </ThemedText>
              <AppIcon name="close" size={12} color={theme.primary} />
            </Pressable>
          ) : null}

          {hasAccountFilter ? (
            <Pressable
              onPress={() => onChangeAccountFilter('ALL')}
              accessibilityRole="button"
              accessibilityLabel={`Clear account filter ${selectedAccountName}`}
              className="min-h-[44px] px-3.5 rounded-full bg-brand-50 dark:bg-brand-950 border border-brand-200 dark:border-brand-800 flex-row items-center gap-1.5 active:opacity-80"
            >
              <ThemedText
                className="text-xs font-semibold text-brand-700 dark:text-brand-300"
                numberOfLines={1}
              >
                {selectedAccountName}
              </ThemedText>
              <AppIcon name="close" size={12} color={theme.primary} />
            </Pressable>
          ) : null}

          {hasCategoryFilter ? (
            <Pressable
              onPress={() => onChangeCategoryFilter('ALL')}
              accessibilityRole="button"
              accessibilityLabel={`Clear category filter ${selectedCategoryName}`}
              className="min-h-[44px] px-3.5 rounded-full bg-brand-50 dark:bg-brand-950 border border-brand-200 dark:border-brand-800 flex-row items-center gap-1.5 active:opacity-80"
            >
              <ThemedText
                className="text-xs font-semibold text-brand-700 dark:text-brand-300"
                numberOfLines={1}
              >
                {selectedCategoryName}
              </ThemedText>
              <AppIcon name="close" size={12} color={theme.primary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Collapsible Search & Filters Panel */}
      {isFilterPanelOpen ? (
        <View className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark p-4 gap-3.5">
          {/* Search Input */}
          <View className="flex-row items-center gap-2 min-h-[48px] pl-3.5 pr-1 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark">
            <AppIcon name="search" size={16} color={theme.textSecondary} />
            <TextInput
              value={searchQuery}
              onChangeText={onChangeSearchQuery}
              placeholder="Search merchant, category, account, or note"
              placeholderTextColor={theme.textMuted}
              accessibilityLabel="Search entries"
              autoCapitalize="none"
              autoCorrect={false}
              className="flex-1 min-h-[44px] text-base text-ledger-ink dark:text-ledger-ink-dark"
            />
            {hasSearchFilter ? (
              <Pressable
                onPress={() => onChangeSearchQuery('')}
                accessibilityRole="button"
                accessibilityLabel="Clear search query"
                className="w-11 h-11 rounded-lg items-center justify-center active:opacity-70"
              >
                <AppIcon name="close" size={16} color={theme.textSecondary} />
              </Pressable>
            ) : null}
          </View>

          {/* Quick Month Jump Chips */}
          {availableMonths.length > 1 ? (
            <View className="gap-2">
              <ThemedText className="text-[13px] font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                Months
              </ThemedText>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="flex-row items-center gap-2"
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
                      className={`min-h-[44px] px-3.5 rounded-full border flex-row items-center justify-center gap-1.5 active:opacity-80 ${
                        isSelected
                          ? 'bg-ledger-action dark:bg-ledger-action-dark border-ledger-action dark:border-ledger-action-dark'
                          : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                      }`}
                    >
                      <ThemedText
                        className={`text-[13px] font-semibold ${
                          isSelected
                            ? 'text-ledger-on-action dark:text-ledger-on-action-dark'
                            : 'text-ledger-ink dark:text-ledger-ink-dark'
                        }`}
                      >
                        {shortLabel}
                      </ThemedText>
                      <ThemedText
                        numeric
                        style={TABULAR_NUMS_STYLE}
                        className={`text-xs font-medium ${
                          isSelected
                            ? 'text-ledger-on-action dark:text-ledger-on-action-dark opacity-80'
                            : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                        }`}
                      >
                        {item.count}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          {/* Account Filter Chips */}
          {accounts.length > 0 ? (
            <View className="gap-2">
              <ThemedText className="text-[13px] font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                Account
              </ThemedText>
              <View className="flex-row flex-wrap gap-2">
                <Pressable
                  onPress={() => onChangeAccountFilter('ALL')}
                  accessibilityRole="button"
                  accessibilityLabel="Filter by all accounts"
                  accessibilityState={{ selected: !hasAccountFilter }}
                  className={`min-h-[44px] px-3.5 rounded-full border items-center justify-center active:opacity-80 ${
                    !hasAccountFilter
                      ? 'bg-ledger-action dark:bg-ledger-action-dark border-ledger-action dark:border-ledger-action-dark'
                      : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                  }`}
                >
                  <ThemedText
                    className={`text-[13px] font-semibold ${
                      !hasAccountFilter
                        ? 'text-ledger-on-action dark:text-ledger-on-action-dark'
                        : 'text-ledger-ink dark:text-ledger-ink-dark'
                    }`}
                  >
                    All
                  </ThemedText>
                </Pressable>

                {accounts.map((account) => {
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
                      accessibilityLabel={`Filter by account ${account.name}`}
                      accessibilityState={{ selected: isSelected }}
                      className={`min-h-[44px] px-3.5 rounded-full border items-center justify-center active:opacity-80 ${
                        isSelected
                          ? 'bg-ledger-action dark:bg-ledger-action-dark border-ledger-action dark:border-ledger-action-dark'
                          : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                      }`}
                    >
                      <ThemedText
                        numberOfLines={1}
                        className={`text-[13px] font-semibold ${
                          isSelected
                            ? 'text-ledger-on-action dark:text-ledger-on-action-dark'
                            : 'text-ledger-ink dark:text-ledger-ink-dark'
                        }`}
                      >
                        {account.name}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* Category Filter Chips */}
          {categoryBreakdown.length > 0 ? (
            <View className="gap-2">
              <ThemedText className="text-[13px] font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                Category
              </ThemedText>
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
                      accessibilityLabel={`Filter by category ${item.name}`}
                      accessibilityState={{ selected: isSelected }}
                      className={`min-h-[44px] px-3.5 rounded-full border flex-row items-center gap-2 active:opacity-80 ${
                        isSelected
                          ? 'bg-ledger-action dark:bg-ledger-action-dark border-ledger-action dark:border-ledger-action-dark'
                          : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                      }`}
                    >
                      <View
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      <ThemedText
                        className={`text-[13px] font-semibold ${
                          isSelected
                            ? 'text-ledger-on-action dark:text-ledger-on-action-dark'
                            : 'text-ledger-ink dark:text-ledger-ink-dark'
                        }`}
                      >
                        {item.name}
                      </ThemedText>
                      <ThemedText
                        numeric
                        style={TABULAR_NUMS_STYLE}
                        className={`text-xs font-medium ${
                          isSelected
                            ? 'text-ledger-on-action dark:text-ledger-on-action-dark opacity-80'
                            : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                        }`}
                      >
                        {item.sharePercent}%
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {hasAnyFilter ? (
            <Pressable
              onPress={handleClearAll}
              accessibilityRole="button"
              accessibilityLabel="Clear all filters"
              className="min-h-[44px] rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-80"
            >
              <ThemedText className="text-[13px] font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                Clear all filters
              </ThemedText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
