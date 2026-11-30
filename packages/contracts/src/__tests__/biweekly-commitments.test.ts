import { describe, expect, it } from 'vitest';
import {
  applySyncMutation,
  applySyncMutations,
  computeDebtOverview,
  computeMonthlySalaryPlan,
  computeSafeToSpend,
  createInitialSyncDataState,
  DEFAULT_CURRENCY,
  getCommitmentDueStatus,
  getRemainingCommitmentDueDatesInMonth,
  isCommitmentPaidForPeriod,
  recurringCommitmentSchema,
  summarizeMonthlyPayables,
  type RecurringCommitment,
  type SyncDataState,
} from '../index';

function createHelperCommitment(
  overrides: Partial<RecurringCommitment> = {},
): RecurringCommitment {
  return recurringCommitmentSchema.parse({
    id: 'commitment-helper',
    name: 'Helper',
    kind: 'BILL',
    amountMinor: 200_000,
    currency: DEFAULT_CURRENCY,
    accountId: 'account-bank',
    categoryId: 'cat-dues',
    frequency: 'BIWEEKLY',
    dueDay: 12,
    nextDueDate: '2026-12-12',
    isAutoPaid: false,
    isActive: true,
    ...overrides,
  });
}

function createStateWithCommitment(commitment: RecurringCommitment): SyncDataState {
  const base = createInitialSyncDataState(new Date('2026-11-30T12:00:00.000Z'));
  return applySyncMutations(base, [
    {
      opId: 'op-set-bank',
      clientTimestamp: '2026-11-30T12:00:00.000Z',
      type: 'account.setBalance',
      accountId: 'account-bank',
      balanceMinor: 2_000_000,
    },
    {
      opId: 'op-upsert-commitment',
      clientTimestamp: '2026-11-30T12:00:01.000Z',
      type: 'commitment.upsert',
      commitment,
    },
  ]);
}

