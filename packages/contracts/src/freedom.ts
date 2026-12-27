import type { IncomeSource } from './income-plan.schema';
import { formatMinorUnits } from './money';
import {
  advancePeriodMonth,
  computeInstallmentProgress,
  formatPeriodMonthShort,
  getCycleMonthStep,
  isCommitmentPaidOff,
  type CommitmentFrequency,
  type RecurringCommitment,
} from './recurring.schema';
import type { Account } from './transactions.schema';

export type FreedomStageNumber = 1 | 2 | 3 | 4;

export interface FreedomStageItem {
  stage: FreedomStageNumber;
  key: 'STABILIZE' | 'BREAK_FREE' | 'BUILD_BUFFER' | 'FREEDOM_READY';
  label: string;
  description: string;
  status: 'COMPLETED' | 'CURRENT' | 'UPCOMING';
  progressPercent: number;
}

export interface CashflowReliefMilestone {
  /** First YYYY-MM period month where this freed cashflow is no longer owed. */
  periodMonth: string;
  label: string;
  freedMonthlyMinor: number;
  commitmentIds: string[];
  commitmentNames: string[];
}

export interface FreedomNextMove {
  id: string;
  kind: 'PAY_CARD' | 'BUILD_BUFFER' | 'PAY_LOAN' | 'INVEST_SURPLUS' | 'SETUP';
  title: string;
  detail: string;
  impactMinor: number;
  ctaLabel: string;
  route: '/debts' | '/accounts';
  routeParams?: Record<string, string>;
}

export interface FinancialFreedomMetrics {
  currency: string;
  isEmpty: boolean;
  currentStage: FreedomStageNumber;
  stageLabel: string;
  stageTitle: string;
  stageSummary: string;
  stages: FreedomStageItem[];

  // Liquidity & Debt Snapshot (all integer minor units)
  totalLiquidMinor: number;
  revolvingCardDebtMinor: number;
  totalCreditLimitMinor: number;
  netLiquidCashMinor: number;
  totalInstallmentDebtMinor: number;
  totalDebtMinor: number;

  // Monthly Normalized Cashflow
  monthlyIncomeMinor: number;
  monthlyEssentialBillsMinor: number;
  monthlyDebtServiceMinor: number;
  monthlyTotalCommittedMinor: number;
  monthlySurplusMinor: number;
  /** Debt-to-income percentage rounded to nearest whole integer (null if income is 0). */
  debtToIncomePercent: number | null;

  // Emergency Runway & Targets
  essentialRunwayMonths: number | null;
  emergencyFundTargetMinor: number;
  emergencyFundGapMinor: number;

  // Payoff Timeline & Cashflow Relief
  reliefMilestones: CashflowReliefMilestone[];
  nextReliefMilestone: CashflowReliefMilestone | null;
  sixMonthReliefMinor: number;
  /** Latest final-payment YYYY-MM across termed installment commitments (null if none). */
  debtFreePeriod: string | null;
  debtFreeLabel: string | null;

  // Concrete Next Action
  nextBestMove: FreedomNextMove;
}

