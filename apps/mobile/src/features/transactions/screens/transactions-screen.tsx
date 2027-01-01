import React, { useEffect, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  DEFAULT_CURRENCY,
  filterTransactionsByMonth,
  formatPeriodMonthLabel,
  getAvailableTransactionMonths,
  getLocalPeriodMonth,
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
import { BottomTabInset, WebMaxPageWidth } from '@/common/constants/theme';
import { useRequireAuth } from '@/common/hooks/use-require-auth';
import { useTheme } from '@/common/hooks/use-theme';

import { TransactionFormModal } from '../components/transaction-form-modal';
import { TransactionItemCard } from '../components/transaction-item-card';
import { TransactionsFilterBar } from '../components/transactions-filter-bar';
import {
  useAccounts,
  useAllCategories,
  useTransactions,
} from '../hooks/use-transactions';
import {
  getTypeLabel,
  groupTransactionsByLocalDate,
  isSameLocalDay,
  type FilterType,
} from '../lib/transactions-screen-helpers';

export interface TransactionsScreenProps {
  initialAccountId?: string;
  initialType?: TransactionType;
  initialCategoryId?: string;
  initialMonth?: PeriodMonth;
}

function LedgerLoadingSkeleton() {
  return (
    <View className="gap-5" accessibilityLabel="Loading spending ledger">
      <View className="items-center gap-2 py-2">
        <View className="w-44 h-10 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark" />
        <View className="w-56 h-4 rounded-md bg-ledger-subtle dark:bg-ledger-subtle-dark" />
      </View>

      {[0, 1].map((groupIdx) => (
        <View key={groupIdx} className="gap-2">
          <View className="w-28 h-4 rounded-md bg-ledger-subtle dark:bg-ledger-subtle-dark ml-1" />
          <View className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden">
            {[0, 1, 2].map((rowIdx) => (
              <View key={rowIdx}>
                {rowIdx > 0 ? (
                  <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-[68px]" />
                ) : null}
                <View className="min-h-[60px] px-4 py-3 flex-row items-center justify-between gap-3">
                  <View className="flex-row items-center gap-3 flex-1">
                    <View className="w-10 h-10 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
                    <View className="flex-1 gap-1.5">
                      <View className="w-32 h-3.5 rounded bg-ledger-subtle dark:bg-ledger-subtle-dark" />
                      <View className="w-20 h-3 rounded bg-ledger-subtle dark:bg-ledger-subtle-dark" />
                    </View>
                  </View>
                  <View className="w-20 h-3.5 rounded bg-ledger-subtle dark:bg-ledger-subtle-dark" />
                </View>
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

export function TransactionsScreen({
  initialAccountId,
  initialType,
  initialCategoryId,
  initialMonth,
}: TransactionsScreenProps = {}) {
  const { isAuthenticated } = useRequireAuth();
  const theme = useTheme();
  const { showSuccess } = useFeedback();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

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

  const accountsQuery = useAccounts();
  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const { categories } = useAllCategories();
  const transactionsQuery = useTransactions();
  const transactions = useMemo(
    () => transactionsQuery.data ?? [],
    [transactionsQuery.data],
  );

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
        if (categoryFilter !== 'ALL' && tx.categoryId !== categoryFilter) {
          return false;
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

  const groupedTransactions = useMemo(
    () => groupTransactionsByLocalDate(filteredTransactions),
    [filteredTransactions],
  );

  const handleOpenAdd = () => {
    setEditingTransaction(null);
    setModalVisible(true);
  };

  const handleOpenEdit = (tx: Transaction) => {
    setEditingTransaction(tx);
    setModalVisible(true);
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
  const scrollBottomPadding = Math.max(96, BottomTabInset + insets.bottom + 28);

  return (
    <ThemedView
      className="flex-1 bg-ledger-canvas dark:bg-ledger-canvas-dark"
      style={{ backgroundColor: theme.background }}
    >
      <SafeAreaView className="flex-1" edges={['top', 'left', 'right']}>
        <ScrollView
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            width: '100%',
            paddingHorizontal: 16,
            paddingTop: isDesktop ? 24 : 12,
            paddingBottom: scrollBottomPadding,
            ...(Platform.OS === 'web'
              ? { maxWidth: WebMaxPageWidth, alignSelf: 'center' as const }
              : {}),
          }}
          showsVerticalScrollIndicator={false}
        >
          {/* Compact Desktop-Only Header (mobile top bar already shows Spending) */}
          {isDesktop ? (
            <View className="mb-4">
              <ThemedText
                accessibilityRole="header"
                className="text-2xl font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark"
              >
                Spending
              </ThemedText>
            </View>
          ) : null}

          {transactionsQuery.isLoading ? (
            <LedgerLoadingSkeleton />
          ) : (
            <>
              <TransactionsFilterBar
                isWide={isDesktop}
                isCurrentMonth={isCurrentMonth}
                currentMonth={currentMonth}
                selectedMonth={selectedMonth}
                selectedMonthLongLabel={selectedMonthLongLabel}
                selectedMonthShortLabel={selectedMonthShortLabel}
                availableMonths={availableMonths}
                canGoNextMonth={canGoNextMonth}
                summaryKpis={summaryKpis}
                summaryCurrency={summaryCurrency}
                categoryBreakdown={categoryBreakdown}
                categoryFilter={categoryFilter}
                searchQuery={searchQuery}
                filter={filter}
                accounts={accounts}
                accountFilter={accountFilter}
                selectedAccountName={selectedAccountName}
                onChangeSelectedMonth={setSelectedMonth}
                onChangeCategoryFilter={setCategoryFilter}
                onChangeSearchQuery={setSearchQuery}
                onChangeFilter={setFilter}
                onChangeAccountFilter={setAccountFilter}
                onResetFilters={handleResetFilters}
              />

              {transactionsQuery.isError ? (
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
                    className="min-h-[44px] px-5 py-2.5 rounded-full bg-ledger-terracotta dark:bg-ledger-terracotta-dark active:opacity-90 items-center justify-center"
                  >
                    <ThemedText className="text-xs font-semibold text-ledger-canvas dark:text-ledger-canvas-dark">
                      Retry
                    </ThemedText>
                  </Pressable>
                </View>
              ) : filteredTransactions.length === 0 ? (
                <View className="p-8 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark items-center gap-3 mt-1">
                  <View className="w-12 h-12 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center">
                    <AppIcon name="expenses" size={22} color={theme.textSecondary} />
                  </View>
                  <ThemedText className="text-lg font-bold text-ledger-ink dark:text-ledger-ink-dark text-center">
                    {transactions.length === 0
                      ? 'No Entries Yet'
                      : monthAndAccountTransactions.length === 0
                        ? `No Entries in ${selectedMonthLongLabel}`
                        : 'No Matching Entries'}
                  </ThemedText>
                  <ThemedText className="text-sm text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary text-center max-w-[300px] leading-relaxed">
                    {transactions.length === 0
                      ? 'Log your first expense, income payout, or transfer to build your activity ledger.'
                      : monthAndAccountTransactions.length === 0
                        ? `No entries were recorded for ${selectedMonthLongLabel}${
                            accountFilter !== 'ALL' ? ` in ${selectedAccountName}` : ''
                          }.`
                        : `No entries in ${selectedMonthLongLabel} match your active filters.`}
                  </ThemedText>

                  {transactions.length === 0 ? (
                    <Pressable
                      onPress={handleOpenAdd}
                      accessibilityRole="button"
                      accessibilityLabel="Add First Entry"
                      className="min-h-[44px] bg-ledger-action dark:bg-ledger-action-dark active:opacity-90 px-6 rounded-full mt-1 items-center justify-center"
                    >
                      <ThemedText className="text-ledger-on-action dark:text-ledger-on-action-dark font-semibold text-sm">
                        Add First Entry
                      </ThemedText>
                    </Pressable>
                  ) : monthAndAccountTransactions.length === 0 ? (
                    <View className="flex-row flex-wrap items-center justify-center gap-2.5 mt-1">
                      {!isCurrentMonth ? (
                        <Pressable
                          onPress={() => setSelectedMonth(currentMonth)}
                          accessibilityRole="button"
                          accessibilityLabel="Back to current month"
                          className="min-h-[44px] bg-ledger-action dark:bg-ledger-action-dark active:opacity-90 px-5 rounded-full items-center justify-center"
                        >
                          <ThemedText className="text-ledger-on-action dark:text-ledger-on-action-dark font-semibold text-sm">
                            Back to current month
                          </ThemedText>
                        </Pressable>
                      ) : (
                        <Pressable
                          onPress={handleOpenAdd}
                          accessibilityRole="button"
                          accessibilityLabel="Add entry"
                          className="min-h-[44px] bg-ledger-action dark:bg-ledger-action-dark active:opacity-90 px-5 rounded-full items-center justify-center"
                        >
                          <ThemedText className="text-ledger-on-action dark:text-ledger-on-action-dark font-semibold text-sm">
                            Add entry
                          </ThemedText>
                        </Pressable>
                      )}
                      {accountFilter !== 'ALL' ? (
                        <Pressable
                          onPress={handleResetFilters}
                          accessibilityRole="button"
                          accessibilityLabel="Clear filters"
                          className="min-h-[44px] bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark active:opacity-80 px-5 rounded-full items-center justify-center"
                        >
                          <ThemedText className="text-ledger-ink dark:text-ledger-ink-dark font-semibold text-sm">
                            Clear filters
                          </ThemedText>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : (
                    <Pressable
                      onPress={handleResetFilters}
                      accessibilityRole="button"
                      accessibilityLabel="Clear filters"
                      className="min-h-[44px] bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark active:opacity-80 px-6 rounded-full mt-1 items-center justify-center"
                    >
                      <ThemedText className="text-ledger-ink dark:text-ledger-ink-dark font-semibold text-sm">
                        Clear filters
                      </ThemedText>
                    </Pressable>
                  )}
                </View>
              ) : (
                <View className="gap-5">
                  {groupedTransactions.map((group) => (
                    <View key={group.dateKey} className="gap-2">
                      <ThemedText className="text-[13px] font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary px-1">
                        {group.label}
                      </ThemedText>

                      <View className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden">
                        {group.items.map((tx, idx) => (
                          <View key={tx.id}>
                            {idx > 0 ? (
                              <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-[68px]" />
                            ) : null}
                            <TransactionItemCard
                              transaction={tx}
                              categoryLookup={categoryLookup}
                              accountLookup={accountLookup}
                              onPress={() => handleOpenEdit(tx)}
                            />
                          </View>
                        ))}
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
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
