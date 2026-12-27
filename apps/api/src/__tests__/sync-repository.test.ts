import {
  DEFAULT_CURRENCY,
  MAX_SAFE_MONEY_MINOR,
} from '@repo/contracts';
import { describe, expect, it } from 'vitest';
import { createMoneyCipher } from '../core/crypto/field-encryption';
import type { AppDatabase } from '../core/db/client';
import {
  accounts as accountsTable,
  categories as categoriesTable,
  incomeSources as incomeSourcesTable,
  recurringCommitments as recurringCommitmentsTable,
  transactions as transactionsTable,
  userSettings as userSettingsTable,
} from '../core/db/schema';
import { createPgSyncRepository } from '../capabilities/sync/repository';
import { createPgTransactionsRepository } from '../capabilities/transactions/repository';

const cipher = createMoneyCipher({
  primaryKey: Buffer.from('0123456789abcdef'.repeat(4), 'hex'),
});

function buildSeededSelectRows(userId: string) {
  const now = new Date('2026-11-27T12:00:00.000Z');
  return [
    [{ id: userId, stateRevision: 5 }],
    [
      {
        userId,
        lastAccountId: 'account-bank',
        lastTransferToAccountId: null,
        recentMerchants: [],
        monthlyBudgetMinor: cipher.encrypt(250000, {
          userId,
          table: 'user_settings',
          rowId: userId,
          column: 'monthly_budget_minor',
        }),
      },
    ],
    [
      {
        userId,
        id: 'account-bank',
        name: 'Main Bank',
        accountType: 'BANK',
        icon: '🏦',
        color: '#1B4332',
        currency: DEFAULT_CURRENCY,
        balanceMinor: cipher.encrypt(100000, {
          userId,
          table: 'accounts',
          rowId: 'account-bank',
          column: 'balance_minor',
        }),
        creditLimitMinor: null,
        monthlyPaymentTargetMinor: null,
        statementDay: null,
        dueDay: null,
        dueWeekday: null,
        dueWeekdayOrdinal: null,
        dueStartDate: null,
        paidThroughPeriod: null,
        previousPaidThroughPeriod: null,
        lastPaymentTransactionId: null,
        lastPaymentInstallmentTxPrefix: null,
        sortOrder: 0,
      },
    ],
    [
      {
        userId,
        id: 'cat-daily-living',
        name: 'Daily Living',
        type: 'EXPENSE',
        icon: '🛒',
        color: '#1E6F4E',
        usageCount: 1,
        defaultOrder: 0,
        isCustom: false,
        monthlyBudgetMinor: null,
      },
    ],
    [
      {
        userId,
        id: 'tx-existing-1',
        type: 'EXPENSE',
        amountMinor: cipher.encrypt(2000, {
          userId,
          table: 'transactions',
          rowId: 'tx-existing-1',
          column: 'amount_minor',
        }),
        currency: DEFAULT_CURRENCY,
        accountId: 'account-bank',
        toAccountId: null,
        categoryId: 'cat-daily-living',
        incomeSourceId: null,
        commitmentId: null,
        merchant: 'Old Coffee',
        note: null,
        occurredAt: now,
        createdAt: now,
        sortOrder: 10,
      },
    ],
    [
      {
        userId,
        id: 'rc-1',
        name: 'Internet',
        kind: 'BILL',
        amountMinor: cipher.encrypt(150000, {
          userId,
          table: 'recurring_commitments',
          rowId: 'rc-1',
          column: 'amount_minor',
        }),
        currency: DEFAULT_CURRENCY,
        accountId: 'account-bank',
        categoryId: 'cat-daily-living',
        frequency: 'MONTHLY',
        dueDay: 15,
        dueLabel: null,
        nextDueDate: null,
        previousNextDueDate: null,
        isAutoPaid: false,
        isActive: true,
        totalInstallments: null,
        paidInstallments: 0,
        lastPaidPeriod: null,
        previousLastPaidPeriod: null,
        lastPaidCycles: null,
        lastPaidTransactionId: null,
        advanceCreditMinor: null,
        previousAdvanceCreditMinor: null,
        lastAdvanceTransactionId: null,
        lastAdvanceAmountMinor: null,
        notes: null,
        sortOrder: 0,
      },
    ],
    [
      {
        userId,
        id: 'src-1',
        name: 'Salary',
        expectedMonthlyMinor: cipher.encrypt(5000000, {
          userId,
          table: 'income_sources',
          rowId: 'src-1',
          column: 'expected_monthly_minor',
        }),
        typicalPayoutMinor: null,
        currency: DEFAULT_CURRENCY,
        accountId: 'account-bank',
        categoryId: 'cat-daily-living',
        paySchedule: 'MONTHLY',
        payDays: null,
        weekday: null,
        weekdayOrdinals: null,
        monthlyPayDay: 15,
        anchorDate: null,
        payDaysLabel: null,
        color: '#1B4332',
        isActive: true,
        notes: null,
        sortOrder: 0,
      },
    ],
    [], // sync_operations check
  ];
}

