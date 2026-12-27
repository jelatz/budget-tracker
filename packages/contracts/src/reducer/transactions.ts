import { transactionSchema, type Transaction } from '../transactions.schema';
import type { SyncDataState, SyncMutation } from '../sync.schema';
import {
  addTransactionToState,
  applyTransactionToAccounts,
  deleteTransactionFromState,
  isTransactionAccountCompatible,
  isTransactionLinkedForEdit,
  updateSmartDefaultsForTransaction,
} from './helpers';

export function applyTransactionMutation(
  state: SyncDataState,
  mutation: SyncMutation,
): SyncDataState | null {
  switch (mutation.type) {
    case 'transaction.create': {
      return addTransactionToState(state, mutation.transaction);
    }

    case 'transaction.createBatch': {
      let nextAccounts = state.accounts;
      let nextCategories = state.categories;
      const existingIds = new Set(state.transactions.map((t) => t.id));
      const newTransactions: Transaction[] = [];

      for (const rawTx of mutation.transactions) {
        if (existingIds.has(rawTx.id)) {
          continue;
        }
        const tx = transactionSchema.parse(rawTx);
        if (!isTransactionAccountCompatible(nextAccounts, tx)) {
          continue;
        }
        existingIds.add(tx.id);
        nextAccounts = applyTransactionToAccounts(nextAccounts, tx, 1);
        if (tx.categoryId) {
          nextCategories = nextCategories.map((c) =>
            c.id === tx.categoryId
              ? { ...c, usageCount: c.usageCount + 1 }
              : c,
          );
        }
        newTransactions.push(tx);
      }

      if (newTransactions.length === 0) {
        return state;
      }

      return {
        ...state,
        accounts: nextAccounts,
        categories: nextCategories,
        transactions: [...newTransactions, ...state.transactions],
      };
    }

    case 'transaction.update': {
      const existingIndex = state.transactions.findIndex(
        (t) => t.id === mutation.input.id,
      );
      if (existingIndex < 0) {
        return state;
      }

      const existingTx = state.transactions[existingIndex];
      if (isTransactionLinkedForEdit(state, existingTx)) {
        return state;
      }
      const updatedTx = transactionSchema.parse({
        ...mutation.input,
        createdAt: existingTx.createdAt,
      } as Transaction);
      if (!isTransactionAccountCompatible(state.accounts, updatedTx)) {
        return state;
      }

      const revertedAccounts = applyTransactionToAccounts(
        state.accounts,
        existingTx,
        -1,
      );
      const nextAccounts = applyTransactionToAccounts(
        revertedAccounts,
        updatedTx,
        1,
      );

      const oldCategoryId = existingTx.categoryId;
      const newCategoryId = updatedTx.categoryId;
      const nextCategories =
        oldCategoryId !== newCategoryId
          ? state.categories.map((c) => {
              const delta =
                (newCategoryId === c.id ? 1 : 0) -
                (oldCategoryId === c.id ? 1 : 0);
              if (delta === 0) {
                return c;
              }
              return {
                ...c,
                usageCount: Math.max(0, c.usageCount + delta),
              };
            })
          : state.categories;

      const nextSmartDefaults = updateSmartDefaultsForTransaction(
        state.smartDefaults,
        updatedTx,
      );

      return {
        ...state,
        accounts: nextAccounts,
        categories: nextCategories,
        smartDefaults: nextSmartDefaults,
        transactions: state.transactions.map((t, index) =>
          index === existingIndex ? updatedTx : t,
        ),
      };
    }

    case 'transaction.delete': {
      return deleteTransactionFromState(state, mutation.id);
    }

    case 'transactions.clearAll': {
      return {
        ...state,
        transactions: [],
        accounts: state.accounts.map(
          ({
            paidThroughPeriod: _ptp,
            previousPaidThroughPeriod: _pptp,
            lastPaymentTransactionId: _lptid,
            lastPaymentInstallmentTxPrefix: _lpip,
            ...account
          }) => ({ ...account, balanceMinor: 0 }),
        ),
        categories: state.categories.map((c) => ({ ...c, usageCount: 0 })),
        recurringCommitments: state.recurringCommitments.map(
          ({
            previousNextDueDate: _pndd,
            lastPaidPeriod: _lpp,
            previousLastPaidPeriod: _plpp,
            lastPaidCycles: _lpc,
            lastPaidTransactionId: _lptid,
            previousAdvanceCreditMinor: _pacm,
            lastAdvanceTransactionId: _latid,
            lastAdvanceAmountMinor: _laam,
            ...commitment
          }) => ({
            ...commitment,
            paidInstallments: 0,
            advanceCreditMinor: 0,
          }),
        ),
      };
    }

    default:
      return null;
  }
}
