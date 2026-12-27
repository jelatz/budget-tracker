import {
  computeCreditCardBillSummary,
  computeInstallmentProgress,
  formatPeriodMonthShort,
  isCommitmentPaidForPeriod,
  isCommitmentPaidOff,
  normalizeCommitmentKind,
  recurringCommitmentSchema,
  resolveEffectiveCommitmentCycles,
  resolveTargetPeriodForCommitmentPay,
  resolveTargetPeriodForCreditCardAdvance,
} from '../recurring.schema';
import { assertSafeMoneyMinor, formatMinorUnits } from '../money';
import { accountSchema, transactionSchema } from '../transactions.schema';
import type { SyncDataState, SyncMutation } from '../sync.schema';
import {
  addTransactionToState,
  advanceCommitmentOnPay,
  deleteTransactionFromState,
  formatUtcPeriodMonth,
  revertCommitmentOnUnpay,
  truncateText,
  upsertById,
} from './helpers';

export function applyCommitmentMutation(
  state: SyncDataState,
  mutation: SyncMutation,
): SyncDataState | null {
  switch (mutation.type) {
    case 'commitment.upsert': {
      const saved = recurringCommitmentSchema.parse(mutation.commitment);
      return {
        ...state,
        recurringCommitments: upsertById(state.recurringCommitments, saved),
      };
    }

    case 'commitment.delete': {
      return {
        ...state,
        recurringCommitments: state.recurringCommitments.filter(
          (rc) => rc.id !== mutation.id,
        ),
      };
    }

    case 'commitment.pay': {
      const commitment = state.recurringCommitments.find(
        (rc) => rc.id === mutation.commitmentId,
      );
      if (!commitment || isCommitmentPaidOff(commitment)) {
        return state;
      }

      const paidDate = new Date(mutation.paidAtIso);
      const validDate = Number.isNaN(paidDate.getTime())
        ? new Date(mutation.clientTimestamp)
        : paidDate;
      const periodMonth =
        mutation.periodMonth ?? formatUtcPeriodMonth(validDate);

      const requestedCycles = mutation.cyclesCount ?? 1;
      const isAdvance =
        mutation.isAdvancePayment === true || requestedCycles > 1;

      if (!isAdvance && isCommitmentPaidForPeriod(commitment, periodMonth)) {
        return state;
      }

      if (state.transactions.some((tx) => tx.id === mutation.transactionId)) {
        return state;
      }

      const effectiveCycles = resolveEffectiveCommitmentCycles(
        commitment,
        requestedCycles,
      );
      if (effectiveCycles <= 0) {
        return state;
      }

      const targetAccountId = mutation.accountId ?? commitment.accountId;
      const targetAccount = state.accounts.find((a) => a.id === targetAccountId);
      if (!targetAccount || targetAccount.currency !== commitment.currency) {
        return state;
      }
      const currency = targetAccount.currency;
      const resolvedKind = normalizeCommitmentKind(
        commitment.kind,
        targetAccount.accountType,
      );
      const grossMinor = assertSafeMoneyMinor(
        commitment.amountMinor * effectiveCycles,
        'Commitment payment total exceeds maximum supported limit.',
      );
      const appliedAdvanceMinor = Math.min(
        commitment.advanceCreditMinor ?? 0,
        Math.max(0, Math.trunc(mutation.advanceAppliedMinor ?? 0)),
      );
      const cashPaidMinor =
        mutation.actualAmountMinor ?? Math.max(0, grossMinor - appliedAdvanceMinor);

      const targetPeriod = resolveTargetPeriodForCommitmentPay(
        commitment,
        periodMonth,
        effectiveCycles,
      );

      let stateAfterTx = state;
      let createdTxId: string | undefined;

      if (cashPaidMinor > 0) {
        const paidIso = validDate.toISOString();
        const baseNote = isAdvance
          ? `Advance payment (${effectiveCycles} ${
              effectiveCycles === 1 ? 'cycle' : 'cycles'
            } · thru ${formatPeriodMonthShort(targetPeriod)})`
          : (commitment.notes ??
            (resolvedKind === 'LOAN'
              ? 'Loan payment'
              : resolvedKind === 'CREDIT_CARD_INSTALLMENT'
                ? 'Credit card installment'
                : commitment.frequency === 'WEEKLY'
                  ? 'Weekly bill payment'
                  : commitment.frequency === 'BIWEEKLY'
                    ? 'Biweekly bill payment'
                    : 'Monthly bill payment'));
        const rawNote =
          !isAdvance && !commitment.notes && appliedAdvanceMinor > 0
            ? `${baseNote} · ${formatMinorUnits(appliedAdvanceMinor, currency)} advance deducted`
            : baseNote;

        const tx = transactionSchema.parse({
          id: mutation.transactionId,
          type: 'EXPENSE',
          amountMinor: cashPaidMinor,
          currency,
          accountId: targetAccountId,
          categoryId: commitment.categoryId,
          commitmentId: commitment.id,
          merchant: truncateText(commitment.name, 80) || 'Scheduled Payment',
          note: truncateText(rawNote, 280),
          occurredAt: paidIso,
          createdAt: paidIso,
        });

        stateAfterTx = addTransactionToState(state, tx);
        createdTxId = tx.id;
      }

      const updatedCommitment = advanceCommitmentOnPay(
        commitment,
        periodMonth,
        createdTxId,
        targetAccount.accountType,
        effectiveCycles,
        validDate,
        appliedAdvanceMinor,
      );

      return {
        ...stateAfterTx,
        recurringCommitments: stateAfterTx.recurringCommitments.map((rc) =>
          rc.id === commitment.id ? updatedCommitment : rc,
        ),
      };
    }

    case 'commitment.unpay': {
      const commitment = state.recurringCommitments.find(
        (rc) => rc.id === mutation.commitmentId,
      );
      if (!commitment) {
        return state;
      }
      return revertCommitmentOnUnpay(state, commitment);
    }

    case 'commitment.advance': {
      const commitment = state.recurringCommitments.find(
        (rc) => rc.id === mutation.commitmentId,
      );
      if (!commitment || isCommitmentPaidOff(commitment)) {
        return state;
      }
      if (state.transactions.some((tx) => tx.id === mutation.transactionId)) {
        return state;
      }
      const targetAccountId = mutation.accountId ?? commitment.accountId;
      const targetAccount = state.accounts.find((a) => a.id === targetAccountId);
      if (!targetAccount || targetAccount.currency !== commitment.currency) {
        return state;
      }

      const rawNote = mutation.note
        ? `Cash advance · ${mutation.note}`
        : 'Cash advance';

      const tx = transactionSchema.parse({
        id: mutation.transactionId,
        type: 'EXPENSE',
        amountMinor: mutation.amountMinor,
        currency: targetAccount.currency,
        accountId: targetAccountId,
        categoryId: commitment.categoryId,
        commitmentId: commitment.id,
        merchant: truncateText(commitment.name, 80) || 'Scheduled Payment',
        note: truncateText(rawNote, 280),
        occurredAt: mutation.occurredAt,
        createdAt: mutation.occurredAt,
      });

      const stateAfterTx = addTransactionToState(state, tx);
      const updatedCommitment = recurringCommitmentSchema.parse({
        ...commitment,
        advanceCreditMinor: assertSafeMoneyMinor(
          (commitment.advanceCreditMinor ?? 0) + mutation.amountMinor,
          'Advance credit exceeds maximum supported limit.',
        ),
        lastAdvanceTransactionId: tx.id,
        lastAdvanceAmountMinor: mutation.amountMinor,
      });

      return {
        ...stateAfterTx,
        recurringCommitments: stateAfterTx.recurringCommitments.map((rc) =>
          rc.id === commitment.id ? updatedCommitment : rc,
        ),
      };
    }

    case 'commitment.undoAdvance': {
      const commitment = state.recurringCommitments.find(
        (rc) => rc.id === mutation.commitmentId,
      );
      if (!commitment || !commitment.lastAdvanceTransactionId) {
        return state;
      }
      const advanceTxId = commitment.lastAdvanceTransactionId;
      const fallbackAmt = commitment.lastAdvanceAmountMinor ?? 0;
      const hadTx = state.transactions.some((t) => t.id === advanceTxId);
      const stateAfterDelete = deleteTransactionFromState(state, advanceTxId);
      if (!hadTx) {
        return {
          ...stateAfterDelete,
          recurringCommitments: stateAfterDelete.recurringCommitments.map((rc) =>
            rc.id === commitment.id
              ? recurringCommitmentSchema.parse({
                  ...rc,
                  advanceCreditMinor: Math.max(
                    0,
                    (rc.advanceCreditMinor ?? 0) - fallbackAmt,
                  ),
                  lastAdvanceTransactionId: undefined,
                  lastAdvanceAmountMinor: undefined,
                })
              : rc,
          ),
        };
      }
      return stateAfterDelete;
    }

    case 'creditCard.payBill': {
      const cardAccount = state.accounts.find(
        (a) => a.id === mutation.creditCardAccountId,
      );
      const paymentAccount = state.accounts.find(
        (a) => a.id === mutation.paymentAccountId,
      );
      if (
        !cardAccount ||
        !paymentAccount ||
        cardAccount.accountType !== 'CREDIT_CARD' ||
        cardAccount.id === paymentAccount.id ||
        cardAccount.currency !== paymentAccount.currency
      ) {
        return state;
      }

      if (state.transactions.some((tx) => tx.id === mutation.transferTransactionId)) {
        return state;
      }

      const paidDate = new Date(mutation.paidAtIso);
      const validDate = Number.isNaN(paidDate.getTime())
        ? new Date(mutation.clientTimestamp)
        : paidDate;
      const paidIso = validDate.toISOString();
      const periodMonth =
        mutation.periodMonth ?? formatUtcPeriodMonth(validDate);

      const isAdvance =
        typeof mutation.advanceMonths === 'number' &&
        mutation.advanceMonths >= 1;
      const monthsCount = isAdvance ? mutation.advanceMonths! : 1;

      let workingState = state;
      const summaryBefore = computeCreditCardBillSummary({
        account: cardAccount,
        commitments: workingState.recurringCommitments,
        transactions: workingState.transactions,
        currentDate: validDate,
      });

      const dueInstallments = workingState.recurringCommitments.filter(
        (rc) =>
          rc.accountId === cardAccount.id &&
          normalizeCommitmentKind(rc.kind, cardAccount.accountType) ===
            'CREDIT_CARD_INSTALLMENT' &&
          rc.isActive &&
          !isCommitmentPaidOff(rc) &&
          (isAdvance || !(rc.lastPaidPeriod && rc.lastPaidPeriod >= periodMonth)) &&
          rc.currency === cardAccount.currency,
      );

      let processedAnyInstallment = false;
      for (const inst of dueInstallments) {
        const effectiveCycles = resolveEffectiveCommitmentCycles(
          inst,
          monthsCount,
        );
        if (effectiveCycles <= 0) {
          continue;
        }
        const instTxId = `${mutation.installmentTxPrefix}-${inst.id}`;
        if (workingState.transactions.some((tx) => tx.id === instTxId)) {
          continue;
        }
        processedAnyInstallment = true;
        const instAmountMinor = assertSafeMoneyMinor(
          inst.amountMinor * effectiveCycles,
          'Installment payment total exceeds maximum supported limit.',
        );
        const instTx = transactionSchema.parse({
          id: instTxId,
          type: 'EXPENSE',
          amountMinor: instAmountMinor,
          currency: cardAccount.currency,
          accountId: cardAccount.id,
          categoryId: inst.categoryId,
          commitmentId: inst.id,
          merchant: truncateText(inst.name, 80) || 'Card Installment',
          note: truncateText(
            effectiveCycles > 1
              ? `Advance card installment (${effectiveCycles} cycles)`
              : (inst.notes ?? 'Credit card installment'),
            280,
          ),
          occurredAt: paidIso,
          createdAt: paidIso,
        });
        workingState = addTransactionToState(workingState, instTx, {
          updateSmartDefaults: false,
        });
        const updatedInst = advanceCommitmentOnPay(
          inst,
          periodMonth,
          instTx.id,
          cardAccount.accountType,
          effectiveCycles,
        );
        workingState = {
          ...workingState,
          recurringCommitments: workingState.recurringCommitments.map((rc) =>
            rc.id === inst.id ? updatedInst : rc,
          ),
        };
      }

      const refreshedCard = workingState.accounts.find(
        (a) => a.id === cardAccount.id,
      );
      const owedMinor = refreshedCard
        ? Math.max(0, -refreshedCard.balanceMinor)
        : 0;
      const transferAmountMinor = mutation.amountOverrideMinor ?? owedMinor;

      const remainingInstallmentsBalance = workingState.recurringCommitments
        .filter(
          (rc) =>
            rc.accountId === cardAccount.id &&
            normalizeCommitmentKind(rc.kind, cardAccount.accountType) ===
              'CREDIT_CARD_INSTALLMENT' &&
            rc.isActive &&
            !isCommitmentPaidOff(rc),
        )
        .reduce(
          (sum, rc) => sum + computeInstallmentProgress(rc).remainingBalanceMinor,
          0,
        );

      if (transferAmountMinor > 0) {
        const settlesAll =
          transferAmountMinor >= owedMinor && remainingInstallmentsBalance === 0;
        const transferNote = isAdvance
          ? settlesAll
            ? 'Paid credit card bill in full'
            : `Advance credit card payment (${monthsCount} ${
                monthsCount === 1 ? 'month' : 'months'
              })`
          : transferAmountMinor < owedMinor
            ? 'Credit card paydown payment'
            : 'Paid credit card bill in full';

        const transferTx = transactionSchema.parse({
          id: mutation.transferTransactionId,
          type: 'TRANSFER',
          amountMinor: transferAmountMinor,
          currency: cardAccount.currency,
          accountId: paymentAccount.id,
          toAccountId: cardAccount.id,
          merchant: truncateText(`${cardAccount.name} Bill Payment`, 80),
          note: transferNote,
          occurredAt: paidIso,
          createdAt: paidIso,
        });
        workingState = addTransactionToState(workingState, transferTx, {
          updateSmartDefaults: false,
        });
      }

      const cardAfterTransfer = workingState.accounts.find(
        (a) => a.id === cardAccount.id,
      );
      const remainingCardDebt =
        (cardAfterTransfer ? Math.max(0, -cardAfterTransfer.balanceMinor) : 0) +
        remainingInstallmentsBalance;

      if (cardAfterTransfer) {
        let nextPaidThroughPeriod = cardAfterTransfer.paidThroughPeriod;
        if (remainingCardDebt === 0) {
          nextPaidThroughPeriod = undefined;
        } else if (isAdvance) {
          nextPaidThroughPeriod = resolveTargetPeriodForCreditCardAdvance({
            account: cardAccount,
            upcomingBillMinor: summaryBefore.upcomingBillMinor,
            isPaidForCurrentMonth: summaryBefore.isPaidForCurrentMonth,
            basePeriodMonth: periodMonth,
            advanceMonths: monthsCount,
            referenceDate: validDate,
          });
        }

        const didRecordPayment =
          transferAmountMinor > 0 || processedAnyInstallment;

        if (
          didRecordPayment ||
          nextPaidThroughPeriod !== cardAfterTransfer.paidThroughPeriod
        ) {
          workingState = {
            ...workingState,
            accounts: workingState.accounts.map((a) => {
              if (a.id !== cardAccount.id) {
                return a;
              }
              const nextAccountRaw: Record<string, unknown> = { ...a };
              if (nextPaidThroughPeriod === undefined) {
                delete nextAccountRaw.paidThroughPeriod;
              } else {
                nextAccountRaw.paidThroughPeriod = nextPaidThroughPeriod;
              }
              if (didRecordPayment) {
                if (cardAccount.paidThroughPeriod === undefined) {
                  delete nextAccountRaw.previousPaidThroughPeriod;
                } else {
                  nextAccountRaw.previousPaidThroughPeriod =
                    cardAccount.paidThroughPeriod;
                }
                if (transferAmountMinor > 0) {
                  nextAccountRaw.lastPaymentTransactionId =
                    mutation.transferTransactionId;
                } else {
                  delete nextAccountRaw.lastPaymentTransactionId;
                }
                if (processedAnyInstallment) {
                  nextAccountRaw.lastPaymentInstallmentTxPrefix =
                    mutation.installmentTxPrefix;
                } else {
                  delete nextAccountRaw.lastPaymentInstallmentTxPrefix;
                }
              }
              return accountSchema.parse(nextAccountRaw);
            }),
          };
        }
      }

      return workingState;
    }

    case 'creditCard.unpayBill': {
      const cardAccount = state.accounts.find(
        (a) => a.id === mutation.creditCardAccountId,
      );
      if (
        !cardAccount ||
        cardAccount.accountType !== 'CREDIT_CARD' ||
        (!cardAccount.lastPaymentTransactionId &&
          !cardAccount.lastPaymentInstallmentTxPrefix &&
          !cardAccount.paidThroughPeriod)
      ) {
        return state;
      }

      let workingState = state;
      if (cardAccount.lastPaymentTransactionId) {
        workingState = deleteTransactionFromState(
          workingState,
          cardAccount.lastPaymentTransactionId,
          { allowLinked: true },
        );
      }

      if (cardAccount.lastPaymentInstallmentTxPrefix) {
        const prefix = `${cardAccount.lastPaymentInstallmentTxPrefix}-`;
        const matchingInstallments = workingState.recurringCommitments.filter(
          (rc) =>
            rc.accountId === cardAccount.id &&
            rc.lastPaidTransactionId?.startsWith(prefix),
        );
        for (const inst of matchingInstallments) {
          workingState = revertCommitmentOnUnpay(workingState, inst);
        }
      }

      return {
        ...workingState,
        accounts: workingState.accounts.map((a) => {
          if (a.id !== cardAccount.id) {
            return a;
          }
          const nextRaw: Record<string, unknown> = { ...a };
          if (cardAccount.previousPaidThroughPeriod === undefined) {
            delete nextRaw.paidThroughPeriod;
          } else {
            nextRaw.paidThroughPeriod = cardAccount.previousPaidThroughPeriod;
          }
          delete nextRaw.previousPaidThroughPeriod;
          delete nextRaw.lastPaymentTransactionId;
          delete nextRaw.lastPaymentInstallmentTxPrefix;
          return accountSchema.parse(nextRaw);
        }),
      };
    }

    default:
      return null;
  }
}