function toPeriodMonth(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function normalizeToMonthlyMinor(amountMinor: number, frequency: CommitmentFrequency): number {
  switch (frequency) {
    case 'WEEKLY':
      return Math.round((amountMinor * 52) / 12);
    case 'BIWEEKLY':
      return Math.round((amountMinor * 26) / 12);
    case 'QUARTERLY':
      return Math.round(amountMinor / 3);
    case 'YEARLY':
      return Math.round(amountMinor / 12);
    case 'MONTHLY':
    default:
      return amountMinor;
  }
}

export interface ComputeFinancialFreedomParams {
  accounts: readonly Account[];
  commitments: readonly RecurringCommitment[];
  incomeSources: readonly IncomeSource[];
  currentDate?: Date;
}

/**
 * Pure deterministic Financial Freedom engine.
 * All monetary outputs are integer minor units with zero floating-point currency drift.
 */
export function computeFinancialFreedomMetrics(
  params: ComputeFinancialFreedomParams,
): FinancialFreedomMetrics {
  const { accounts, commitments, incomeSources } = params;
  const now = params.currentDate ?? new Date();
  const currentPeriod = toPeriodMonth(now);
  const sixMonthHorizonPeriod = advancePeriodMonth(currentPeriod, 6);
  const currency = accounts[0]?.currency ?? commitments[0]?.currency ?? 'PHP';
  const isEmpty = accounts.length === 0 && commitments.length === 0;

  let totalLiquidMinor = 0;
  let revolvingCardDebtMinor = 0;
  let totalCreditLimitMinor = 0;
  let smallestCard: { id: string; name: string; debtMinor: number } | null = null;

  for (const account of accounts) {
    if (account.accountType === 'CREDIT_CARD') {
      const debtMinor = account.balanceMinor < 0 ? Math.abs(account.balanceMinor) : 0;
      revolvingCardDebtMinor += debtMinor;
      if (account.creditLimitMinor && account.creditLimitMinor > 0) {
        totalCreditLimitMinor += account.creditLimitMinor;
      }
      if (debtMinor > 0 && (!smallestCard || debtMinor < smallestCard.debtMinor)) {
        smallestCard = { id: account.id, name: account.name, debtMinor };
      }
    } else {
      totalLiquidMinor += account.balanceMinor;
    }
  }

  const netLiquidCashMinor = totalLiquidMinor - revolvingCardDebtMinor;

  let monthlyIncomeMinor = 0;
  for (const source of incomeSources) {
    if (source.isActive) {
      monthlyIncomeMinor += source.expectedMonthlyMinor;
    }
  }

  let monthlyEssentialBillsMinor = 0;
  let monthlyDebtServiceMinor = 0;
  let totalInstallmentDebtMinor = 0;
  let weightedInstallmentTotalMinor = 0;
  let weightedInstallmentPaidMinor = 0;

  const reliefMap = new Map<
    string,
    { freedMonthlyMinor: number; commitmentIds: string[]; commitmentNames: string[] }
  >();
  let latestFinalPaymentPeriod: string | null = null;
  let soonestLoan: {
    id: string;
    name: string;
    remainingCount: number;
    amountMinor: number;
    remainingBalanceMinor: number;
    appliedAdvanceMinor: number;
    monthlyMinor: number;
  } | null = null;

  for (const commitment of commitments) {
    if (!commitment.isActive || isCommitmentPaidOff(commitment)) {
      continue;
    }

    const monthlyMinor = normalizeToMonthlyMinor(commitment.amountMinor, commitment.frequency);

    if (commitment.kind === 'BILL') {
      monthlyEssentialBillsMinor += monthlyMinor;
      continue;
    }

    // LOAN or CREDIT_CARD_INSTALLMENT
    const progress = computeInstallmentProgress(commitment);
    if (progress.totalCount > 0 && progress.remainingCount > 0) {
      const rawAdvanceMinor = Math.max(0, Math.trunc(commitment.advanceCreditMinor ?? 0));
      const appliedAdvanceMinor = Math.min(rawAdvanceMinor, progress.remainingBalanceMinor);
      const effectiveRemainingBalanceMinor =
        progress.remainingBalanceMinor - appliedAdvanceMinor;

      weightedInstallmentTotalMinor += progress.totalCount * commitment.amountMinor;
      weightedInstallmentPaidMinor +=
        progress.paidCount * commitment.amountMinor + appliedAdvanceMinor;

      if (effectiveRemainingBalanceMinor === 0) {
        continue;
      }

      monthlyDebtServiceMinor += monthlyMinor;
      totalInstallmentDebtMinor += effectiveRemainingBalanceMinor;

      const effectiveRemainingCycles =
        commitment.amountMinor > 0
          ? Math.min(
              progress.remainingCount,
              Math.floor(
                (effectiveRemainingBalanceMinor + commitment.amountMinor - 1) /
                  commitment.amountMinor,
              ),
            )
          : progress.remainingCount;

      const stepMonths = getCycleMonthStep(commitment.frequency);
      const startPeriod =
        commitment.nextDueDate && /^\d{4}-\d{2}/.test(commitment.nextDueDate)
          ? commitment.nextDueDate.slice(0, 7)
          : currentPeriod;
      const finalPaymentPeriod = advancePeriodMonth(
        startPeriod,
        (progress.remainingCount - 1) * stepMonths,
      );
      const firstFreedPeriod = advancePeriodMonth(
        startPeriod,
        progress.remainingCount * stepMonths,
      );

      if (!latestFinalPaymentPeriod || finalPaymentPeriod > latestFinalPaymentPeriod) {
        latestFinalPaymentPeriod = finalPaymentPeriod;
      }

      const existing = reliefMap.get(firstFreedPeriod);
      if (existing) {
        existing.freedMonthlyMinor += monthlyMinor;
        existing.commitmentIds.push(commitment.id);
        existing.commitmentNames.push(commitment.name);
      } else {
        reliefMap.set(firstFreedPeriod, {
          freedMonthlyMinor: monthlyMinor,
          commitmentIds: [commitment.id],
          commitmentNames: [commitment.name],
        });
      }

      const isBetterLoan =
        !soonestLoan ||
        effectiveRemainingCycles < soonestLoan.remainingCount ||
        (effectiveRemainingCycles === soonestLoan.remainingCount &&
          monthlyMinor > soonestLoan.monthlyMinor);

      if (isBetterLoan) {
        soonestLoan = {
          id: commitment.id,
          name: commitment.name,
          remainingCount: effectiveRemainingCycles,
          amountMinor: commitment.amountMinor,
          remainingBalanceMinor: effectiveRemainingBalanceMinor,
          appliedAdvanceMinor,
          monthlyMinor,
        };
      }
    } else if (progress.totalCount === 0) {
      monthlyDebtServiceMinor += monthlyMinor;
    }
  }

  const totalDebtMinor = revolvingCardDebtMinor + totalInstallmentDebtMinor;
  const monthlyTotalCommittedMinor = monthlyEssentialBillsMinor + monthlyDebtServiceMinor;
  const monthlySurplusMinor = monthlyIncomeMinor - monthlyTotalCommittedMinor;
  const debtToIncomePercent =
    monthlyIncomeMinor > 0
      ? Math.round((monthlyDebtServiceMinor * 100) / monthlyIncomeMinor)
      : null;

  const essentialRunwayMonths =
    monthlyEssentialBillsMinor > 0
      ? Math.round((Math.max(0, netLiquidCashMinor) / monthlyEssentialBillsMinor) * 10) / 10
      : null;
  const emergencyFundTargetMinor = monthlyEssentialBillsMinor * 6;
  const emergencyFundGapMinor = Math.max(0, emergencyFundTargetMinor - netLiquidCashMinor);

  const reliefMilestones: CashflowReliefMilestone[] = Array.from(reliefMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([periodMonth, entry]) => ({
      periodMonth,
      label: formatPeriodMonthShort(periodMonth),
      freedMonthlyMinor: entry.freedMonthlyMinor,
      commitmentIds: entry.commitmentIds,
      commitmentNames: entry.commitmentNames,
    }));

  const nextReliefMilestone = reliefMilestones[0] ?? null;
  const sixMonthReliefMinor = reliefMilestones
    .filter((m) => m.periodMonth <= sixMonthHorizonPeriod)
    .reduce((sum, m) => sum + m.freedMonthlyMinor, 0);

  const debtFreePeriod = latestFinalPaymentPeriod;
  const debtFreeLabel = debtFreePeriod ? formatPeriodMonthShort(debtFreePeriod) : null;

  // Stage progression
  const stage1Complete = revolvingCardDebtMinor === 0 && netLiquidCashMinor >= 0;
  const stage2Complete = stage1Complete && totalInstallmentDebtMinor === 0;
  const stage3Complete =
    stage2Complete &&
    (emergencyFundTargetMinor === 0
      ? netLiquidCashMinor >= 0
      : netLiquidCashMinor >= emergencyFundTargetMinor);

  const currentStage: FreedomStageNumber = isEmpty
    ? 1
    : !stage1Complete
      ? 1
      : !stage2Complete
        ? 2
        : !stage3Complete
          ? 3
          : 4;

  const stage1Progress = stage1Complete
    ? 100
    : totalCreditLimitMinor > 0
      ? Math.max(
          0,
          Math.min(
            99,
            Math.round(
              ((totalCreditLimitMinor - revolvingCardDebtMinor) * 100) / totalCreditLimitMinor,
            ),
          ),
        )
      : 0;

  const stage2Progress = stage2Complete
    ? 100
    : weightedInstallmentTotalMinor > 0
      ? Math.max(
          0,
          Math.min(
            99,
            Math.round((weightedInstallmentPaidMinor * 100) / weightedInstallmentTotalMinor),
          ),
        )
      : 0;

  const stage3Progress = stage3Complete
    ? 100
    : emergencyFundTargetMinor > 0
      ? Math.max(
          0,
          Math.min(
            99,
            Math.round((Math.max(0, netLiquidCashMinor) * 100) / emergencyFundTargetMinor),
          ),
        )
      : 0;

  const stages: FreedomStageItem[] = [
    {
      stage: 1,
      key: 'STABILIZE',
      label: 'Stabilize',
      description: 'Clear revolving card balances and keep positive net cash.',
      status: stage1Complete ? 'COMPLETED' : currentStage === 1 ? 'CURRENT' : 'UPCOMING',
      progressPercent: stage1Progress,
    },
    {
      stage: 2,
      key: 'BREAK_FREE',
      label: 'Break Free',
      description: 'Finish termed installment loans to free monthly cashflow.',
      status: stage2Complete ? 'COMPLETED' : currentStage === 2 ? 'CURRENT' : 'UPCOMING',
      progressPercent: stage2Progress,
    },
    {
      stage: 3,
      key: 'BUILD_BUFFER',
      label: 'Build Buffer',
      description: 'Save 6 months of essential bills in liquid cash.',
      status: stage3Complete ? 'COMPLETED' : currentStage === 3 ? 'CURRENT' : 'UPCOMING',
      progressPercent: stage3Progress,
    },
    {
      stage: 4,
      key: 'FREEDOM_READY',
      label: 'Freedom',
      description: 'Direct debt-free surplus into long-term assets.',
      status: currentStage === 4 ? 'CURRENT' : 'UPCOMING',
      progressPercent: currentStage === 4 ? 100 : 0,
    },
  ];

  const STAGE_COPY: Record<
    FreedomStageNumber,
    { label: string; title: string; summary: string }
  > = {
    1: {
      label: 'Stage 1 of 4',
      title: 'Stabilize Cashflow',
      summary: 'Pay off revolving credit cards first while maintaining your liquid buffer.',
    },
    2: {
      label: 'Stage 2 of 4',
      title: 'Break Free from Loans',
      summary: 'Eliminate remaining installment terms to reclaim monthly breathing room.',
    },
    3: {
      label: 'Stage 3 of 4',
      title: 'Build 6-Month Buffer',
      summary: 'Grow net liquid cash to cover 6 full months of essential household bills.',
    },
    4: {
      label: 'Stage 4 of 4',
      title: 'Freedom Ready',
      summary: 'Zero debt and 6-month runway funded. Put monthly surplus to work.',
    },
  };

  let nextBestMove: FreedomNextMove;
  if (isEmpty) {
    nextBestMove = {
      id: 'setup-accounts',
      kind: 'SETUP',
      title: 'Add your cash & card accounts',
      detail: 'Connect balances and monthly obligations to calculate your payoff timeline.',
      impactMinor: 0,
      ctaLabel: 'Add Account',
      route: '/accounts',
    };
  } else if (smallestCard) {
    nextBestMove = {
      id: `pay-card-${smallestCard.id}`,
      kind: 'PAY_CARD',
      title: `Pay off ${smallestCard.name}`,
      detail: `Clear ${formatMinorUnits(smallestCard.debtMinor, currency)} balance to remove card pressure.`,
      impactMinor: smallestCard.debtMinor,
      ctaLabel: 'View Cards',
      route: '/debts',
      routeParams: { tab: 'CREDIT_CARDS' },
    };
  } else if (netLiquidCashMinor < 0) {
    const shortfall = Math.abs(netLiquidCashMinor);
    nextBestMove = {
      id: 'cover-cash-shortfall',
      kind: 'BUILD_BUFFER',
      title: 'Restore positive net cash',
      detail: `Cover ${formatMinorUnits(shortfall, currency)} shortfall before accelerating extra payoffs.`,
      impactMinor: shortfall,
      ctaLabel: 'Accounts',
      route: '/accounts',
    };
  } else if (soonestLoan) {
    const termWord = soonestLoan.remainingCount === 1 ? 'term' : 'terms';
    const remainingPart =
      soonestLoan.appliedAdvanceMinor > 0
        ? `${soonestLoan.remainingCount} ${termWord} (${formatMinorUnits(soonestLoan.remainingBalanceMinor, currency)} net)`
        : `${soonestLoan.remainingCount} ${termWord} left`;
    nextBestMove = {
      id: `pay-loan-${soonestLoan.id}`,
      kind: 'PAY_LOAN',
      title: `Finish ${soonestLoan.name}`,
      detail: `${remainingPart}. Unlocks ${formatMinorUnits(soonestLoan.monthlyMinor, currency)}/mo.`,
      impactMinor: soonestLoan.monthlyMinor,
      ctaLabel: 'View Debts',
      route: '/debts',
      routeParams: { tab: 'LOANS' },
    };
  } else if (emergencyFundGapMinor > 0) {
    nextBestMove = {
      id: 'fund-emergency-buffer',
      kind: 'BUILD_BUFFER',
      title: 'Add to emergency buffer',
      detail: `${formatMinorUnits(emergencyFundGapMinor, currency)} left to hit 6 months of essentials.`,
      impactMinor: emergencyFundGapMinor,
      ctaLabel: 'Accounts',
      route: '/accounts',
    };
  } else {
    nextBestMove = {
      id: 'invest-surplus',
      kind: 'INVEST_SURPLUS',
      title: 'Deploy monthly surplus',
      detail:
        monthlySurplusMinor > 0
          ? `${formatMinorUnits(monthlySurplusMinor, currency)}/mo available for long-term assets.`
          : 'Maintain your 6-month buffer and track recurring spending.',
      impactMinor: Math.max(0, monthlySurplusMinor),
      ctaLabel: 'Accounts',
      route: '/accounts',
    };
  }

  return {
    currency,
    isEmpty,
    currentStage,
    stageLabel: STAGE_COPY[currentStage].label,
    stageTitle: STAGE_COPY[currentStage].title,
    stageSummary: STAGE_COPY[currentStage].summary,
    stages,
    totalLiquidMinor,
    revolvingCardDebtMinor,
    totalCreditLimitMinor,
    netLiquidCashMinor,
    totalInstallmentDebtMinor,
    totalDebtMinor,
    monthlyIncomeMinor,
    monthlyEssentialBillsMinor,
    monthlyDebtServiceMinor,
    monthlyTotalCommittedMinor,
    monthlySurplusMinor,
    debtToIncomePercent,
    essentialRunwayMonths,
    emergencyFundTargetMinor,
    emergencyFundGapMinor,
    reliefMilestones,
    nextReliefMilestone,
    sixMonthReliefMinor,
    debtFreePeriod,
    debtFreeLabel,
    nextBestMove,
  };
}
