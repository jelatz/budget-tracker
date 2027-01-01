import React, { useEffect, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import {
  DEFAULT_CURRENCY,
  formatMinorUnits,
  type RecurringCommitment,
  type UpcomingPayday,
} from '@repo/contracts';

import { AppIcon } from '@/common/components/app-icon';
import { useFeedback } from '@/common/components/feedback-provider';
import { ThemedText } from '@/common/components/themed-text';
import { ThemedView } from '@/common/components/themed-view';
import { BottomTabInset, WebMaxPageWidth } from '@/common/constants/theme';
import { useRequireAuth } from '@/common/hooks/use-require-auth';
import { useTheme } from '@/common/hooks/use-theme';
import { LogPaydayModal } from '@/features/accounts/components/log-payday-modal';
import { PayObligationModal } from '@/features/debts/components/pay-obligation-modal';
import { TransactionFormModal } from '@/features/transactions/components/transaction-form-modal';
import {
  useAllCategories,
  useDashboardMetrics,
  useDebtOverview,
  useFinancialFreedomMetrics,
  useLogPayday,
  useNextPayday,
  useSafeToSpendMetrics,
} from '@/features/transactions/hooks/use-transactions';

import { CategoryBreakdownCard } from '../components/category-breakdown-card';
import { CategoryBudgetsModal } from '../components/category-budgets-modal';
import { FinancialFreedomCard } from '../components/financial-freedom-card';
import { MonthlyBudgetModal } from '../components/monthly-budget-modal';
import { RemainingPayablesCard } from '../components/remaining-payables-card';
import { SafeToSpendCard } from '../components/safe-to-spend-card';

export function DashboardScreen() {
  const { isAuthenticated } = useRequireAuth();
  const theme = useTheme();
  const { showSuccess } = useFeedback();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const [quickExpenseOpen, setQuickExpenseOpen] = useState(false);
  const [freedomSheetOpen, setFreedomSheetOpen] = useState(false);
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [categoryBudgetsOpen, setCategoryBudgetsOpen] = useState(false);
  const [payingPayday, setPayingPayday] = useState<UpcomingPayday | null>(null);
  const [payingObligation, setPayingObligation] =
    useState<RecurringCommitment | null>(null);

  const safeToSpendQuery = useSafeToSpendMetrics();
  const freedomQuery = useFinancialFreedomMetrics();
  const {
    metrics,
    monthOverMonth,
    accounts,
    isLoading: metricsLoading,
    refetch: refetchMetrics,
  } = useDashboardMetrics('THIS_MONTH');
  const { categories } = useAllCategories();
  const { overview, nextPaydayDate } = useDebtOverview();
  const { nextPayday } = useNextPayday();
  const logPaydayMutation = useLogPayday();

  useEffect(() => {
    if (Platform.OS !== 'web' || !freedomSheetOpen) {
      return;
    }
    const win = globalThis as unknown as {
      addEventListener?: (type: string, listener: (e: { key?: string }) => void) => void;
      removeEventListener?: (type: string, listener: (e: { key?: string }) => void) => void;
    };
    const handleKeyDown = (event: { key?: string }) => {
      if (event.key === 'Escape') {
        setFreedomSheetOpen(false);
      }
    };
    win.addEventListener?.('keydown', handleKeyDown);
    return () => {
      win.removeEventListener?.('keydown', handleKeyDown);
    };
  }, [freedomSheetOpen]);

  if (!isAuthenticated) {
    return null;
  }

  const currency = accounts[0]?.currency ?? DEFAULT_CURRENCY;
  const liquidAccounts = accounts.filter((a) => a.accountType !== 'CREDIT_CARD');
  const scrollBottomPadding = Math.max(40, BottomTabInset + insets.bottom + 28);

  const currentMonthSpendingLabel = `${new Date().toLocaleDateString(undefined, {
    month: 'long',
  })} Spending`;

  const hasFreedomMetrics =
    !freedomQuery.isLoading &&
    !freedomQuery.isError &&
    Boolean(freedomQuery.metrics) &&
    !freedomQuery.metrics?.isEmpty;

  const netLiquidMinor = hasFreedomMetrics
    ? freedomQuery.metrics?.netLiquidCashMinor
    : undefined;

  const freedomStageLabel =
    hasFreedomMetrics && freedomQuery.metrics
      ? `Stage ${freedomQuery.metrics.currentStage}`
      : undefined;

  const handleLogPayday = async (params: {
    sourceId: string;
    amountMinor: number;
    accountId: string;
    occurredAt: string;
    note?: string;
  }) => {
    const res = await logPaydayMutation.mutateAsync(params);
    showSuccess(
      `Recorded ${res.source.name} payday (+${formatMinorUnits(
        res.transaction.amountMinor,
        res.transaction.currency,
      )}).`,
    );
  };

  return (
    <ThemedView className="flex-1 bg-ledger-canvas dark:bg-ledger-canvas-dark">
      <SafeAreaView className="flex-1" edges={['top', 'left', 'right']}>
        <ScrollView
          className="flex-1"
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
          {/* Desktop-only compact Home title header */}
          {isDesktop ? (
            <View className="mb-5">
              <ThemedText
                accessibilityRole="header"
                className="text-2xl font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark"
              >
                Home
              </ThemedText>
            </View>
          ) : null}

          <View className="gap-5">
            {/* Block 1: Open-Canvas Safe to Spend Hero */}
            <SafeToSpendCard
              metrics={safeToSpendQuery.data}
              currency={currency}
              isLoading={safeToSpendQuery.isLoading || metricsLoading}
              isError={safeToSpendQuery.isError}
              netLiquidMinor={netLiquidMinor}
              freedomStageLabel={freedomStageLabel}
              freedomIsEmpty={Boolean(freedomQuery.metrics?.isEmpty)}
              onRetry={() => {
                void Promise.all([safeToSpendQuery.refetch(), refetchMetrics()]);
              }}
              onPressPaydays={() =>
                router.push({
                  pathname: '/accounts',
                  params: { tab: 'PAYDAYS' },
                })
              }
              onPressDebts={() => router.push('/debts')}
              onPressNetLiquid={() => router.push('/accounts')}
              onPressFreedom={() => setFreedomSheetOpen(true)}
            />

            {/* Block 2: Coming Up Flat Grouped Sheet */}
            <RemainingPayablesCard
              nextPayday={nextPayday}
              nextPaydayDate={nextPaydayDate}
              dueCards={overview.creditCards}
              dueObligations={[...overview.loans, ...overview.bills]}
              currency={currency}
              onReceivePayday={(pd) => setPayingPayday(pd)}
              onSetupPaydays={() =>
                router.push({
                  pathname: '/accounts',
                  params: { tab: 'PAYDAYS' },
                })
              }
              onPayCard={() =>
                router.push({
                  pathname: '/debts',
                  params: { tab: 'CREDIT_CARDS' },
                })
              }
              onPayObligation={(commitment) => setPayingObligation(commitment)}
              onViewAllDebts={() => router.push('/debts')}
            />

            {/* Block 3: Current Month Spending Flat Grouped Sheet */}
            <CategoryBreakdownCard
              todayExpenseMinor={metrics.todayExpenseMinor}
              monthExpenseMinor={metrics.expenseMinor}
              categories={metrics.categoryBreakdown}
              budget={metrics.budget}
              monthOverMonth={monthOverMonth}
              currency={currency}
              monthLabel={currentMonthSpendingLabel}
              onEditBudget={() => setBudgetModalOpen(true)}
              onManageCategoryBudgets={() => setCategoryBudgetsOpen(true)}
              onSelectCategory={(categoryId) =>
                router.push({
                  pathname: '/transactions',
                  params: { type: 'EXPENSE', categoryId },
                })
              }
              onViewAllSpending={() => router.push('/transactions')}
            />
          </View>
        </ScrollView>

        {/* Financial Freedom Bottom Sheet */}
        <Modal
          visible={freedomSheetOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setFreedomSheetOpen(false)}
        >
          <View className="flex-1 justify-end bg-black/45">
            <Pressable
              className="flex-1"
              onPress={() => setFreedomSheetOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Close financial freedom sheet"
            />

            <View
              className={`max-h-[85%] rounded-t-3xl bg-ledger-surface dark:bg-ledger-surface-dark border-t border-ledger-border dark:border-ledger-border-dark overflow-hidden ${
                isDesktop ? 'self-center w-full max-w-[540px] border-x' : 'w-full'
              }`}
              style={{ paddingBottom: Math.max(16, insets.bottom) }}
            >
              {/* Drag Handle & Sheet Header */}
              <View className="items-center pt-2.5">
                <View className="w-10 h-1 rounded-full bg-ledger-border-strong dark:bg-ledger-border-strong-dark" />
              </View>

              <View className="px-5 py-2.5 flex-row items-center justify-between gap-3">
                <ThemedText
                  accessibilityRole="header"
                  className="text-base font-bold text-ledger-ink dark:text-ledger-ink-dark"
                >
                  Financial Freedom
                </ThemedText>

                <Pressable
                  onPress={() => setFreedomSheetOpen(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  className="w-11 h-11 rounded-full items-center justify-center active:bg-ledger-subtle dark:active:bg-ledger-subtle-dark"
                >
                  <AppIcon name="close" size={20} color={theme.textSecondary} />
                </Pressable>
              </View>

              <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark" />

              <ScrollView showsVerticalScrollIndicator={false}>
                <FinancialFreedomCard
                  embedded
                  metrics={freedomQuery.metrics}
                  currency={currency}
                  isLoading={freedomQuery.isLoading}
                  isError={freedomQuery.isError}
                  onRetry={() => {
                    void freedomQuery.refetch();
                  }}
                  onPressSetup={() => {
                    setFreedomSheetOpen(false);
                    router.push('/accounts');
                  }}
                  onPressMove={(move) => {
                    setFreedomSheetOpen(false);
                    if (move.routeParams) {
                      router.push({
                        pathname: move.route,
                        params: move.routeParams,
                      });
                    } else {
                      router.push(move.route);
                    }
                  }}
                />
              </ScrollView>
            </View>
          </View>
        </Modal>

        <TransactionFormModal
          visible={quickExpenseOpen}
          editingTransaction={null}
          initialType="EXPENSE"
          accounts={accounts}
          categories={categories}
          onClose={() => setQuickExpenseOpen(false)}
          onSaved={showSuccess}
          onDeleted={showSuccess}
        />

        <LogPaydayModal
          visible={payingPayday !== null}
          source={payingPayday?.source ?? null}
          scheduledDate={payingPayday?.date ?? null}
          accounts={liquidAccounts.length > 0 ? liquidAccounts : accounts}
          isSubmitting={logPaydayMutation.isPending}
          onClose={() => setPayingPayday(null)}
          onSubmit={handleLogPayday}
        />

        <PayObligationModal
          visible={payingObligation !== null}
          commitment={payingObligation}
          accounts={accounts}
          onClose={() => setPayingObligation(null)}
          onPaid={showSuccess}
        />

        <MonthlyBudgetModal
          visible={budgetModalOpen}
          currentBudgetMinor={metrics.budget.budgetMinor}
          currency={currency}
          onClose={() => setBudgetModalOpen(false)}
          onSaved={showSuccess}
        />

        <CategoryBudgetsModal
          visible={categoryBudgetsOpen}
          categories={categories}
          currency={currency}
          onClose={() => setCategoryBudgetsOpen(false)}
          onSaved={showSuccess}
        />
      </SafeAreaView>
    </ThemedView>
  );
}
