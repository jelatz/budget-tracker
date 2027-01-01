import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  DEFAULT_CURRENCY,
  formatMinorUnits,
  getCommitmentDueStatus,
  isCommitmentPaidOff,
  resolveCommitmentDueDate,
  type Account,
  type Category,
  type CommitmentKind,
  type CreditCardBillSummary,
  type DebtsRouteTab,
  type RecurringCommitment,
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
import { useRegisterHeaderAction } from '@/common/context/header-action-context';
import { useRequireAuth } from '@/common/hooks/use-require-auth';
import { useTheme } from '@/common/hooks/use-theme';
import { getUserErrorMessage } from '@/common/lib/error-message';
import {
  useAllCategories,
  useDebtOverview,
  useDeleteRecurringCommitment,
  useUnpayCreditCardBill,
  useUnpayRecurringCommitment,
} from '@/features/transactions/hooks/use-transactions';

import { CashAdvanceModal } from '../components/cash-advance-modal';
import { CreditCardDebtCard } from '../components/credit-card-debt-card';
import { ObligationCard } from '../components/obligation-card';
import { ObligationFormModal } from '../components/obligation-form-modal';
import { PayObligationModal } from '../components/pay-obligation-modal';

export interface DebtsScreenProps {
  initialTab?: DebtsRouteTab;
}

const TAB_OPTIONS: readonly { key: DebtsRouteTab; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'CREDIT_CARDS', label: 'Cards' },
  { key: 'LOANS', label: 'Loans' },
  { key: 'BILLS', label: 'Bills' },
];

function tokenizeSearchQuery(query: string): string[] {
  const trimmed = query.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed.split(/\s+/) : [];
}

