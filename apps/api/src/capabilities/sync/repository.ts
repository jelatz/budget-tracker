import { isDeepStrictEqual } from 'node:util';
import {
  applySyncMutations,
  createInitialSyncDataState,
  MoneyRangeError,
  normalizeCommitmentKind,
  syncDataStateSchema,
  type SyncDataState,
  type SyncMutation,
} from '@repo/contracts';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  getMoneyCipher,
  type MoneyCipher,
} from '../../core/crypto/field-encryption';
import type { AppDatabase } from '../../core/db/client';
import { setTenantContext } from '../../core/db/tenant-context';
import {
  accounts,
  categories,
  incomeSources,
  recurringCommitments,
  syncOperations,
  transactions,
  users,
  userSettings,
} from '../../core/db/schema';
import { AppError } from '../../core/errors';

export type DbOrTx = Pick<
  AppDatabase,
  'select' | 'insert' | 'update' | 'delete'
>;

export interface SyncPullResult {
  revision: number;
  state: SyncDataState;
}

export interface SyncPushResult {
  revision: number;
  appliedOpIds: string[];
  state: SyncDataState;
}

export interface SyncRepository {
  getUserRevision(userId: string): Promise<number | null>;
  pullState(userId: string): Promise<SyncPullResult | null>;
  pushMutations(params: {
    userId: string;
    lastKnownRevision?: number;
    mutations: readonly SyncMutation[];
  }): Promise<SyncPushResult>;
}

export function isConflictingSyncMutation(
  mutation: SyncMutation,
  currentState: SyncDataState,
): boolean {
  switch (mutation.type) {
    case 'transactions.clearAll':
    case 'state.resetDemo':
    case 'transaction.update':
    case 'account.delete':
    case 'account.setBalance':
    case 'creditCard.payBill':
    case 'creditCard.unpayBill':
      return true;
    case 'backup.import':
      return mutation.mode === 'overwrite';
    case 'account.upsert':
      return currentState.accounts.some((a) => a.id === mutation.account.id);
    default:
      return false;
  }
}

