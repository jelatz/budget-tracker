import {
  ACCOUNT_TYPE_LABELS,
  normalizeDecimalInput,
  parseDecimalToMinorUnits,
  type AccountListFilter,
  type AccountType,
} from '@repo/contracts';

import type { AppIconName } from '@/common/components/app-icon';

export interface AccountTypeConfig {
  value: AccountType;
  label: string;
  tagLabel: string;
  iconName: AppIconName;
  defaultIcon: string;
  defaultColor: string;
}

export const ACCOUNT_TYPE_OPTIONS: readonly AccountTypeConfig[] = [
  {
    value: 'BANK',
    label: 'Bank',
    tagLabel: ACCOUNT_TYPE_LABELS.BANK,
    iconName: 'accounts',
    defaultIcon: '🏦',
    defaultColor: '#1B4332',
  },
  {
    value: 'E_WALLET',
    label: 'E-Wallet',
    tagLabel: ACCOUNT_TYPE_LABELS.E_WALLET,
    iconName: 'wallet',
    defaultIcon: '📱',
    defaultColor: '#1E6F4E',
  },
  {
    value: 'CASH',
    label: 'Cash',
    tagLabel: ACCOUNT_TYPE_LABELS.CASH,
    iconName: 'wallet',
    defaultIcon: '💵',
    defaultColor: '#A16207',
  },
  {
    value: 'CREDIT_CARD',
    label: 'Credit Card',
    tagLabel: ACCOUNT_TYPE_LABELS.CREDIT_CARD,
    iconName: 'creditCard',
    defaultIcon: '💳',
    defaultColor: '#2C5F6E',
  },
];

const ACCOUNT_TYPE_CONFIG_MAP = new Map<AccountType, AccountTypeConfig>(
  ACCOUNT_TYPE_OPTIONS.map((opt) => [opt.value, opt]),
);

export const ACCOUNT_ICONS = [
  '🏦',
  '🏛️',
  '📱',
  '💚',
  '💳',
  '💵',
  '🪙',
  '🐷',
  '💎',
  '🌊',
] as const;

export const ORDINAL_OPTIONS = [
  { value: 1, label: '1st' },
  { value: 2, label: '2nd' },
  { value: 3, label: '3rd' },
  { value: 4, label: '4th' },
] as const;

export const WEEKDAY_OPTIONS = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
] as const;

export const ACCOUNT_COLOR_OPTIONS = [
  { label: 'Forest Pine', value: '#1B4332' },
  { label: 'Sage Pine', value: '#1E6F4E' },
  { label: 'Deep Teal', value: '#2C5F6E' },
  { label: 'Warm Ochre', value: '#A16207' },
  { label: 'Terracotta', value: '#B4432C' },
  { label: 'Warm Charcoal', value: '#5C584F' },
] as const;

export const FILTER_OPTIONS: readonly {
  key: AccountListFilter;
  label: string;
  iconName?: AppIconName;
}[] = [
  { key: 'ALL', label: 'All' },
  { key: 'LIQUID_CASH', label: 'Liquid Cash', iconName: 'wallet' },
  { key: 'BANK', label: 'Bank', iconName: 'accounts' },
  { key: 'E_WALLET', label: 'E-Wallet', iconName: 'wallet' },
  { key: 'CASH', label: 'Cash', iconName: 'wallet' },
  { key: 'CREDIT_CARD', label: 'Credit Card', iconName: 'creditCard' },
];

export function getTypeConfig(accountType: AccountType): AccountTypeConfig {
  return ACCOUNT_TYPE_CONFIG_MAP.get(accountType) ?? ACCOUNT_TYPE_OPTIONS[0];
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

export type BalanceSign = '-' | '+';

export function parseUnsignedBalanceInput(raw: string): {
  text: string;
  signOverride?: BalanceSign;
} {
  const normalized = normalizeDecimalInput(raw);
  let signOverride: BalanceSign | undefined;
  let stripped = normalized;
  if (stripped.startsWith('-')) {
    signOverride = '-';
    stripped = stripped.slice(1);
  } else if (stripped.startsWith('+')) {
    signOverride = '+';
    stripped = stripped.slice(1);
  }
  return {
    text: stripped.replace(/[+-]/g, ''),
    ...(signOverride ? { signOverride } : {}),
  };
}

export function combineSignedMinorUnits(
  absInput: string,
  sign: BalanceSign,
): number | null {
  const parsed = parseDecimalToMinorUnits(absInput);
  if (parsed === null) {
    return null;
  }
  if (parsed === 0) {
    return 0;
  }
  const absMinor = Math.abs(parsed);
  return sign === '-' ? -absMinor : absMinor;
}
