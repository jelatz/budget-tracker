import { describe, expect, it } from 'vitest';
import {
  computeFinancialFreedomMetrics,
  type Account,
  type IncomeSource,
  type RecurringCommitment,
} from '../index';

const REAL_ACCOUNTS: Account[] = [
  {
    id: 'account-wise',
    name: 'Wise',
    accountType: 'BANK',
    icon: '🌍',
    color: '#00B9FF',
    currency: 'PHP',
    balanceMinor: 1918754,
  },
  {
    id: 'account-1795524973397-1h9nk',
    name: 'Unionbank Debit',
    accountType: 'BANK',
    icon: '🏦',
    color: '#EA580C',
    currency: 'PHP',
    balanceMinor: 62675,
  },
  {
    id: 'account-unionbank-cc',
    name: 'Unionbank CC',
    accountType: 'CREDIT_CARD',
    icon: '💳',
    color: '#F97316',
    currency: 'PHP',
    balanceMinor: -1210949,
    creditLimitMinor: 4500000,
    monthlyPaymentTargetMinor: 900000,
    statementDay: 20,
    dueDay: 5,
  },
  {
    id: 'account-maribank-debit',
    name: 'Maribank Debit',
    accountType: 'BANK',
    icon: '🏦',
    color: '#0284C7',
    currency: 'PHP',
    balanceMinor: 2805629,
  },
  {
    id: 'account-maribank-cc',
    name: 'Maribank CC',
    accountType: 'CREDIT_CARD',
    icon: '💳',
    color: '#0369A1',
    currency: 'PHP',
    balanceMinor: -460800,
    creditLimitMinor: 4500000,
    dueDay: 4,
  },
  {
    id: 'account-maya-bank',
    name: 'Maya Bank',
    accountType: 'E_WALLET',
    icon: '📱',
    color: '#16A34A',
    currency: 'PHP',
    balanceMinor: 140,
  },
  {
    id: 'account-chinabank',
    name: 'Chinabank',
    accountType: 'BANK',
    icon: '🏦',
    color: '#DC2626',
    currency: 'PHP',
    balanceMinor: 1,
  },
  {
    id: 'account-gcash',
    name: 'GCash',
    accountType: 'E_WALLET',
    icon: '📱',
    color: '#2563EB',
    currency: 'PHP',
    balanceMinor: 175,
  },
  {
    id: 'account-cash-on-hand',
    name: 'Cash',
    accountType: 'CASH',
    icon: '💵',
    color: '#A16207',
    currency: 'PHP',
    balanceMinor: 3000,
  },
];