function chunkArray<T>(items: readonly T[], chunkSize: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

export interface SyncStateMeta {
  state: SyncDataState;
  txSortOrderById: Map<string, number>;
  minTxSortOrder: number;
}

export interface SaveSyncStateDiffOptions {
  previousState: SyncDataState;
  txSortOrderById?: ReadonlyMap<string, number>;
  minTxSortOrder?: number;
}

export async function loadUserSyncStateWithMetaInTx(
  db: DbOrTx,
  userId: string,
  cipher: MoneyCipher = getMoneyCipher(),
): Promise<SyncStateMeta> {
  const [
    settingsRows,
    accountRows,
    categoryRows,
    txRows,
    commitmentRows,
    incomeSourceRows,
  ] = await Promise.all([
    db.select().from(userSettings).where(eq(userSettings.userId, userId)),
    db
      .select()
      .from(accounts)
      .where(eq(accounts.userId, userId))
      .orderBy(asc(accounts.sortOrder)),
    db
      .select()
      .from(categories)
      .where(eq(categories.userId, userId))
      .orderBy(asc(categories.defaultOrder)),
    db
      .select()
      .from(transactions)
      .where(eq(transactions.userId, userId))
      .orderBy(asc(transactions.sortOrder), desc(transactions.createdAt)),
    db
      .select()
      .from(recurringCommitments)
      .where(eq(recurringCommitments.userId, userId))
      .orderBy(asc(recurringCommitments.sortOrder)),
    db
      .select()
      .from(incomeSources)
      .where(eq(incomeSources.userId, userId))
      .orderBy(asc(incomeSources.sortOrder)),
  ]);

  const txSortOrderById = new Map<string, number>();
  let minTxSortOrder = 0;
  for (let i = 0; i < txRows.length; i++) {
    const row = txRows[i];
    txSortOrderById.set(row.id, row.sortOrder);
    if (i === 0 || row.sortOrder < minTxSortOrder) {
      minTxSortOrder = row.sortOrder;
    }
  }

  const settings = settingsRows[0];
  if (!settings) {
    return {
      state: createInitialSyncDataState(),
      txSortOrderById,
      minTxSortOrder,
    };
  }

  const accountTypeMap = new Map(
    accountRows.map((a) => [a.id, a.accountType] as const),
  );

  const state = syncDataStateSchema.parse({
    accounts: accountRows.map((a) => ({
      id: a.id,
      name: a.name,
      accountType: a.accountType,
      icon: a.icon,
      color: a.color,
      currency: a.currency,
      balanceMinor: cipher.decrypt(a.balanceMinor, {
        userId,
        table: 'accounts',
        rowId: a.id,
        column: 'balance_minor',
      }),
      ...(a.creditLimitMinor !== null
        ? {
            creditLimitMinor: cipher.decrypt(a.creditLimitMinor, {
              userId,
              table: 'accounts',
              rowId: a.id,
              column: 'credit_limit_minor',
            }),
          }
        : {}),
      ...(a.monthlyPaymentTargetMinor !== null
        ? {
            monthlyPaymentTargetMinor: cipher.decrypt(
              a.monthlyPaymentTargetMinor,
              {
                userId,
                table: 'accounts',
                rowId: a.id,
                column: 'monthly_payment_target_minor',
              },
            ),
          }
        : {}),
      ...(a.statementDay !== null ? { statementDay: a.statementDay } : {}),
      ...(a.dueDay !== null ? { dueDay: a.dueDay } : {}),
      ...(a.dueWeekday !== null ? { dueWeekday: a.dueWeekday } : {}),
      ...(a.dueWeekdayOrdinal !== null
        ? { dueWeekdayOrdinal: a.dueWeekdayOrdinal }
        : {}),
      ...(a.dueStartDate !== null ? { dueStartDate: a.dueStartDate } : {}),
      ...(a.paidThroughPeriod !== null
        ? { paidThroughPeriod: a.paidThroughPeriod }
        : {}),
      ...(a.previousPaidThroughPeriod !== null
        ? { previousPaidThroughPeriod: a.previousPaidThroughPeriod }
        : {}),
      ...(a.lastPaymentTransactionId !== null
        ? { lastPaymentTransactionId: a.lastPaymentTransactionId }
        : {}),
      ...(a.lastPaymentInstallmentTxPrefix !== null
        ? { lastPaymentInstallmentTxPrefix: a.lastPaymentInstallmentTxPrefix }
        : {}),
    })),
    categories: categoryRows.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      icon: c.icon,
      color: c.color,
      usageCount: c.usageCount,
      defaultOrder: c.defaultOrder,
      isCustom: c.isCustom,
      ...(c.monthlyBudgetMinor !== null
        ? {
            monthlyBudgetMinor: cipher.decrypt(c.monthlyBudgetMinor, {
              userId,
              table: 'categories',
              rowId: c.id,
              column: 'monthly_budget_minor',
            }),
          }
        : {}),
    })),
    transactions: txRows.map((t) => ({
      id: t.id,
      type: t.type,
      amountMinor: cipher.decrypt(t.amountMinor, {
        userId,
        table: 'transactions',
        rowId: t.id,
        column: 'amount_minor',
      }),
      currency: t.currency,
      accountId: t.accountId,
      ...(t.toAccountId ? { toAccountId: t.toAccountId } : {}),
      ...(t.categoryId ? { categoryId: t.categoryId } : {}),
      ...(t.incomeSourceId ? { incomeSourceId: t.incomeSourceId } : {}),
      ...(t.commitmentId ? { commitmentId: t.commitmentId } : {}),
      ...(t.merchant ? { merchant: t.merchant } : {}),
      ...(t.note ? { note: t.note } : {}),
      occurredAt: t.occurredAt.toISOString(),
      createdAt: t.createdAt.toISOString(),
    })),
    smartDefaults: {
      lastAccountId: settings.lastAccountId,
      ...(settings.lastTransferToAccountId
        ? { lastTransferToAccountId: settings.lastTransferToAccountId }
        : {}),
      recentMerchants: settings.recentMerchants,
      monthlyBudgetMinor: cipher.decrypt(settings.monthlyBudgetMinor, {
        userId,
        table: 'user_settings',
        rowId: userId,
        column: 'monthly_budget_minor',
      }),
    },
    recurringCommitments: commitmentRows.map((rc) => ({
      id: rc.id,
      name: rc.name,
      kind: normalizeCommitmentKind(
        rc.kind,
        accountTypeMap.get(rc.accountId) as 'BANK' | 'E_WALLET' | 'CASH' | 'CREDIT_CARD' | undefined,
      ),
      amountMinor: cipher.decrypt(rc.amountMinor, {
        userId,
        table: 'recurring_commitments',
        rowId: rc.id,
        column: 'amount_minor',
      }),
      currency: rc.currency,
      accountId: rc.accountId,
      categoryId: rc.categoryId,
      frequency: rc.frequency,
      dueDay: rc.dueDay,
      ...(rc.dueLabel ? { dueLabel: rc.dueLabel } : {}),
      ...(rc.nextDueDate ? { nextDueDate: rc.nextDueDate } : {}),
      ...(rc.previousNextDueDate
        ? { previousNextDueDate: rc.previousNextDueDate }
        : {}),
      isAutoPaid: rc.isAutoPaid,
      isActive: rc.isActive,
      ...(rc.totalInstallments !== null
        ? { totalInstallments: rc.totalInstallments }
        : {}),
      paidInstallments: rc.paidInstallments,
      ...(rc.lastPaidPeriod ? { lastPaidPeriod: rc.lastPaidPeriod } : {}),
      ...(rc.previousLastPaidPeriod
        ? { previousLastPaidPeriod: rc.previousLastPaidPeriod }
        : {}),
      ...(rc.lastPaidCycles !== null
        ? { lastPaidCycles: rc.lastPaidCycles }
        : {}),
      ...(rc.lastPaidTransactionId
        ? { lastPaidTransactionId: rc.lastPaidTransactionId }
        : {}),
      advanceCreditMinor:
        rc.advanceCreditMinor !== null
          ? cipher.decrypt(rc.advanceCreditMinor, {
              userId,
              table: 'recurring_commitments',
              rowId: rc.id,
              column: 'advance_credit_minor',
            })
          : 0,
      ...(rc.previousAdvanceCreditMinor !== null
        ? {
            previousAdvanceCreditMinor: cipher.decrypt(
              rc.previousAdvanceCreditMinor,
              {
                userId,
                table: 'recurring_commitments',
                rowId: rc.id,
                column: 'previous_advance_credit_minor',
              },
            ),
          }
        : {}),
      ...(rc.lastAdvanceTransactionId
        ? { lastAdvanceTransactionId: rc.lastAdvanceTransactionId }
        : {}),
      ...(rc.lastAdvanceAmountMinor !== null
        ? {
            lastAdvanceAmountMinor: cipher.decrypt(rc.lastAdvanceAmountMinor, {
              userId,
              table: 'recurring_commitments',
              rowId: rc.id,
              column: 'last_advance_amount_minor',
            }),
          }
        : {}),
      ...(rc.notes ? { notes: rc.notes } : {}),
    })),
    incomeSources: incomeSourceRows.map((src) => ({
      id: src.id,
      name: src.name,
      expectedMonthlyMinor: cipher.decrypt(src.expectedMonthlyMinor, {
        userId,
        table: 'income_sources',
        rowId: src.id,
        column: 'expected_monthly_minor',
      }),
      ...(src.typicalPayoutMinor !== null
        ? {
            typicalPayoutMinor: cipher.decrypt(src.typicalPayoutMinor, {
              userId,
              table: 'income_sources',
              rowId: src.id,
              column: 'typical_payout_minor',
            }),
          }
        : {}),
      currency: src.currency,
      accountId: src.accountId,
      categoryId: src.categoryId,
      paySchedule: src.paySchedule,
      ...(src.payDays ? { payDays: src.payDays } : {}),
      ...(src.weekday !== null ? { weekday: src.weekday } : {}),
      ...(src.weekdayOrdinals ? { weekdayOrdinals: src.weekdayOrdinals } : {}),
      ...(src.monthlyPayDay !== null ? { monthlyPayDay: src.monthlyPayDay } : {}),
      ...(src.anchorDate ? { anchorDate: src.anchorDate } : {}),
      ...(src.payDaysLabel ? { payDaysLabel: src.payDaysLabel } : {}),
      color: src.color,
      isActive: src.isActive,
      ...(src.notes ? { notes: src.notes } : {}),
    })),
  });

  return { state, txSortOrderById, minTxSortOrder };
}

