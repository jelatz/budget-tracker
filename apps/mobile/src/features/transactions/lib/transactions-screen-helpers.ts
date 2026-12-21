import type { TransactionType } from '@repo/contracts';

export type FilterType = 'ALL' | TransactionType;

export const FILTER_OPTIONS: readonly { key: FilterType; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'EXPENSE', label: 'Expenses' },
  { key: 'INCOME', label: 'Income' },
  { key: 'TRANSFER', label: 'Transfers' },
] as const;

export function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function formatTxDate(isoString: string): string {
  try {
    const d = new Date(isoString);
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
  } catch (error: unknown) {
    return isoString;
  }
}

export function getTypeLabel(type: TransactionType): string {
  if (type === 'INCOME') return 'Income';
  if (type === 'TRANSFER') return 'Transfer';
  return 'Expense';
}

export function chunkIntoRows<T>(items: readonly T[], columns: number): T[][] {
  if (columns <= 1) {
    return items.map((item) => [item]);
  }
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += columns) {
    rows.push(items.slice(i, i + columns));
  }
  return rows;
}