function matchesSearchTokens(
  tokens: readonly string[],
  fields: readonly (string | null | undefined)[],
): boolean {
  if (tokens.length === 0) {
    return true;
  }
  const haystack = fields
    .filter((field): field is string => typeof field === 'string' && field.length > 0)
    .join(' ')
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

function matchesCommitment(
  commitment: RecurringCommitment,
  tokens: readonly string[],
  accountLookup: Map<string, Account>,
  categoryLookup: Map<string, Category>,
): boolean {
  return matchesSearchTokens(tokens, [
    commitment.name,
    commitment.notes,
    commitment.dueLabel,
    commitment.frequency,
    commitment.nextDueDate,
    commitment.currency,
    accountLookup.get(commitment.accountId)?.name,
    categoryLookup.get(commitment.categoryId)?.name,
  ]);
}

function matchesCreditCardSummary(
  summary: CreditCardBillSummary,
  tokens: readonly string[],
  categoryLookup: Map<string, Category>,
): boolean {
  const matchesCard = matchesSearchTokens(tokens, [
    summary.account.name,
    summary.account.currency,
    summary.dueScheduleLabel,
    summary.dueDate,
    summary.isPaydownPlan ? 'paydown plan' : '',
  ]);
  if (matchesCard) {
    return true;
  }
  return summary.installments.some((inst) =>
    matchesSearchTokens(tokens, [
      inst.name,
      inst.notes,
      inst.dueLabel,
      inst.frequency,
      categoryLookup.get(inst.categoryId)?.name,
    ]),
  );
}

function sortActiveObligations(items: readonly RecurringCommitment[]): RecurringCommitment[] {
  return [...items].sort((a, b) => {
    const statusA = getCommitmentDueStatus(a);
    const statusB = getCommitmentDueStatus(b);

    const bucketA = statusA.isOverdue ? 0 : statusA.isPaid ? 2 : 1;
    const bucketB = statusB.isOverdue ? 0 : statusB.isPaid ? 2 : 1;
    if (bucketA !== bucketB) {
      return bucketA - bucketB;
    }

    const dueA = resolveCommitmentDueDate(a);
    const dueB = resolveCommitmentDueDate(b);
    if (dueA !== dueB) {
      return dueA.localeCompare(dueB);
    }

    return a.name.localeCompare(b.name);
  });
}

function DebtsSkeleton() {
  return (
    <View className="gap-6" accessibilityLabel="Loading debts and bills">
      {/* Open-canvas Hero Skeleton */}
      <View className="gap-2.5 pt-1">
        <View className="h-3.5 w-32 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
        <View className="h-10 w-56 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark" />
        <View className="h-3.5 w-64 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
      </View>

      {/* Filter Row Skeleton */}
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-row gap-2">
          {[56, 72, 68, 56].map((w, idx) => (
            <View
              key={idx}
              style={{ width: w }}
              className="h-11 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark"
            />
          ))}
        </View>
        <View className="w-11 h-11 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
      </View>

      {/* Grouped Sheet Skeleton 1 */}
      <View className="gap-2">
        <View className="h-3.5 w-24 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark ml-1" />
        <View className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden">
          {[0, 1].map((idx) => (
            <View key={idx}>
              {idx > 0 ? (
                <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />
              ) : null}
              <View className="px-4 py-4 gap-2.5">
                <View className="flex-row items-center justify-between gap-3">
                  <View className="gap-1.5 flex-1">
                    <View className="h-4 w-36 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
                    <View className="h-3 w-44 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
                  </View>
                  <View className="h-4 w-20 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
                </View>
                <View className="h-1 w-full rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
              </View>
            </View>
          ))}
        </View>
      </View>

      {/* Grouped Sheet Skeleton 2 */}
      <View className="gap-2">
        <View className="h-3.5 w-28 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark ml-1" />
        <View className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden">
          {[0, 1, 2].map((idx) => (
            <View key={idx}>
              {idx > 0 ? (
                <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />
              ) : null}
              <View className="px-4 py-4 flex-row items-center justify-between gap-3">
                <View className="gap-1.5 flex-1">
                  <View className="h-4 w-40 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
                  <View className="h-3 w-32 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
                </View>
                <View className="h-4 w-20 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
              </View>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

export function DebtsScreen({ initialTab = 'ALL' }: DebtsScreenProps = {}) {
  const { isAuthenticated } = useRequireAuth();
  const theme = useTheme();
  const { showSuccess, showError } = useFeedback();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const [activeTab, setActiveTab] = useState<DebtsRouteTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [showPaidOff, setShowPaidOff] = useState(false);
  const [formVisible, setFormVisible] = useState(false);
  const [editingCommitment, setEditingCommitment] =
    useState<RecurringCommitment | null>(null);
  const [formInitialKind, setFormInitialKind] = useState<CommitmentKind>(
    'CREDIT_CARD_INSTALLMENT',
  );
  const [formInitialAccountId, setFormInitialAccountId] = useState<
    string | undefined
  >(undefined);
  const [payingModalState, setPayingModalState] = useState<{
    commitment: RecurringCommitment;
    mode: 'pay' | 'advance';
  } | null>(null);
  const [advancingCommitment, setAdvancingCommitment] =
    useState<RecurringCommitment | null>(null);

  const { overview, nextPaydayDate, accounts, isLoading, isError, refetch } =
    useDebtOverview();
  const { categories } = useAllCategories();
  const deleteMutation = useDeleteRecurringCommitment();
  const unpayMutation = useUnpayRecurringCommitment();
  const unpayCardMutation = useUnpayCreditCardBill();

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const handleOpenAdd = useCallback(
    (kind: CommitmentKind = 'BILL', presetAccountId?: string) => {
      setEditingCommitment(null);
      setFormInitialKind(kind);
      setFormInitialAccountId(presetAccountId);
      setFormVisible(true);
    },
    [],
  );

  const handleOpenDefaultAdd = useCallback(() => {
    handleOpenAdd(
      activeTab === 'CREDIT_CARDS'
        ? 'CREDIT_CARD_INSTALLMENT'
        : activeTab === 'LOANS'
          ? 'LOAN'
          : 'BILL',
    );
  }, [activeTab, handleOpenAdd]);

  useRegisterHeaderAction(
    'add',
    'Add Debt or Bill',
    isDesktop ? null : handleOpenDefaultAdd,
  );

  const accountLookup = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );
  const categoryLookup = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );
  const searchTokens = useMemo(
    () => tokenizeSearchQuery(searchQuery),
    [searchQuery],
  );
  const hasSearchQuery = searchTokens.length > 0;
  const isSearchVisible = searchOpen || searchQuery.length > 0;

  const filteredCreditCards = useMemo(
    () =>
      !hasSearchQuery
        ? overview.creditCards
        : overview.creditCards.filter((summary) =>
            matchesCreditCardSummary(summary, searchTokens, categoryLookup),
          ),
    [overview.creditCards, hasSearchQuery, searchTokens, categoryLookup],
  );
  const filteredLoans = useMemo(
    () =>
      !hasSearchQuery
        ? overview.loans
        : overview.loans.filter((loan) =>
            matchesCommitment(loan, searchTokens, accountLookup, categoryLookup),
          ),
    [overview.loans, hasSearchQuery, searchTokens, accountLookup, categoryLookup],
  );
  const filteredBills = useMemo(
    () =>
      !hasSearchQuery
        ? overview.bills
        : overview.bills.filter((bill) =>
            matchesCommitment(bill, searchTokens, accountLookup, categoryLookup),
          ),
    [overview.bills, hasSearchQuery, searchTokens, accountLookup, categoryLookup],
  );

  const obligationItems = useMemo(() => {
    const source =
      activeTab === 'LOANS'
        ? filteredLoans
        : activeTab === 'BILLS'
          ? filteredBills
          : [...filteredLoans, ...filteredBills];
    const active = sortActiveObligations(
      source.filter((item) => !isCommitmentPaidOff(item)),
    );
    const paidOff = source
      .filter((item) => isCommitmentPaidOff(item))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { active, paidOff, total: source.length };
  }, [activeTab, filteredLoans, filteredBills]);

  if (!isAuthenticated) {
    return null;
  }

  const liquidAccounts = accounts.filter((a) => a.accountType !== 'CREDIT_CARD');
  const currency = accounts[0]?.currency ?? DEFAULT_CURRENCY;
  const scrollBottomPadding = Math.max(40, BottomTabInset + insets.bottom + 28);

  const handleDeleteObligation = async (id: string) => {
    try {
      await deleteMutation.mutateAsync(id);
      showSuccess('Obligation removed.');
    } catch (error: unknown) {
      showError(getUserErrorMessage(error, 'Could not delete obligation.'));
    }
  };

  const handleUnpayObligation = async (commitment: RecurringCommitment) => {
    try {
      await unpayMutation.mutateAsync(commitment.id);
      showSuccess(`Marked ${commitment.name} as unpaid.`);
    } catch (error: unknown) {
      showError(getUserErrorMessage(error, 'Could not undo payment.'));
    }
  };

  const handleUnpayCardBill = async (cardAccount: Account) => {
    try {
      await unpayCardMutation.mutateAsync(cardAccount.id);
      showSuccess(`Undid last payment for ${cardAccount.name}.`);
    } catch (error: unknown) {
      showError(getUserErrorMessage(error, 'Could not undo credit card payment.'));
    }
  };

  const handleToggleSearch = () => {
    if (isSearchVisible && searchQuery.length > 0) {
      setSearchQuery('');
      setSearchOpen(false);
    } else {
      setSearchOpen((prev) => !prev);
    }
  };

  const handleClearFilters = () => {
    setSearchQuery('');
    setSearchOpen(false);
    if (activeTab !== 'ALL') {
      setActiveTab('ALL');
    }
  };

  const showCardsTab = activeTab === 'ALL' || activeTab === 'CREDIT_CARDS';
  const showObligationsTab =
    activeTab === 'ALL' || activeTab === 'LOANS' || activeTab === 'BILLS';

  const totalAllTabMatches =
    filteredCreditCards.length + filteredLoans.length + filteredBills.length;
  const visibleMatchCount =
    (showCardsTab ? filteredCreditCards.length : 0) +
    (showObligationsTab ? obligationItems.total : 0);

  const renderCardsSection =
    showCardsTab && (!hasSearchQuery || filteredCreditCards.length > 0);
  const renderObligationsSection =
    showObligationsTab && (!hasSearchQuery || obligationItems.total > 0);

  const isPaidOffExpanded =
    showPaidOff || (hasSearchQuery && obligationItems.paidOff.length > 0);

  const obligationSectionTitle =
    activeTab === 'LOANS'
      ? 'Loans'
      : activeTab === 'BILLS'
        ? 'Home & Bills'
        : 'Loans & Bills';

  const obligationAddKind: CommitmentKind =
    activeTab === 'LOANS' ? 'LOAN' : 'BILL';
  const obligationAddLabel =
    activeTab === 'LOANS'
      ? '+ Add Loan'
      : activeTab === 'BILLS'
        ? '+ Add Bill'
        : '+ Add';

  const renderObligationRow = (item: RecurringCommitment) => (
    <ObligationCard
      commitment={item}
      account={accountLookup.get(item.accountId)}
      nextPaydayDate={nextPaydayDate}
      isDeleting={deleteMutation.isPending}
      isUnpaying={unpayMutation.isPending}
      onPay={() => setPayingModalState({ commitment: item, mode: 'pay' })}
      onAdvancePay={() =>
        setPayingModalState({ commitment: item, mode: 'advance' })
      }
      onCashAdvance={
        item.kind === 'BILL' ? () => setAdvancingCommitment(item) : undefined
      }
      onUnpay={() => handleUnpayObligation(item)}
      onEdit={() => {
        setEditingCommitment(item);
        setFormVisible(true);
      }}
      onDelete={() => handleDeleteObligation(item.id)}
    />
  );

  return (
    <ThemedView className="flex-1 bg-ledger-canvas dark:bg-ledger-canvas-dark">
      <SafeAreaView className="flex-1" edges={['top', 'left', 'right']}>
        <KeyboardAvoidingView
          className="flex-1"
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            className="flex-1"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              width: '100%',
              paddingHorizontal: 16,
              paddingTop: isDesktop ? 24 : 12,
              paddingBottom: scrollBottomPadding,
              ...(Platform.OS === 'web'
                ? { maxWidth: WebMaxPageWidth, alignSelf: 'center' as const }
                : {}),
            }}
          >
            {/* Desktop-only compact header (mobile top bar already shows title + registered add icon) */}
            {isDesktop ? (
              <View className="flex-row items-center justify-between gap-4 mb-5">
                <ThemedText
                  accessibilityRole="header"
                  className="text-2xl font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark"
                >
                  Debts
                </ThemedText>

                <Pressable
                  onPress={handleOpenDefaultAdd}
                  accessibilityRole="button"
                  accessibilityLabel="Add Obligation"
                  className="min-h-[44px] px-4 rounded-full bg-ledger-action dark:bg-ledger-action-dark active:opacity-90 flex-row items-center gap-1.5"
                >
                  <AppIcon name="add" size={16} color={theme.onActionPrimary} />
                  <ThemedText className="text-[13px] font-semibold text-ledger-on-action dark:text-ledger-on-action-dark">
                    Add Obligation
                  </ThemedText>
                </Pressable>
              </View>
            ) : null}

            {isLoading ? (
              <DebtsSkeleton />
            ) : isError ? (
              <View className="p-6 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark items-center gap-3 mt-2">
                <AppIcon name="warning" size={24} color={theme.negative} />
                <ThemedText
                  accessibilityRole="alert"
                  className="text-[14px] font-semibold text-ledger-terracotta dark:text-ledger-terracotta-dark text-center"
                >
                  Unable to load debts right now.
                </ThemedText>
                <Pressable
                  onPress={() => {
                    void refetch();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading debts"
                  className="min-h-[44px] px-5 rounded-full bg-ledger-action dark:bg-ledger-action-dark items-center justify-center active:opacity-90"
                >
                  <ThemedText className="text-[13px] font-semibold text-ledger-on-action dark:text-ledger-on-action-dark">
                    Retry
                  </ThemedText>
                </Pressable>
              </View>
            ) : (
              <View className="gap-5">
                {/* Open-Canvas Hero */}
                <View className="gap-1 pt-1">
                  <ThemedText className="text-[13px] font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                    Total remaining debt
                  </ThemedText>
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className="text-[36px] leading-[42px] font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark"
                  >
                    {formatMinorUnits(overview.totalDebtRemainingMinor, currency)}
                  </ThemedText>
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className="text-[13px] leading-[18px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary mt-0.5"
                  >
                    {formatMinorUnits(overview.dueBeforeNextPaydayMinor, currency)} due before payday ·{' '}
                    {formatMinorUnits(overview.totalCreditCardUpcomingBillMinor, currency)} card bills
                  </ThemedText>
                </View>

                {/* Filter Pills + Collapsible Search Toggle */}
                <View className="gap-3">
                  <View className="flex-row items-center justify-between gap-2">
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      accessibilityRole="tablist"
                      contentContainerStyle={{ gap: 8, paddingRight: 4 }}
                      className="flex-1"
                    >
                      {TAB_OPTIONS.map((tab) => {
                        const isSelected = activeTab === tab.key;
                        return (
                          <Pressable
                            key={tab.key}
                            onPress={() => setActiveTab(tab.key)}
                            accessibilityRole="tab"
                            accessibilityLabel={tab.label}
                            accessibilityState={{ selected: isSelected }}
                            className={`min-h-[44px] px-4 rounded-full items-center justify-center ${
                              isSelected
                                ? 'bg-ledger-action dark:bg-ledger-action-dark'
                                : 'bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark active:bg-ledger-subtle dark:active:bg-ledger-subtle-dark'
                            }`}
                          >
                            <ThemedText
                              numberOfLines={1}
                              className={`text-[13px] ${
                                isSelected
                                  ? 'font-semibold text-ledger-on-action dark:text-ledger-on-action-dark'
                                  : 'font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                              }`}
                            >
                              {tab.label}
                            </ThemedText>
                          </Pressable>
                        );
                      })}
                    </ScrollView>

                    <Pressable
                      onPress={handleToggleSearch}
                      accessibilityRole="button"
                      accessibilityLabel={
                        isSearchVisible ? 'Close search' : 'Search debts and bills'
                      }
                      accessibilityState={{ expanded: isSearchVisible }}
                      className={`w-11 h-11 rounded-full items-center justify-center border shrink-0 ${
                        isSearchVisible
                          ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                          : 'bg-ledger-surface dark:bg-ledger-surface-dark border-ledger-border dark:border-ledger-border-dark active:bg-ledger-subtle dark:active:bg-ledger-subtle-dark'
                      }`}
                    >
                      <AppIcon
                        name={isSearchVisible ? 'close' : 'search'}
                        size={18}
                        color={isSearchVisible ? theme.primary : theme.textSecondary}
                      />
                    </Pressable>
                  </View>

                  {/* Collapsible Search Input */}
                  {isSearchVisible ? (
                    <View className="flex-row items-center gap-2">
                      <View className="flex-1 flex-row items-center min-h-[48px] px-3.5 gap-2 rounded-xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark">
                        <AppIcon name="search" size={16} color={theme.textSecondary} />
                        <TextInput
                          value={searchQuery}
                          onChangeText={setSearchQuery}
                          placeholder="Search card, loan, bill, or account..."
                          placeholderTextColor={theme.textMuted}
                          accessibilityLabel="Search debts and bills"
                          returnKeyType="search"
                          autoCapitalize="none"
                          autoCorrect={false}
                          autoFocus={searchOpen && searchQuery.length === 0}
                          className="flex-1 min-h-[44px] text-ledger-ink dark:text-ledger-ink-dark text-base"
                        />
                      </View>
                      {searchQuery.length > 0 ? (
                        <Pressable
                          onPress={() => setSearchQuery('')}
                          accessibilityRole="button"
                          accessibilityLabel="Clear search query"
                          className="min-h-[44px] min-w-[44px] px-3.5 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center active:opacity-75"
                        >
                          <ThemedText className="text-[13px] font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                            Clear
                          </ThemedText>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}
                </View>

                {/* Filtered No-Results State */}
                {hasSearchQuery && visibleMatchCount === 0 ? (
                  <View className="p-6 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark items-center gap-3">
                    <AppIcon name="search" size={24} color={theme.textMuted} />
                    <ThemedText className="text-[15px] font-semibold text-ledger-ink dark:text-ledger-ink-dark text-center">
                      No matching debts or bills
                    </ThemedText>
                    <ThemedText className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary text-center max-w-[300px]">
                      Nothing matches &ldquo;{searchQuery.trim()}&rdquo;
                      {activeTab !== 'ALL'
                        ? ` in ${TAB_OPTIONS.find((t) => t.key === activeTab)?.label ?? 'this tab'}`
                        : ''}
                      .
                    </ThemedText>
                    <View className="flex-row flex-wrap justify-center gap-2 pt-1">
                      <Pressable
                        onPress={handleClearFilters}
                        accessibilityRole="button"
                        accessibilityLabel="Clear filters"
                        className="min-h-[44px] px-4 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center active:opacity-75"
                      >
                        <ThemedText className="text-[13px] font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                          Clear filters
                        </ThemedText>
                      </Pressable>
                      {activeTab !== 'ALL' && totalAllTabMatches > 0 ? (
                        <Pressable
                          onPress={() => setActiveTab('ALL')}
                          accessibilityRole="button"
                          accessibilityLabel={`Show ${totalAllTabMatches} matches in All`}
                          className="min-h-[44px] px-4 rounded-full bg-ledger-action dark:bg-ledger-action-dark items-center justify-center active:opacity-90"
                        >
                          <ThemedText className="text-[13px] font-semibold text-ledger-on-action dark:text-ledger-on-action-dark">
                            Show {totalAllTabMatches} in All
                          </ThemedText>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                ) : (
                  <View className="gap-6">
                    {/* Credit Cards Section */}
                    {renderCardsSection ? (
                      <View className="gap-2">
                        <View className="flex-row items-center justify-between px-1">
                          <ThemedText
                            accessibilityRole="header"
                            className="text-[13px] font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                          >
                            Credit Cards
                          </ThemedText>
                          {filteredCreditCards.length > 0 ? (
                            <ThemedText
                              numeric
                              style={TABULAR_NUMS_STYLE}
                              className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                            >
                              {filteredCreditCards.length}
                            </ThemedText>
                          ) : null}
                        </View>

                        <View className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden">
                          {filteredCreditCards.length === 0 ? (
                            <View className="p-5 items-center gap-2.5">
                              <AppIcon name="creditCard" size={22} color={theme.textMuted} />
                              <ThemedText className="text-[14px] font-semibold text-ledger-ink dark:text-ledger-ink-dark text-center">
                                No credit cards added yet
                              </ThemedText>
                              <ThemedText className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary text-center max-w-[280px]">
                                Add a credit card account to track swipes, installments, and your upcoming bill.
                              </ThemedText>
                              <Pressable
                                onPress={() => router.push('/accounts')}
                                accessibilityRole="button"
                                accessibilityLabel="Manage Accounts"
                                className="min-h-[44px] px-4 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center mt-1 active:opacity-75"
                              >
                                <ThemedText className="text-[13px] font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                                  Manage Accounts
                                </ThemedText>
                              </Pressable>
                            </View>
                          ) : (
                            filteredCreditCards.map((summary, index) => (
                              <View key={summary.account.id}>
                                {index > 0 ? (
                                  <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />
                                ) : null}
                                <CreditCardDebtCard
                                  summary={summary}
                                  liquidAccounts={liquidAccounts}
                                  isUnpaying={unpayMutation.isPending}
                                  isUnpayingBill={unpayCardMutation.isPending}
                                  onAddInstallment={(cardId) =>
                                    handleOpenAdd('CREDIT_CARD_INSTALLMENT', cardId)
                                  }
                                  onPayInstallment={(inst, mode) =>
                                    setPayingModalState({ commitment: inst, mode })
                                  }
                                  onEditInstallment={(inst) => {
                                    setEditingCommitment(inst);
                                    setFormVisible(true);
                                  }}
                                  onDeleteInstallment={handleDeleteObligation}
                                  onUnpayInstallment={handleUnpayObligation}
                                  onUnpayBill={handleUnpayCardBill}
                                  onBillPaid={showSuccess}
                                />
                              </View>
                            ))
                          )}
                        </View>
                      </View>
                    ) : null}

                    {/* Loans & Bills Section */}
                    {renderObligationsSection ? (
                      <View className="gap-2">
                        <View className="flex-row items-center justify-between px-1">
                          <ThemedText
                            accessibilityRole="header"
                            className="text-[13px] font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                          >
                            {obligationSectionTitle}
                          </ThemedText>
                          <Pressable
                            onPress={() => handleOpenAdd(obligationAddKind)}
                            accessibilityRole="button"
                            accessibilityLabel={obligationAddLabel}
                            className="min-h-[44px] px-2 -my-3 justify-center active:opacity-75"
                          >
                            <ThemedText className="text-[13px] font-semibold text-brand-500 dark:text-brand-400">
                              {obligationAddLabel}
                            </ThemedText>
                          </Pressable>
                        </View>

                        <View className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden">
                          {obligationItems.total === 0 ? (
                            <View className="p-5 items-center gap-2.5">
                              <AppIcon
                                name={activeTab === 'LOANS' ? 'loan' : 'calendar'}
                                size={22}
                                color={theme.textMuted}
                              />
                              <ThemedText className="text-[14px] font-semibold text-ledger-ink dark:text-ledger-ink-dark text-center">
                                {activeTab === 'LOANS'
                                  ? 'No loans tracked yet'
                                  : activeTab === 'BILLS'
                                    ? 'No recurring bills yet'
                                    : 'No loans or bills tracked yet'}
                              </ThemedText>
                              <ThemedText className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary text-center max-w-[280px]">
                                {activeTab === 'LOANS'
                                  ? 'Track personal, auto, or SSS/Pag-IBIG loans with payoff progress.'
                                  : 'Add rent, electricity, water, internet, or recurring monthly dues.'}
                              </ThemedText>
                              <Pressable
                                onPress={() => handleOpenAdd(obligationAddKind)}
                                accessibilityRole="button"
                                accessibilityLabel="Add Obligation"
                                className="min-h-[44px] px-4 rounded-full bg-ledger-action dark:bg-ledger-action-dark items-center justify-center mt-1 active:opacity-90"
                              >
                                <ThemedText className="text-[13px] font-semibold text-ledger-on-action dark:text-ledger-on-action-dark">
                                  Add Obligation
                                </ThemedText>
                              </Pressable>
                            </View>
                          ) : (
                            <>
                              {obligationItems.active.map((item, index) => (
                                <View key={item.id}>
                                  {index > 0 ? (
                                    <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />
                                  ) : null}
                                  {renderObligationRow(item)}
                                </View>
                              ))}

                              {obligationItems.paidOff.length > 0 ? (
                                <View>
                                  {obligationItems.active.length > 0 ? (
                                    <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />
                                  ) : null}
                                  <Pressable
                                    onPress={() => setShowPaidOff((prev) => !prev)}
                                    accessibilityRole="button"
                                    accessibilityLabel={`${
                                      isPaidOffExpanded ? 'Hide' : 'Show'
                                    } ${obligationItems.paidOff.length} paid off obligations`}
                                    accessibilityState={{ expanded: isPaidOffExpanded }}
                                    className="min-h-[48px] px-4 py-3 flex-row items-center justify-between gap-2 active:bg-ledger-selected dark:active:bg-ledger-selected-dark"
                                  >
                                    <ThemedText
                                      numeric
                                      style={TABULAR_NUMS_STYLE}
                                      className="text-[13px] font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                                    >
                                      Paid off ({obligationItems.paidOff.length})
                                    </ThemedText>
                                    <AppIcon
                                      name={isPaidOffExpanded ? 'chevronDown' : 'chevronRight'}
                                      size={16}
                                      color={theme.textMuted}
                                    />
                                  </Pressable>

                                  {isPaidOffExpanded
                                    ? obligationItems.paidOff.map((item) => (
                                        <View key={item.id}>
                                          <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />
                                          {renderObligationRow(item)}
                                        </View>
                                      ))
                                    : null}
                                </View>
                              ) : null}
                            </>
                          )}
                        </View>
                      </View>
                    ) : null}
                  </View>
                )}
              </View>
            )}
          </ScrollView>
        </KeyboardAvoidingView>

        <ObligationFormModal
          visible={formVisible}
          editingCommitment={editingCommitment}
          initialKind={formInitialKind}
          initialAccountId={formInitialAccountId}
          accounts={accounts}
          categories={categories}
          onClose={() => {
            setFormVisible(false);
            setEditingCommitment(null);
          }}
          onSaved={showSuccess}
        />

        <PayObligationModal
          visible={payingModalState !== null}
          commitment={payingModalState?.commitment ?? null}
          mode={payingModalState?.mode ?? 'pay'}
          accounts={accounts}
          onClose={() => setPayingModalState(null)}
          onPaid={showSuccess}
        />

        <CashAdvanceModal
          visible={advancingCommitment !== null}
          commitment={advancingCommitment}
          accounts={accounts}
          onClose={() => setAdvancingCommitment(null)}
          onSaved={(msg) => showSuccess(msg)}
        />
      </SafeAreaView>
    </ThemedView>
  );
}