export async function loadUserSyncStateInTx(
  db: DbOrTx,
  userId: string,
  cipher: MoneyCipher = getMoneyCipher(),
): Promise<SyncDataState> {
  const { state } = await loadUserSyncStateWithMetaInTx(db, userId, cipher);
  return state;
}

function collectDeletedIds<T extends { id: string }>(
  previous: readonly T[],
  next: readonly T[],
): string[] {
  const nextIds = new Set(next.map((item) => item.id));
  return previous.filter((item) => !nextIds.has(item.id)).map((item) => item.id);
}

function collectChangedOrderedItems<T extends { id: string }>(
  previous: readonly T[],
  next: readonly T[],
): Array<{ item: T; sortOrder: number }> {
  const prevById = new Map<string, { item: T; sortOrder: number }>();
  for (let i = 0; i < previous.length; i++) {
    prevById.set(previous[i].id, { item: previous[i], sortOrder: i });
  }
  const changed: Array<{ item: T; sortOrder: number }> = [];
  for (let i = 0; i < next.length; i++) {
    const item = next[i];
    const prev = prevById.get(item.id);
    if (!prev || prev.sortOrder !== i || !isDeepStrictEqual(prev.item, item)) {
      changed.push({ item, sortOrder: i });
    }
  }
  return changed;
}

