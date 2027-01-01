import type { Transaction, TransactionType } from '@repo/contracts';

export type FilterType = 'ALL' | TransactionType;

export const FILTER_OPTIONS: readonly { key: FilterType; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'EXPENSE', label: 'Expense' },
  { key: 'INCOME', label: 'Income' },
  { key: 'TRANSFER', label: 'Transfer' },
] as const;

export interface TransactionDateGroup {
  dateKey: string;
  label: string;
  items: Transaction[];
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

function getLocalDateKey(date: Date): string {
  return `${date.getFullYear()}-${padTwo(date.getMonth() + 1)}-${padTwo(date.getDate())}`;
}

function formatShortMonthDay(date: Date): string {
  return `${SHORT_MONTHS[date.getMonth()]} ${date.getDate()}`;
}

function formatDateGroupLabel(date: Date, now: Date): string {
  const shortDate = formatShortMonthDay(date);
  if (isSameLocalDay(date, now)) {
    return `Today · ${shortDate}`;
  }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (isSameLocalDay(date, yesterday)) {
    return `Yesterday · ${shortDate}`;
  }
  if (date.getFullYear() === now.getFullYear()) {
    return shortDate;
  }
  return `${shortDate}, ${date.getFullYear()}`;
}

export function groupTransactionsByLocalDate(
  transactions: readonly Transaction[],
  now: Date = new Date(),
): TransactionDateGroup[] {
  const groups: TransactionDateGroup[] = [];
  const indexByKey = new Map<string, number>();

  for (const tx of transactions) {
    const parsedDate = new Date(tx.occurredAt);
    const isValidDate = !Number.isNaN(parsedDate.getTime());
    const dateKey = isValidDate ? getLocalDateKey(parsedDate) : 'unknown';

    const existingIndex = indexByKey.get(dateKey);
    if (existingIndex !== undefined) {
      groups[existingIndex].items.push(tx);
      continue;
    }

    const label = isValidDate ? formatDateGroupLabel(parsedDate, now) : 'Unknown Date';
    indexByKey.set(dateKey, groups.length);
    groups.push({ dateKey, label, items: [tx] });
  }

  return groups;
}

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