function createMockDb(selectQueue: unknown[][]) {
  const inserts: Array<{ table: unknown; values: unknown[] }> = [];
  const deletes: unknown[] = [];

  const makeChain = (rows: unknown[]) => {
    const chain: Record<string, unknown> = {
      from: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: () => chain,
      for: () => Promise.resolve(rows),
      then: (resolve: (val: unknown[]) => void) =>
        Promise.resolve(rows).then(resolve),
    };
    return chain;
  };

  const mockTx = {
    select: () => makeChain(selectQueue.shift() ?? []),
    insert: (table: unknown) => ({
      values: (vals: unknown) => {
        inserts.push({
          table,
          values: Array.isArray(vals) ? vals : [vals],
        });
        return {
          onConflictDoUpdate: async () => undefined,
          onConflictDoNothing: async () => undefined,
        };
      },
    }),
    update: () => ({
      set: () => ({
        where: async () => undefined,
      }),
    }),
    delete: (table: unknown) => {
      deletes.push(table);
      return {
        where: async () => undefined,
      };
    },
  };

  const db = {
    transaction: async <T>(fn: (tx: typeof mockTx) => Promise<T>) => fn(mockTx),
  } as unknown as AppDatabase;

  return { db, inserts, deletes };
}

describe('createPgSyncRepository incremental writes', () => {
  it('upserts only changed rows with 0 table wipes and prepends sortOrder on create', async () => {
    const { db, inserts, deletes } = createMockDb(
      buildSeededSelectRows('user-1'),
    );
    const repo = createPgSyncRepository(db, cipher);

    const res = await repo.pushMutations({
      userId: 'user-1',
      lastKnownRevision: 5,
      mutations: [
        {
          opId: 'op-create-1',
          clientTimestamp: '2026-11-27T12:05:00.000Z',
          type: 'transaction.create',
          transaction: {
            id: 'tx-new-1',
            type: 'EXPENSE',
            amountMinor: 500,
            currency: DEFAULT_CURRENCY,
            accountId: 'account-bank',
            categoryId: 'cat-daily-living',
            merchant: 'Bakery',
            occurredAt: '2026-11-27T12:05:00.000Z',
            createdAt: '2026-11-27T12:05:00.000Z',
          },
        },
      ],
    });

    expect(res.revision).toBe(6);
    expect(deletes).toHaveLength(0);

    const txInsert = inserts.find((entry) => entry.table === transactionsTable);
    expect(txInsert?.values).toHaveLength(1);
    const insertedTx = txInsert?.values[0] as { id: string; sortOrder: number };
    expect(insertedTx.id).toBe('tx-new-1');
    expect(insertedTx.sortOrder).toBe(9); // < minTxSortOrder (10)

    expect(inserts.some((entry) => entry.table === accountsTable)).toBe(true);
    expect(inserts.some((entry) => entry.table === categoriesTable)).toBe(true);
    expect(inserts.some((entry) => entry.table === userSettingsTable)).toBe(true);
    expect(
      inserts.some((entry) => entry.table === recurringCommitmentsTable),
    ).toBe(false);
    expect(inserts.some((entry) => entry.table === incomeSourcesTable)).toBe(false);
  });

  it('issues targeted delete only for deleted transaction and leaves untouched tables alone', async () => {
    const { db, inserts, deletes } = createMockDb(
      buildSeededSelectRows('user-1'),
    );
    const repo = createPgSyncRepository(db, cipher);

    await repo.pushMutations({
      userId: 'user-1',
      lastKnownRevision: 5,
      mutations: [
        {
          opId: 'op-del-1',
          clientTimestamp: '2026-11-27T12:06:00.000Z',
          type: 'transaction.delete',
          id: 'tx-existing-1',
        },
      ],
    });

    expect(deletes).toEqual([transactionsTable]);
    expect(inserts.some((entry) => entry.table === transactionsTable)).toBe(false);
    expect(inserts.some((entry) => entry.table === accountsTable)).toBe(true);
    expect(inserts.some((entry) => entry.table === categoriesTable)).toBe(true);
    expect(inserts.some((entry) => entry.table === userSettingsTable)).toBe(false);
    expect(
      inserts.some((entry) => entry.table === recurringCommitmentsTable),
    ).toBe(false);
  });

  it('maps MoneyRangeError from applySyncMutations to VALIDATION_ERROR', async () => {
    const { db } = createMockDb(buildSeededSelectRows('user-1'));
    const repo = createPgSyncRepository(db, cipher);

    await expect(
      repo.pushMutations({
        userId: 'user-1',
        lastKnownRevision: 5,
        mutations: [
          {
            opId: 'op-overflow',
            clientTimestamp: '2026-11-27T12:07:00.000Z',
            type: 'transaction.create',
            transaction: {
              id: 'tx-huge',
              type: 'INCOME',
              amountMinor: MAX_SAFE_MONEY_MINOR,
              currency: DEFAULT_CURRENCY,
              accountId: 'account-bank',
              categoryId: 'cat-daily-living',
              occurredAt: '2026-11-27T12:07:00.000Z',
              createdAt: '2026-11-27T12:07:00.000Z',
            },
          },
        ],
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it('encrypts category.updateBudget without touching unrelated tables', async () => {
    const { db, inserts, deletes } = createMockDb(
      buildSeededSelectRows('user-1'),
    );
    const repo = createPgSyncRepository(db, cipher);

    const pushed = await repo.pushMutations({
      userId: 'user-1',
      lastKnownRevision: 5,
      mutations: [
        {
          opId: 'op-cat-cap-1',
          clientTimestamp: '2026-11-27T12:08:00.000Z',
          type: 'category.updateBudget',
          categoryId: 'cat-daily-living',
          monthlyBudgetMinor: 150_000,
        },
      ],
    });

    expect(deletes).toHaveLength(0);
    expect(
      pushed.state.categories.find((c) => c.id === 'cat-daily-living')
        ?.monthlyBudgetMinor,
    ).toBe(150_000);
    const catInsert = inserts.find((entry) => entry.table === categoriesTable);
    expect(catInsert?.values).toHaveLength(1);
    const storedCap = (catInsert?.values[0] as { monthlyBudgetMinor: string | null })
      .monthlyBudgetMinor;
    expect(storedCap).toBeTruthy();
    expect(storedCap).not.toBe('150000');
    expect(
      cipher.decrypt(storedCap!, {
        userId: 'user-1',
        table: 'categories',
        rowId: 'cat-daily-living',
        column: 'monthly_budget_minor',
      }),
    ).toBe(150_000);
    expect(inserts.some((entry) => entry.table === accountsTable)).toBe(false);
    expect(inserts.some((entry) => entry.table === transactionsTable)).toBe(false);
    expect(inserts.some((entry) => entry.table === userSettingsTable)).toBe(false);
  });

  it('blocks direct deleteTransactionById on child installment tx and historical commitmentId tx', async () => {
    const now = new Date('2026-11-27T12:00:00.000Z');
    const makeMockDb = (selectQueue: unknown[][]) => {
      let idx = 0;
      const tx = {
        execute: async () => ({ rows: [] }),
        select: () => ({
          from: () => ({
            where: () => {
              const rows = selectQueue[idx++] ?? [];
              const q = Promise.resolve(rows) as Promise<unknown[]> & {
                for: () => Promise<unknown[]>;
                limit: () => Promise<unknown[]>;
              };
              q.for = async () => rows;
              q.limit = async () => rows;
              return q;
            },
          }),
        }),
      };
      return {
        transaction: async <T>(fn: (t: typeof tx) => Promise<T>) => fn(tx),
      } as unknown as AppDatabase;
    };

    const childTxDb = makeMockDb([
      [{ stateRevision: 5 }],
      [
        {
          userId: 'user-1',
          id: 'tx-cc-inst-1',
          type: 'EXPENSE',
          amountMinor: cipher.encrypt(5000, {
            userId: 'user-1',
            table: 'transactions',
            rowId: 'tx-cc-inst-1',
            column: 'amount_minor',
          }),
          currency: DEFAULT_CURRENCY,
          accountId: 'acc-cc',
          toAccountId: null,
          categoryId: 'cat-loans',
          incomeSourceId: null,
          commitmentId: null,
          merchant: null,
          note: null,
          occurredAt: now,
          createdAt: now,
          sortOrder: 0,
        },
      ],
      [
        {
          userId: 'user-1',
          id: 'acc-cc',
          lastPaymentTransactionId: 'tx-cc-parent',
          lastPaymentInstallmentTxPrefix: 'tx-cc-inst-',
        },
      ],
    ]);

    await expect(
      createPgTransactionsRepository(childTxDb, cipher).deleteTransactionById(
        'user-1',
        'tx-cc-inst-1',
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const historicalCommitmentDb = makeMockDb([
      [{ stateRevision: 5 }],
      [
        {
          userId: 'user-1',
          id: 'tx-old-loan',
          type: 'EXPENSE',
          amountMinor: cipher.encrypt(10000, {
            userId: 'user-1',
            table: 'transactions',
            rowId: 'tx-old-loan',
            column: 'amount_minor',
          }),
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          toAccountId: null,
          categoryId: 'cat-loans',
          incomeSourceId: null,
          commitmentId: 'rc-loan-1',
          merchant: null,
          note: null,
          occurredAt: now,
          createdAt: now,
          sortOrder: 0,
        },
      ],
      [{ userId: 'user-1', id: 'account-bank', lastPaymentTransactionId: null, lastPaymentInstallmentTxPrefix: null }],
      [],
    ]);

    await expect(
      createPgTransactionsRepository(historicalCommitmentDb, cipher).deleteTransactionById(
        'user-1',
        'tx-old-loan',
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
