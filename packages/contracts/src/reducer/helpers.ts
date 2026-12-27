import { assertSafeMoneyMinor } from '../money';
import {
  advanceNextDueDateByCycles,
  isSubMonthlyFrequency,
  normalizeCommitmentKind,
  recurringCommitmentSchema,
  resolveCommitmentDueDate,
  resolveEffectiveCommitmentCycles,
  resolveTargetPeriodForCommitmentPay,
  rewindNextDueDateByCycles,
  type RecurringCommitment,
} from '../recurring.schema';
import {
  accountSchema,
  DEFAULT_ACCOUNTS,
  DEFAULT_CATEGORIES,
  transactionSchema,
  type Account,
  type SmartDefaults,
  type Transaction,
} from '../transactions.schema';
import type { SyncDataState } from '../sync.schema';

export function formatUtcPeriodMonth(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function truncateText(text: string, maxLen: number): string {
  const trimmed = text.trim();
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

/**
 * Builds a clean zero-balance starter dataset for newly registered accounts.
 */
export function createInitialSyncDataState(_referenceDate = new Date()): SyncDataState {
  const firstAccountId = DEFAULT_ACCOUNTS[0]?.id ?? 'account-bank';
  const savingsAccountId =
    DEFAULT_ACCOUNTS[3]?.id ?? DEFAULT_ACCOUNTS[0]?.id ?? 'account-savings';

  return {
    accounts: DEFAULT_ACCOUNTS.map((a) => ({ ...a })),
    categories: DEFAULT_CATEGORIES.map((c) => ({
      ...c,
      usageCount: 0,
    })),
    transactions: [],
    smartDefaults: {
      lastAccountId: firstAccountId,
      lastTransferToAccountId: savingsAccountId,
      recentMerchants: [],
      monthlyBudgetMinor: 250000,
    },
    recurringCommitments: [],
    incomeSources: [],
  };
}

export function applyTransactionToAccounts(
  accounts: readonly Account[],
  tx: Transaction,
  direction: 1 | -1,
): Account[] {
  return accounts.map((account) => {
    if (tx.type === 'EXPENSE') {
      if (account.id === tx.accountId) {
        return {
          ...account,
          balanceMinor: assertSafeMoneyMinor(account.balanceMinor - direction * tx.amountMinor),
        };
      }
    } else if (tx.type === 'INCOME') {
      if (account.id === tx.accountId) {
        return {
          ...account,
          balanceMinor: assertSafeMoneyMinor(account.balanceMinor + direction * tx.amountMinor),
        };
      }
    } else if (tx.type === 'TRANSFER') {
      if (account.id === tx.accountId) {
        return {
          ...account,
          balanceMinor: assertSafeMoneyMinor(account.balanceMinor - direction * tx.amountMinor),
        };
      }
      if (tx.toAccountId && account.id === tx.toAccountId) {
        return {
          ...account,
          balanceMinor: assertSafeMoneyMinor(account.balanceMinor + direction * tx.amountMinor),
        };
      }
    }
    return account;
  });
}

export function updateSmartDefaultsForTransaction(
  smartDefaults: SmartDefaults,
  tx: Transaction,
): SmartDefaults {
  let recentMerchants = [...smartDefaults.recentMerchants];
  if (tx.merchant && tx.merchant.trim().length > 0) {
    const trimmed = tx.merchant.trim();
    const lower = trimmed.toLowerCase();
    recentMerchants = [
      trimmed,
      ...recentMerchants.filter((m) => m.toLowerCase() !== lower),
    ].slice(0, 12);
  }

  return {
    ...smartDefaults,
    lastAccountId: tx.accountId,
    ...(tx.type === 'TRANSFER' && tx.toAccountId
      ? { lastTransferToAccountId: tx.toAccountId }
      : {}),
    recentMerchants,
  };
}

export function isTransactionAccountCompatible(
  accounts: readonly Account[],
  tx: Pick<Transaction, 'type' | 'currency' | 'accountId' | 'toAccountId'>,
): boolean {
  const source = accounts.find((a) => a.id === tx.accountId);
  if (!source || source.currency !== tx.currency) {
    return false;
  }
  if (tx.type === 'TRANSFER') {
    if (!tx.toAccountId) return false;
    const dest = accounts.find((a) => a.id === tx.toAccountId);
    if (!dest || dest.currency !== tx.currency) {
      return false;
    }
  }
  return true;
}

export function addTransactionToState(
  state: SyncDataState,
  rawTx: Transaction,
  options?: { updateSmartDefaults?: boolean },
): SyncDataState {
  if (state.transactions.some((existing) => existing.id === rawTx.id)) {
    return state;
  }

  const tx = transactionSchema.parse(rawTx);
  if (!isTransactionAccountCompatible(state.accounts, tx)) {
    return state;
  }
  const nextAccounts = applyTransactionToAccounts(state.accounts, tx, 1);

  const nextCategories = tx.categoryId
    ? state.categories.map((c) =>
        c.id === tx.categoryId ? { ...c, usageCount: c.usageCount + 1 } : c,
      )
    : state.categories;

  const nextSmartDefaults =
    options?.updateSmartDefaults !== false
      ? updateSmartDefaultsForTransaction(state.smartDefaults, tx)
      : state.smartDefaults;

  return {
    ...state,
    accounts: nextAccounts,
    categories: nextCategories,
    smartDefaults: nextSmartDefaults,
    transactions: [tx, ...state.transactions],
  };
}

/**
 * Returns true when a transaction is linked to an obligation or credit card payment
 * and therefore cannot be edited directly without desynchronizing linked state.
 */
export function isTransactionLinkedForEdit(
  state: SyncDataState,
  tx: Transaction,
): boolean {
  if (tx.commitmentId) {
    return true;
  }
  if (
    state.recurringCommitments.some(
      (rc) =>
        rc.lastPaidTransactionId === tx.id ||
        rc.lastAdvanceTransactionId === tx.id,
    )
  ) {
    return true;
  }
  if (
    state.accounts.some(
      (acc) =>
        acc.lastPaymentTransactionId === tx.id ||
        Boolean(
          acc.lastPaymentInstallmentTxPrefix &&
            tx.id.startsWith(acc.lastPaymentInstallmentTxPrefix),
        ),
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Returns true when deleting a transaction directly would corrupt linked obligation
 * or multi-installment credit card payment records. Plain non-installment card
 * payments and single-transaction advance credits remain deletable (reverted cleanly).
 */
export function isTransactionLinkedForDelete(
  state: SyncDataState,
  tx: Transaction,
): boolean {
  if (
    state.accounts.some(
      (acc) =>
        (acc.lastPaymentTransactionId === tx.id &&
          Boolean(acc.lastPaymentInstallmentTxPrefix)) ||
        Boolean(
          acc.lastPaymentInstallmentTxPrefix &&
            tx.id.startsWith(acc.lastPaymentInstallmentTxPrefix),
        ),
    )
  ) {
    return true;
  }
  if (
    state.recurringCommitments.some((rc) => rc.lastPaidTransactionId === tx.id)
  ) {
    return true;
  }
  if (
    tx.commitmentId &&
    !state.recurringCommitments.some(
      (rc) => rc.lastAdvanceTransactionId === tx.id,
    )
  ) {
    return true;
  }
  return false;
}

export function deleteTransactionFromState(
  state: SyncDataState,
  transactionId: string,
  options?: { allowLinked?: boolean },
): SyncDataState {
  const tx = state.transactions.find((t) => t.id === transactionId);
  if (!tx) {
    return state;
  }
  if (!options?.allowLinked && isTransactionLinkedForDelete(state, tx)) {
    return state;
  }

  const nextAccounts = applyTransactionToAccounts(state.accounts, tx, -1).map(
    (account) => {
      if (account.lastPaymentTransactionId !== transactionId) {
        return account;
      }
      const nextRaw: Record<string, unknown> = { ...account };
      if (account.previousPaidThroughPeriod === undefined) {
        delete nextRaw.paidThroughPeriod;
      } else {
        nextRaw.paidThroughPeriod = account.previousPaidThroughPeriod;
      }
      delete nextRaw.previousPaidThroughPeriod;
      delete nextRaw.lastPaymentTransactionId;
      delete nextRaw.lastPaymentInstallmentTxPrefix;
      return accountSchema.parse(nextRaw);
    },
  );
  const nextCategories = tx.categoryId
    ? state.categories.map((c) =>
        c.id === tx.categoryId
          ? { ...c, usageCount: Math.max(0, c.usageCount - 1) }
          : c,
      )
    : state.categories;
  const nextCommitments = state.recurringCommitments.map((rc) => {
    if (rc.lastAdvanceTransactionId !== transactionId) {
      return rc;
    }
    return recurringCommitmentSchema.parse({
      ...rc,
      advanceCreditMinor: Math.max(0, (rc.advanceCreditMinor ?? 0) - tx.amountMinor),
      lastAdvanceTransactionId: undefined,
      lastAdvanceAmountMinor: undefined,
    });
  });

  return {
    ...state,
    accounts: nextAccounts,
    categories: nextCategories,
    recurringCommitments: nextCommitments,
    transactions: state.transactions.filter((t) => t.id !== transactionId),
  };
}

export function revertCommitmentOnUnpay(
  state: SyncDataState,
  commitment: RecurringCommitment,
): SyncDataState {
  if (
    !commitment.lastPaidPeriod &&
    !commitment.lastPaidTransactionId &&
    commitment.previousAdvanceCreditMinor === undefined
  ) {
    return state;
  }

  const stateAfterDelete = commitment.lastPaidTransactionId
    ? deleteTransactionFromState(state, commitment.lastPaidTransactionId, {
        allowLinked: true,
      })
    : state;

  const account = state.accounts.find((a) => a.id === commitment.accountId);
  const resolvedKind = normalizeCommitmentKind(
    commitment.kind,
    account?.accountType,
  );
  const hasTerms =
    resolvedKind === 'LOAN' ||
    resolvedKind === 'CREDIT_CARD_INSTALLMENT' ||
    (typeof commitment.totalInstallments === 'number' &&
      commitment.totalInstallments > 0);
  const cyclesToRevert = commitment.lastPaidCycles ?? 1;
  const nextPaidInstallments = hasTerms
    ? Math.max(0, commitment.paidInstallments - cyclesToRevert)
    : commitment.paidInstallments;

  let restoredNextDueDate = commitment.nextDueDate;
  if (commitment.previousNextDueDate) {
    restoredNextDueDate = commitment.previousNextDueDate;
  } else if (
    commitment.nextDueDate &&
    (isSubMonthlyFrequency(commitment.frequency) ||
      (commitment.lastPaidPeriod &&
        commitment.nextDueDate.slice(0, 7) > commitment.lastPaidPeriod))
  ) {
    restoredNextDueDate = rewindNextDueDateByCycles(
      commitment.nextDueDate,
      commitment.frequency,
      cyclesToRevert,
      commitment.dueDay,
    );
  }

  const updatedCommitment = recurringCommitmentSchema.parse({
    ...commitment,
    kind: resolvedKind,
    lastPaidPeriod: commitment.previousLastPaidPeriod,
    previousLastPaidPeriod: undefined,
    lastPaidCycles: undefined,
    lastPaidTransactionId: undefined,
    advanceCreditMinor:
      commitment.previousAdvanceCreditMinor !== undefined
        ? commitment.previousAdvanceCreditMinor
        : (commitment.advanceCreditMinor ?? 0),
    previousAdvanceCreditMinor: undefined,
    paidInstallments: nextPaidInstallments,
    isActive: hasTerms ? true : commitment.isActive,
    nextDueDate: restoredNextDueDate,
    previousNextDueDate: undefined,
  });

  return {
    ...stateAfterDelete,
    recurringCommitments: stateAfterDelete.recurringCommitments.map((rc) =>
      rc.id === commitment.id ? updatedCommitment : rc,
    ),
  };
}

export function upsertById<T extends { id: string }>(
  items: readonly T[],
  nextItem: T,
): T[] {
  const idx = items.findIndex((item) => item.id === nextItem.id);
  if (idx >= 0) {
    return items.map((item, i) => (i === idx ? nextItem : item));
  }
  return [...items, nextItem];
}

export function mergeById<T extends { id: string }>(
  existing: readonly T[],
  incoming: readonly T[],
): T[] {
  const map = new Map<string, T>();
  for (const item of existing) {
    map.set(item.id, item);
  }
  for (const item of incoming) {
    map.set(item.id, item);
  }
  return Array.from(map.values());
}

export function advanceCommitmentOnPay(
  commitment: RecurringCommitment,
  periodMonth: string,
  txId: string | undefined,
  accountType?: Account['accountType'],
  cyclesCount = 1,
  referenceDate?: Date,
  advanceAppliedMinor = 0,
): RecurringCommitment {
  const resolvedKind = normalizeCommitmentKind(commitment.kind, accountType);
  const hasTerms =
    resolvedKind === 'LOAN' ||
    resolvedKind === 'CREDIT_CARD_INSTALLMENT' ||
    (typeof commitment.totalInstallments === 'number' &&
      commitment.totalInstallments > 0);

  const effectiveCycles = resolveEffectiveCommitmentCycles(
    commitment,
    cyclesCount,
  );
  if (effectiveCycles <= 0) {
    return commitment;
  }

  const nextPaidInstallments = hasTerms
    ? commitment.paidInstallments + effectiveCycles
    : commitment.paidInstallments;
  const reachedPayoff =
    typeof commitment.totalInstallments === 'number' &&
    commitment.totalInstallments > 0 &&
    nextPaidInstallments >= commitment.totalInstallments;

  const targetPeriodMonth = resolveTargetPeriodForCommitmentPay(
    commitment,
    periodMonth,
    effectiveCycles,
  );

  const baseNextDueDate =
    commitment.nextDueDate ??
    (isSubMonthlyFrequency(commitment.frequency)
      ? resolveCommitmentDueDate(commitment, referenceDate ?? new Date())
      : undefined);
  const hasNextDueDate = Boolean(baseNextDueDate);
  const nextDueDate =
    hasNextDueDate && !reachedPayoff && baseNextDueDate
      ? advanceNextDueDateByCycles(
          baseNextDueDate,
          commitment.frequency,
          effectiveCycles,
          commitment.dueDay,
        )
      : commitment.nextDueDate;

  return recurringCommitmentSchema.parse({
    ...commitment,
    kind: resolvedKind,
    previousLastPaidPeriod: commitment.lastPaidPeriod,
    lastPaidPeriod: targetPeriodMonth,
    lastPaidCycles: effectiveCycles,
    lastPaidTransactionId: txId,
    previousAdvanceCreditMinor: commitment.advanceCreditMinor ?? 0,
    advanceCreditMinor: Math.max(
      0,
      (commitment.advanceCreditMinor ?? 0) - Math.max(0, advanceAppliedMinor),
    ),
    paidInstallments: nextPaidInstallments,
    isActive: reachedPayoff ? false : commitment.isActive,
    ...(hasNextDueDate
      ? {
          previousNextDueDate: reachedPayoff ? undefined : baseNextDueDate,
          nextDueDate,
        }
      : {}),
  });
}

export interface AccountLinkedRecordsSummary {
  transactions: Transaction[];
  expenseCount: number;
  incomeCount: number;
  transferCount: number;
  recurringCommitments: SyncDataState['recurringCommitments'];
  incomeSources: SyncDataState['incomeSources'];
  totalCount: number;
  isLinked: boolean;
}

/**
 * Finds all transactions, recurring commitments/debts, and income sources linked to an account.
 */
export function getAccountLinkedRecords(
  state: Pick<SyncDataState, 'transactions' | 'recurringCommitments'> & {
    incomeSources?: SyncDataState['incomeSources'];
  },
  accountId: string,
): AccountLinkedRecordsSummary {
  const transactions = state.transactions.filter(
    (tx) => tx.accountId === accountId || tx.toAccountId === accountId,
  );
  let expenseCount = 0;
  let incomeCount = 0;
  let transferCount = 0;
  for (const tx of transactions) {
    if (tx.type === 'EXPENSE') {
      expenseCount += 1;
    } else if (tx.type === 'INCOME') {
      incomeCount += 1;
    } else if (tx.type === 'TRANSFER') {
      transferCount += 1;
    }
  }
  const recurringCommitments = state.recurringCommitments.filter(
    (rc) => rc.accountId === accountId,
  );
  const incomeSources = (state.incomeSources ?? []).filter(
    (src) => src.accountId === accountId,
  );
  const totalCount =
    transactions.length + recurringCommitments.length + incomeSources.length;

  return {
    transactions,
    expenseCount,
    incomeCount,
    transferCount,
    recurringCommitments,
    incomeSources,
    totalCount,
    isLinked: totalCount > 0,
  };
}

export function formatLinkedNamesPreview(items: readonly { name: string }[]): string {
  const preview = items
    .slice(0, 2)
    .map((item) => item.name)
    .join(', ');
  return items.length > 2 ? `${preview}, ...` : preview;
}

/**
 * Formats a human-readable error message describing why an account cannot be deleted.
 */
export function formatAccountLinkedErrorMessage(
  summary: AccountLinkedRecordsSummary,
): string {
  if (summary.totalCount === 0) {
    return 'Account has no linked records.';
  }

  const parts: string[] = [];

  if (summary.transactions.length > 0) {
    const typeParts: string[] = [];
    if (summary.expenseCount > 0) {
      typeParts.push(
        `${summary.expenseCount} ${summary.expenseCount === 1 ? 'expense' : 'expenses'}`,
      );
    }
    if (summary.incomeCount > 0) {
      typeParts.push(`${summary.incomeCount} income`);
    }
    if (summary.transferCount > 0) {
      typeParts.push(
        `${summary.transferCount} ${summary.transferCount === 1 ? 'transfer' : 'transfers'}`,
      );
    }
    const txCount = summary.transactions.length;
    parts.push(
      `${txCount} ${txCount === 1 ? 'transaction' : 'transactions'} (${typeParts.join(', ')})`,
    );
  }

  if (summary.recurringCommitments.length > 0) {
    const count = summary.recurringCommitments.length;
    const namesPreview = formatLinkedNamesPreview(summary.recurringCommitments);
    parts.push(
      `${count} ${count === 1 ? 'debt or bill' : 'debts and bills'} (${namesPreview})`,
    );
  }

  if (summary.incomeSources.length > 0) {
    const count = summary.incomeSources.length;
    const namesPreview = formatLinkedNamesPreview(summary.incomeSources);
    parts.push(
      `${count} ${count === 1 ? 'payday source' : 'payday sources'} (${namesPreview})`,
    );
  }

  const joined = parts.length === 2 ? `${parts[0]} and ${parts[1]}` : parts.join(', ');
  return `Cannot delete this account: linked to ${joined}.`;
}

/**
 * Pure, replay-safe state transition for a single sync mutation.
 */
