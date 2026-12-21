import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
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
import {
  BottomTabInset,
  WebMaxPageWidth,
} from '@/common/constants/theme';
import { useRequireAuth } from '@/common/hooks/use-require-auth';
import { useTheme } from '@/common/hooks/use-theme';
import { getUserErrorMessage } from '@/common/lib/error-message';

import { TransactionFormModal } from '../components/transaction-form-modal';
import { TransactionItemCard } from '../components/transaction-item-card';
import { TransactionsFilterBar } from '../components/transactions-filter-bar';
import {
  useAccounts,
  useAllCategories,
  useDeleteTransaction,
  useTransactions,
} from '../hooks/use-transactions';
import {
  chunkIntoRows,
  getTypeLabel,
  isSameLocalDay,
  type FilterType,
} from '../lib/transactions-screen-helpers';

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

          <TransactionsFilterBar
            isWide={isWide}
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
          />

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
