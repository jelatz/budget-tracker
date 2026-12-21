import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  DEFAULT_CURRENCY,
  filterTransactionsByMonth,
  formatMinorUnits,
  formatPeriodMonthLabel,
  getAccountTypeLabel,
  getAvailableTransactionMonths,
  getLocalPeriodMonth,
  shiftPeriodMonth,
  type Account,
  type Category,
  type PeriodMonth,
  type Transaction,
  type TransactionType,
} from '@repo/contracts';

import { AppIcon } from '@/common/components/app-icon';
import { useFeedback } from '@/common/components/feedback-provider';
import { ThemedText } from '@/common/components/themed-text';
import { ThemedView } from '@/common/components/themed-view';
import {
  BottomTabInset,
  TABULAR_NUMS_STYLE,
  WebMaxPageWidth,
} from '@/common/constants/theme';
import { useRequireAuth } from '@/common/hooks/use-require-auth';
import { useTheme } from '@/common/hooks/use-theme';
import { getUserErrorMessage } from '@/common/lib/error-message';

import { TransactionFormModal } from '../components/transaction-form-modal';
import {
  useAccounts,
  useAllCategories,
  useDeleteTransaction,
  useTransactions,
} from '../hooks/use-transactions';

type FilterType = 'ALL' | TransactionType;

const FILTER_OPTIONS: readonly { key: FilterType; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'EXPENSE', label: 'Expenses' },
  { key: 'INCOME', label: 'Income' },
  { key: 'TRANSFER', label: 'Transfers' },
] as const;

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatTxDate(isoString: string): string {
  try {
    const d = new Date(isoString);
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
  } catch (error: unknown) {
    return isoString;
  }
}

function getTypeLabel(type: TransactionType): string {
  if (type === 'INCOME') return 'Income';
  if (type === 'TRANSFER') return 'Transfer';
  return 'Expense';
}

function chunkIntoRows<T>(items: readonly T[], columns: number): T[][] {
  if (columns <= 1) {
    return items.map((item) => [item]);
  }
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += columns) {
    rows.push(items.slice(i, i + columns));
  }
  return rows;
}

export interface TransactionsScreenProps {
  initialAccountId?: string;
  initialType?: TransactionType;
  initialCategoryId?: string;
  initialMonth?: PeriodMonth;
}

