import { describe, expect, it } from 'vitest';
import {
  applySyncMutations,
  computeDashboardMetrics,
  computeMonthOverMonthSummary,
  createInitialSyncDataState,
  DEFAULT_CURRENCY,
  formatAccountLinkedErrorMessage,
  getAccountLinkedRecords,
  getCommitmentDueStatus,
  MAX_SAFE_MONEY_MINOR,
  MoneyRangeError,
  rewindNextDueDate,
  syncPushRequestSchema,
  type SyncMutation,
} from '../index';

describe('Sync State Reducer', () => {
  it('replays concurrent Web and offline Phone expenses onto account-bank without balance drift', () => {
    const base = createInitialSyncDataState(new Date('2026-11-10T12:00:00.000Z'));
    const initialBankBalance = base.accounts.find((a) => a.id === 'account-bank')!.balanceMinor;

    const webExpense: SyncMutation = {
      opId: 'op-web-1',
      clientTimestamp: '2026-11-10T12:01:00.000Z',
      type: 'transaction.create',
      transaction: {
        id: 'tx-web-1',
        type: 'EXPENSE',
        amountMinor: 15000,
        currency: DEFAULT_CURRENCY,
        accountId: 'account-bank',
        categoryId: 'cat-daily-living',
        merchant: 'Web Groceries',
        occurredAt: '2026-11-10T12:01:00.000Z',
        createdAt: '2026-11-10T12:01:00.000Z',
      },
    };

    const offlinePhoneExpense: SyncMutation = {
      opId: 'op-phone-1',
      clientTimestamp: '2026-11-10T12:02:00.000Z',
      type: 'transaction.create',
      transaction: {
        id: 'tx-phone-1',
        type: 'EXPENSE',
        amountMinor: 7500,
        currency: DEFAULT_CURRENCY,
        accountId: 'account-bank',
        categoryId: 'cat-transportation',
        merchant: 'Grab',
        occurredAt: '2026-11-10T12:02:00.000Z',
        createdAt: '2026-11-10T12:02:00.000Z',
      },
    };

    const next = applySyncMutations(base, [webExpense, offlinePhoneExpense]);
    const finalBankBalance = next.accounts.find((a) => a.id === 'account-bank')!.balanceMinor;

    expect(finalBankBalance).toBe(initialBankBalance - 15000 - 7500);
    expect(next.transactions.map((t) => t.id)).toContain('tx-web-1');
    expect(next.transactions.map((t) => t.id)).toContain('tx-phone-1');
  });

  it('remains idempotent when replaying duplicate transaction ids', () => {
    const base = createInitialSyncDataState(new Date('2026-11-10T12:00:00.000Z'));
    const initialBankBalance = base.accounts.find((a) => a.id === 'account-bank')!.balanceMinor;

    const mutation: SyncMutation = {
      opId: 'op-dup-1',
      clientTimestamp: '2026-11-10T12:01:00.000Z',
      type: 'transaction.create',
      transaction: {
        id: 'tx-dup-1',
        type: 'EXPENSE',
        amountMinor: 5000,
        currency: DEFAULT_CURRENCY,
        accountId: 'account-bank',
        categoryId: 'cat-daily-living',
        occurredAt: '2026-11-10T12:01:00.000Z',
        createdAt: '2026-11-10T12:01:00.000Z',
      },
    };

    const next = applySyncMutations(base, [mutation, mutation]);
    expect(next.accounts.find((a) => a.id === 'account-bank')!.balanceMinor).toBe(
      initialBankBalance - 5000,
    );
    expect(next.transactions.filter((t) => t.id === 'tx-dup-1')).toHaveLength(1);
  });

  it('sets, clears, and ignores non-EXPENSE category budget caps and computes MoM trends', () => {
    const base = createInitialSyncDataState(new Date('2026-01-15T12:00:00.000Z'));
    const expenseCat = base.categories.find((c) => c.type === 'EXPENSE')!;
    const incomeCat = base.categories.find((c) => c.type === 'INCOME')!;

    const withCap = applySyncMutations(base, [
      {
        opId: 'op-cap-1',
        clientTimestamp: '2026-01-15T12:00:00.000Z',
        type: 'category.updateBudget',
        categoryId: expenseCat.id,
        monthlyBudgetMinor: 100_000,
      },
      {
        opId: 'op-cap-inc',
        clientTimestamp: '2026-01-15T12:00:00.000Z',
        type: 'category.updateBudget',
        categoryId: incomeCat.id,
        monthlyBudgetMinor: 50_000,
      },
    ]);

    expect(
      withCap.categories.find((c) => c.id === expenseCat.id)?.monthlyBudgetMinor,
    ).toBe(100_000);
    expect(
      withCap.categories.find((c) => c.id === incomeCat.id)?.monthlyBudgetMinor,
    ).toBeUndefined();

    const withTx = applySyncMutations(withCap, [
      {
        opId: 'op-jan',
        clientTimestamp: '2026-01-10T12:00:00.000Z',
        type: 'transaction.create',
        transaction: {
          id: 'tx-jan-1',
          type: 'EXPENSE',
          amountMinor: 120_000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          categoryId: expenseCat.id,
          occurredAt: '2026-01-10T12:00:00.000Z',
          createdAt: '2026-01-10T12:00:00.000Z',
        },
      },
      {
        opId: 'op-dec',
        clientTimestamp: '2025-12-20T12:00:00.000Z',
        type: 'transaction.create',
        transaction: {
          id: 'tx-dec-1',
          type: 'EXPENSE',
          amountMinor: 80_000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          categoryId: expenseCat.id,
          occurredAt: '2025-12-20T12:00:00.000Z',
          createdAt: '2025-12-20T12:00:00.000Z',
        },
      },
    ]);

    const metrics = computeDashboardMetrics({
      transactions: withTx.transactions,
      accounts: withTx.accounts,
      categories: withTx.categories,
      period: 'THIS_MONTH',
      monthlyBudgetMinor: 250_000,
      now: new Date('2026-01-15T12:00:00.000Z'),
    });
    const spendRow = metrics.categoryBreakdown.find((r) => r.categoryId === expenseCat.id)!;
    expect(spendRow.budgetMinor).toBe(100_000);
    expect(spendRow.remainingMinor).toBe(-20_000);
    expect(spendRow.utilizationPercent).toBe(120);
    expect(spendRow.isOverBudget).toBe(true);

    // Jan 2026 compares cleanly against Dec 2025 (year rollover)
    const mom = computeMonthOverMonthSummary({
      transactions: withTx.transactions,
      categories: withTx.categories,
      now: new Date('2026-01-15T12:00:00.000Z'),
    });
    expect(mom.currentPeriod).toBe('2026-01');
    expect(mom.previousPeriod).toBe('2025-12');
    expect(mom.currentExpenseMinor).toBe(120_000);
    expect(mom.previousExpenseMinor).toBe(80_000);
    expect(mom.expenseDeltaMinor).toBe(40_000);
    expect(mom.expenseDeltaPercent).toBe(50);
    expect(mom.direction).toBe('up');
    expect(mom.topMovers[0]?.deltaMinor).toBe(40_000);

    // Clearing cap removes monthlyBudgetMinor
    const cleared = applySyncMutations(withCap, [
      {
        opId: 'op-cap-clear',
        clientTimestamp: '2026-01-15T12:05:00.000Z',
        type: 'category.updateBudget',
        categoryId: expenseCat.id,
        monthlyBudgetMinor: null,
      },
    ]);
    expect(
      cleared.categories.find((c) => c.id === expenseCat.id)?.monthlyBudgetMinor,
    ).toBeUndefined();
  });

  it('handles transfers, updates, and deletes accurately in minor units', () => {
    const base = createInitialSyncDataState(new Date('2026-11-10T12:00:00.000Z'));
    const bank0 = base.accounts.find((a) => a.id === 'account-bank')!.balanceMinor;
    const savings0 = base.accounts.find((a) => a.id === 'account-savings')!.balanceMinor;

    const transferred = applySyncMutations(base, [
      {
        opId: 'op-tr-1',
        clientTimestamp: '2026-11-10T12:05:00.000Z',
        type: 'transaction.create',
        transaction: {
          id: 'tx-tr-1',
          type: 'TRANSFER',
          amountMinor: 10000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          toAccountId: 'account-savings',
          occurredAt: '2026-11-10T12:05:00.000Z',
          createdAt: '2026-11-10T12:05:00.000Z',
        },
      },
      {
        opId: 'op-tr-2',
        clientTimestamp: '2026-11-10T12:06:00.000Z',
        type: 'transaction.update',
        input: {
          id: 'tx-tr-1',
          type: 'TRANSFER',
          amountMinor: 25000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          toAccountId: 'account-savings',
          occurredAt: '2026-11-10T12:05:00.000Z',
        },
      },
    ]);

    expect(transferred.accounts.find((a) => a.id === 'account-bank')!.balanceMinor).toBe(
      bank0 - 25000,
    );
    expect(transferred.accounts.find((a) => a.id === 'account-savings')!.balanceMinor).toBe(
      savings0 + 25000,
    );

    const deleted = applySyncMutations(transferred, [
      {
        opId: 'op-tr-3',
        clientTimestamp: '2026-11-10T12:07:00.000Z',
        type: 'transaction.delete',
        id: 'tx-tr-1',
      },
    ]);

    expect(deleted.accounts.find((a) => a.id === 'account-bank')!.balanceMinor).toBe(bank0);
    expect(deleted.accounts.find((a) => a.id === 'account-savings')!.balanceMinor).toBe(
      savings0,
    );
  });

  it('handles commitment pay/unpay and direct account.setBalance', () => {
    const base = createInitialSyncDataState(new Date('2026-11-10T12:00:00.000Z'));
    const bank0 = base.accounts.find((a) => a.id === 'account-bank')!.balanceMinor;

    const afterPay = applySyncMutations(base, [
      {
        opId: 'op-inst-upsert',
        clientTimestamp: '2026-11-10T12:10:00.000Z',
        type: 'commitment.upsert',
        commitment: {
          id: 'inst-1',
          name: 'Phone Loan',
          kind: 'LOAN',
          amountMinor: 10000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          categoryId: 'cat-loans',
          frequency: 'MONTHLY',
          dueDay: 15,
          nextDueDate: '2026-11-15',
          isAutoPaid: false,
          isActive: true,
          totalInstallments: 2,
          paidInstallments: 0,
          advanceCreditMinor: 0,
        },
      },
      {
        opId: 'op-inst-pay',
        clientTimestamp: '2026-11-10T12:11:00.000Z',
        type: 'commitment.pay',
        commitmentId: 'inst-1',
        transactionId: 'tx-inst-1',
        paidAtIso: '2026-11-10T12:11:00.000Z',
      },
    ]);

    const paidInst = afterPay.recurringCommitments.find((c) => c.id === 'inst-1')!;
    expect(paidInst.paidInstallments).toBe(1);
    expect(paidInst.nextDueDate).toBe('2026-12-15');
    expect(afterPay.accounts.find((a) => a.id === 'account-bank')!.balanceMinor).toBe(
      bank0 - 10000,
    );

    const afterUnpay = applySyncMutations(afterPay, [
      {
        opId: 'op-inst-unpay',
        clientTimestamp: '2026-11-10T12:12:00.000Z',
        type: 'commitment.unpay',
        commitmentId: 'inst-1',
      },
      {
        opId: 'op-set-cash',
        clientTimestamp: '2026-11-10T12:14:00.000Z',
        type: 'account.setBalance',
        accountId: 'account-cash',
        balanceMinor: 20000,
      },
    ]);
    const unpaidInst = afterUnpay.recurringCommitments.find((c) => c.id === 'inst-1')!;
    expect(unpaidInst.paidInstallments).toBe(0);
    expect(unpaidInst.lastPaidPeriod).toBeUndefined();
    expect(unpaidInst.lastPaidTransactionId).toBeUndefined();
    expect(unpaidInst.nextDueDate).toBe('2026-11-15');
    expect(afterUnpay.transactions.some((t) => t.id === 'tx-inst-1')).toBe(false);
    expect(afterUnpay.accounts.find((a) => a.id === 'account-bank')!.balanceMinor).toBe(bank0);
    expect(afterUnpay.accounts.find((a) => a.id === 'account-cash')!.balanceMinor).toBe(20000);
  });

  it('rewinds nextDueDate on commitment.unpay when previousNextDueDate is absent and preserves final-payoff date', () => {
    const base = createInitialSyncDataState(new Date('2026-11-27T12:00:00.000Z'));

    const withCommitments = applySyncMutations(base, [
      {
        opId: 'op-imported-loan',
        clientTimestamp: '2026-11-27T12:00:00.000Z',
        type: 'commitment.upsert',
        commitment: {
          id: 'inst-imported',
          name: 'JBL Partybox',
          kind: 'LOAN',
          amountMinor: 250000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          categoryId: 'cat-loans',
          frequency: 'MONTHLY',
          dueDay: 25,
          nextDueDate: '2026-12-25',
          isAutoPaid: false,
          isActive: true,
          totalInstallments: 6,
          paidInstallments: 2,
          advanceCreditMinor: 0,
          lastPaidPeriod: '2026-11',
        },
      },
      {
        opId: 'op-final-loan',
        clientTimestamp: '2026-11-27T12:00:01.000Z',
        type: 'commitment.upsert',
        commitment: {
          id: 'inst-final',
          name: 'Final Payoff Loan',
          kind: 'LOAN',
          amountMinor: 100000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          categoryId: 'cat-loans',
          frequency: 'MONTHLY',
          dueDay: 25,
          nextDueDate: '2026-11-25',
          isAutoPaid: false,
          isActive: false,
          totalInstallments: 3,
          paidInstallments: 3,
          advanceCreditMinor: 0,
          lastPaidPeriod: '2026-11',
        },
      },
    ]);

    const afterUnpay = applySyncMutations(withCommitments, [
      {
        opId: 'op-unpay-imported',
        clientTimestamp: '2026-11-27T12:01:00.000Z',
        type: 'commitment.unpay',
        commitmentId: 'inst-imported',
      },
      {
        opId: 'op-unpay-final',
        clientTimestamp: '2026-11-27T12:01:01.000Z',
        type: 'commitment.unpay',
        commitmentId: 'inst-final',
      },
    ]);

    const unpaidImported = afterUnpay.recurringCommitments.find((c) => c.id === 'inst-imported')!;
    expect(unpaidImported.paidInstallments).toBe(1);
    expect(unpaidImported.lastPaidPeriod).toBeUndefined();
    expect(unpaidImported.nextDueDate).toBe('2026-11-25');

    const dueStatus = getCommitmentDueStatus(unpaidImported, new Date(2026, 10, 27, 12));
    expect(dueStatus.isPaid).toBe(false);
    expect(dueStatus.isDueThisMonth).toBe(true);
    expect(dueStatus.isOverdue).toBe(true);

    const unpaidFinal = afterUnpay.recurringCommitments.find((c) => c.id === 'inst-final')!;
    expect(unpaidFinal.isActive).toBe(true);
    expect(unpaidFinal.paidInstallments).toBe(2);
    expect(unpaidFinal.lastPaidPeriod).toBeUndefined();
    expect(unpaidFinal.nextDueDate).toBe('2026-11-25');

    expect(rewindNextDueDate('2026-03-31', 'MONTHLY', 31)).toBe('2026-02-28');
    expect(rewindNextDueDate('2026-02-28', 'MONTHLY', 31)).toBe('2026-01-31');
  });

  it('supports multi-cycle advance pay, payoff clamping, and multi-cycle undo on commitments', () => {
    const base = createInitialSyncDataState(new Date('2026-11-10T12:00:00.000Z'));
    const prepared = applySyncMutations(base, [
      {
        opId: 'op-bank-adv',
        clientTimestamp: '2026-11-10T12:00:00.000Z',
        type: 'account.setBalance',
        accountId: 'account-bank',
        balanceMinor: 5_000_000,
      },
      {
        opId: 'op-loan-adv',
        clientTimestamp: '2026-11-10T12:01:00.000Z',
        type: 'commitment.upsert',
        commitment: {
          id: 'loan-adv',
          name: 'Laptop Loan',
          kind: 'LOAN',
          amountMinor: 200_000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          categoryId: 'cat-loans',
          frequency: 'MONTHLY',
          dueDay: 15,
          nextDueDate: '2026-11-15',
          isAutoPaid: false,
          isActive: true,
          totalInstallments: 6,
          paidInstallments: 1,
          advanceCreditMinor: 0,
          lastPaidPeriod: '2026-10',
        },
      },
      {
        opId: 'op-bill-adv',
        clientTimestamp: '2026-11-10T12:02:00.000Z',
        type: 'commitment.upsert',
        commitment: {
          id: 'bill-adv',
          name: 'Association Dues',
          kind: 'BILL',
          amountMinor: 150_000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          categoryId: 'cat-dues',
          frequency: 'MONTHLY',
          dueDay: 10,
          nextDueDate: '2026-12-10',
          isAutoPaid: false,
          isActive: true,
          paidInstallments: 0,
          advanceCreditMinor: 0,
          lastPaidPeriod: '2026-11',
        },
      },
    ]);

    // Pay 3 cycles at once on unpaid loan (Nov + Dec + Jan -> paid thru 2027-01, nextDueDate 2027-02-15)
    // and advance pay 2 cycles on already-paid bill (Dec + Jan -> paid thru 2027-01, nextDueDate 2027-02-10)
    const afterAdvance = applySyncMutations(prepared, [
      {
        opId: 'op-pay-loan-3',
        clientTimestamp: '2026-11-10T12:05:00.000Z',
        type: 'commitment.pay',
        commitmentId: 'loan-adv',
        transactionId: 'tx-loan-adv-3',
        paidAtIso: '2026-11-10T12:05:00.000Z',
        periodMonth: '2026-11',
        cyclesCount: 3,
        isAdvancePayment: true,
      },
      {
        opId: 'op-pay-bill-2',
        clientTimestamp: '2026-11-10T12:06:00.000Z',
        type: 'commitment.pay',
        commitmentId: 'bill-adv',
        transactionId: 'tx-bill-adv-2',
        paidAtIso: '2026-11-10T12:06:00.000Z',
        periodMonth: '2026-11',
        cyclesCount: 2,
        isAdvancePayment: true,
      },
    ]);

    const loanAfter = afterAdvance.recurringCommitments.find((c) => c.id === 'loan-adv')!;
    expect(loanAfter.paidInstallments).toBe(4);
    expect(loanAfter.lastPaidPeriod).toBe('2027-01');
    expect(loanAfter.previousLastPaidPeriod).toBe('2026-10');
    expect(loanAfter.lastPaidCycles).toBe(3);
    expect(loanAfter.nextDueDate).toBe('2027-02-15');
    expect(loanAfter.isActive).toBe(true);
    expect(afterAdvance.transactions.find((t) => t.id === 'tx-loan-adv-3')!.amountMinor).toBe(
      600_000,
    );

    const billAfter = afterAdvance.recurringCommitments.find((c) => c.id === 'bill-adv')!;
    expect(billAfter.lastPaidPeriod).toBe('2027-01');
    expect(billAfter.previousLastPaidPeriod).toBe('2026-11');
    expect(billAfter.lastPaidCycles).toBe(2);
    expect(billAfter.nextDueDate).toBe('2027-02-10');
    expect(afterAdvance.transactions.find((t) => t.id === 'tx-bill-adv-2')!.amountMinor).toBe(
      300_000,
    );
    expect(afterAdvance.accounts.find((a) => a.id === 'account-bank')!.balanceMinor).toBe(
      4_100_000,
    );

    // Undo the 2-cycle advance pay on bill restores previousLastPaidPeriod ('2026-11') & nextDueDate ('2026-12-10')
    const afterUndoBill = applySyncMutations(afterAdvance, [
      {
        opId: 'op-unpay-bill-adv',
        clientTimestamp: '2026-11-10T12:07:00.000Z',
        type: 'commitment.unpay',
        commitmentId: 'bill-adv',
      },
    ]);
    const billUndone = afterUndoBill.recurringCommitments.find((c) => c.id === 'bill-adv')!;
    expect(billUndone.lastPaidPeriod).toBe('2026-11');
    expect(billUndone.nextDueDate).toBe('2026-12-10');
    expect(afterUndoBill.accounts.find((a) => a.id === 'account-bank')!.balanceMinor).toBe(
      4_400_000,
    );

    // Paying more cycles than remaining clamps to remaining (2 left) and marks loan paid off
    const afterPayoff = applySyncMutations(afterUndoBill, [
      {
        opId: 'op-payoff-loan',
        clientTimestamp: '2026-11-10T12:08:00.000Z',
        type: 'commitment.pay',
        commitmentId: 'loan-adv',
        transactionId: 'tx-loan-payoff',
        paidAtIso: '2026-11-10T12:08:00.000Z',
        periodMonth: '2026-11',
        cyclesCount: 10,
        isAdvancePayment: true,
      },
    ]);
    const loanPaidOff = afterPayoff.recurringCommitments.find((c) => c.id === 'loan-adv')!;
    expect(loanPaidOff.paidInstallments).toBe(6);
    expect(loanPaidOff.isActive).toBe(false);
    expect(loanPaidOff.lastPaidCycles).toBe(2);
    expect(afterPayoff.transactions.find((t) => t.id === 'tx-loan-payoff')!.amountMinor).toBe(
      400_000,
    );
  });

  it('supports backup overwrite and merge', () => {
    const base = createInitialSyncDataState(new Date('2026-11-10T12:00:00.000Z'));
    const customAccount = {
      id: 'account-gcash',
      name: 'GCash',
      accountType: 'E_WALLET' as const,
      icon: '📱',
      color: '#1E6F4E',
      currency: DEFAULT_CURRENCY,
      balanceMinor: 50000,
    };

    const merged = applySyncMutations(base, [
      {
        opId: 'op-backup-merge',
        clientTimestamp: '2026-11-10T12:20:00.000Z',
        type: 'backup.import',
        mode: 'merge',
        envelope: {
          version: 1,
          exportedAt: '2026-11-10T12:20:00.000Z',
          data: {
            accounts: [customAccount],
            categories: [],
            transactions: [],
            recurringCommitments: [],
          },
        },
      },
    ]);

    expect(merged.accounts.some((a) => a.id === 'account-gcash')).toBe(true);
    expect(merged.accounts.some((a) => a.id === 'account-bank')).toBe(true);

    const overwritten = applySyncMutations(merged, [
      {
        opId: 'op-backup-overwrite',
        clientTimestamp: '2026-11-10T12:21:00.000Z',
        type: 'backup.import',
        mode: 'overwrite',
        envelope: {
          version: 1,
          exportedAt: '2026-11-10T12:21:00.000Z',
          data: {
            accounts: [customAccount],
            categories: base.categories,
            transactions: [],
            recurringCommitments: [],
          },
        },
      },
    ]);

    expect(overwritten.accounts).toEqual([customAccount]);
    expect(overwritten.transactions).toEqual([]);
  });

  it('preserves concurrent balance on metadata update and enforces account deletion guards', () => {
    const base = createInitialSyncDataState(new Date('2026-11-10T12:00:00.000Z'));

    const state = applySyncMutations(base, [
      {
        opId: 'op-expense-concurrent',
        clientTimestamp: '2026-11-10T12:01:00.000Z',
        type: 'transaction.create',
        transaction: {
          id: 'tx-concurrent',
          type: 'EXPENSE',
          amountMinor: 5000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          categoryId: 'cat-daily-living',
          occurredAt: '2026-11-10T12:01:00.000Z',
          createdAt: '2026-11-10T12:01:00.000Z',
        },
      },
      {
        opId: 'op-meta-rename',
        clientTimestamp: '2026-11-10T12:02:00.000Z',
        type: 'account.updateMetadata',
        account: {
          id: 'account-bank',
          name: 'Primary Checking',
          accountType: 'BANK',
          icon: '🏦',
          color: '#1B4332',
          currency: DEFAULT_CURRENCY,
        },
      },
      {
        opId: 'op-del-blocked',
        clientTimestamp: '2026-11-10T12:03:00.000Z',
        type: 'account.delete',
        id: 'account-bank',
      },
    ]);

    const bank = state.accounts.find((a) => a.id === 'account-bank')!;
    expect(bank.name).toBe('Primary Checking');
    expect(bank.balanceMinor).toBe(-5000);
    expect(
      formatAccountLinkedErrorMessage(getAccountLinkedRecords(state, 'account-bank')),
    ).toContain('1 transaction (1 expense)');

    const oversizedPush = syncPushRequestSchema.safeParse({
      lastKnownRevision: 1,
      mutations: [1, 2, 3].map((i) => ({
        opId: `op-imp-${i}`,
        clientTimestamp: '2026-11-10T12:04:00.000Z',
        type: 'backup.import',
        mode: 'merge',
        envelope: {
          version: 1,
          exportedAt: '2026-11-10T12:04:00.000Z',
          data: {
            accounts: [],
            categories: [],
            transactions: [],
            recurringCommitments: [],
          },
        },
      })),
    });
    expect(oversizedPush.success).toBe(false);
  });

  it('clears account payment metadata and commitment payment/advance state on transactions.clearAll', () => {
    const base = createInitialSyncDataState(new Date('2026-11-10T12:00:00.000Z'));
    const seeded = applySyncMutations(base, [
      {
        opId: 'op-seed-cc',
        clientTimestamp: '2026-11-10T12:00:00.000Z',
        type: 'account.upsert',
        account: {
          id: 'account-cc',
          name: 'Test Card',
          accountType: 'CREDIT_CARD',
          icon: '💳',
          color: '#2C5F6E',
          currency: DEFAULT_CURRENCY,
          balanceMinor: -50000,
          dueDay: 15,
          paidThroughPeriod: '2026-12',
          previousPaidThroughPeriod: '2026-11',
          lastPaymentTransactionId: 'tx-pay-1',
          lastPaymentInstallmentTxPrefix: 'tx-inst-1',
        },
      },
      {
        opId: 'op-seed-comm',
        clientTimestamp: '2026-11-10T12:00:01.000Z',
        type: 'commitment.upsert',
        commitment: {
          id: 'rc-helper',
          name: 'Helper',
          kind: 'BILL',
          amountMinor: 200000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          categoryId: 'cat-dues',
          frequency: 'BIWEEKLY',
          dueDay: 12,
          isAutoPaid: false,
          isActive: true,
          paidInstallments: 2,
          lastPaidPeriod: '2026-12',
          previousLastPaidPeriod: '2026-11',
          lastPaidCycles: 1,
          lastPaidTransactionId: 'tx-pay-2',
          advanceCreditMinor: 50000,
          previousAdvanceCreditMinor: 25000,
          lastAdvanceTransactionId: 'tx-adv-1',
          lastAdvanceAmountMinor: 25000,
        },
      },
    ]);

    const cleared = applySyncMutations(seeded, [
      {
        opId: 'op-clear-all',
        clientTimestamp: '2026-11-10T12:05:00.000Z',
        type: 'transactions.clearAll',
      },
    ]);

    const cc = cleared.accounts.find((a) => a.id === 'account-cc')!;
    expect(cc.balanceMinor).toBe(0);
    expect(cc.paidThroughPeriod).toBeUndefined();
    expect(cc.previousPaidThroughPeriod).toBeUndefined();
    expect(cc.lastPaymentTransactionId).toBeUndefined();
    expect(cc.lastPaymentInstallmentTxPrefix).toBeUndefined();

    const rc = cleared.recurringCommitments.find((c) => c.id === 'rc-helper')!;
    expect(rc.paidInstallments).toBe(0);
    expect(rc.advanceCreditMinor).toBe(0);
    expect(rc.lastPaidPeriod).toBeUndefined();
    expect(rc.previousLastPaidPeriod).toBeUndefined();
    expect(rc.lastPaidCycles).toBeUndefined();
    expect(rc.lastPaidTransactionId).toBeUndefined();
    expect(rc.previousAdvanceCreditMinor).toBeUndefined();
    expect(rc.lastAdvanceTransactionId).toBeUndefined();
    expect(rc.lastAdvanceAmountMinor).toBeUndefined();
  });

  it('throws MoneyRangeError instead of silently clamping when balance overflows MAX_SAFE_MONEY_MINOR', () => {
    const base = createInitialSyncDataState(new Date('2026-11-10T12:00:00.000Z'));
    const seeded = applySyncMutations(base, [
      {
        opId: 'op-seed-big',
        clientTimestamp: '2026-11-10T12:00:00.000Z',
        type: 'account.setBalance',
        accountId: 'account-bank',
        balanceMinor: MAX_SAFE_MONEY_MINOR,
      },
    ]);

    expect(() =>
      applySyncMutations(seeded, [
        {
          opId: 'op-overflow',
          clientTimestamp: '2026-11-10T12:01:00.000Z',
          type: 'transaction.create',
          transaction: {
            id: 'tx-overflow',
            type: 'INCOME',
            amountMinor: 100,
            currency: DEFAULT_CURRENCY,
            accountId: 'account-bank',
            categoryId: 'cat-salary',
            occurredAt: '2026-11-10T12:01:00.000Z',
            createdAt: '2026-11-10T12:01:00.000Z',
          },
        },
      ]),
    ).toThrowError(MoneyRangeError);
  });

  it('blocks direct transaction.update and transaction.delete on linked obligation and installment card payments', () => {
    const base = createInitialSyncDataState(new Date('2026-11-10T12:00:00.000Z'));
    const seeded = applySyncMutations(base, [
      {
        opId: 'op-inst-upsert',
        clientTimestamp: '2026-11-10T12:00:00.000Z',
        type: 'commitment.upsert',
        commitment: {
          id: 'rc-loan-guard',
          name: 'Bike Loan',
          kind: 'LOAN',
          amountMinor: 15_000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          categoryId: 'cat-loans',
          frequency: 'MONTHLY',
          dueDay: 15,
          nextDueDate: '2026-11-15',
          isAutoPaid: false,
          isActive: true,
          totalInstallments: 6,
          paidInstallments: 0,
          advanceCreditMinor: 0,
        },
      },
      {
        opId: 'op-inst-pay',
        clientTimestamp: '2026-11-10T12:01:00.000Z',
        type: 'commitment.pay',
        commitmentId: 'rc-loan-guard',
        transactionId: 'tx-loan-guard-1',
        paidAtIso: '2026-11-10T12:01:00.000Z',
      },
      {
        opId: 'op-cc-pay-setup',
        clientTimestamp: '2026-11-10T12:02:00.000Z',
        type: 'account.upsert',
        account: {
          id: 'account-card-guard',
          name: 'Guard Card',
          accountType: 'CREDIT_CARD',
          icon: '💳',
          color: '#2C5F6E',
          currency: DEFAULT_CURRENCY,
          balanceMinor: 0,
          lastPaymentTransactionId: 'tx-cc-pay-guard',
          lastPaymentInstallmentTxPrefix: 'tx-cc-inst-guard-',
        },
      },
      {
        opId: 'op-cc-pay-tx',
        clientTimestamp: '2026-11-10T12:03:00.000Z',
        type: 'transaction.create',
        transaction: {
          id: 'tx-cc-pay-guard',
          type: 'TRANSFER',
          amountMinor: 5_000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          toAccountId: 'account-card-guard',
          occurredAt: '2026-11-10T12:03:00.000Z',
          createdAt: '2026-11-10T12:03:00.000Z',
        },
      },
    ]);

    const afterBlocked = applySyncMutations(seeded, [
      {
        opId: 'op-block-loan-edit',
        clientTimestamp: '2026-11-10T12:05:00.000Z',
        type: 'transaction.update',
        input: {
          id: 'tx-loan-guard-1',
          type: 'EXPENSE',
          amountMinor: 1,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          categoryId: 'cat-loans',
          occurredAt: '2026-11-10T12:01:00.000Z',
        },
      },
      {
        opId: 'op-block-loan-del',
        clientTimestamp: '2026-11-10T12:06:00.000Z',
        type: 'transaction.delete',
        id: 'tx-loan-guard-1',
      },
      {
        opId: 'op-block-cc-del',
        clientTimestamp: '2026-11-10T12:07:00.000Z',
        type: 'transaction.delete',
        id: 'tx-cc-pay-guard',
      },
    ]);

    expect(afterBlocked.transactions.find((t) => t.id === 'tx-loan-guard-1')?.amountMinor).toBe(
      15_000,
    );
    expect(afterBlocked.transactions.find((t) => t.id === 'tx-cc-pay-guard')?.amountMinor).toBe(
      5_000,
    );
    expect(
      afterBlocked.accounts.find((a) => a.id === 'account-card-guard')?.lastPaymentTransactionId,
    ).toBe('tx-cc-pay-guard');
  });
});
