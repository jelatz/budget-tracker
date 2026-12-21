import {
  incomeSourceSchema,
} from '../income-plan.schema';
import {
  accountSchema,
  categorySchema,
  smartDefaultsSchema,
  transactionSchema,
} from '../transactions.schema';
import {
  recurringCommitmentSchema,
} from '../recurring.schema';
import type { SyncDataState, SyncMutation } from '../sync.schema';
import {
  addTransactionToState,
  createInitialSyncDataState,
  mergeById,
  truncateText,
  upsertById,
} from './helpers';

export function applyIncomeOrBackupMutation(
  state: SyncDataState,
  mutation: SyncMutation,
): SyncDataState | null {
  switch (mutation.type) {
    case 'incomeSource.upsert': {
      const saved = incomeSourceSchema.parse(mutation.source);
      return {
        ...state,
        incomeSources: upsertById(state.incomeSources, saved),
      };
    }

    case 'incomeSource.delete': {
      return {
        ...state,
        incomeSources: state.incomeSources.filter((src) => src.id !== mutation.id),
      };
    }

    case 'incomeSource.logPayday': {
      const source = state.incomeSources.find((src) => src.id === mutation.sourceId);
      if (!source) {
        return state;
      }
      if (state.transactions.some((tx) => tx.id === mutation.transactionId)) {
        return state;
      }
      const targetAccountId = mutation.accountId ?? source.accountId;
      const targetAccount = state.accounts.find((a) => a.id === targetAccountId);
      if (!targetAccount || targetAccount.currency !== source.currency) {
        return state;
      }

      const tx = transactionSchema.parse({
        id: mutation.transactionId,
        type: 'INCOME',
        amountMinor: mutation.amountMinor,
        currency: targetAccount.currency,
        accountId: targetAccountId,
        categoryId: source.categoryId || 'cat-salary',
        incomeSourceId: source.id,
        merchant: truncateText(source.name, 80) || 'Salary',
        ...(mutation.note ? { note: truncateText(mutation.note, 280) } : {}),
        occurredAt: mutation.occurredAt,
        createdAt: mutation.occurredAt,
      });

      return addTransactionToState(state, tx);
    }

    case 'state.resetDemo': {
      const parsedDate = new Date(mutation.referenceIso);
      return createInitialSyncDataState(
        Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate,
      );
    }

    case 'backup.import': {
      const { envelope, mode } = mutation;
      if (mode === 'overwrite') {
        const dedupedAccounts = mergeById([], envelope.data.accounts).map((a) =>
          accountSchema.parse(a),
        );
        const safeAccounts =
          dedupedAccounts.length > 0 ? dedupedAccounts : state.accounts;

        return {
          accounts: safeAccounts,
          categories: mergeById([], envelope.data.categories).map((c) =>
            categorySchema.parse(c),
          ),
          transactions: mergeById([], envelope.data.transactions).map((t) =>
            transactionSchema.parse(t),
          ),
          recurringCommitments: mergeById(
            [],
            envelope.data.recurringCommitments,
          ).map((rc) => recurringCommitmentSchema.parse(rc)),
          incomeSources: mergeById([], envelope.data.incomeSources ?? []).map((src) =>
            incomeSourceSchema.parse(src),
          ),
          smartDefaults: envelope.data.smartDefaults
            ? smartDefaultsSchema.parse(envelope.data.smartDefaults)
            : state.smartDefaults,
        };
      }

      const mergedMerchants = Array.from(
        new Set([
          ...state.smartDefaults.recentMerchants,
          ...(envelope.data.smartDefaults?.recentMerchants ?? []),
        ]),
      ).slice(0, 16);

      return {
        accounts: mergeById(state.accounts, envelope.data.accounts).map((a) =>
          accountSchema.parse(a),
        ),
        categories: mergeById(state.categories, envelope.data.categories).map(
          (c) => categorySchema.parse(c),
        ),
        transactions: mergeById(
          state.transactions,
          envelope.data.transactions,
        ).map((t) => transactionSchema.parse(t)),
        recurringCommitments: mergeById(
          state.recurringCommitments,
          envelope.data.recurringCommitments,
        ).map((rc) => recurringCommitmentSchema.parse(rc)),
        incomeSources: mergeById(
          state.incomeSources,
          envelope.data.incomeSources ?? [],
        ).map((src) => incomeSourceSchema.parse(src)),
        smartDefaults: smartDefaultsSchema.parse({
          ...state.smartDefaults,
          recentMerchants: mergedMerchants,
          monthlyBudgetMinor:
            envelope.data.smartDefaults?.monthlyBudgetMinor ??
            state.smartDefaults.monthlyBudgetMinor,
        }),
      };
    }
    default:
      return null;
  }
}
