import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  formatMinorUnits,
  getAccountLinkedRecords,
  isLiquidCashAccountType,
  minorUnitsToDecimalInput,
  type Account,
  type AccountsRouteTab,
  type AccountType,
} from '@repo/contracts';

import { AppIcon } from '@/common/components/app-icon';
import { useFeedback } from '@/common/components/feedback-provider';
import { ThemedText } from '@/common/components/themed-text';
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
  useAccounts,
  useDeleteAccount,
  useIncomeSources,
  useRecurringCommitments,
  useSetAccountBalance,
  useTransactions,
  useUpsertAccount,
} from '@/features/transactions/hooks/use-transactions';
import { AccountActionSheet } from '../components/account-action-sheet';
import { AccountCard } from '../components/account-card';
import {
  AccountFormModal,
  type AccountFormSubmitPayload,
} from '../components/account-form-modal';
import { IncomeSourcesPanel } from '../components/income-sources-panel';
import { SetBalanceModal } from '../components/set-balance-modal';
import {
  combineSignedMinorUnits,
  type BalanceSign,
} from '../lib/accounts-screen-helpers';

export interface AccountsScreenProps {
  initialTab?: AccountsRouteTab;
}

function AccountsSheetSkeleton({ rows }: { rows: number }) {
  return (
    <View className="gap-2">
      <View className="h-4 w-28 rounded-md bg-ledger-subtle dark:bg-ledger-subtle-dark ml-1" />
      <View className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden">
        {Array.from({ length: rows }).map((_, idx) => (
          <View key={idx}>
            {idx > 0 ? (
              <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-[68px]" />
            ) : null}
            <View className="min-h-[60px] px-4 py-3 flex-row items-center justify-between gap-3">
              <View className="flex-row items-center gap-3 flex-1 min-w-0">
                <View className="w-10 h-10 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
                <View className="h-4 w-32 rounded-md bg-ledger-subtle dark:bg-ledger-subtle-dark" />
              </View>
              <View className="h-4 w-20 rounded-md bg-ledger-subtle dark:bg-ledger-subtle-dark" />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

interface AccountSectionSheetProps {
  title: string;
  accounts: readonly Account[];
  onPressAccount: (account: Account) => void;
}

function AccountSectionSheet({
  title,
  accounts,
  onPressAccount,
}: AccountSectionSheetProps) {
  if (accounts.length === 0) {
    return null;
  }

  return (
    <View className="gap-2">
      <ThemedText className="text-[13px] font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary px-1">
        {title}
      </ThemedText>
      <View className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden">
        {accounts.map((account, index) => (
          <View key={account.id}>
            {index > 0 ? (
              <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-[68px]" />
            ) : null}
            <AccountCard account={account} onPress={onPressAccount} />
          </View>
        ))}
      </View>
    </View>
  );
}

export function AccountsScreen({
  initialTab = 'ACCOUNTS',
}: AccountsScreenProps = {}) {
  const { isAuthenticated } = useRequireAuth();
  const theme = useTheme();
  const router = useRouter();
  const { showSuccess } = useFeedback();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const accountsQuery = useAccounts();
  const transactionsQuery = useTransactions();
  const commitmentsQuery = useRecurringCommitments();
  const incomeSourcesQuery = useIncomeSources();

  const upsertAccountMutation = useUpsertAccount();
  const setBalanceMutation = useSetAccountBalance();
  const deleteAccountMutation = useDeleteAccount();

  const [activeTab, setActiveTab] = useState<AccountsRouteTab>(initialTab);
  const [selectedAccount, setSelectedAccount] = useState<Account | null>(null);

  // Set Balance modal state
  const [balanceAccount, setBalanceAccount] = useState<Account | null>(null);
  const [quickBalanceInput, setQuickBalanceInput] = useState('');
  const [quickBalanceSign, setQuickBalanceSign] = useState<BalanceSign>('+');
  const [quickBalanceError, setQuickBalanceError] = useState<string | null>(null);

  // Add/Edit Account modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [presetCreateType, setPresetCreateType] = useState<AccountType>('BANK');

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const openAddModal = useCallback((presetType: AccountType = 'BANK') => {
    setEditingAccount(null);
    setPresetCreateType(presetType);
    setModalVisible(true);
  }, []);

  useRegisterHeaderAction(
    'add',
    'Add Account',
    !isDesktop && activeTab === 'ACCOUNTS' ? () => openAddModal('BANK') : null,
  );

  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const incomeSources = useMemo(
    () => incomeSourcesQuery.data ?? [],
    [incomeSourcesQuery.data],
  );
  const transactions = useMemo(
    () => transactionsQuery.data ?? [],
    [transactionsQuery.data],
  );
  const recurringCommitments = useMemo(
    () => commitmentsQuery.data ?? [],
    [commitmentsQuery.data],
  );

  const liquidCashAccounts = useMemo(
    () =>
      accounts
        .filter((a) => isLiquidCashAccountType(a.accountType))
        .sort((a, b) => b.balanceMinor - a.balanceMinor),
    [accounts],
  );
  const creditCardAccounts = useMemo(
    () => accounts.filter((a) => a.accountType === 'CREDIT_CARD'),
    [accounts],
  );
  const liquidCashTotalMinor = useMemo(
    () => liquidCashAccounts.reduce((acc, a) => acc + a.balanceMinor, 0),
    [liquidCashAccounts],
  );
  const creditCardTotalMinor = useMemo(
    () => creditCardAccounts.reduce((acc, a) => acc + a.balanceMinor, 0),
    [creditCardAccounts],
  );
  const netLiquidMinor = liquidCashTotalMinor + creditCardTotalMinor;

  const editingLinkedRecords = useMemo(() => {
    if (!editingAccount) return null;
    return getAccountLinkedRecords(
      {
        transactions,
        recurringCommitments,
        incomeSources,
      },
      editingAccount.id,
    );
  }, [editingAccount, transactions, recurringCommitments, incomeSources]);

  const openEditModal = (account: Account) => {
    setEditingAccount(account);
    setPresetCreateType(account.accountType);
    setModalVisible(true);
  };

  const handleOpenSetBalance = (account: Account) => {
    setBalanceAccount(account);
    setQuickBalanceInput(minorUnitsToDecimalInput(Math.abs(account.balanceMinor)));
    setQuickBalanceSign(
      account.accountType === 'CREDIT_CARD'
        ? account.balanceMinor > 0
          ? '+'
          : '-'
        : account.balanceMinor < 0
          ? '-'
          : '+',
    );
    setQuickBalanceError(null);
  };

  const handleViewActivity = (account: Account) => {
    router.push({
      pathname: '/transactions',
      params: { accountId: account.id },
    });
  };

  const handleConfirmSetBalance = async () => {
    if (!balanceAccount) return;
    const parsedMinor = combineSignedMinorUnits(
      quickBalanceInput,
      quickBalanceSign,
    );
    if (parsedMinor === null) {
      setQuickBalanceError('Enter a valid number (up to 2 decimal places).');
      return;
    }
    setQuickBalanceError(null);
    try {
      const updated = await setBalanceMutation.mutateAsync({
        accountId: balanceAccount.id,
        balanceMinor: parsedMinor,
      });
      setBalanceAccount(null);
      showSuccess(
        `Updated "${updated.name}" to ${formatMinorUnits(
          updated.balanceMinor,
          updated.currency,
        )}.`,
      );
    } catch (error: unknown) {
      setQuickBalanceError(
        getUserErrorMessage(error, 'Could not update balance.'),
      );
    }
  };

  const handleSaveAccount = async (payload: AccountFormSubmitPayload) => {
    const saved = await upsertAccountMutation.mutateAsync(payload);
    setModalVisible(false);
    showSuccess(
      editingAccount
        ? `Saved changes to "${saved.name}".`
        : `Added account "${saved.name}".`,
    );
  };

  const handleDeleteAccount = async (account: Account) => {
    await deleteAccountMutation.mutateAsync(account.id);
    setModalVisible(false);
    showSuccess(`Deleted account "${account.name}".`);
  };

  if (!isAuthenticated) {
    return null;
  }

  const isColdLoading = accountsQuery.isLoading && !accountsQuery.data;
  const isInitialError = accountsQuery.isError && !accountsQuery.data;

  return (
    <View className="flex-1 bg-ledger-canvas dark:bg-ledger-canvas-dark">
      <SafeAreaView className="flex-1" edges={['top', 'left', 'right']}>
        <ScrollView
          className="flex-1"
          contentContainerStyle={{
            width: '100%',
            paddingHorizontal: 16,
            paddingTop: isDesktop ? 24 : 12,
            paddingBottom: Math.max(96, BottomTabInset + 32),
            gap: 20,
            ...(Platform.OS === 'web'
              ? { maxWidth: WebMaxPageWidth, alignSelf: 'center' as const }
              : {}),
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Desktop compact header */}
          {isDesktop ? (
            <View className="flex-row items-center justify-between gap-3">
              <ThemedText
                accessibilityRole="header"
                className="text-2xl font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark"
              >
                Accounts
              </ThemedText>

              {activeTab === 'ACCOUNTS' ? (
                <Pressable
                  onPress={() => openAddModal('BANK')}
                  accessibilityRole="button"
                  accessibilityLabel="Add Account"
                  className="min-h-[44px] px-4 rounded-xl bg-ledger-action dark:bg-ledger-action-dark flex-row items-center justify-center gap-1.5 active:opacity-85"
                >
                  <AppIcon name="add" size={16} color={theme.onActionPrimary} />
                  <ThemedText className="text-sm font-semibold text-ledger-on-action dark:text-ledger-on-action-dark">
                    Add Account
                  </ThemedText>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* Clean Segmented Switch: Accounts | Paydays */}
          <View
            accessibilityRole="tablist"
            className="flex-row p-1 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark gap-1"
          >
            <Pressable
              onPress={() => setActiveTab('ACCOUNTS')}
              accessibilityRole="tab"
              accessibilityLabel="Accounts"
              accessibilityState={{ selected: activeTab === 'ACCOUNTS' }}
              className={`flex-1 min-h-[44px] px-3 py-2 rounded-lg items-center justify-center ${
                activeTab === 'ACCOUNTS'
                  ? 'bg-ledger-surface dark:bg-ledger-surface-dark'
                  : 'active:opacity-75'
              }`}
            >
              <ThemedText
                className={`text-sm font-semibold ${
                  activeTab === 'ACCOUNTS'
                    ? 'text-ledger-ink dark:text-ledger-ink-dark'
                    : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                }`}
              >
                Accounts
              </ThemedText>
            </Pressable>

            <Pressable
              onPress={() => setActiveTab('PAYDAYS')}
              accessibilityRole="tab"
              accessibilityLabel="Paydays"
              accessibilityState={{ selected: activeTab === 'PAYDAYS' }}
              className={`flex-1 min-h-[44px] px-3 py-2 rounded-lg items-center justify-center ${
                activeTab === 'PAYDAYS'
                  ? 'bg-ledger-surface dark:bg-ledger-surface-dark'
                  : 'active:opacity-75'
              }`}
            >
              <ThemedText
                className={`text-sm font-semibold ${
                  activeTab === 'PAYDAYS'
                    ? 'text-ledger-ink dark:text-ledger-ink-dark'
                    : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                }`}
              >
                Paydays
              </ThemedText>
            </Pressable>
          </View>

          {activeTab === 'PAYDAYS' ? (
            <IncomeSourcesPanel />
          ) : isColdLoading ? (
            <View className="gap-6">
              {/* Open-canvas hero skeleton */}
              <View className="gap-2 pt-2 pb-1 px-1">
                <View className="h-4 w-20 rounded-md bg-ledger-subtle dark:bg-ledger-subtle-dark" />
                <View className="h-10 w-52 rounded-lg bg-ledger-subtle dark:bg-ledger-subtle-dark" />
                <View className="h-4 w-48 rounded-md bg-ledger-subtle dark:bg-ledger-subtle-dark" />
              </View>
              <AccountsSheetSkeleton rows={3} />
              <AccountsSheetSkeleton rows={2} />
            </View>
          ) : isInitialError ? (
            <View className="p-6 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark items-center gap-3">
              <View className="w-11 h-11 rounded-full bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft items-center justify-center">
                <AppIcon
                  name="warning"
                  size={20}
                  color={theme.negative}
                />
              </View>
              <View className="items-center gap-1">
                <ThemedText className="text-[15px] font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                  Could not load accounts
                </ThemedText>
                <ThemedText className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary text-center max-w-[280px]">
                  {getUserErrorMessage(
                    accountsQuery.error,
                    'Check your connection and try again.',
                  )}
                </ThemedText>
              </View>
              <Pressable
                onPress={() => {
                  void accountsQuery.refetch();
                }}
                accessibilityRole="button"
                accessibilityLabel="Retry loading accounts"
                className="min-h-[44px] px-5 rounded-xl bg-ledger-action dark:bg-ledger-action-dark items-center justify-center active:opacity-85"
              >
                <ThemedText className="text-sm font-semibold text-ledger-on-action dark:text-ledger-on-action-dark">
                  Retry
                </ThemedText>
              </Pressable>
            </View>
          ) : accounts.length === 0 ? (
            <View className="p-6 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark items-center gap-3">
              <View className="w-11 h-11 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center">
                <AppIcon name="loan" size={20} color={theme.textSecondary} />
              </View>
              <View className="items-center gap-1">
                <ThemedText className="text-[15px] font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                  No accounts yet
                </ThemedText>
                <ThemedText className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary text-center max-w-[280px]">
                  Add your bank accounts, e-wallets, cash, or credit cards to track
                  balances in one place.
                </ThemedText>
              </View>
              <Pressable
                onPress={() => openAddModal('BANK')}
                accessibilityRole="button"
                accessibilityLabel="Add Account"
                className="min-h-[44px] px-5 rounded-xl bg-ledger-action dark:bg-ledger-action-dark flex-row items-center justify-center gap-1.5 active:opacity-85"
              >
                <AppIcon name="add" size={16} color={theme.onActionPrimary} />
                <ThemedText className="text-sm font-semibold text-ledger-on-action dark:text-ledger-on-action-dark">
                  Add Account
                </ThemedText>
              </Pressable>
            </View>
          ) : (
            <View className="gap-6">
              {accountsQuery.isError ? (
                <View className="px-4 py-3 rounded-xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft flex-row items-center justify-between gap-3">
                  <ThemedText className="text-[13px] font-medium text-ledger-terracotta dark:text-ledger-terracotta-dark flex-1">
                    Showing saved balances. Could not refresh.
                  </ThemedText>
                  <Pressable
                    onPress={() => {
                      void accountsQuery.refetch();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Retry refreshing accounts"
                    className="min-h-[44px] px-3 justify-center active:opacity-75"
                  >
                    <ThemedText className="text-[13px] font-semibold text-ledger-terracotta dark:text-ledger-terracotta-dark">
                      Retry
                    </ThemedText>
                  </Pressable>
                </View>
              ) : null}

              {/* Open-canvas Hero */}
              <View className="gap-1 pt-2 pb-1 px-1">
                <ThemedText className="text-[13px] font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                  Liquid cash
                </ThemedText>
                <ThemedText
                  numeric
                  style={TABULAR_NUMS_STYLE}
                  className="text-[36px] leading-[42px] font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark"
                >
                  {formatMinorUnits(liquidCashTotalMinor)}
                </ThemedText>
                <ThemedText
                  numeric
                  style={TABULAR_NUMS_STYLE}
                  className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                >
                  {`Net liquid ${formatMinorUnits(netLiquidMinor)} across ${accounts.length} ${
                    accounts.length === 1 ? 'account' : 'accounts'
                  }`}
                </ThemedText>
              </View>

              <AccountSectionSheet
                title="Banks & Cash"
                accounts={liquidCashAccounts}
                onPressAccount={setSelectedAccount}
              />

              <AccountSectionSheet
                title="Credit Cards"
                accounts={creditCardAccounts}
                onPressAccount={setSelectedAccount}
              />
            </View>
          )}
        </ScrollView>

        <AccountActionSheet
          account={selectedAccount}
          onClose={() => setSelectedAccount(null)}
          onUpdateBalance={handleOpenSetBalance}
          onViewActivity={handleViewActivity}
          onEditAccount={openEditModal}
        />

        <SetBalanceModal
          account={balanceAccount}
          value={quickBalanceInput}
          sign={quickBalanceSign}
          error={quickBalanceError}
          isPending={setBalanceMutation.isPending}
          onChangeValue={setQuickBalanceInput}
          onChangeSign={setQuickBalanceSign}
          onClearError={() => setQuickBalanceError(null)}
          onClose={() => setBalanceAccount(null)}
          onConfirm={() => void handleConfirmSetBalance()}
        />

        <AccountFormModal
          visible={modalVisible}
          editingAccount={editingAccount}
          presetType={presetCreateType}
          linkedRecords={editingLinkedRecords}
          isSaving={upsertAccountMutation.isPending}
          isDeleting={deleteAccountMutation.isPending}
          onClose={() => setModalVisible(false)}
          onSave={handleSaveAccount}
          onDelete={handleDeleteAccount}
        />
      </SafeAreaView>
    </View>
  );
}
