import React, { useEffect, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  filterAccountsByListFilter,
  formatMinorUnits,
  getAccountLinkedRecords,
  isLiquidCashAccountType,
  minorUnitsToDecimalInput,
  type Account,
  type AccountListFilter,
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
import { AccountCard } from '../components/account-card';
import {
  AccountFormModal,
  type AccountFormSubmitPayload,
} from '../components/account-form-modal';
import { BackupDataModal } from '../components/backup-data-modal';
import { IncomeSourcesPanel } from '../components/income-sources-panel';
import { SetBalanceModal } from '../components/set-balance-modal';
import {
  chunkIntoRows,
  combineSignedMinorUnits,
  FILTER_OPTIONS,
  type BalanceSign,
} from '../lib/accounts-screen-helpers';

export interface AccountsScreenProps {
  initialTab?: AccountsRouteTab;
}

export function AccountsScreen({ initialTab = 'ACCOUNTS' }: AccountsScreenProps = {}) {
  const { isAuthenticated } = useRequireAuth();
  const theme = useTheme();
  const { showSuccess } = useFeedback();
  const { width: windowWidth } = useWindowDimensions();

  const accountsQuery = useAccounts();
  const transactionsQuery = useTransactions();
  const commitmentsQuery = useRecurringCommitments();
  const incomeSourcesQuery = useIncomeSources();

  const upsertAccountMutation = useUpsertAccount();
  const setBalanceMutation = useSetAccountBalance();
  const deleteAccountMutation = useDeleteAccount();

  const [activeTab, setActiveTab] = useState<AccountsRouteTab>(initialTab);
  const [filter, setFilter] = useState<AccountListFilter>('ALL');
  const [backupModalOpen, setBackupModalOpen] = useState(false);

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
    () => accounts.filter((a) => isLiquidCashAccountType(a.accountType)),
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

  const filteredAccounts = useMemo(
    () => filterAccountsByListFilter(accounts, filter),
    [accounts, filter],
  );

  const accountGridColumns = windowWidth >= 1024 ? 3 : windowWidth >= 640 ? 2 : 1;
  const accountRows = useMemo(
    () => chunkIntoRows(filteredAccounts, accountGridColumns),
    [filteredAccounts, accountGridColumns],
  );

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

  const openAddModal = (presetType: AccountType = 'BANK') => {
    setEditingAccount(null);
    setPresetCreateType(presetType);
    setModalVisible(true);
  };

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

  const activeCreateType: AccountType =
    filter === 'ALL' || filter === 'LIQUID_CASH' ? 'BANK' : filter;

  return (
    <View className="flex-1 bg-ledger-canvas dark:bg-ledger-canvas-dark">
      <SafeAreaView className="flex-1" edges={['top', 'left', 'right']}>
        <ScrollView
          className="flex-1"
          contentContainerStyle={{
            width: '100%',
            paddingHorizontal: 16,
            paddingTop: 16,
            paddingBottom: Math.max(96, BottomTabInset + 32),
            gap: 20,
            ...(Platform.OS === 'web'
              ? { maxWidth: WebMaxPageWidth, alignSelf: 'center' as const }
              : {}),
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View className="flex-row flex-wrap items-center justify-between gap-3">
            <View className="flex-1 min-w-[180px] gap-0.5">
              <ThemedText
                accessibilityRole="header"
                className="text-2xl font-extrabold tracking-tight text-ledger-ink dark:text-ledger-ink-dark"
              >
                Accounts &amp; Paydays
              </ThemedText>
              <ThemedText className="text-sm text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                Balances, credit cards, salary paydays, and backups
              </ThemedText>
            </View>

            <View className="flex-row items-center gap-2">
              <Pressable
                onPress={() => setBackupModalOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Backup and Data"
                className="min-h-[44px] px-3.5 rounded-xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark flex-row items-center gap-1.5 active:opacity-75"
              >
                <AppIcon name="portability" size={15} color={theme.textSecondary} />
                <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
                  Backup
                </ThemedText>
              </Pressable>

              {activeTab === 'ACCOUNTS' && (
                <Pressable
                  onPress={() => openAddModal(activeCreateType)}
                  accessibilityRole="button"
                  accessibilityLabel="Add Account"
                  className="min-h-[44px] px-4 rounded-xl bg-brand-500 active:bg-brand-600 dark:bg-brand-400 flex-row items-center justify-center gap-1.5"
                >
                  <AppIcon name="add" size={15} color={theme.onPrimary} />
                  <ThemedText className="text-xs font-bold text-ledger-canvas dark:text-brand-900">
                    Add Account
                  </ThemedText>
                </Pressable>
              )}
            </View>
          </View>

          {/* 2-Tab Switcher: Accounts | Paydays */}
          <View
            accessibilityRole="tablist"
            className="flex-row p-1 rounded-2xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark gap-1"
          >
            <Pressable
              onPress={() => setActiveTab('ACCOUNTS')}
              accessibilityRole="tab"
              accessibilityLabel={`Accounts (${accounts.length})`}
              accessibilityState={{ selected: activeTab === 'ACCOUNTS' }}
              className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl items-center justify-center ${
                activeTab === 'ACCOUNTS'
                  ? 'bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark'
                  : 'border border-transparent active:opacity-75'
              }`}
            >
              <ThemedText
                numeric
                className={`text-xs sm:text-sm font-bold ${
                  activeTab === 'ACCOUNTS'
                    ? 'text-ledger-ink dark:text-ledger-ink-dark'
                    : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                }`}
              >
                {`Accounts (${accounts.length})`}
              </ThemedText>
            </Pressable>

            <Pressable
              onPress={() => setActiveTab('PAYDAYS')}
              accessibilityRole="tab"
              accessibilityLabel={`Paydays (${incomeSources.length})`}
              accessibilityState={{ selected: activeTab === 'PAYDAYS' }}
              className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl items-center justify-center ${
                activeTab === 'PAYDAYS'
                  ? 'bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark'
                  : 'border border-transparent active:opacity-75'
              }`}
            >
              <ThemedText
                numeric
                className={`text-xs sm:text-sm font-bold ${
                  activeTab === 'PAYDAYS'
                    ? 'text-ledger-ink dark:text-ledger-ink-dark'
                    : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                }`}
              >
                {`Paydays (${incomeSources.length})`}
              </ThemedText>
            </Pressable>
          </View>

          {activeTab === 'PAYDAYS' ? (
            <IncomeSourcesPanel />
          ) : (
            <>
              {/* Liquid vs Credit Card Totals Strip */}
              <View className="flex-row gap-3">
                <Pressable
                  onPress={() => setFilter('LIQUID_CASH')}
                  accessibilityRole="button"
                  accessibilityLabel="Filter Liquid Cash"
                  className="flex-1 p-3.5 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark gap-0.5"
                >
                  <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                    Liquid Cash
                  </ThemedText>
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className="text-base sm:text-xl font-extrabold text-ledger-pine dark:text-ledger-pine-dark"
                  >
                    {formatMinorUnits(liquidCashTotalMinor)}
                  </ThemedText>
                  <ThemedText className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                    {liquidCashAccounts.length}{' '}
                    {liquidCashAccounts.length === 1 ? 'account' : 'accounts'}
                  </ThemedText>
                </Pressable>

                <Pressable
                  onPress={() => setFilter('CREDIT_CARD')}
                  accessibilityRole="button"
                  accessibilityLabel="Filter Credit Cards"
                  className="flex-1 p-3.5 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark gap-0.5"
                >
                  <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                    Credit Card Balances
                  </ThemedText>
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className={`text-base sm:text-xl font-extrabold ${
                      creditCardTotalMinor < 0
                        ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                        : 'text-ledger-ink dark:text-ledger-ink-dark'
                    }`}
                  >
                    {formatMinorUnits(creditCardTotalMinor)}
                  </ThemedText>
                  <ThemedText className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                    {creditCardAccounts.length}{' '}
                    {creditCardAccounts.length === 1 ? 'card' : 'cards'}
                  </ThemedText>
                </Pressable>
              </View>

              {/* Filter Pills */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-2 py-0.5"
              >
                {FILTER_OPTIONS.map((option) => {
                  const isSelected = filter === option.key;
                  const count = filterAccountsByListFilter(accounts, option.key).length;
                  return (
                    <Pressable
                      key={option.key}
                      onPress={() => setFilter(option.key)}
                      accessibilityRole="button"
                      accessibilityLabel={`Filter ${option.label}`}
                      accessibilityState={{ selected: isSelected }}
                      className={`min-h-[44px] px-4 py-2 rounded-full flex-row items-center gap-1.5 border ${
                        isSelected
                          ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                          : 'bg-ledger-surface dark:bg-ledger-surface-dark border-ledger-border dark:border-ledger-border-dark'
                      }`}
                    >
                      {option.iconName ? (
                        <AppIcon
                          name={option.iconName}
                          size={14}
                          color={isSelected ? theme.primary : theme.textSecondary}
                        />
                      ) : null}
                      <ThemedText
                        numeric
                        className={`text-xs font-semibold ${
                          isSelected
                            ? 'text-brand-500 dark:text-brand-400'
                            : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                        }`}
                      >
                        {option.label} ({count})
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Accounts Grid */}
              <View className="gap-3">
                {accountRows.map((row, rowIndex) => (
                  <View key={`row-${rowIndex}`} className="flex-row items-stretch gap-3">
                    {row.map((account) => (
                      <View key={account.id} className="flex-1 min-w-0">
                        <AccountCard
                          account={account}
                          onEdit={openEditModal}
                          onSetBalance={handleOpenSetBalance}
                        />
                      </View>
                    ))}
                    {Array.from({ length: accountGridColumns - row.length }).map(
                      (_, spacerIndex) => (
                        <View
                          key={`spacer-${rowIndex}-${spacerIndex}`}
                          className="flex-1 min-w-0"
                        />
                      ),
                    )}
                  </View>
                ))}
              </View>
            </>
          )}
        </ScrollView>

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

        <BackupDataModal
          visible={backupModalOpen}
          onClose={() => setBackupModalOpen(false)}
        />
      </SafeAreaView>
    </View>
  );
}