const REAL_COMMITMENTS: RecurringCommitment[] = [
  { id: 'c1', name: 'House Rent', kind: 'BILL', amountMinor: 500000, currency: 'PHP', accountId: 'account-maribank-debit', categoryId: 'cat-home', frequency: 'MONTHLY', dueDay: 21, nextDueDate: '2027-01-21', isAutoPaid: false, isActive: true, paidInstallments: 0, advanceCreditMinor: 0 },
  { id: 'c2', name: 'Electricity/Water', kind: 'BILL', amountMinor: 300000, currency: 'PHP', accountId: 'account-maribank-debit', categoryId: 'cat-dues', frequency: 'MONTHLY', dueDay: 21, nextDueDate: '2027-01-21', isAutoPaid: false, isActive: true, paidInstallments: 0, advanceCreditMinor: 0 },
  { id: 'c3', name: 'PLDT Internet', kind: 'BILL', amountMinor: 169900, currency: 'PHP', accountId: 'account-unionbank-cc', categoryId: 'cat-subscription', frequency: 'MONTHLY', dueDay: 5, nextDueDate: '2027-02-05', isAutoPaid: false, isActive: true, paidInstallments: 0, advanceCreditMinor: 0 },
  { id: 'c4', name: 'Motorcycle', kind: 'LOAN', amountMinor: 701700, currency: 'PHP', accountId: 'account-maribank-debit', categoryId: 'cat-transportation', frequency: 'MONTHLY', dueDay: 6, nextDueDate: '2027-01-06', isAutoPaid: false, isActive: true, totalInstallments: 36, paidInstallments: 24, advanceCreditMinor: 0 },
  { id: 'c5', name: 'Home Credit', kind: 'LOAN', amountMinor: 500000, currency: 'PHP', accountId: 'account-maribank-debit', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 1, nextDueDate: '2027-02-01', isAutoPaid: false, isActive: true, paidInstallments: 0, advanceCreditMinor: 0 },
  { id: 'c6', name: 'Shopee Pay Later', kind: 'LOAN', amountMinor: 290338, currency: 'PHP', accountId: 'account-maribank-debit', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 15, nextDueDate: '2027-01-15', isAutoPaid: false, isActive: true, totalInstallments: 12, paidInstallments: 9, advanceCreditMinor: 0 },
  { id: 'c7', name: 'Sloan 1', kind: 'LOAN', amountMinor: 374588, currency: 'PHP', accountId: 'account-maribank-debit', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 25, nextDueDate: '2027-01-25', isAutoPaid: false, isActive: true, totalInstallments: 12, paidInstallments: 8, advanceCreditMinor: 0 },
  { id: 'c8', name: 'Sloan 2', kind: 'LOAN', amountMinor: 398498, currency: 'PHP', accountId: 'account-maribank-debit', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 6, nextDueDate: '2027-01-06', isAutoPaid: false, isActive: true, totalInstallments: 12, paidInstallments: 10, advanceCreditMinor: 0 },
  { id: 'c9', name: 'SSS (Salary)', kind: 'LOAN', amountMinor: 90500, currency: 'PHP', accountId: 'account-1795524973397-1h9nk', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 30, nextDueDate: '2026-12-30', isAutoPaid: false, isActive: true, totalInstallments: 24, paidInstallments: 10, advanceCreditMinor: 0 },
  { id: 'c10', name: 'SSS (Emergency)', kind: 'LOAN', amountMinor: 92800, currency: 'PHP', accountId: 'account-1795524973397-1h9nk', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 30, nextDueDate: '2026-12-30', isAutoPaid: false, isActive: true, totalInstallments: 24, paidInstallments: 4, advanceCreditMinor: 0 },
  { id: 'c11', name: 'Pag-IBIG (1 year)', kind: 'LOAN', amountMinor: 108068, currency: 'PHP', accountId: 'account-1795524973397-1h9nk', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 30, nextDueDate: '2026-12-30', isAutoPaid: false, isActive: true, totalInstallments: 12, paidInstallments: 1, advanceCreditMinor: 0 },
  { id: 'c12', name: 'Bluetti Power Station', kind: 'LOAN', amountMinor: 170000, currency: 'PHP', accountId: 'account-maribank-debit', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 25, nextDueDate: '2027-01-25', isAutoPaid: false, isActive: true, totalInstallments: 12, paidInstallments: 9, advanceCreditMinor: 0 },
  { id: 'c13', name: 'Gemini AI', kind: 'BILL', amountMinor: 599900, currency: 'PHP', accountId: 'account-unionbank-cc', categoryId: 'cat-subscription', frequency: 'MONTHLY', dueDay: 16, nextDueDate: '2027-01-16', isAutoPaid: false, isActive: true, paidInstallments: 0, advanceCreditMinor: 0 },
  { id: 'c14', name: 'JBL Partybox', kind: 'LOAN', amountMinor: 331500, currency: 'PHP', accountId: 'account-maribank-debit', categoryId: 'cat-entertainment', frequency: 'MONTHLY', dueDay: 6, nextDueDate: '2027-01-06', isAutoPaid: false, isActive: true, totalInstallments: 6, paidInstallments: 4, advanceCreditMinor: 0 },
  { id: 'c15', name: 'Helper', kind: 'BILL', amountMinor: 400000, currency: 'PHP', accountId: 'account-cash-on-hand', categoryId: 'cat-home', frequency: 'MONTHLY', dueDay: 30, nextDueDate: '2027-01-30', isAutoPaid: false, isActive: true, paidInstallments: 0, advanceCreditMinor: 0 },
  { id: 'c16', name: 'CC - Mac Mini', kind: 'LOAN', amountMinor: 998900, currency: 'PHP', accountId: 'account-maribank-debit', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 30, nextDueDate: '2027-01-30', isAutoPaid: false, isActive: true, totalInstallments: 24, paidInstallments: 1, advanceCreditMinor: 0 },
  { id: 'c17', name: 'CC - AirPods Pro 3 (Jlad)', kind: 'LOAN', amountMinor: 233200, currency: 'PHP', accountId: 'account-maribank-debit', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 30, nextDueDate: '2027-01-30', isAutoPaid: false, isActive: true, totalInstallments: 6, paidInstallments: 2, advanceCreditMinor: 0 },
  { id: 'c18', name: 'CC - AirPods Pro 3 (MJ)', kind: 'LOAN', amountMinor: 374600, currency: 'PHP', accountId: 'account-maribank-debit', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 30, nextDueDate: '2027-01-30', isAutoPaid: false, isActive: true, totalInstallments: 6, paidInstallments: 2, advanceCreditMinor: 0 },
  { id: 'c19', name: 'iPhone 18 Pro', kind: 'LOAN', amountMinor: 687600, currency: 'PHP', accountId: 'account-maribank-debit', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 21, nextDueDate: '2027-01-21', isAutoPaid: false, isActive: true, totalInstallments: 18, paidInstallments: 1, advanceCreditMinor: 0 },
  { id: 'c20', name: 'CC - Mandaue Foam', kind: 'LOAN', amountMinor: 830000, currency: 'PHP', accountId: 'account-maribank-debit', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 30, nextDueDate: '2027-02-28', isAutoPaid: false, isActive: true, totalInstallments: 3, paidInstallments: 0, advanceCreditMinor: 0 },
];