export async function saveUserSyncStateInTx(
  tx: DbOrTx,
  userId: string,
  state: SyncDataState,
  cipher: MoneyCipher = getMoneyCipher(),
  diffOptions?: SaveSyncStateDiffOptions,
): Promise<void> {
  const prev = diffOptions?.previousState;

  if (!prev || !isDeepStrictEqual(prev.smartDefaults, state.smartDefaults)) {
    const encryptedMonthlyBudgetMinor = cipher.encrypt(
      state.smartDefaults.monthlyBudgetMinor,
      {
        userId,
        table: 'user_settings',
        rowId: userId,
        column: 'monthly_budget_minor',
      },
    );
    await tx
      .insert(userSettings)
      .values({
        userId,
        lastAccountId: state.smartDefaults.lastAccountId,
        lastTransferToAccountId:
          state.smartDefaults.lastTransferToAccountId ?? null,
        recentMerchants: state.smartDefaults.recentMerchants,
        monthlyBudgetMinor: encryptedMonthlyBudgetMinor,
      })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: {
          lastAccountId: state.smartDefaults.lastAccountId,
          lastTransferToAccountId:
            state.smartDefaults.lastTransferToAccountId ?? null,
          recentMerchants: state.smartDefaults.recentMerchants,
          monthlyBudgetMinor: encryptedMonthlyBudgetMinor,
        },
      });
  }

  // Delete removed rows only (never wipe unchanged tables)
  if (prev) {
    const deletedTxIds = collectDeletedIds(prev.transactions, state.transactions);
    for (const chunk of chunkArray(deletedTxIds, 200)) {
      await tx
        .delete(transactions)
        .where(
          and(eq(transactions.userId, userId), inArray(transactions.id, chunk)),
        );
    }

    const deletedAccountIds = collectDeletedIds(prev.accounts, state.accounts);
    for (const chunk of chunkArray(deletedAccountIds, 200)) {
      await tx
        .delete(accounts)
        .where(and(eq(accounts.userId, userId), inArray(accounts.id, chunk)));
    }

    const deletedCategoryIds = collectDeletedIds(prev.categories, state.categories);
    for (const chunk of chunkArray(deletedCategoryIds, 200)) {
      await tx
        .delete(categories)
        .where(and(eq(categories.userId, userId), inArray(categories.id, chunk)));
    }

    const deletedCommitmentIds = collectDeletedIds(
      prev.recurringCommitments,
      state.recurringCommitments,
    );
    for (const chunk of chunkArray(deletedCommitmentIds, 200)) {
      await tx
        .delete(recurringCommitments)
        .where(
          and(
            eq(recurringCommitments.userId, userId),
            inArray(recurringCommitments.id, chunk),
          ),
        );
    }

    const deletedIncomeSourceIds = collectDeletedIds(
      prev.incomeSources,
      state.incomeSources,
    );
    for (const chunk of chunkArray(deletedIncomeSourceIds, 200)) {
      await tx
        .delete(incomeSources)
        .where(
          and(
            eq(incomeSources.userId, userId),
            inArray(incomeSources.id, chunk),
          ),
        );
    }
  }

  // Accounts: upsert only new/modified rows
  const accountsToUpsert = prev
    ? collectChangedOrderedItems(prev.accounts, state.accounts)
    : state.accounts.map((item, sortOrder) => ({ item, sortOrder }));
  for (const chunk of chunkArray(
    accountsToUpsert.map(({ item: a, sortOrder }) => ({
      userId,
      id: a.id,
      name: a.name,
      accountType: a.accountType,
      icon: a.icon,
      color: a.color,
      currency: a.currency,
      balanceMinor: cipher.encrypt(a.balanceMinor, {
        userId,
        table: 'accounts',
        rowId: a.id,
        column: 'balance_minor',
      }),
      creditLimitMinor:
        typeof a.creditLimitMinor === 'number'
          ? cipher.encrypt(a.creditLimitMinor, {
              userId,
              table: 'accounts',
              rowId: a.id,
              column: 'credit_limit_minor',
            })
          : null,
      monthlyPaymentTargetMinor:
        typeof a.monthlyPaymentTargetMinor === 'number'
          ? cipher.encrypt(a.monthlyPaymentTargetMinor, {
              userId,
              table: 'accounts',
              rowId: a.id,
              column: 'monthly_payment_target_minor',
            })
          : null,
      statementDay: a.statementDay ?? null,
      dueDay: a.dueDay ?? null,
      dueWeekday: a.dueWeekday ?? null,
      dueWeekdayOrdinal: a.dueWeekdayOrdinal ?? null,
      dueStartDate: a.dueStartDate ?? null,
      paidThroughPeriod: a.paidThroughPeriod ?? null,
      previousPaidThroughPeriod: a.previousPaidThroughPeriod ?? null,
      lastPaymentTransactionId: a.lastPaymentTransactionId ?? null,
      lastPaymentInstallmentTxPrefix: a.lastPaymentInstallmentTxPrefix ?? null,
      sortOrder,
    })),
    200,
  )) {
    await tx
      .insert(accounts)
      .values(chunk)
      .onConflictDoUpdate({
        target: [accounts.userId, accounts.id],
        set: {
          name: sql`excluded.name`,
          accountType: sql`excluded.account_type`,
          icon: sql`excluded.icon`,
          color: sql`excluded.color`,
          currency: sql`excluded.currency`,
          balanceMinor: sql`excluded.balance_minor`,
          creditLimitMinor: sql`excluded.credit_limit_minor`,
          monthlyPaymentTargetMinor: sql`excluded.monthly_payment_target_minor`,
          statementDay: sql`excluded.statement_day`,
          dueDay: sql`excluded.due_day`,
          dueWeekday: sql`excluded.due_weekday`,
          dueWeekdayOrdinal: sql`excluded.due_weekday_ordinal`,
          dueStartDate: sql`excluded.due_start_date`,
          paidThroughPeriod: sql`excluded.paid_through_period`,
          previousPaidThroughPeriod: sql`excluded.previous_paid_through_period`,
          lastPaymentTransactionId: sql`excluded.last_payment_transaction_id`,
          lastPaymentInstallmentTxPrefix: sql`excluded.last_payment_installment_tx_prefix`,
          sortOrder: sql`excluded.sort_order`,
        },
      });
  }

  // Categories: upsert only new/modified rows
  const prevCategoriesById = prev
    ? new Map(prev.categories.map((c) => [c.id, c] as const))
    : null;
  const categoriesToUpsert = prevCategoriesById
    ? state.categories.filter((c) => {
        const prevCat = prevCategoriesById.get(c.id);
        return !prevCat || !isDeepStrictEqual(prevCat, c);
      })
    : state.categories;
  for (const chunk of chunkArray(
    categoriesToUpsert.map((c) => ({
      userId,
      id: c.id,
      name: c.name,
      type: c.type,
      icon: c.icon,
      color: c.color,
      usageCount: c.usageCount,
      defaultOrder: c.defaultOrder,
      isCustom: c.isCustom,
      monthlyBudgetMinor:
        typeof c.monthlyBudgetMinor === 'number'
          ? cipher.encrypt(c.monthlyBudgetMinor, {
              userId,
              table: 'categories',
              rowId: c.id,
              column: 'monthly_budget_minor',
            })
          : null,
    })),
    200,
  )) {
    await tx
      .insert(categories)
      .values(chunk)
      .onConflictDoUpdate({
        target: [categories.userId, categories.id],
        set: {
          name: sql`excluded.name`,
          type: sql`excluded.type`,
          icon: sql`excluded.icon`,
          color: sql`excluded.color`,
          usageCount: sql`excluded.usage_count`,
          defaultOrder: sql`excluded.default_order`,
          isCustom: sql`excluded.is_custom`,
          monthlyBudgetMinor: sql`excluded.monthly_budget_minor`,
        },
      });
  }

  // Transactions: preserve existing sortOrder; prepend new rows before minTxSortOrder
  const txSortOrderById = diffOptions?.txSortOrderById;
  const minTxSortOrder = diffOptions?.minTxSortOrder ?? 0;
  const prevTxById = prev
    ? new Map(prev.transactions.map((t) => [t.id, t] as const))
    : null;
  const newTxIds = prevTxById
    ? state.transactions.filter((t) => !prevTxById.has(t.id)).map((t) => t.id)
    : [];
  const newTxSortOrder = new Map<string, number>();
  for (let i = 0; i < newTxIds.length; i++) {
    newTxSortOrder.set(newTxIds[i], minTxSortOrder - newTxIds.length + i);
  }

  const txValues: Array<typeof transactions.$inferInsert> = [];
  for (let i = 0; i < state.transactions.length; i++) {
    const t = state.transactions[i];
    if (prevTxById) {
      const prevTx = prevTxById.get(t.id);
      if (prevTx && isDeepStrictEqual(prevTx, t)) {
        continue;
      }
    }
    const sortOrder = prevTxById
      ? (txSortOrderById?.get(t.id) ?? newTxSortOrder.get(t.id) ?? i)
      : i;
    txValues.push({
      userId,
      id: t.id,
      type: t.type,
      amountMinor: cipher.encrypt(t.amountMinor, {
        userId,
        table: 'transactions',
        rowId: t.id,
        column: 'amount_minor',
      }),
      currency: t.currency,
      accountId: t.accountId,
      toAccountId: t.toAccountId ?? null,
      categoryId: t.categoryId ?? null,
      incomeSourceId: t.incomeSourceId ?? null,
      commitmentId: t.commitmentId ?? null,
      merchant: t.merchant ?? null,
      note: t.note ?? null,
      occurredAt: new Date(t.occurredAt),
      createdAt: new Date(t.createdAt),
      sortOrder,
    });
  }
  for (const chunk of chunkArray(txValues, 200)) {
    await tx
      .insert(transactions)
      .values(chunk)
      .onConflictDoUpdate({
        target: [transactions.userId, transactions.id],
        set: {
          type: sql`excluded.type`,
          amountMinor: sql`excluded.amount_minor`,
          currency: sql`excluded.currency`,
          accountId: sql`excluded.account_id`,
          toAccountId: sql`excluded.to_account_id`,
          categoryId: sql`excluded.category_id`,
          incomeSourceId: sql`excluded.income_source_id`,
          commitmentId: sql`excluded.commitment_id`,
          merchant: sql`excluded.merchant`,
          note: sql`excluded.note`,
          occurredAt: sql`excluded.occurred_at`,
          createdAt: sql`excluded.created_at`,
          sortOrder: sql`excluded.sort_order`,
        },
      });
  }

  // Recurring commitments: upsert only new/modified rows
  const commitmentsToUpsert = prev
    ? collectChangedOrderedItems(
        prev.recurringCommitments,
        state.recurringCommitments,
      )
    : state.recurringCommitments.map((item, sortOrder) => ({ item, sortOrder }));
  for (const chunk of chunkArray(
    commitmentsToUpsert.map(({ item: rc, sortOrder }) => ({
      userId,
      id: rc.id,
      name: rc.name,
      kind: rc.kind,
      amountMinor: cipher.encrypt(rc.amountMinor, {
        userId,
        table: 'recurring_commitments',
        rowId: rc.id,
        column: 'amount_minor',
      }),
      currency: rc.currency,
      accountId: rc.accountId,
      categoryId: rc.categoryId,
      frequency: rc.frequency,
      dueDay: rc.dueDay,
      dueLabel: rc.dueLabel ?? null,
      nextDueDate: rc.nextDueDate ?? null,
      previousNextDueDate: rc.previousNextDueDate ?? null,
      isAutoPaid: rc.isAutoPaid,
      isActive: rc.isActive,
      totalInstallments: rc.totalInstallments ?? null,
      paidInstallments: rc.paidInstallments,
      lastPaidPeriod: rc.lastPaidPeriod ?? null,
      previousLastPaidPeriod: rc.previousLastPaidPeriod ?? null,
      lastPaidCycles: rc.lastPaidCycles ?? null,
      lastPaidTransactionId: rc.lastPaidTransactionId ?? null,
      advanceCreditMinor:
        rc.advanceCreditMinor > 0
          ? cipher.encrypt(rc.advanceCreditMinor, {
              userId,
              table: 'recurring_commitments',
              rowId: rc.id,
              column: 'advance_credit_minor',
            })
          : null,
      previousAdvanceCreditMinor:
        typeof rc.previousAdvanceCreditMinor === 'number'
          ? cipher.encrypt(rc.previousAdvanceCreditMinor, {
              userId,
              table: 'recurring_commitments',
              rowId: rc.id,
              column: 'previous_advance_credit_minor',
            })
          : null,
      lastAdvanceTransactionId: rc.lastAdvanceTransactionId ?? null,
      lastAdvanceAmountMinor:
        typeof rc.lastAdvanceAmountMinor === 'number'
          ? cipher.encrypt(rc.lastAdvanceAmountMinor, {
              userId,
              table: 'recurring_commitments',
              rowId: rc.id,
              column: 'last_advance_amount_minor',
            })
          : null,
      notes: rc.notes ?? null,
      sortOrder,
    })),
    200,
  )) {
    await tx
      .insert(recurringCommitments)
      .values(chunk)
      .onConflictDoUpdate({
        target: [recurringCommitments.userId, recurringCommitments.id],
        set: {
          name: sql`excluded.name`,
          kind: sql`excluded.kind`,
          amountMinor: sql`excluded.amount_minor`,
          currency: sql`excluded.currency`,
          accountId: sql`excluded.account_id`,
          categoryId: sql`excluded.category_id`,
          frequency: sql`excluded.frequency`,
          dueDay: sql`excluded.due_day`,
          dueLabel: sql`excluded.due_label`,
          nextDueDate: sql`excluded.next_due_date`,
          previousNextDueDate: sql`excluded.previous_next_due_date`,
          isAutoPaid: sql`excluded.is_auto_paid`,
          isActive: sql`excluded.is_active`,
          totalInstallments: sql`excluded.total_installments`,
          paidInstallments: sql`excluded.paid_installments`,
          lastPaidPeriod: sql`excluded.last_paid_period`,
          previousLastPaidPeriod: sql`excluded.previous_last_paid_period`,
          lastPaidCycles: sql`excluded.last_paid_cycles`,
          lastPaidTransactionId: sql`excluded.last_paid_transaction_id`,
          advanceCreditMinor: sql`excluded.advance_credit_minor`,
          previousAdvanceCreditMinor: sql`excluded.previous_advance_credit_minor`,
          lastAdvanceTransactionId: sql`excluded.last_advance_transaction_id`,
          lastAdvanceAmountMinor: sql`excluded.last_advance_amount_minor`,
          notes: sql`excluded.notes`,
          sortOrder: sql`excluded.sort_order`,
        },
      });
  }

  // Income sources: upsert only new/modified rows
  const incomeSourcesToUpsert = prev
    ? collectChangedOrderedItems(prev.incomeSources, state.incomeSources)
    : state.incomeSources.map((item, sortOrder) => ({ item, sortOrder }));
  for (const chunk of chunkArray(
    incomeSourcesToUpsert.map(({ item: src, sortOrder }) => ({
      userId,
      id: src.id,
      name: src.name,
      expectedMonthlyMinor: cipher.encrypt(src.expectedMonthlyMinor, {
        userId,
        table: 'income_sources',
        rowId: src.id,
        column: 'expected_monthly_minor',
      }),
      typicalPayoutMinor:
        typeof src.typicalPayoutMinor === 'number'
          ? cipher.encrypt(src.typicalPayoutMinor, {
              userId,
              table: 'income_sources',
              rowId: src.id,
              column: 'typical_payout_minor',
            })
          : null,
      currency: src.currency,
      accountId: src.accountId,
      categoryId: src.categoryId,
      paySchedule: src.paySchedule,
      payDays: src.payDays ?? null,
      weekday: src.weekday ?? null,
      weekdayOrdinals: src.weekdayOrdinals ?? null,
      monthlyPayDay: src.monthlyPayDay ?? null,
      anchorDate: src.anchorDate ?? null,
      payDaysLabel: src.payDaysLabel ?? null,
      color: src.color,
      isActive: src.isActive,
      notes: src.notes ?? null,
      sortOrder,
    })),
    200,
  )) {
    await tx
      .insert(incomeSources)
      .values(chunk)
      .onConflictDoUpdate({
        target: [incomeSources.userId, incomeSources.id],
        set: {
          name: sql`excluded.name`,
          expectedMonthlyMinor: sql`excluded.expected_monthly_minor`,
          typicalPayoutMinor: sql`excluded.typical_payout_minor`,
          currency: sql`excluded.currency`,
          accountId: sql`excluded.account_id`,
          categoryId: sql`excluded.category_id`,
          paySchedule: sql`excluded.pay_schedule`,
          payDays: sql`excluded.pay_days`,
          weekday: sql`excluded.weekday`,
          weekdayOrdinals: sql`excluded.weekday_ordinals`,
          monthlyPayDay: sql`excluded.monthly_pay_day`,
          anchorDate: sql`excluded.anchor_date`,
          payDaysLabel: sql`excluded.pay_days_label`,
          color: sql`excluded.color`,
          isActive: sql`excluded.is_active`,
          notes: sql`excluded.notes`,
          sortOrder: sql`excluded.sort_order`,
        },
      });
  }
}