export function TransactionsScreen({
  initialAccountId,
  initialType,
  initialCategoryId,
  initialMonth,
}: TransactionsScreenProps = {}) {
  const { isAuthenticated } = useRequireAuth();
  const theme = useTheme();
  const { showSuccess, showError } = useFeedback();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const isWide = windowWidth >= 768;

  const currentMonth = getLocalPeriodMonth();
  const [selectedMonth, setSelectedMonth] = useState<PeriodMonth>(
    () => initialMonth ?? getLocalPeriodMonth(),
  );
  const [filter, setFilter] = useState<FilterType>(initialType ?? 'ALL');
  const [accountFilter, setAccountFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>(
    initialCategoryId ?? 'ALL',
  );
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [modalVisible, setModalVisible] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);

  const accountsQuery = useAccounts();
  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const { categories } = useAllCategories();
  const transactionsQuery = useTransactions();
  const transactions = useMemo(
    () => transactionsQuery.data ?? [],
    [transactionsQuery.data],
  );

  const deleteTransactionMutation = useDeleteTransaction();

  useEffect(() => {
    if (initialType) {
      setFilter(initialType);
    }
  }, [initialType]);

  useEffect(() => {
    if (initialAccountId && accounts.some((a) => a.id === initialAccountId)) {
      setAccountFilter(initialAccountId);
    }
  }, [initialAccountId, accounts]);

  useEffect(() => {
    if (initialCategoryId) {
      setCategoryFilter(initialCategoryId);
      setFilter('EXPENSE');
    }
  }, [initialCategoryId]);

  useEffect(() => {
    if (initialMonth) {
      setSelectedMonth(initialMonth);
    }
  }, [initialMonth]);

  const accountLookup = useMemo(() => {
    const map = new Map<string, Account>();
    for (const acc of accounts) {
      map.set(acc.id, acc);
    }
    return map;
  }, [accounts]);

  const categoryLookup = useMemo(() => {
    const map = new Map<string, Category>();
    for (const cat of categories) {
      map.set(cat.id, cat);
    }
    return map;
  }, [categories]);

  const selectedAccount =
    accountFilter !== 'ALL' ? (accountLookup.get(accountFilter) ?? null) : null;
  const selectedAccountName = selectedAccount?.name ?? 'Selected Account';

  const accountScopedTransactions = useMemo(() => {
    if (accountFilter === 'ALL') {
      return transactions;
    }
    return transactions.filter(
      (tx) => tx.accountId === accountFilter || tx.toAccountId === accountFilter,
    );
  }, [transactions, accountFilter]);

  const isCurrentMonth = selectedMonth === currentMonth;
  const selectedMonthLongLabel = formatPeriodMonthLabel(selectedMonth, 'long');
  const selectedMonthShortLabel = formatPeriodMonthLabel(selectedMonth, 'short');

  const availableMonths = useMemo(
    () => getAvailableTransactionMonths(accountScopedTransactions, currentMonth),
    [accountScopedTransactions, currentMonth],
  );
  const latestSelectableMonth = availableMonths[0]?.periodMonth ?? currentMonth;
  const canGoNextMonth = selectedMonth < latestSelectableMonth;

  const monthAndAccountTransactions = useMemo(() => {
    return filterTransactionsByMonth(accountScopedTransactions, selectedMonth);
  }, [accountScopedTransactions, selectedMonth]);

  const summaryKpis = useMemo(() => {
    let spentTodayMinor = 0;
    let spentMonthMinor = 0;
    let incomeMonthMinor = 0;
    const now = new Date();

    for (const tx of accountScopedTransactions) {
      if (tx.type !== 'EXPENSE') {
        continue;
      }
      const txDate = new Date(tx.occurredAt);
      if (!Number.isNaN(txDate.getTime()) && isSameLocalDay(txDate, now)) {
        spentTodayMinor += tx.amountMinor;
      }
    }

    for (const tx of monthAndAccountTransactions) {
      if (tx.type === 'EXPENSE') {
        spentMonthMinor += tx.amountMinor;
      } else if (tx.type === 'INCOME') {
        incomeMonthMinor += tx.amountMinor;
      }
    }

    return {
      spentTodayMinor,
      spentMonthMinor,
      incomeMonthMinor,
      netMonthMinor: incomeMonthMinor - spentMonthMinor,
    };
  }, [accountScopedTransactions, monthAndAccountTransactions]);

  const categoryBreakdown = useMemo(() => {
    const totals = new Map<string, number>();
    let totalSpentMinor = 0;

    for (const tx of monthAndAccountTransactions) {
      if (tx.type !== 'EXPENSE') {
        continue;
      }
      const key = tx.categoryId ?? 'uncategorized';
      totals.set(key, (totals.get(key) ?? 0) + tx.amountMinor);
      totalSpentMinor += tx.amountMinor;
    }

    return Array.from(totals.entries())
      .map(([catId, amountMinor]) => {
        const category = categoryLookup.get(catId);
        return {
          categoryId: catId,
          name: category?.name ?? 'Uncategorized',
          color: category?.color ?? theme.primary,
          amountMinor,
          sharePercent:
            totalSpentMinor > 0
              ? Math.round((amountMinor / totalSpentMinor) * 100)
              : 0,
        };
      })
      .sort((a, b) => b.amountMinor - a.amountMinor);
  }, [monthAndAccountTransactions, categoryLookup, theme.primary]);

  const filteredTransactions = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return monthAndAccountTransactions
      .filter((tx) => {
        if (filter !== 'ALL' && tx.type !== filter) {
          return false;
        }
        if (categoryFilter !== 'ALL') {
          if (tx.categoryId !== categoryFilter) {
            return false;
          }
        }

        if (normalizedQuery.length > 0) {
          const fromAccountName = accountLookup.get(tx.accountId)?.name ?? '';
          const toAccountName = tx.toAccountId
            ? (accountLookup.get(tx.toAccountId)?.name ?? '')
            : '';
          const catName = tx.categoryId
            ? (categoryLookup.get(tx.categoryId)?.name ?? '')
            : '';

          const haystack = [
            getTypeLabel(tx.type),
            tx.merchant ?? '',
            tx.note ?? '',
            fromAccountName,
            toAccountName,
            catName,
          ]
            .join(' ')
            .toLowerCase();

          if (!haystack.includes(normalizedQuery)) {
            return false;
          }
        }

        return true;
      })
      .slice()
      .sort((a, b) => {
        const occurredDiff =
          new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime();
        if (occurredDiff !== 0) {
          return occurredDiff;
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [
    monthAndAccountTransactions,
    filter,
    categoryFilter,
    searchQuery,
    accountLookup,
    categoryLookup,
  ]);

  const entryGridColumns = windowWidth >= 1024 ? 3 : windowWidth >= 640 ? 2 : 1;
  const entryRows = useMemo(
    () => chunkIntoRows(filteredTransactions, entryGridColumns),
    [filteredTransactions, entryGridColumns],
  );

  const handleOpenAdd = () => {
    setConfirmingDeleteId(null);
    setEditingTransaction(null);
    setModalVisible(true);
  };

  const handleOpenEdit = (tx: Transaction) => {
    setConfirmingDeleteId(null);
    setEditingTransaction(tx);
    setModalVisible(true);
  };

  const handleConfirmDelete = async (transactionId: string) => {
    try {
      await deleteTransactionMutation.mutateAsync(transactionId);
      setConfirmingDeleteId(null);
      showSuccess('Entry deleted and account balance restored.');
    } catch (error: unknown) {
      showError(
        getUserErrorMessage(
          error,
          'Could not delete entry. Please try again.',
        ),
      );
    }
  };

  const handleResetFilters = () => {
    setSelectedMonth(currentMonth);
    setFilter('ALL');
    setAccountFilter('ALL');
    setCategoryFilter('ALL');
    setSearchQuery('');
  };

  if (!isAuthenticated) {
    return null;
  }

  const summaryCurrency = selectedAccount?.currency ?? DEFAULT_CURRENCY;
  const scrollBottomPadding = Math.max(40, BottomTabInset + insets.bottom + 28);

  return (
    <ThemedView className="flex-1 bg-ledger-canvas dark:bg-ledger-canvas-dark">
      <SafeAreaView className="flex-1" edges={['top', 'left', 'right']}>
        <ScrollView
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            width: '100%',
            paddingHorizontal: 16,
            paddingTop: 16,
            paddingBottom: scrollBottomPadding,
            ...(Platform.OS === 'web'
              ? { maxWidth: WebMaxPageWidth, alignSelf: 'center' as const }
              : {}),
          }}
          showsVerticalScrollIndicator={false}
        >
          {/* Header Bar */}
          <View className="flex-row flex-wrap items-center justify-between gap-3 mb-4">
            <View className="flex-1 min-w-[180px]">
              <ThemedText
                accessibilityRole="header"
                className="text-2xl font-extrabold tracking-tight text-ledger-ink dark:text-ledger-ink-dark"
              >
                Spending
              </ThemedText>
              <ThemedText className="text-sm font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary mt-0.5">
                Day-to-day expenses, swipes, income, and transfers
              </ThemedText>
            </View>

            <Pressable
              onPress={handleOpenAdd}
              accessibilityRole="button"
              accessibilityLabel="Add Entry"
              className="min-h-[44px] bg-brand-500 dark:bg-brand-400 active:opacity-90 px-4 py-2.5 rounded-full flex-row items-center gap-1.5"
            >
              <AppIcon name="add" size={16} color={theme.onPrimary} />
              <ThemedText className="text-ledger-canvas dark:text-brand-900 font-bold text-xs sm:text-sm">
                Add Entry
              </ThemedText>
            </Pressable>
          </View>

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
                onPress={() => setSelectedMonth((prev) => shiftPeriodMonth(prev, -1))}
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
                  onPress={() => setSelectedMonth(currentMonth)}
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
                onPress={() => setSelectedMonth((prev) => shiftPeriodMonth(prev, 1))}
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
                      onPress={() => setSelectedMonth(item.periodMonth)}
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
                    onPress={() => setCategoryFilter('ALL')}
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
                        setCategoryFilter((prev) =>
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
              onChangeText={setSearchQuery}
              placeholder="Search store, category, account, or note..."
              placeholderTextColor={theme.textMuted}
              accessibilityLabel="Search entries"
              autoCapitalize="none"
              autoCorrect={false}
              className="flex-1 h-12 px-4 rounded-xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark text-ledger-ink dark:text-ledger-ink-dark text-sm"
            />
            {searchQuery.trim().length > 0 ? (
              <Pressable
                onPress={() => setSearchQuery('')}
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
                  onPress={() => setFilter(opt.key)}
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
                      setAccountFilter((prev) =>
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
                onPress={() => setAccountFilter('ALL')}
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

          {/* Transactions List Count Header */}
          <View className="flex-row items-center justify-between mb-3">
            <ThemedText className="text-[11px] font-bold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
              Entries · {selectedMonthShortLabel}
            </ThemedText>
            <ThemedText
              numeric
              className="text-xs font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
            >
              {filteredTransactions.length}{' '}
              {filteredTransactions.length === 1 ? 'entry' : 'entries'}
            </ThemedText>
          </View>

          {/* Transactions List, Loading, Error, or Empty State */}
          {transactionsQuery.isLoading ? (
            <View className="p-8 items-center justify-center gap-3 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark">
              <ActivityIndicator size="large" color={theme.primary} />
              <ThemedText className="text-sm font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                Loading spending ledger...
              </ThemedText>
            </View>
          ) : transactionsQuery.isError ? (
            <View className="p-6 rounded-2xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-border dark:border-ledger-border-dark items-center gap-3 mt-2">
              <AppIcon name="warning" size={24} color={theme.negative} />
              <ThemedText
                accessibilityRole="alert"
                className="text-sm font-semibold text-ledger-terracotta dark:text-ledger-terracotta-dark text-center"
              >
                Could not load your spending entries right now.
              </ThemedText>
              <Pressable
                onPress={() => transactionsQuery.refetch()}
                accessibilityRole="button"
                accessibilityLabel="Retry loading entries"
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-ledger-terracotta dark:bg-ledger-terracotta-dark active:opacity-90 items-center justify-center"
              >
                <ThemedText className="text-xs font-bold text-ledger-canvas dark:text-ledger-canvas-dark">
                  Retry
                </ThemedText>
              </Pressable>
            </View>
          ) : filteredTransactions.length === 0 ? (
            <View className="p-8 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark items-center gap-3 mt-2">
              <AppIcon name="expenses" size={28} color={theme.textMuted} />
              <ThemedText className="text-lg font-bold text-ledger-ink dark:text-ledger-ink-dark text-center">
                {transactions.length === 0
                  ? 'No Entries Found'
                  : monthAndAccountTransactions.length === 0
                    ? `No Entries in ${selectedMonthLongLabel}`
                    : 'No Matching Entries'}
              </ThemedText>
              <ThemedText className="text-sm font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary text-center max-w-[300px] leading-relaxed">
                {transactions.length === 0
                  ? 'Tap Add Entry to log your first expense, credit card swipe, or salary payout.'
                  : monthAndAccountTransactions.length === 0
                    ? `There are no entries recorded for ${selectedMonthLongLabel}${
                        accountFilter !== 'ALL' ? ` in ${selectedAccountName}` : ''
                      }.`
                    : `No entries in ${selectedMonthLongLabel} match your active type, category, account, or search filter.`}
              </ThemedText>
              {transactions.length === 0 ? (
                <Pressable
                  onPress={handleOpenAdd}
                  accessibilityRole="button"
                  accessibilityLabel="Add First Entry"
                  className="min-h-[44px] bg-brand-500 dark:bg-brand-400 active:opacity-90 px-6 py-3 rounded-xl mt-2 items-center justify-center"
                >
                  <ThemedText className="text-ledger-canvas dark:text-brand-900 font-bold text-sm">
                    Add First Entry
                  </ThemedText>
                </Pressable>
              ) : monthAndAccountTransactions.length === 0 ? (
                <View className="flex-row flex-wrap items-center justify-center gap-2.5 mt-2">
                  {!isCurrentMonth ? (
                    <Pressable
                      onPress={() => setSelectedMonth(currentMonth)}
                      accessibilityRole="button"
                      accessibilityLabel="Back to Current Month"
                      className="min-h-[44px] bg-brand-500 dark:bg-brand-400 active:opacity-90 px-5 py-3 rounded-xl items-center justify-center"
                    >
                      <ThemedText className="text-ledger-canvas dark:text-brand-900 font-bold text-sm">
                        Back to Current Month
                      </ThemedText>
                    </Pressable>
                  ) : (
                    <Pressable
                      onPress={handleOpenAdd}
                      accessibilityRole="button"
                      accessibilityLabel="Add Entry"
                      className="min-h-[44px] bg-brand-500 dark:bg-brand-400 active:opacity-90 px-5 py-3 rounded-xl items-center justify-center"
                    >
                      <ThemedText className="text-ledger-canvas dark:text-brand-900 font-bold text-sm">
                        Add Entry
                      </ThemedText>
                    </Pressable>
                  )}
                  {accountFilter !== 'ALL' ? (
                    <Pressable
                      onPress={handleResetFilters}
                      accessibilityRole="button"
                      accessibilityLabel="Reset Filters"
                      className="min-h-[44px] bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark active:opacity-80 px-5 py-3 rounded-xl items-center justify-center"
                    >
                      <ThemedText className="text-ledger-ink dark:text-ledger-ink-dark font-bold text-sm">
                        Reset Filters
                      </ThemedText>
                    </Pressable>
                  ) : null}
                </View>
              ) : (
                <Pressable
                  onPress={handleResetFilters}
                  accessibilityRole="button"
                  accessibilityLabel="Reset Filters"
                  className="min-h-[44px] bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark active:opacity-80 px-6 py-3 rounded-xl mt-2 items-center justify-center"
                >
                  <ThemedText className="text-ledger-ink dark:text-ledger-ink-dark font-bold text-sm">
                    Reset Filters
                  </ThemedText>
                </Pressable>
              )}
            </View>
          ) : (
            <View className="gap-3">
              {entryRows.map((row, rowIndex) => (
                <View
                  key={`entry-row-${rowIndex}`}
                  className="flex-row items-stretch gap-3"
                >
                  {row.map((tx) => (
                    <View key={tx.id} className="flex-1 min-w-0">
                      <TransactionItemCard
                        transaction={tx}
                        categoryLookup={categoryLookup}
                        accountLookup={accountLookup}
                        isConfirmingDelete={confirmingDeleteId === tx.id}
                        isDeleting={
                          deleteTransactionMutation.isPending &&
                          confirmingDeleteId === tx.id
                        }
                        onEdit={() => handleOpenEdit(tx)}
                        onRequestDelete={() => setConfirmingDeleteId(tx.id)}
                        onCancelDelete={() => setConfirmingDeleteId(null)}
                        onConfirmDelete={() => handleConfirmDelete(tx.id)}
                      />
                    </View>
                  ))}
                  {Array.from({ length: entryGridColumns - row.length }).map(
                    (_, spacerIndex) => (
                      <View
                        key={`entry-spacer-${rowIndex}-${spacerIndex}`}
                        className="flex-1 min-w-0"
                      />
                    ),
                  )}
                </View>
              ))}
            </View>
          )}

          <View className="h-6" />
        </ScrollView>

        <TransactionFormModal
          visible={modalVisible}
          editingTransaction={editingTransaction}
          initialType={initialType}
          initialAccountId={
            accountFilter !== 'ALL' ? accountFilter : initialAccountId
          }
          accounts={accounts}
          categories={categories}
          onClose={() => {
            setModalVisible(false);
            setEditingTransaction(null);
          }}
          onSaved={showSuccess}
          onDeleted={showSuccess}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

interface TransactionItemCardProps {
  transaction: Transaction;
  categoryLookup: ReadonlyMap<string, Category>;
  accountLookup: ReadonlyMap<string, Account>;
  isConfirmingDelete: boolean;
  isDeleting: boolean;
  onEdit: () => void;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
}

function TransactionItemCard({
  transaction: tx,
  categoryLookup,
  accountLookup,
  isConfirmingDelete,
  isDeleting,
  onEdit,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: TransactionItemCardProps) {
  const fromAccount = accountLookup.get(tx.accountId);
  const toAccount = tx.toAccountId ? accountLookup.get(tx.toAccountId) : undefined;

  let amountPrefix = '- ';
  let amountColorClass = 'text-ledger-terracotta dark:text-ledger-terracotta-dark';

  if (tx.type === 'INCOME') {
    amountPrefix = '+ ';
    amountColorClass = 'text-ledger-pine dark:text-ledger-pine-dark';
  } else if (tx.type === 'TRANSFER') {
    amountPrefix = '';
    amountColorClass = 'text-ledger-teal dark:text-ledger-teal-dark';
  }

  const formattedAmount = `${amountPrefix}${formatMinorUnits(
    tx.amountMinor,
    tx.currency,
  )}`;

  const isTransfer = tx.type === 'TRANSFER';
  const categoryName = tx.categoryId
    ? (categoryLookup.get(tx.categoryId)?.name ?? 'Uncategorized')
    : 'Uncategorized';

  const title = isTransfer
    ? `${fromAccount?.name ?? 'Account'} -> ${toAccount?.name ?? 'Account'}`
    : tx.merchant?.trim() || categoryName;

  const metadataLine = isTransfer
    ? `Transfer · ${formatTxDate(tx.occurredAt)}`
    : `${categoryName} · ${fromAccount?.name ?? 'Account'} · ${formatTxDate(tx.occurredAt)}`;

  return (
    <View className="flex-1 justify-between rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark p-4 gap-3">
      <View className="gap-1.5">
        <View className="flex-row items-start justify-between gap-2.5">
          <ThemedText
            className="flex-1 min-w-0 text-sm font-bold text-ledger-ink dark:text-ledger-ink-dark"
            numberOfLines={1}
          >
            {title}
          </ThemedText>

          <ThemedText
            numeric
            style={TABULAR_NUMS_STYLE}
            className={`shrink-0 text-base font-extrabold tracking-tight ${amountColorClass}`}
            numberOfLines={1}
          >
            {formattedAmount}
          </ThemedText>
        </View>

        <ThemedText
          numeric
          className="text-xs font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
          numberOfLines={2}
        >
          {metadataLine}
        </ThemedText>

        {tx.note ? (
          <ThemedText
            className="text-xs text-ledger-ink-muted dark:text-ledger-ink-dark-muted"
            numberOfLines={2}
          >
            {tx.note}
          </ThemedText>
        ) : null}

        {tx.commitmentId ? (
          <View className="self-start mt-0.5 px-2.5 py-0.5 rounded-full bg-ledger-teal-soft dark:bg-ledger-teal-dark-soft border border-ledger-border dark:border-ledger-border-dark">
            <ThemedText className="text-[11px] font-semibold text-ledger-teal dark:text-ledger-teal-dark">
              Obligation Payment
            </ThemedText>
          </View>
        ) : null}
      </View>

      {/* Action Row: Edit & Inline Two-Step Delete */}
      <View className="border-t border-ledger-border dark:border-ledger-border-dark pt-2.5 flex-row flex-wrap items-center justify-end gap-2">
        <Pressable
          onPress={onEdit}
          disabled={isDeleting}
          accessibilityRole="button"
          accessibilityLabel={`Edit entry ${title}`}
          className="min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
        >
          <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
            Edit
          </ThemedText>
        </Pressable>

        {isConfirmingDelete ? (
          <>
            <Pressable
              onPress={onCancelDelete}
              disabled={isDeleting}
              accessibilityRole="button"
              accessibilityLabel="Cancel delete"
              className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
            >
              <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
                Cancel
              </ThemedText>
            </Pressable>

            <Pressable
              onPress={onConfirmDelete}
              disabled={isDeleting}
              accessibilityRole="button"
              accessibilityLabel="Confirm delete"
              className={`min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-xl bg-ledger-terracotta dark:bg-ledger-terracotta-dark items-center justify-center active:opacity-85 ${
                isDeleting ? 'opacity-60' : ''
              }`}
            >
              <ThemedText className="text-xs font-bold text-ledger-canvas dark:text-ledger-canvas-dark">
                {isDeleting ? 'Deleting...' : 'Confirm'}
              </ThemedText>
            </Pressable>
          </>
        ) : (
          <Pressable
            onPress={onRequestDelete}
            accessibilityRole="button"
            accessibilityLabel={`Delete entry ${title}`}
            className="min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
          >
            <ThemedText className="text-xs font-bold text-ledger-terracotta dark:text-ledger-terracotta-dark">
              Delete
            </ThemedText>
          </Pressable>
        )}
      </View>
    </View>
  );
}