describe('Biweekly & Weekly Commitments', () => {
  it('excludes a biweekly commitment before its start month (2026-11-30)', () => {
    const helper = createHelperCommitment();
    const nov30 = new Date(2026, 10, 30, 12, 0, 0, 0);

    const status = getCommitmentDueStatus(helper, nov30);
    expect(status.state).toBe('FUTURE_MONTH');
    expect(status.isDueThisMonth).toBe(false);
    expect(getRemainingCommitmentDueDatesInMonth(helper, nov30)).toEqual([]);

    const salaryPlan = computeMonthlySalaryPlan({
      periodMonth: '2026-11',
      basis: 'EXPECTED',
      incomeSources: [],
      transactions: [],
      recurringCommitments: [helper],
    });
    expect(salaryPlan.totalScheduledBillsMinor).toBe(0);
  });

  it('counts both December occurrences on 2026-12-01 across status, debt overview, salary plan, and payables', () => {
    const helper = createHelperCommitment();
    const state = createStateWithCommitment(helper);
    const dec01 = new Date(2026, 11, 1, 12, 0, 0, 0);

    const status = getCommitmentDueStatus(helper, dec01);
    expect(status.state).toBe('UPCOMING_THIS_MONTH');
    expect(status.isDueThisMonth).toBe(true);

    expect(getRemainingCommitmentDueDatesInMonth(helper, dec01)).toEqual([
      '2026-12-12',
      '2026-12-26',
    ]);

    const overviewPaydayDec15 = computeDebtOverview({
      accounts: state.accounts,
      commitments: [helper],
      nextPaydayDate: '2026-12-15',
      currentDate: dec01,
    });
    expect(overviewPaydayDec15.dueBeforeNextPaydayMinor).toBe(200_000);
    expect(overviewPaydayDec15.dueLaterThisMonthMinor).toBe(200_000);
    expect(overviewPaydayDec15.dueBeforeNextPaydayCount).toBe(1);

    const overviewPaydayDec30 = computeDebtOverview({
      accounts: state.accounts,
      commitments: [helper],
      nextPaydayDate: '2026-12-30',
      currentDate: dec01,
    });
    expect(overviewPaydayDec30.dueBeforeNextPaydayMinor).toBe(400_000);
    expect(overviewPaydayDec30.dueLaterThisMonthMinor).toBe(0);
    expect(overviewPaydayDec30.dueBeforeNextPaydayCount).toBe(1);

    const salaryPlan = computeMonthlySalaryPlan({
      periodMonth: '2026-12',
      basis: 'EXPECTED',
      incomeSources: [],
      transactions: [],
      recurringCommitments: [helper],
    });
    expect(salaryPlan.totalScheduledBillsMinor).toBe(400_000);

    const payables = summarizeMonthlyPayables([helper], dec01);
    expect(payables.remainingMinor).toBe(400_000);
    expect(payables.paidMinor).toBe(0);
    expect(payables.paidPercent).toBe(0);
  });

  it('handles paying Dec 12 (1st cycle) and Dec 26 (2nd cycle) sequentially without advance flag', () => {
    const helper = createHelperCommitment();
    const initialState = createStateWithCommitment(helper);

    // 1st cycle: Dec 12
    const afterFirstPay = applySyncMutation(initialState, {
      opId: 'op-pay-dec12',
      clientTimestamp: '2026-12-12T12:00:00.000Z',
      type: 'commitment.pay',
      commitmentId: helper.id,
      transactionId: 'tx-helper-dec12',
      paidAtIso: '2026-12-12T12:00:00.000Z',
      periodMonth: '2026-12',
      cyclesCount: 1,
      isAdvancePayment: false,
    });

    const updatedAfterFirst = afterFirstPay.recurringCommitments.find(
      (c) => c.id === helper.id,
    )!;
    expect(updatedAfterFirst.nextDueDate).toBe('2026-12-26');
    expect(updatedAfterFirst.previousNextDueDate).toBe('2026-12-12');
    expect(updatedAfterFirst.lastPaidPeriod).toBe('2026-12');
    expect(isCommitmentPaidForPeriod(updatedAfterFirst, '2026-12')).toBe(false);

    const dec12 = new Date(2026, 11, 12, 12, 0, 0, 0);
    const statusAfterFirst = getCommitmentDueStatus(updatedAfterFirst, dec12);
    expect(statusAfterFirst.state).toBe('UPCOMING_THIS_MONTH');
    expect(statusAfterFirst.isPaid).toBe(false);

    const payablesAfterFirst = summarizeMonthlyPayables([updatedAfterFirst], dec12);
    expect(payablesAfterFirst.paidMinor).toBe(200_000);
    expect(payablesAfterFirst.remainingMinor).toBe(200_000);
    expect(payablesAfterFirst.paidPercent).toBe(50);

    // 2nd cycle: Dec 26 (non-advance, succeeds despite lastPaidPeriod === '2026-12')
    const afterSecondPay = applySyncMutation(afterFirstPay, {
      opId: 'op-pay-dec26',
      clientTimestamp: '2026-12-26T12:00:00.000Z',
      type: 'commitment.pay',
      commitmentId: helper.id,
      transactionId: 'tx-helper-dec26',
      paidAtIso: '2026-12-26T12:00:00.000Z',
      periodMonth: '2026-12',
      cyclesCount: 1,
      isAdvancePayment: false,
    });

    expect(afterSecondPay.transactions.map((t) => t.id)).toContain('tx-helper-dec12');
    expect(afterSecondPay.transactions.map((t) => t.id)).toContain('tx-helper-dec26');
    const dec26Tx = afterSecondPay.transactions.find(
      (t) => t.id === 'tx-helper-dec26',
    )!;
    expect(dec26Tx.type).toBe('EXPENSE');
    expect(dec26Tx.amountMinor).toBe(200_000);

    const updatedAfterSecond = afterSecondPay.recurringCommitments.find(
      (c) => c.id === helper.id,
    )!;
    expect(updatedAfterSecond.nextDueDate).toBe('2027-01-09');
    expect(isCommitmentPaidForPeriod(updatedAfterSecond, '2026-12')).toBe(true);

    const dec26 = new Date(2026, 11, 26, 12, 0, 0, 0);
    const statusAfterSecond = getCommitmentDueStatus(updatedAfterSecond, dec26);
    expect(statusAfterSecond.state).toBe('PAID');
    expect(statusAfterSecond.isPaid).toBe(true);

    const payablesAfterSecond = summarizeMonthlyPayables([updatedAfterSecond], dec26);
    expect(payablesAfterSecond.paidMinor).toBe(400_000);
    expect(payablesAfterSecond.remainingMinor).toBe(0);
    expect(payablesAfterSecond.paidPercent).toBe(100);
  });

  it('reverts the latest biweekly payment on commitment.unpay while keeping earlier payments intact', () => {
    const helper = createHelperCommitment();
    const initialState = createStateWithCommitment(helper);

    const afterFirstPay = applySyncMutation(initialState, {
      opId: 'op-pay-1',
      clientTimestamp: '2026-12-12T12:00:00.000Z',
      type: 'commitment.pay',
      commitmentId: helper.id,
      transactionId: 'tx-helper-dec12',
      paidAtIso: '2026-12-12T12:00:00.000Z',
      periodMonth: '2026-12',
      cyclesCount: 1,
      isAdvancePayment: false,
    });

    const afterSecondPay = applySyncMutation(afterFirstPay, {
      opId: 'op-pay-2',
      clientTimestamp: '2026-12-26T12:00:00.000Z',
      type: 'commitment.pay',
      commitmentId: helper.id,
      transactionId: 'tx-helper-dec26',
      paidAtIso: '2026-12-26T12:00:00.000Z',
      periodMonth: '2026-12',
      cyclesCount: 1,
      isAdvancePayment: false,
    });

    // Undo Dec 26 payment -> restores nextDueDate to 2026-12-26, removes Dec 26 tx, keeps Dec 12 tx
    const afterUndoSecond = applySyncMutation(afterSecondPay, {
      opId: 'op-unpay-2',
      clientTimestamp: '2026-12-26T12:05:00.000Z',
      type: 'commitment.unpay',
      commitmentId: helper.id,
    });
    const commitmentAfterUndoSecond = afterUndoSecond.recurringCommitments.find(
      (c) => c.id === helper.id,
    )!;
    expect(commitmentAfterUndoSecond.nextDueDate).toBe('2026-12-26');
    expect(afterUndoSecond.transactions.map((t) => t.id)).not.toContain('tx-helper-dec26');
    expect(afterUndoSecond.transactions.map((t) => t.id)).toContain('tx-helper-dec12');

    // Undo single Dec 12 payment -> restores nextDueDate to 2026-12-12
    const afterUndoFirst = applySyncMutation(afterFirstPay, {
      opId: 'op-unpay-1',
      clientTimestamp: '2026-12-12T12:05:00.000Z',
      type: 'commitment.unpay',
      commitmentId: helper.id,
    });
    const commitmentAfterUndoFirst = afterUndoFirst.recurringCommitments.find(
      (c) => c.id === helper.id,
    )!;
    expect(commitmentAfterUndoFirst.nextDueDate).toBe('2026-12-12');
    expect(afterUndoFirst.transactions.map((t) => t.id)).not.toContain('tx-helper-dec12');
  });

  it('advances 2 cycles on Dec 12 to 2027-01-09 and marks December paid', () => {
    const helper = createHelperCommitment();
    const initialState = createStateWithCommitment(helper);

    const afterAdv2 = applySyncMutation(initialState, {
      opId: 'op-adv-2',
      clientTimestamp: '2026-12-12T12:00:00.000Z',
      type: 'commitment.pay',
      commitmentId: helper.id,
      transactionId: 'tx-helper-adv2',
      paidAtIso: '2026-12-12T12:00:00.000Z',
      periodMonth: '2026-12',
      cyclesCount: 2,
      isAdvancePayment: true,
    });

    const updated = afterAdv2.recurringCommitments.find((c) => c.id === helper.id)!;
    expect(updated.nextDueDate).toBe('2027-01-09');
    expect(isCommitmentPaidForPeriod(updated, '2026-12')).toBe(true);
  });

  it('advances 3 cycles on Dec 12 to 2027-01-23, paid-ahead in Dec and partially remaining in Jan', () => {
    const helper = createHelperCommitment();
    const initialState = createStateWithCommitment(helper);

    const afterAdv3 = applySyncMutation(initialState, {
      opId: 'op-adv-3',
      clientTimestamp: '2026-12-12T12:00:00.000Z',
      type: 'commitment.pay',
      commitmentId: helper.id,
      transactionId: 'tx-helper-adv3',
      paidAtIso: '2026-12-12T12:00:00.000Z',
      periodMonth: '2026-12',
      cyclesCount: 3,
      isAdvancePayment: true,
    });

    const updated = afterAdv3.recurringCommitments.find((c) => c.id === helper.id)!;
    expect(updated.nextDueDate).toBe('2027-01-23');

    const dec12 = new Date(2026, 11, 12, 12, 0, 0, 0);
    const decStatus = getCommitmentDueStatus(updated, dec12);
    expect(decStatus.isPaid).toBe(true);
    expect(decStatus.isPaidAhead).toBe(true);

    const jan01 = new Date(2027, 0, 1, 12, 0, 0, 0);
    const janStatus = getCommitmentDueStatus(updated, jan01);
    expect(janStatus.isPaid).toBe(false);
    expect(janStatus.state).toBe('UPCOMING_THIS_MONTH');
    expect(getRemainingCommitmentDueDatesInMonth(updated, jan01)).toEqual(['2027-01-23']);

    const janPayables = summarizeMonthlyPayables([updated], jan01);
    expect(janPayables.remainingMinor).toBe(200_000);
  });

  it('counts 3 payments in a 3-payment month (2027-05 starting 2027-05-01)', () => {
    const mayBiweekly = createHelperCommitment({
      id: 'commitment-may-3pay',
      dueDay: 1,
      nextDueDate: '2027-05-01',
    });
    const may01 = new Date(2027, 4, 1, 12, 0, 0, 0);

    expect(getRemainingCommitmentDueDatesInMonth(mayBiweekly, may01)).toEqual([
      '2027-05-01',
      '2027-05-15',
      '2027-05-29',
    ]);

    const salaryPlan = computeMonthlySalaryPlan({
      periodMonth: '2027-05',
      basis: 'EXPECTED',
      incomeSources: [],
      transactions: [],
      recurringCommitments: [mayBiweekly],
    });
    expect(salaryPlan.totalScheduledBillsMinor).toBe(600_000);
  });

  it('handles WEEKLY commitments with 4 December occurrences and +7 day advancement per payment', () => {
    const weeklyBill = createHelperCommitment({
      id: 'commitment-weekly',
      name: 'Weekly Allowance',
      frequency: 'WEEKLY',
      amountMinor: 100_000,
      dueDay: 4,
      nextDueDate: '2026-12-04',
    });
    const dec01 = new Date(2026, 11, 1, 12, 0, 0, 0);

    expect(getRemainingCommitmentDueDatesInMonth(weeklyBill, dec01)).toEqual([
      '2026-12-04',
      '2026-12-11',
      '2026-12-18',
      '2026-12-25',
    ]);

    const payables = summarizeMonthlyPayables([weeklyBill], dec01);
    expect(payables.remainingMinor).toBe(400_000);

    const state = createStateWithCommitment(weeklyBill);
    const afterFirstWeeklyPay = applySyncMutation(state, {
      opId: 'op-weekly-1',
      clientTimestamp: '2026-12-04T12:00:00.000Z',
      type: 'commitment.pay',
      commitmentId: weeklyBill.id,
      transactionId: 'tx-weekly-1',
      paidAtIso: '2026-12-04T12:00:00.000Z',
      periodMonth: '2026-12',
      cyclesCount: 1,
      isAdvancePayment: false,
    });

    const updatedWeekly = afterFirstWeeklyPay.recurringCommitments.find(
      (c) => c.id === weeklyBill.id,
    )!;
    expect(updatedWeekly.nextDueDate).toBe('2026-12-11');
  });
});

