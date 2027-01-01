import type { Transaction } from '@repo/contracts';
import { describe, expect, it } from 'vitest';

import {
  FILTER_OPTIONS,
  groupTransactionsByLocalDate,
} from '../lib/transactions-screen-helpers';

function makeTx(id: string, occurredAt: string): Transaction {
  return {
    id,
    userId: 'user-1',
    accountId: 'acc-1',
    toAccountId: null,
    categoryId: 'cat-1',
    type: 'EXPENSE',
    amountMinor: 10000,
    currency: 'PHP',
    merchant: `Merchant ${id}`,
    note: null,
    occurredAt,
    createdAt: occurredAt,
    updatedAt: occurredAt,
    commitmentId: null,
    syncVersion: 1,
    deletedAt: null,
  } as unknown as Transaction;
}

describe('transactions-screen-helpers', () => {
  it('exposes crisp singular filter labels', () => {
    expect(FILTER_OPTIONS.map((opt) => opt.label)).toEqual([
      'All',
      'Expense',
      'Income',
      'Transfer',
    ]);
  });

  it('returns an empty array for empty input', () => {
    const now = new Date(2027, 0, 1, 14, 0, 0);
    expect(groupTransactionsByLocalDate([], now)).toEqual([]);
  });

  it('groups transactions by local calendar date with contextual labels', () => {
    const now = new Date(2027, 0, 1, 18, 0, 0); // Jan 1, 2027
    const todayLate = new Date(2027, 0, 1, 16, 30, 0).toISOString();
    const todayEarly = new Date(2027, 0, 1, 9, 15, 0).toISOString();
    const yesterday = new Date(2026, 11, 31, 20, 0, 0).toISOString();
    const prevYear = new Date(2026, 11, 30, 12, 0, 0).toISOString();

    const groups = groupTransactionsByLocalDate(
      [
        makeTx('1', todayLate),
        makeTx('2', todayEarly),
        makeTx('3', yesterday),
        makeTx('4', prevYear),
      ],
      now,
    );

    expect(groups.map((g) => ({ dateKey: g.dateKey, label: g.label, ids: g.items.map((i) => i.id) }))).toEqual([
      { dateKey: '2027-01-01', label: 'Today · Jan 1', ids: ['1', '2'] },
      { dateKey: '2026-12-31', label: 'Yesterday · Dec 31', ids: ['3'] },
      { dateKey: '2026-12-30', label: 'Dec 30, 2026', ids: ['4'] },
    ]);
  });

  it('omits year for earlier dates in the same calendar year', () => {
    const now = new Date(2027, 0, 15, 10, 0, 0); // Jan 15, 2027
    const sameYear = new Date(2027, 0, 10, 8, 0, 0).toISOString();

    const groups = groupTransactionsByLocalDate([makeTx('1', sameYear)], now);
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe('Jan 10');
  });

  it('handles invalid occurredAt dates without throwing', () => {
    const now = new Date(2027, 0, 1, 10, 0, 0);
    const groups = groupTransactionsByLocalDate([makeTx('bad', 'not-a-date')], now);
    expect(groups).toHaveLength(1);
    expect(groups[0].dateKey).toBe('unknown');
    expect(groups[0].label).toBe('Unknown Date');
  });
});
