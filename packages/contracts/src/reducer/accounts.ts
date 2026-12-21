import { assertSafeMoneyMinor } from '../money';
import {
  accountSchema,
  categorySchema,
  smartDefaultsSchema,
} from '../transactions.schema';
import type { SyncDataState, SyncMutation } from '../sync.schema';
import {
  getAccountLinkedRecords,
  upsertById,
} from './helpers';

export function applyAccountMutation(
  state: SyncDataState,
  mutation: SyncMutation,
): SyncDataState | null {
  switch (mutation.type) {
    case 'account.upsert': {
      const saved = accountSchema.parse(mutation.account);
      const existing = state.accounts.find((a) => a.id === saved.id);
      const nextAccount = existing
        ? {
            ...saved,
            balanceMinor: existing.balanceMinor,
            ...(saved.paidThroughPeriod === undefined &&
            existing.paidThroughPeriod !== undefined
              ? { paidThroughPeriod: existing.paidThroughPeriod }
              : {}),
            ...(saved.previousPaidThroughPeriod === undefined &&
            existing.previousPaidThroughPeriod !== undefined
              ? { previousPaidThroughPeriod: existing.previousPaidThroughPeriod }
              : {}),
            ...(saved.lastPaymentTransactionId === undefined &&
            existing.lastPaymentTransactionId !== undefined
              ? { lastPaymentTransactionId: existing.lastPaymentTransactionId }
              : {}),
            ...(saved.lastPaymentInstallmentTxPrefix === undefined &&
            existing.lastPaymentInstallmentTxPrefix !== undefined
              ? {
                  lastPaymentInstallmentTxPrefix:
                    existing.lastPaymentInstallmentTxPrefix,
                }
              : {}),
          }
        : saved;
      return {
        ...state,
        accounts: upsertById(state.accounts, nextAccount),
      };
    }

    case 'account.updateMetadata': {
      const existing = state.accounts.find((a) => a.id === mutation.account.id);
      if (!existing) {
        return state;
      }
      const updated = accountSchema.parse({
        ...mutation.account,
        balanceMinor: existing.balanceMinor,
        ...(mutation.account.paidThroughPeriod === undefined &&
        existing.paidThroughPeriod !== undefined
          ? { paidThroughPeriod: existing.paidThroughPeriod }
          : {}),
        ...(mutation.account.previousPaidThroughPeriod === undefined &&
        existing.previousPaidThroughPeriod !== undefined
          ? { previousPaidThroughPeriod: existing.previousPaidThroughPeriod }
          : {}),
        ...(mutation.account.lastPaymentTransactionId === undefined &&
        existing.lastPaymentTransactionId !== undefined
          ? { lastPaymentTransactionId: existing.lastPaymentTransactionId }
          : {}),
        ...(mutation.account.lastPaymentInstallmentTxPrefix === undefined &&
        existing.lastPaymentInstallmentTxPrefix !== undefined
          ? {
              lastPaymentInstallmentTxPrefix:
                existing.lastPaymentInstallmentTxPrefix,
            }
          : {}),
      });
      return {
        ...state,
        accounts: state.accounts.map((a) =>
          a.id === updated.id ? updated : a,
        ),
      };
    }

    case 'account.setBalance': {
      const existing = state.accounts.find((a) => a.id === mutation.accountId);
      if (!existing) {
        return state;
      }
      const updated = accountSchema.parse({
        ...existing,
        balanceMinor: assertSafeMoneyMinor(mutation.balanceMinor),
      });
      return {
        ...state,
        accounts: state.accounts.map((a) =>
          a.id === updated.id ? updated : a,
        ),
      };
    }

    case 'account.delete': {
      if (state.accounts.length <= 1) {
        return state;
      }
      if (getAccountLinkedRecords(state, mutation.id).isLinked) {
        return state;
      }

      const nextAccounts = state.accounts.filter((a) => a.id !== mutation.id);
      if (nextAccounts.length === state.accounts.length) {
        return state;
      }

      const fallbackAccountId = nextAccounts[0]?.id;
      let nextSmartDefaults = state.smartDefaults;
      if (fallbackAccountId) {
        const lastAccountId =
          state.smartDefaults.lastAccountId === mutation.id
            ? fallbackAccountId
            : state.smartDefaults.lastAccountId;
        const lastTransferToAccountId =
          state.smartDefaults.lastTransferToAccountId === mutation.id
            ? (nextAccounts.find((a) => a.id !== lastAccountId)?.id ??
              fallbackAccountId)
            : state.smartDefaults.lastTransferToAccountId;

        nextSmartDefaults = {
          ...state.smartDefaults,
          lastAccountId,
          lastTransferToAccountId,
        };
      }

      return {
        ...state,
        accounts: nextAccounts,
        smartDefaults: nextSmartDefaults,
      };
    }

    case 'category.create': {
      if (state.categories.some((c) => c.id === mutation.category.id)) {
        return state;
      }
      const savedCategory = categorySchema.parse(mutation.category);
      return {
        ...state,
        categories: [...state.categories, savedCategory],
      };
    }

    case 'budget.updateMonthly': {
      return {
        ...state,
        smartDefaults: smartDefaultsSchema.parse({
          ...state.smartDefaults,
          monthlyBudgetMinor: mutation.monthlyBudgetMinor,
        }),
      };
    }

    case 'category.updateBudget': {
      const targetIndex = state.categories.findIndex(
        (c) => c.id === mutation.categoryId,
      );
      if (targetIndex < 0) {
        return state;
      }
      const target = state.categories[targetIndex];
      if (target.type !== 'EXPENSE') {
        return state;
      }
      const nextCategories = state.categories.slice();
      if (mutation.monthlyBudgetMinor === null) {
        const { monthlyBudgetMinor: _removed, ...rest } = target;
        nextCategories[targetIndex] = categorySchema.parse(rest);
      } else {
        nextCategories[targetIndex] = categorySchema.parse({
          ...target,
          monthlyBudgetMinor: mutation.monthlyBudgetMinor,
        });
      }
      return {
        ...state,
        categories: nextCategories,
      };
    }

    default:
      return null;
  }
}