describe('Cash Advances (Bale) on Recurring Bills', () => {
  it('tracks a partial cash advance (PHP 500 on Dec 5 against PHP 2,000 Helper due Dec 12) without double-counting', () => {
    const helper = createHelperCommitment();
    const initialState = createStateWithCommitment(helper);
    const dec05 = new Date(2026, 11, 5, 12, 0, 0, 0);

    const safeBefore = computeSafeToSpend({
      accounts: initialState.accounts,
      commitments: initialState.recurringCommitments,
      transactions: initialState.transactions,
      nextPaydayDate: '2026-12-15',
      currentDate: dec05,
    });
    expect(safeBefore.safeToSpendMinor).toBe(1_800_000);

    const afterAdvance = applySyncMutation(initialState, {
      opId: 'op-advance-500',
      clientTimestamp: '2026-12-05T12:00:00.000Z',
      type: 'commitment.advance',
      commitmentId: helper.id,
      transactionId: 'tx-advance-500',
      amountMinor: 50_000,
      occurredAt: '2026-12-05T12:00:00.000Z',
    });

    const bankAfter = afterAdvance.accounts.find((a) => a.id === 'account-bank')!;
    expect(bankAfter.balanceMinor).toBe(1_950_000);

    const advanceTx = afterAdvance.transactions.find((t) => t.id === 'tx-advance-500')!;
    expect(advanceTx.type).toBe('EXPENSE');
    expect(advanceTx.amountMinor).toBe(50_000);
    expect(advanceTx.commitmentId).toBe(helper.id);

    const updatedHelper = afterAdvance.recurringCommitments.find(
      (c) => c.id === helper.id,
    )!;
    expect(updatedHelper.advanceCreditMinor).toBe(50_000);
    expect(updatedHelper.nextDueDate).toBe('2026-12-12');

    const safeAfter = computeSafeToSpend({
      accounts: afterAdvance.accounts,
      commitments: afterAdvance.recurringCommitments,
      transactions: afterAdvance.transactions,
      nextPaydayDate: '2026-12-15',
      currentDate: dec05,
    });
    expect(safeAfter.dueBeforeNextPaydayMinor).toBe(150_000);
    expect(safeAfter.safeToSpendMinor).toBe(safeBefore.safeToSpendMinor);

    const payables = summarizeMonthlyPayables(afterAdvance.recurringCommitments, dec05);
    expect(payables.paidMinor).toBe(50_000);
    expect(payables.remainingMinor).toBe(350_000);
  });

  it('settles Dec 12 with default PHP 500 advance deduction and creates PHP 1,500 cash transaction', () => {
    const helper = createHelperCommitment();
    const initialState = createStateWithCommitment(helper);

    const afterAdvance = applySyncMutation(initialState, {
      opId: 'op-advance-500',
      clientTimestamp: '2026-12-05T12:00:00.000Z',
      type: 'commitment.advance',
      commitmentId: helper.id,
      transactionId: 'tx-advance-500',
      amountMinor: 50_000,
      occurredAt: '2026-12-05T12:00:00.000Z',
    });

    const afterPay = applySyncMutation(afterAdvance, {
      opId: 'op-pay-dec12',
      clientTimestamp: '2026-12-12T12:00:00.000Z',
      type: 'commitment.pay',
      commitmentId: helper.id,
      transactionId: 'tx-pay-dec12',
      paidAtIso: '2026-12-12T12:00:00.000Z',
      periodMonth: '2026-12',
      cyclesCount: 1,
      isAdvancePayment: false,
      advanceAppliedMinor: 50_000,
    });

    const payTx = afterPay.transactions.find((t) => t.id === 'tx-pay-dec12')!;
    expect(payTx.type).toBe('EXPENSE');
    expect(payTx.amountMinor).toBe(150_000);

    const updatedHelper = afterPay.recurringCommitments.find((c) => c.id === helper.id)!;
    expect(updatedHelper.advanceCreditMinor).toBe(0);
    expect(updatedHelper.nextDueDate).toBe('2026-12-26');
  });

  it('handles a large cash advance (PHP 3,000 on Dec 5) with gradual deduction (PHP 500 on Dec 12)', () => {
    const helper = createHelperCommitment();
    const initialState = createStateWithCommitment(helper);
    const dec05 = new Date(2026, 11, 5, 12, 0, 0, 0);

    const afterAdvance = applySyncMutation(initialState, {
      opId: 'op-advance-3000',
      clientTimestamp: '2026-12-05T12:00:00.000Z',
      type: 'commitment.advance',
      commitmentId: helper.id,
      transactionId: 'tx-advance-3000',
      amountMinor: 300_000,
      occurredAt: '2026-12-05T12:00:00.000Z',
    });

    const debtOverview = computeDebtOverview({
      accounts: afterAdvance.accounts,
      commitments: afterAdvance.recurringCommitments,
      transactions: afterAdvance.transactions,
      nextPaydayDate: '2026-12-30',
      currentDate: dec05,
    });
    expect(debtOverview.dueBeforeNextPaydayMinor).toBe(100_000);

    const afterPay = applySyncMutation(afterAdvance, {
      opId: 'op-pay-dec12-gradual',
      clientTimestamp: '2026-12-12T12:00:00.000Z',
      type: 'commitment.pay',
      commitmentId: helper.id,
      transactionId: 'tx-pay-dec12-gradual',
      paidAtIso: '2026-12-12T12:00:00.000Z',
      periodMonth: '2026-12',
      cyclesCount: 1,
      isAdvancePayment: false,
      advanceAppliedMinor: 50_000,
    });

    const payTx = afterPay.transactions.find((t) => t.id === 'tx-pay-dec12-gradual')!;
    expect(payTx.type).toBe('EXPENSE');
    expect(payTx.amountMinor).toBe(150_000);

    const updatedHelper = afterPay.recurringCommitments.find((c) => c.id === helper.id)!;
    expect(updatedHelper.advanceCreditMinor).toBe(250_000);
    expect(updatedHelper.nextDueDate).toBe('2026-12-26');
  });

  it('settles a full cycle from advance credit (PHP 0 cash, no transaction) and restores credit on unpay', () => {
    const helper = createHelperCommitment();
    const initialState = createStateWithCommitment(helper);

    const afterAdvance = applySyncMutation(initialState, {
      opId: 'op-advance-3000',
      clientTimestamp: '2026-12-05T12:00:00.000Z',
      type: 'commitment.advance',
      commitmentId: helper.id,
      transactionId: 'tx-advance-3000',
      amountMinor: 300_000,
      occurredAt: '2026-12-05T12:00:00.000Z',
    });

    const txCountBeforePay = afterAdvance.transactions.length;
    const afterFullCreditPay = applySyncMutation(afterAdvance, {
      opId: 'op-pay-dec12-full-credit',
      clientTimestamp: '2026-12-12T12:00:00.000Z',
      type: 'commitment.pay',
      commitmentId: helper.id,
      transactionId: 'tx-pay-dec12-unused',
      paidAtIso: '2026-12-12T12:00:00.000Z',
      periodMonth: '2026-12',
      cyclesCount: 1,
      isAdvancePayment: false,
      advanceAppliedMinor: 200_000,
    });

    expect(afterFullCreditPay.transactions.length).toBe(txCountBeforePay);
    const updatedAfterPay = afterFullCreditPay.recurringCommitments.find(
      (c) => c.id === helper.id,
    )!;
    expect(updatedAfterPay.advanceCreditMinor).toBe(100_000);
    expect(updatedAfterPay.previousAdvanceCreditMinor).toBe(300_000);
    expect(updatedAfterPay.nextDueDate).toBe('2026-12-26');
    expect(updatedAfterPay.lastPaidTransactionId).toBeUndefined();

    const afterUnpay = applySyncMutation(afterFullCreditPay, {
      opId: 'op-unpay-dec12-full-credit',
      clientTimestamp: '2026-12-12T12:05:00.000Z',
      type: 'commitment.unpay',
      commitmentId: helper.id,
    });

    const restoredHelper = afterUnpay.recurringCommitments.find(
      (c) => c.id === helper.id,
    )!;
    expect(restoredHelper.advanceCreditMinor).toBe(300_000);
    expect(restoredHelper.previousAdvanceCreditMinor).toBeUndefined();
    expect(restoredHelper.nextDueDate).toBe('2026-12-12');
  });

  it('restores account balance and advanceCreditMinor on commitment.undoAdvance and transaction.delete', () => {
    const helper = createHelperCommitment();
    const initialState = createStateWithCommitment(helper);

    const afterFirstAdvance = applySyncMutation(initialState, {
      opId: 'op-advance-undo-1',
      clientTimestamp: '2026-12-05T12:00:00.000Z',
      type: 'commitment.advance',
      commitmentId: helper.id,
      transactionId: 'tx-advance-undo-1',
      amountMinor: 50_000,
      occurredAt: '2026-12-05T12:00:00.000Z',
    });

    const afterUndoAdvance = applySyncMutation(afterFirstAdvance, {
      opId: 'op-undo-advance-1',
      clientTimestamp: '2026-12-05T12:05:00.000Z',
      type: 'commitment.undoAdvance',
      commitmentId: helper.id,
    });

    expect(
      afterUndoAdvance.transactions.some((t) => t.id === 'tx-advance-undo-1'),
    ).toBe(false);
    expect(
      afterUndoAdvance.accounts.find((a) => a.id === 'account-bank')!.balanceMinor,
    ).toBe(2_000_000);
    expect(
      afterUndoAdvance.recurringCommitments.find((c) => c.id === helper.id)!
        .advanceCreditMinor,
    ).toBe(0);

    const afterSecondAdvance = applySyncMutation(afterUndoAdvance, {
      opId: 'op-advance-del-2',
      clientTimestamp: '2026-12-05T12:10:00.000Z',
      type: 'commitment.advance',
      commitmentId: helper.id,
      transactionId: 'tx-advance-del-2',
      amountMinor: 50_000,
      occurredAt: '2026-12-05T12:10:00.000Z',
    });

    const afterTxDelete = applySyncMutation(afterSecondAdvance, {
      opId: 'op-delete-advance-tx-2',
      clientTimestamp: '2026-12-05T12:15:00.000Z',
      type: 'transaction.delete',
      id: 'tx-advance-del-2',
    });

    expect(
      afterTxDelete.transactions.some((t) => t.id === 'tx-advance-del-2'),
    ).toBe(false);
    expect(
      afterTxDelete.accounts.find((a) => a.id === 'account-bank')!.balanceMinor,
    ).toBe(2_000_000);
    expect(
      afterTxDelete.recurringCommitments.find((c) => c.id === helper.id)!
        .advanceCreditMinor,
    ).toBe(0);
  });
});