export function createPgSyncRepository(
  db: AppDatabase,
  cipher: MoneyCipher = getMoneyCipher(),
): SyncRepository {
  return {
    async getUserRevision(userId) {
      const rows = await db
        .select({ stateRevision: users.stateRevision })
        .from(users)
        .where(eq(users.id, userId));
      return rows[0]?.stateRevision ?? null;
    },

    async pullState(userId) {
      return db.transaction(
        async (tx) => {
          await setTenantContext(tx, userId);
          const rows = await tx
            .select({ stateRevision: users.stateRevision })
            .from(users)
            .where(eq(users.id, userId));
          const userRow = rows[0];
          if (!userRow) {
            return null;
          }
          const state = await loadUserSyncStateInTx(tx, userId, cipher);
          return {
            revision: userRow.stateRevision,
            state,
          };
        },
        { isolationLevel: 'repeatable read' },
      );
    },

    async pushMutations({ userId, lastKnownRevision, mutations }) {
      return db.transaction(async (tx) => {
        await setTenantContext(tx, userId);
        const lockedUsers = await tx
          .select({
            id: users.id,
            stateRevision: users.stateRevision,
          })
          .from(users)
          .where(eq(users.id, userId))
          .for('update');

        const userRow = lockedUsers[0];
        if (!userRow) {
          throw new AppError('UNAUTHORIZED', 'Account not found.');
        }

        const {
          state: currentState,
          txSortOrderById,
          minTxSortOrder,
        } = await loadUserSyncStateWithMetaInTx(tx, userId, cipher);
        if (mutations.length === 0) {
          return {
            revision: userRow.stateRevision,
            appliedOpIds: [],
            state: currentState,
          };
        }

        const incomingOpIds = Array.from(
          new Set(mutations.map((m) => m.opId)),
        );
        const existingOps = await tx
          .select({ opId: syncOperations.opId })
          .from(syncOperations)
          .where(
            and(
              eq(syncOperations.userId, userId),
              inArray(syncOperations.opId, incomingOpIds),
            ),
          );

        const seenOpIds = new Set(existingOps.map((row) => row.opId));
        const newMutations: SyncMutation[] = [];
        for (const mutation of mutations) {
          if (!seenOpIds.has(mutation.opId)) {
            seenOpIds.add(mutation.opId);
            newMutations.push(mutation);
          }
        }

        if (newMutations.length === 0) {
          return {
            revision: userRow.stateRevision,
            appliedOpIds: mutations.map((m) => m.opId),
            state: currentState,
          };
        }

        if (
          typeof lastKnownRevision === 'number' &&
          Number(userRow.stateRevision) !== lastKnownRevision &&
          newMutations.some((m) => isConflictingSyncMutation(m, currentState))
        ) {
          throw new AppError(
            'CONFLICT',
            'Sync state is stale. Pull latest changes before retrying.',
          );
        }

        let nextState: SyncDataState;
        try {
          nextState = applySyncMutations(currentState, newMutations);
        } catch (error: unknown) {
          if (error instanceof MoneyRangeError) {
            throw new AppError('VALIDATION_ERROR', error.message);
          }
          throw error;
        }
        const nextRevision = userRow.stateRevision + 1;

        await saveUserSyncStateInTx(tx, userId, nextState, cipher, {
          previousState: currentState,
          txSortOrderById,
          minTxSortOrder,
        });

        for (const chunk of chunkArray(
          newMutations.map((m) => ({
            userId,
            opId: m.opId,
            mutationType: m.type,
            appliedRevision: nextRevision,
          })),
          200,
        )) {
          await tx.insert(syncOperations).values(chunk).onConflictDoNothing();
        }

        await tx
          .update(users)
          .set({
            stateRevision: nextRevision,
            updatedAt: new Date(),
          })
          .where(eq(users.id, userId));

        return {
          revision: nextRevision,
          appliedOpIds: mutations.map((m) => m.opId),
          state: nextState,
        };
      });
    },
  };
}