const REAL_INCOME: IncomeSource[] = [
  {
    id: 'inc-dobot',
    name: 'DobotAI',
    expectedMonthlyMinor: 2000000,
    currency: 'PHP',
    accountId: 'account-maribank-debit',
    categoryId: 'cat-salary',
    paySchedule: 'TWICE_MONTHLY_WEEKDAY',
    color: '#1B4332',
    isActive: true,
  },
  {
    id: 'inc-bloom',
    name: 'BloomGardens',
    expectedMonthlyMinor: 3700000,
    currency: 'PHP',
    accountId: 'account-1795524973397-1h9nk',
    categoryId: 'cat-salary',
    paySchedule: 'SEMI_MONTHLY',
    color: '#1B4332',
    isActive: true,
  },
];

describe('computeFinancialFreedomMetrics', () => {
  it('computes exact integer metrics and milestones for the real 9-account + 20-obligation dataset', () => {
    const result = computeFinancialFreedomMetrics({
      accounts: REAL_ACCOUNTS,
      commitments: REAL_COMMITMENTS,
      incomeSources: REAL_INCOME,
      currentDate: new Date('2026-12-27T12:00:00'),
    });

    expect(result.isEmpty).toBe(false);
    expect(result.currentStage).toBe(1);
    expect(result.totalLiquidMinor).toBe(4790374);
    expect(result.revolvingCardDebtMinor).toBe(1671749);
    expect(result.netLiquidCashMinor).toBe(3118625);
    expect(result.monthlyIncomeMinor).toBe(5700000);
    expect(result.monthlyEssentialBillsMinor).toBe(1969800);
    expect(result.essentialRunwayMonths).toBe(1.6);

    // Smallest revolving credit card first (snowball)
    expect(result.nextBestMove.kind).toBe('PAY_CARD');
    expect(result.nextBestMove.title).toContain('Maribank CC');
    expect(result.nextBestMove.impactMinor).toBe(460800);

    // Cashflow relief milestones
    expect(result.nextReliefMilestone?.periodMonth).toBe('2027-03');
    expect(result.nextReliefMilestone?.freedMonthlyMinor).toBe(729998);
    expect(result.sixMonthReliefMinor).toBe(3002724);

    // Debt-free final payment month (Mac Mini: Jan 2027 + 22 = Nov 2028)
    expect(result.debtFreePeriod).toBe('2028-11');
    expect(result.debtFreeLabel).toBe('Nov 2028');
    expect(result.stages).toHaveLength(4);
    expect(result.stages[0]?.status).toBe('CURRENT');
  });

  it('returns Stage 2 (Break Free) when revolving card debt is cleared but loans remain', () => {
    const result = computeFinancialFreedomMetrics({
      accounts: [
        { id: 'a1', name: 'Bank', accountType: 'BANK', icon: '🏦', color: '#0284C7', currency: 'PHP', balanceMinor: 5000000 },
        { id: 'a2', name: 'Card', accountType: 'CREDIT_CARD', icon: '💳', color: '#0369A1', currency: 'PHP', balanceMinor: 0, creditLimitMinor: 4500000 },
      ],
      commitments: [
        { id: 'l1', name: 'Laptop', kind: 'LOAN', amountMinor: 250000, currency: 'PHP', accountId: 'a1', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 15, nextDueDate: '2027-01-15', isAutoPaid: false, isActive: true, totalInstallments: 10, paidInstallments: 8, advanceCreditMinor: 0 },
      ],
      incomeSources: [],
      currentDate: new Date('2026-12-27T12:00:00'),
    });

    expect(result.currentStage).toBe(2);
    expect(result.stages[0]?.status).toBe('COMPLETED');
    expect(result.stages[1]?.status).toBe('CURRENT');
    expect(result.stages[1]?.progressPercent).toBe(80);
    expect(result.nextBestMove.kind).toBe('PAY_LOAN');
    expect(result.nextBestMove.title).toContain('Laptop');
    expect(result.debtToIncomePercent).toBeNull();
  });

  it('returns Stage 3 (Build Buffer) when debt-free but below 6 months of essentials', () => {
    const result = computeFinancialFreedomMetrics({
      accounts: [
        { id: 'a1', name: 'Bank', accountType: 'BANK', icon: '🏦', color: '#0284C7', currency: 'PHP', balanceMinor: 3000000 },
      ],
      commitments: [
        { id: 'b1', name: 'Rent', kind: 'BILL', amountMinor: 1000000, currency: 'PHP', accountId: 'a1', categoryId: 'cat-home', frequency: 'MONTHLY', dueDay: 1, isAutoPaid: false, isActive: true, paidInstallments: 0, advanceCreditMinor: 0 },
      ],
      incomeSources: [],
      currentDate: new Date('2026-12-27T12:00:00'),
    });

    expect(result.currentStage).toBe(3);
    expect(result.essentialRunwayMonths).toBe(3);
    expect(result.emergencyFundTargetMinor).toBe(6000000);
    expect(result.emergencyFundGapMinor).toBe(3000000);
    expect(result.stages[2]?.progressPercent).toBe(50);
    expect(result.nextBestMove.kind).toBe('BUILD_BUFFER');
  });

  it('returns Stage 4 (Freedom Ready) when debt-free with 6+ months runway', () => {
    const result = computeFinancialFreedomMetrics({
      accounts: [
        { id: 'a1', name: 'Bank', accountType: 'BANK', icon: '🏦', color: '#0284C7', currency: 'PHP', balanceMinor: 12000000 },
      ],
      commitments: [
        { id: 'b1', name: 'Rent', kind: 'BILL', amountMinor: 1000000, currency: 'PHP', accountId: 'a1', categoryId: 'cat-home', frequency: 'MONTHLY', dueDay: 1, isAutoPaid: false, isActive: true, paidInstallments: 0, advanceCreditMinor: 0 },
      ],
      incomeSources: [
        { id: 'i1', name: 'Salary', expectedMonthlyMinor: 5000000, currency: 'PHP', accountId: 'a1', categoryId: 'cat-salary', paySchedule: 'MONTHLY', color: '#1B4332', isActive: true },
      ],
      currentDate: new Date('2026-12-27T12:00:00'),
    });

    expect(result.currentStage).toBe(4);
    expect(result.monthlySurplusMinor).toBe(4000000);
    expect(result.nextBestMove.kind).toBe('INVEST_SURPLUS');
    expect(result.debtFreePeriod).toBeNull();
  });

  it('handles an empty workspace safely without division by zero or NaN', () => {
    const result = computeFinancialFreedomMetrics({
      accounts: [],
      commitments: [],
      incomeSources: [],
      currentDate: new Date('2026-12-27T12:00:00'),
    });

    expect(result.isEmpty).toBe(true);
    expect(result.currentStage).toBe(1);
    expect(result.totalLiquidMinor).toBe(0);
    expect(result.essentialRunwayMonths).toBeNull();
    expect(result.debtToIncomePercent).toBeNull();
    expect(result.nextReliefMilestone).toBeNull();
    expect(result.nextBestMove.kind).toBe('SETUP');
  });

  it('reduces installment debt, boosts Stage 2 progress, and surfaces net remaining for partial cash advances', () => {
    const result = computeFinancialFreedomMetrics({
      accounts: [
        { id: 'a1', name: 'Bank', accountType: 'BANK', icon: '🏦', color: '#0284C7', currency: 'PHP', balanceMinor: 5000000 },
        { id: 'a2', name: 'Card', accountType: 'CREDIT_CARD', icon: '💳', color: '#0369A1', currency: 'PHP', balanceMinor: 0, creditLimitMinor: 4500000 },
      ],
      commitments: [
        { id: 'l1', name: 'Laptop', kind: 'LOAN', amountMinor: 250000, currency: 'PHP', accountId: 'a1', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 15, nextDueDate: '2027-01-15', isAutoPaid: false, isActive: true, totalInstallments: 10, paidInstallments: 8, advanceCreditMinor: 125000 },
      ],
      incomeSources: [],
      currentDate: new Date('2026-12-27T12:00:00'),
    });

    expect(result.totalInstallmentDebtMinor).toBe(375000);
    expect(result.totalDebtMinor).toBe(375000);
    expect(result.currentStage).toBe(2);
    expect(result.stages[1]?.progressPercent).toBe(85);
    expect(result.nextBestMove.kind).toBe('PAY_LOAN');
    expect(result.nextBestMove.detail).toContain('2 terms');
    expect(result.nextBestMove.detail).toContain('₱3,750.00 net');
  });

  it('reduces effective remaining cycles and prioritizes loans with full-cycle cash advances in nextBestMove', () => {
    const result = computeFinancialFreedomMetrics({
      accounts: [
        { id: 'a1', name: 'Bank', accountType: 'BANK', icon: '🏦', color: '#0284C7', currency: 'PHP', balanceMinor: 5000000 },
      ],
      commitments: [
        { id: 'l1', name: 'Loan A', kind: 'LOAN', amountMinor: 250000, currency: 'PHP', accountId: 'a1', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 15, nextDueDate: '2027-01-15', isAutoPaid: false, isActive: true, totalInstallments: 10, paidInstallments: 8, advanceCreditMinor: 250000 },
        { id: 'l2', name: 'Loan B', kind: 'LOAN', amountMinor: 400000, currency: 'PHP', accountId: 'a1', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 20, nextDueDate: '2027-01-20', isAutoPaid: false, isActive: true, totalInstallments: 10, paidInstallments: 8, advanceCreditMinor: 0 },
      ],
      incomeSources: [],
      currentDate: new Date('2026-12-27T12:00:00'),
    });

    expect(result.totalInstallmentDebtMinor).toBe(1050000);
    expect(result.nextBestMove.title).toContain('Loan A');
    expect(result.nextBestMove.detail).toContain('1 term');
    expect(result.nextBestMove.detail).toContain('₱2,500.00 net');
  });

  it('clamps over-remaining cash advances safely at 0 and advances Stage 2 to Stage 3', () => {
    const result = computeFinancialFreedomMetrics({
      accounts: [
        { id: 'a1', name: 'Bank', accountType: 'BANK', icon: '🏦', color: '#0284C7', currency: 'PHP', balanceMinor: 3000000 },
      ],
      commitments: [
        { id: 'b1', name: 'Rent', kind: 'BILL', amountMinor: 1000000, currency: 'PHP', accountId: 'a1', categoryId: 'cat-home', frequency: 'MONTHLY', dueDay: 1, isAutoPaid: false, isActive: true, paidInstallments: 0, advanceCreditMinor: 0 },
        { id: 'l1', name: 'Phone', kind: 'LOAN', amountMinor: 250000, currency: 'PHP', accountId: 'a1', categoryId: 'cat-loans', frequency: 'MONTHLY', dueDay: 15, nextDueDate: '2027-01-15', isAutoPaid: false, isActive: true, totalInstallments: 10, paidInstallments: 9, advanceCreditMinor: 300000 },
      ],
      incomeSources: [
        { id: 'i1', name: 'Salary', expectedMonthlyMinor: 5000000, currency: 'PHP', accountId: 'a1', categoryId: 'cat-salary', paySchedule: 'MONTHLY', color: '#1B4332', isActive: true },
      ],
      currentDate: new Date('2026-12-27T12:00:00'),
    });

    expect(result.totalInstallmentDebtMinor).toBe(0);
    expect(result.totalDebtMinor).toBe(0);
    expect(result.monthlyDebtServiceMinor).toBe(0);
    expect(result.debtToIncomePercent).toBe(0);
    expect(result.debtFreePeriod).toBeNull();
    expect(result.nextReliefMilestone).toBeNull();
    expect(result.stages[1]?.status).toBe('COMPLETED');
    expect(result.stages[1]?.progressPercent).toBe(100);
    expect(result.currentStage).toBe(3);
    expect(result.nextBestMove.kind).toBe('BUILD_BUFFER');
  });
});
