import {
  accountSchema,
  normalizeLegacyAccountType,
  type Account,
  type UpdateAccountRequest,
} from '@repo/contracts';
import { and, asc, eq, or } from 'drizzle-orm';
import {
  getMoneyCipher,
  type MoneyCipher,
} from '../../core/crypto/field-encryption';
import type { AppDatabase } from '../../core/db/client';
import { setTenantContext } from '../../core/db/tenant-context';
import {
  accounts,
  incomeSources,
  recurringCommitments,
  transactions,
  users,
  userSettings,
} from '../../core/db/schema';
import { AppError } from '../../core/errors';

export interface AccountsRepository {
  listAccounts(userId: string): Promise<{ accounts: Account[]; revision: number }>;
  getAccountById(
    userId: string,
    accountId: string,
  ): Promise<{ account: Account; revision: number } | null>;
  createAccount(
    userId: string,
    account: Account,
  ): Promise<{ account: Account; revision: number }>;
  updateAccountMetadata(
    userId: string,
    accountId: string,
    patch: UpdateAccountRequest,
  ): Promise<{ account: Account; revision: number } | null>;
  deleteAccountById(
    userId: string,
    accountId: string,
  ): Promise<{ deletedAccountId: string; revision: number }>;
}

function mapAccountRow(
  row: typeof accounts.$inferSelect,
  cipher: MoneyCipher,
): Account {
  return accountSchema.parse({
    id: row.id,
    name: row.name,
    accountType: normalizeLegacyAccountType(row.accountType),
    icon: row.icon,
    color: row.color,
    currency: row.currency,
    balanceMinor: cipher.decrypt(row.balanceMinor, {
      userId: row.userId,
      table: 'accounts',
      rowId: row.id,
      column: 'balance_minor',
    }),
    ...(row.creditLimitMinor !== null
      ? {
          creditLimitMinor: cipher.decrypt(row.creditLimitMinor, {
            userId: row.userId,
            table: 'accounts',
            rowId: row.id,
            column: 'credit_limit_minor',
          }),
        }
      : {}),
    ...(row.monthlyPaymentTargetMinor !== null
      ? {
          monthlyPaymentTargetMinor: cipher.decrypt(
            row.monthlyPaymentTargetMinor,
            {
              userId: row.userId,
              table: 'accounts',
              rowId: row.id,
              column: 'monthly_payment_target_minor',
            },
          ),
        }
      : {}),
    ...(row.statementDay !== null ? { statementDay: row.statementDay } : {}),
    ...(row.dueDay !== null ? { dueDay: row.dueDay } : {}),
    ...(row.dueWeekday !== null ? { dueWeekday: row.dueWeekday } : {}),
    ...(row.dueWeekdayOrdinal !== null
      ? { dueWeekdayOrdinal: row.dueWeekdayOrdinal }
      : {}),
    ...(row.dueStartDate !== null ? { dueStartDate: row.dueStartDate } : {}),
    ...(row.paidThroughPeriod !== null
      ? { paidThroughPeriod: row.paidThroughPeriod }
      : {}),
    ...(row.previousPaidThroughPeriod !== null
      ? { previousPaidThroughPeriod: row.previousPaidThroughPeriod }
      : {}),
    ...(row.lastPaymentTransactionId !== null
      ? { lastPaymentTransactionId: row.lastPaymentTransactionId }
      : {}),
    ...(row.lastPaymentInstallmentTxPrefix !== null
      ? { lastPaymentInstallmentTxPrefix: row.lastPaymentInstallmentTxPrefix }
      : {}),
  });
}

export function createPgAccountsRepository(
  db: AppDatabase,
  cipher: MoneyCipher = getMoneyCipher(),
): AccountsRepository {
  return {
    async listAccounts(userId) {
      return db.transaction(async (tx) => {
        await setTenantContext(tx, userId);
        const [userRows, accountRows] = await Promise.all([
          tx
            .select({ stateRevision: users.stateRevision })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1),
          tx
            .select()
            .from(accounts)
            .where(eq(accounts.userId, userId))
            .orderBy(asc(accounts.sortOrder)),
        ]);

        const userRow = userRows[0];
        if (!userRow) {
          throw new AppError('UNAUTHORIZED', 'Account not found.');
        }

        return {
          accounts: accountRows.map((row) => mapAccountRow(row, cipher)),
          revision: Number(userRow.stateRevision),
        };
      });
    },

    async getAccountById(userId, accountId) {
      return db.transaction(async (tx) => {
        await setTenantContext(tx, userId);
        const [userRows, accountRows] = await Promise.all([
          tx
            .select({ stateRevision: users.stateRevision })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1),
          tx
            .select()
            .from(accounts)
            .where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)))
            .limit(1),
        ]);

        const userRow = userRows[0];
        if (!userRow) {
          throw new AppError('UNAUTHORIZED', 'Account not found.');
        }
        const row = accountRows[0];
        if (!row) {
          return null;
        }

        return {
          account: mapAccountRow(row, cipher),
          revision: Number(userRow.stateRevision),
        };
      });
    },

    async createAccount(userId, account) {
      return db.transaction(async (tx) => {
        await setTenantContext(tx, userId);
        const [userRow] = await tx
          .select({ stateRevision: users.stateRevision })
          .from(users)
          .where(eq(users.id, userId))
          .for('update');

        if (!userRow) {
          throw new AppError('UNAUTHORIZED', 'Account not found.');
        }

        const existingRows = await tx
          .select({ id: accounts.id, sortOrder: accounts.sortOrder })
          .from(accounts)
          .where(eq(accounts.userId, userId));

        if (existingRows.some((row) => row.id === account.id)) {
          throw new AppError(
            'CONFLICT',
            `Account with id "${account.id}" already exists.`,
          );
        }

        const nextSortOrder =
          existingRows.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;

        await tx.insert(accounts).values({
          userId,
          id: account.id,
          name: account.name,
          accountType: account.accountType,
          icon: account.icon,
          color: account.color,
          currency: account.currency,
          balanceMinor: cipher.encrypt(account.balanceMinor, {
            userId,
            table: 'accounts',
            rowId: account.id,
            column: 'balance_minor',
          }),
          creditLimitMinor:
            typeof account.creditLimitMinor === 'number'
              ? cipher.encrypt(account.creditLimitMinor, {
                  userId,
                  table: 'accounts',
                  rowId: account.id,
                  column: 'credit_limit_minor',
                })
              : null,
          monthlyPaymentTargetMinor:
            typeof account.monthlyPaymentTargetMinor === 'number'
              ? cipher.encrypt(account.monthlyPaymentTargetMinor, {
                  userId,
                  table: 'accounts',
                  rowId: account.id,
                  column: 'monthly_payment_target_minor',
                })
              : null,
          statementDay: account.statementDay ?? null,
          dueDay: account.dueDay ?? null,
          dueWeekday: account.dueWeekday ?? null,
          dueWeekdayOrdinal: account.dueWeekdayOrdinal ?? null,
          dueStartDate: account.dueStartDate ?? null,
          paidThroughPeriod: account.paidThroughPeriod ?? null,
          previousPaidThroughPeriod: account.previousPaidThroughPeriod ?? null,
          lastPaymentTransactionId: account.lastPaymentTransactionId ?? null,
          lastPaymentInstallmentTxPrefix:
            account.lastPaymentInstallmentTxPrefix ?? null,
          sortOrder: nextSortOrder,
        });

        const nextRevision = Number(userRow.stateRevision) + 1;
        await tx
          .update(users)
          .set({ stateRevision: nextRevision, updatedAt: new Date() })
          .where(eq(users.id, userId));

        return { account, revision: nextRevision };
      });
    },

    async updateAccountMetadata(userId, accountId, patch) {
      return db.transaction(async (tx) => {
        await setTenantContext(tx, userId);
        const [userRow] = await tx
          .select({ stateRevision: users.stateRevision })
          .from(users)
          .where(eq(users.id, userId))
          .for('update');

        if (!userRow) {
          throw new AppError('UNAUTHORIZED', 'Account not found.');
        }

        const [existing] = await tx
          .select()
          .from(accounts)
          .where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)))
          .limit(1);

        if (!existing) {
          return null;
        }

        const [updated] = await tx
          .update(accounts)
          .set({
            name: patch.name ?? existing.name,
            accountType: patch.accountType ?? existing.accountType,
            icon: patch.icon ?? existing.icon,
            color: patch.color ?? existing.color,
            creditLimitMinor:
              patch.creditLimitMinor !== undefined
                ? cipher.encrypt(patch.creditLimitMinor, {
                    userId,
                    table: 'accounts',
                    rowId: accountId,
                    column: 'credit_limit_minor',
                  })
                : existing.creditLimitMinor,
            monthlyPaymentTargetMinor:
              patch.monthlyPaymentTargetMinor !== undefined
                ? cipher.encrypt(patch.monthlyPaymentTargetMinor, {
                    userId,
                    table: 'accounts',
                    rowId: accountId,
                    column: 'monthly_payment_target_minor',
                  })
                : existing.monthlyPaymentTargetMinor,
            statementDay: patch.statementDay ?? existing.statementDay,
            dueDay: patch.dueDay ?? existing.dueDay,
            dueWeekday: patch.dueWeekday ?? existing.dueWeekday,
            dueWeekdayOrdinal:
              patch.dueWeekdayOrdinal ?? existing.dueWeekdayOrdinal,
            dueStartDate: patch.dueStartDate ?? existing.dueStartDate,
            paidThroughPeriod:
              patch.paidThroughPeriod ?? existing.paidThroughPeriod,
          })
          .where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)))
          .returning();

        const nextRevision = Number(userRow.stateRevision) + 1;
        await tx
          .update(users)
          .set({ stateRevision: nextRevision, updatedAt: new Date() })
          .where(eq(users.id, userId));

        return {
          account: mapAccountRow(updated, cipher),
          revision: nextRevision,
        };
      });
    },

    async deleteAccountById(userId, accountId) {
      return db.transaction(async (tx) => {
        await setTenantContext(tx, userId);
        const [userRow] = await tx
          .select({ stateRevision: users.stateRevision })
          .from(users)
          .where(eq(users.id, userId))
          .for('update');

        if (!userRow) {
          throw new AppError('UNAUTHORIZED', 'Account not found.');
        }

        const userAccounts = await tx
          .select({ id: accounts.id })
          .from(accounts)
          .where(eq(accounts.userId, userId))
          .orderBy(asc(accounts.sortOrder));

        const exists = userAccounts.some((acc) => acc.id === accountId);
        if (!exists) {
          throw new AppError('NOT_FOUND', `Account "${accountId}" not found.`);
        }

        if (userAccounts.length <= 1) {
          throw new AppError(
            'CONFLICT',
            'Cannot delete the last remaining account.',
          );
        }

        const [linkedTransactions, linkedCommitments, linkedIncomeSources] =
          await Promise.all([
            tx
              .select({ id: transactions.id, type: transactions.type })
              .from(transactions)
              .where(
                and(
                  eq(transactions.userId, userId),
                  or(
                    eq(transactions.accountId, accountId),
                    eq(transactions.toAccountId, accountId),
                  ),
                ),
              ),
            tx
              .select({
                id: recurringCommitments.id,
                name: recurringCommitments.name,
              })
              .from(recurringCommitments)
              .where(
                and(
                  eq(recurringCommitments.userId, userId),
                  eq(recurringCommitments.accountId, accountId),
                ),
              ),
            tx
              .select({ id: incomeSources.id, name: incomeSources.name })
              .from(incomeSources)
              .where(
                and(
                  eq(incomeSources.userId, userId),
                  eq(incomeSources.accountId, accountId),
                ),
              ),
          ]);

        if (
          linkedTransactions.length > 0 ||
          linkedCommitments.length > 0 ||
          linkedIncomeSources.length > 0
        ) {
          const parts: string[] = [];
          if (linkedTransactions.length > 0) {
            parts.push(
              `${linkedTransactions.length} ${
                linkedTransactions.length === 1 ? 'transaction' : 'transactions'
              }`,
            );
          }
          if (linkedCommitments.length > 0) {
            parts.push(
              `${linkedCommitments.length} ${
                linkedCommitments.length === 1 ? 'obligation' : 'obligations'
              }`,
            );
          }
          if (linkedIncomeSources.length > 0) {
            parts.push(
              `${linkedIncomeSources.length} ${
                linkedIncomeSources.length === 1
                  ? 'payday source'
                  : 'payday sources'
              }`,
            );
          }
          throw new AppError(
            'CONFLICT',
            `Cannot delete account while linked to ${parts.join(', ')}. Reassign or delete them first.`,
          );
        }

        await tx
          .delete(accounts)
          .where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)));

        const fallbackAccountId =
          userAccounts.find((acc) => acc.id !== accountId)?.id ?? '';

        const [settings] = await tx
          .select()
          .from(userSettings)
          .where(eq(userSettings.userId, userId))
          .limit(1);

        if (settings) {
          const nextLastAccountId =
            settings.lastAccountId === accountId
              ? fallbackAccountId
              : settings.lastAccountId;
          const nextTransferTo =
            settings.lastTransferToAccountId === accountId
              ? null
              : settings.lastTransferToAccountId;

          if (
            nextLastAccountId !== settings.lastAccountId ||
            nextTransferTo !== settings.lastTransferToAccountId
          ) {
            await tx
              .update(userSettings)
              .set({
                lastAccountId: nextLastAccountId,
                lastTransferToAccountId: nextTransferTo,
              })
              .where(eq(userSettings.userId, userId));
          }
        }

        const nextRevision = Number(userRow.stateRevision) + 1;
        await tx
          .update(users)
          .set({ stateRevision: nextRevision, updatedAt: new Date() })
          .where(eq(users.id, userId));

        return { deletedAccountId: accountId, revision: nextRevision };
      });
    },
  };
}
