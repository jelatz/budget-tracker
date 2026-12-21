import { z } from 'zod';
import {
  amountMinorSchema,
  currencyCodeSchema,
  DEFAULT_CURRENCY,
  positiveAmountMinorSchema,
} from './money';

export const transactionTypeSchema = z.enum(['EXPENSE', 'INCOME', 'TRANSFER']);
export type TransactionType = z.infer<typeof transactionTypeSchema>;

export const categoryTypeSchema = z.enum(['EXPENSE', 'INCOME']);
export type CategoryType = z.infer<typeof categoryTypeSchema>;

export const accountTypeSchema = z.enum(['BANK', 'E_WALLET', 'CASH', 'CREDIT_CARD']);
export type AccountType = z.infer<typeof accountTypeSchema>;

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  BANK: 'Bank',
  E_WALLET: 'E-Wallet',
  CASH: 'Cash',
  CREDIT_CARD: 'Credit Card',
};

export type AccountListFilter = 'ALL' | 'LIQUID_CASH' | AccountType;

/**
 * Returns true when an account type represents liquid cash funds (Bank, E-Wallet, or Cash).
 */
export function isLiquidCashAccountType(accountType: AccountType): boolean {
  return accountType !== 'CREDIT_CARD';
}

/**
 * Filters an account list by the selected Accounts screen filter option.
 */
export function filterAccountsByListFilter<T extends Pick<Account, 'accountType'>>(
  accounts: readonly T[],
  filter: AccountListFilter,
): T[] {
  if (filter === 'ALL') {
    return accounts.slice();
  }
  if (filter === 'LIQUID_CASH') {
    return accounts.filter((account) => isLiquidCashAccountType(account.accountType));
  }
  return accounts.filter((account) => account.accountType === filter);
}

/**
 * Returns the human-readable Account Type tag label.
 */
export function getAccountTypeLabel(accountType: AccountType): string {
  return ACCOUNT_TYPE_LABELS[accountType] ?? 'Bank';
}

/**
 * Normalizes legacy account types (e.g. DEBIT / CREDIT) into the canonical 4 AccountType tags.
 */
export function normalizeLegacyAccountType(raw?: unknown): AccountType {
  if (raw === 'CREDIT' || raw === 'CREDIT_CARD') return 'CREDIT_CARD';
  if (raw === 'E_WALLET') return 'E_WALLET';
  if (raw === 'CASH') return 'CASH';
  return 'BANK';
}

function isValidCalendarDateString(value: string): boolean {
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const constructed = new Date(year, month - 1, day, 12, 0, 0, 0);
  return (
    constructed.getFullYear() === year &&
    constructed.getMonth() === month - 1 &&
    constructed.getDate() === day
  );
}

const accountCalendarDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be in YYYY-MM-DD format')
  .refine(isValidCalendarDateString, 'Must be a valid calendar date');

const accountPeriodMonthSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Must be in YYYY-MM format');

export const accountSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  accountType: accountTypeSchema.default('BANK'),
  icon: z.string().min(1),
  color: z.string().min(1),
  currency: currencyCodeSchema,
  balanceMinor: amountMinorSchema,
  creditLimitMinor: positiveAmountMinorSchema.optional(),
  monthlyPaymentTargetMinor: positiveAmountMinorSchema.optional(),
  statementDay: z.number().int().min(1).max(31).optional(),
  dueDay: z.number().int().min(1).max(31).optional(),
  dueWeekday: z.number().int().min(0).max(6).optional(),
  dueWeekdayOrdinal: z.number().int().min(1).max(4).optional(),
  dueStartDate: accountCalendarDateSchema.optional(),
  paidThroughPeriod: accountPeriodMonthSchema.optional(),
  previousPaidThroughPeriod: accountPeriodMonthSchema.optional(),
  lastPaymentTransactionId: z.string().min(1).optional(),
  lastPaymentInstallmentTxPrefix: z.string().min(1).max(80).optional(),
});
export type Account = z.infer<typeof accountSchema>;

export const upsertAccountInputSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1, 'Account name is required').max(40),
  accountType: accountTypeSchema.default('BANK'),
  icon: z.string().min(1).default('🏦'),
  color: z.string().min(1).default('#1B4332'),
  currency: currencyCodeSchema.default(DEFAULT_CURRENCY),
  balanceMinor: amountMinorSchema.default(0),
  creditLimitMinor: positiveAmountMinorSchema.optional(),
  monthlyPaymentTargetMinor: positiveAmountMinorSchema.optional(),
  statementDay: z.number().int().min(1).max(31).optional(),
  dueDay: z.number().int().min(1).max(31).optional(),
  dueWeekday: z.number().int().min(0).max(6).optional(),
  dueWeekdayOrdinal: z.number().int().min(1).max(4).optional(),
  dueStartDate: accountCalendarDateSchema.optional(),
  paidThroughPeriod: accountPeriodMonthSchema.optional(),
  previousPaidThroughPeriod: accountPeriodMonthSchema.optional(),
  lastPaymentTransactionId: z.string().min(1).optional(),
  lastPaymentInstallmentTxPrefix: z.string().min(1).max(80).optional(),
});
export type UpsertAccountInput = z.infer<typeof upsertAccountInputSchema>;

export const categorySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: categoryTypeSchema,
  icon: z.string().min(1),
  color: z.string().min(1),
  usageCount: z.number().int().nonnegative().default(0),
  defaultOrder: z.number().int().nonnegative().default(0),
  isCustom: z.boolean().default(false),
  monthlyBudgetMinor: positiveAmountMinorSchema.optional(),
});
export type Category = z.infer<typeof categorySchema>;

export const createCategoryInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  type: categoryTypeSchema,
  icon: z.string().min(1).default('🏷️'),
  color: z.string().min(1).default('#1B4332'),
});
export type CreateCategoryInput = z.infer<typeof createCategoryInputSchema>;

export const baseCreateTransactionInputSchema = z.object({
  type: transactionTypeSchema,
  amountMinor: positiveAmountMinorSchema,
  currency: currencyCodeSchema.default(DEFAULT_CURRENCY),
  accountId: z.string().min(1),
  toAccountId: z.string().min(1).optional(),
  categoryId: z.string().min(1).optional(),
  incomeSourceId: z.string().min(1).optional(),
  commitmentId: z.string().min(1).optional(),
  merchant: z.string().trim().max(80).optional(),
  note: z.string().trim().max(280).optional(),
  occurredAt: z.string().datetime(),
});

function refineTransactionRules(
  val: {
    type: TransactionType;
    amountMinor: number;
    accountId: string;
    toAccountId?: string;
    categoryId?: string;
    incomeSourceId?: string;
  },
  ctx: z.RefinementCtx,
) {
  if (val.incomeSourceId && val.type !== 'INCOME') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Income source can only be linked to income transactions',
      path: ['incomeSourceId'],
    });
  }

  if (val.type === 'TRANSFER') {
    if (!val.toAccountId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Destination account is required for transfers',
        path: ['toAccountId'],
      });
    } else if (val.accountId === val.toAccountId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Destination account must differ from source account',
        path: ['toAccountId'],
      });
    }

    if (val.categoryId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Transfers cannot have a category',
        path: ['categoryId'],
      });
    }
  } else if (val.type === 'EXPENSE' || val.type === 'INCOME') {
    if (!val.categoryId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Category is required',
        path: ['categoryId'],
      });
    }
  }
}

export const createTransactionInputSchema = Object.assign(
  baseCreateTransactionInputSchema.superRefine(refineTransactionRules),
  {
    innerType: () => baseCreateTransactionInputSchema,
  },
);
export type CreateTransactionInput = z.infer<typeof baseCreateTransactionInputSchema>;

export const updateTransactionInputSchema = Object.assign(
  baseCreateTransactionInputSchema
    .extend({
      id: z.string().min(1),
    })
    .superRefine(refineTransactionRules),
  {
    innerType: () =>
      baseCreateTransactionInputSchema.extend({
        id: z.string().min(1),
      }),
  },
);
export type UpdateTransactionInput = z.infer<typeof updateTransactionInputSchema>;

export const transactionSchema = Object.assign(
  baseCreateTransactionInputSchema
    .extend({
      id: z.string().min(1),
      createdAt: z.string().datetime(),
    })
    .superRefine(refineTransactionRules),
  {
    innerType: () =>
      baseCreateTransactionInputSchema.extend({
        id: z.string().min(1),
        createdAt: z.string().datetime(),
      }),
  },
);
export type Transaction = z.infer<typeof transactionSchema>;

export const smartDefaultsSchema = z.object({
  lastAccountId: z.string().min(1),
  lastTransferToAccountId: z.string().min(1).optional(),
  recentMerchants: z.array(z.string().max(80)).max(50).default([]),
  monthlyBudgetMinor: positiveAmountMinorSchema.default(250000),
});
export type SmartDefaults = z.infer<typeof smartDefaultsSchema>;

export const DEFAULT_ACCOUNTS: Account[] = [
  {
    id: 'account-bank',
    name: 'Main Bank',
    accountType: 'BANK',
    icon: '🏦',
    color: '#1B4332',
    currency: DEFAULT_CURRENCY,
    balanceMinor: 0,
  },
  {
    id: 'account-card',
    name: 'Credit Card',
    accountType: 'CREDIT_CARD',
    icon: '💳',
    color: '#2C5F6E',
    currency: DEFAULT_CURRENCY,
    balanceMinor: 0,
    dueDay: 15,
  },
  {
    id: 'account-cash',
    name: 'Cash',
    accountType: 'CASH',
    icon: '💵',
    color: '#A16207',
    currency: DEFAULT_CURRENCY,
    balanceMinor: 0,
  },
  {
    id: 'account-savings',
    name: 'Savings',
    accountType: 'BANK',
    icon: '🐷',
    color: '#1E6F4E',
    currency: DEFAULT_CURRENCY,
    balanceMinor: 0,
  },
];

export const DEFAULT_CATEGORIES: Category[] = [
  // 8 Canonical Expense Categories
  {
    id: 'cat-home',
    name: 'Home',
    type: 'EXPENSE',
    icon: '🏠',
    color: '#14B8A6',
    usageCount: 0,
    defaultOrder: 0,
    isCustom: false,
  },
  {
    id: 'cat-daily-living',
    name: 'Daily Living',
    type: 'EXPENSE',
    icon: '🛒',
    color: '#10B981',
    usageCount: 0,
    defaultOrder: 1,
    isCustom: false,
  },
  {
    id: 'cat-transportation',
    name: 'Transportation',
    type: 'EXPENSE',
    icon: '🚕',
    color: '#3B82F6',
    usageCount: 0,
    defaultOrder: 2,
    isCustom: false,
  },
  {
    id: 'cat-entertainment',
    name: 'Entertainment',
    type: 'EXPENSE',
    icon: '🎬',
    color: '#6366F1',
    usageCount: 0,
    defaultOrder: 3,
    isCustom: false,
  },
  {
    id: 'cat-health',
    name: 'Health',
    type: 'EXPENSE',
    icon: '💊',
    color: '#EF4444',
    usageCount: 0,
    defaultOrder: 4,
    isCustom: false,
  },
  {
    id: 'cat-loans',
    name: 'Loans',
    type: 'EXPENSE',
    icon: '🏦',
    color: '#F97316',
    usageCount: 0,
    defaultOrder: 5,
    isCustom: false,
  },
  {
    id: 'cat-dues',
    name: 'Dues',
    type: 'EXPENSE',
    icon: '📅',
    color: '#EAB308',
    usageCount: 0,
    defaultOrder: 6,
    isCustom: false,
  },
  {
    id: 'cat-subscription',
    name: 'Subscription',
    type: 'EXPENSE',
    icon: '📱',
    color: '#8B5CF6',
    usageCount: 0,
    defaultOrder: 7,
    isCustom: false,
  },

  // 8 Income Categories
  {
    id: 'cat-salary',
    name: 'Salary',
    type: 'INCOME',
    icon: '💰',
    color: '#10B981',
    usageCount: 0,
    defaultOrder: 0,
    isCustom: false,
  },
  {
    id: 'cat-freelance',
    name: 'Freelance',
    type: 'INCOME',
    icon: '💻',
    color: '#3B82F6',
    usageCount: 0,
    defaultOrder: 1,
    isCustom: false,
  },
  {
    id: 'cat-bonus',
    name: 'Bonus',
    type: 'INCOME',
    icon: '🎉',
    color: '#F59E0B',
    usageCount: 0,
    defaultOrder: 2,
    isCustom: false,
  },
  {
    id: 'cat-investment',
    name: 'Investment',
    type: 'INCOME',
    icon: '📈',
    color: '#8B5CF6',
    usageCount: 0,
    defaultOrder: 3,
    isCustom: false,
  },
  {
    id: 'cat-gift',
    name: 'Gift',
    type: 'INCOME',
    icon: '🎁',
    color: '#EC4899',
    usageCount: 0,
    defaultOrder: 4,
    isCustom: false,
  },
  {
    id: 'cat-refund',
    name: 'Refund',
    type: 'INCOME',
    icon: '↩️',
    color: '#14B8A6',
    usageCount: 0,
    defaultOrder: 5,
    isCustom: false,
  },
  {
    id: 'cat-rental',
    name: 'Rental',
    type: 'INCOME',
    icon: '🏢',
    color: '#6366F1',
    usageCount: 0,
    defaultOrder: 6,
    isCustom: false,
  },
  {
    id: 'cat-other-income',
    name: 'Other Income',
    type: 'INCOME',
    icon: '➕',
    color: '#64748B',
    usageCount: 0,
    defaultOrder: 7,
    isCustom: false,
  },
];

export const LEGACY_EXPENSE_CATEGORY_MAP: Readonly<Record<string, string>> = {
  'cat-household': 'cat-home',
  'cat-housing': 'cat-home',
  'cat-groceries': 'cat-daily-living',
  'cat-dining': 'cat-daily-living',
  'cat-coffee': 'cat-daily-living',
  'cat-shopping': 'cat-daily-living',
  'cat-personal': 'cat-daily-living',
  'cat-transport': 'cat-transportation',
  'cat-travel': 'cat-transportation',
  'cat-debt': 'cat-loans',
  'cat-bills': 'cat-dues',
  'cat-utilities': 'cat-dues',
  'cat-subscriptions': 'cat-subscription',
};

/**
 * Maps legacy default expense category IDs onto the canonical 8 category IDs.
 * Preserves custom categories and already-canonical IDs unchanged.
 */
export function normalizeLegacyCategoryId(categoryId: string): string {
  return LEGACY_EXPENSE_CATEGORY_MAP[categoryId] ?? categoryId;
}

/**
 * Filters categories by type and sorts them primarily by usageCount descending,
 * breaking ties by defaultOrder ascending.
 */
export function rankCategoriesByFrequency(
  categories: readonly Category[],
  type: CategoryType,
): Category[] {
  return categories
    .filter((c) => c.type === type)
    .slice()
    .sort((a, b) => {
      if (b.usageCount !== a.usageCount) {
        return b.usageCount - a.usageCount;
      }
      return a.defaultOrder - b.defaultOrder;
    });
}

/**
 * Creates starter transactions relative to `now`, validated against `transactionSchema`.
 */
export function createDefaultTransactions(now = new Date()): Transaction[] {
  const baseTime = now.getTime();
  const tx1OccurredAt = new Date(baseTime - 1 * 60 * 60 * 1000).toISOString();
  const tx2OccurredAt = new Date(baseTime - 4 * 60 * 60 * 1000).toISOString();
  const tx3OccurredAt = new Date(baseTime - 24 * 60 * 60 * 1000).toISOString();
  const tx4OccurredAt = new Date(baseTime - 2 * 24 * 60 * 60 * 1000).toISOString();
  const tx5OccurredAt = new Date(baseTime - 3 * 24 * 60 * 60 * 1000).toISOString();
  const tx6OccurredAt = new Date(baseTime - 4 * 24 * 60 * 60 * 1000).toISOString();

  const rawTransactions = [
    {
      id: 'tx-seed-1',
      type: 'INCOME' as const,
      amountMinor: 420000,
      currency: DEFAULT_CURRENCY,
      accountId: 'account-bank',
      categoryId: 'cat-salary',
      merchant: 'Primary Payroll',
      note: 'Salary deposit',
      occurredAt: tx1OccurredAt,
      createdAt: tx1OccurredAt,
    },
    {
      id: 'tx-seed-2',
      type: 'EXPENSE' as const,
      amountMinor: 12000,
      currency: DEFAULT_CURRENCY,
      accountId: 'account-card',
      categoryId: 'cat-daily-living',
      merchant: 'Supermarket',
      note: 'Weekly grocery run',
      occurredAt: tx2OccurredAt,
      createdAt: tx2OccurredAt,
    },
    {
      id: 'tx-seed-3',
      type: 'EXPENSE' as const,
      amountMinor: 34000,
      currency: DEFAULT_CURRENCY,
      accountId: 'account-card',
      categoryId: 'cat-transportation',
      merchant: 'Fuel & Toll',
      note: 'Commute fill-up',
      occurredAt: tx3OccurredAt,
      createdAt: tx3OccurredAt,
    },
    {
      id: 'tx-seed-4',
      type: 'EXPENSE' as const,
      amountMinor: 675,
      currency: DEFAULT_CURRENCY,
      accountId: 'account-cash',
      categoryId: 'cat-daily-living',
      merchant: 'Coffee Shop',
      occurredAt: tx4OccurredAt,
      createdAt: tx4OccurredAt,
    },
    {
      id: 'tx-seed-5',
      type: 'EXPENSE' as const,
      amountMinor: 14520,
      currency: DEFAULT_CURRENCY,
      accountId: 'account-bank',
      categoryId: 'cat-dues',
      merchant: 'Electric Utility',
      note: 'Monthly electricity bill',
      occurredAt: tx5OccurredAt,
      createdAt: tx5OccurredAt,
    },
    {
      id: 'tx-seed-6',
      type: 'TRANSFER' as const,
      amountMinor: 50000,
      currency: DEFAULT_CURRENCY,
      accountId: 'account-bank',
      toAccountId: 'account-savings',
      note: 'Savings transfer',
      occurredAt: tx6OccurredAt,
      createdAt: tx6OccurredAt,
    },
  ];

  return rawTransactions.map((tx) => transactionSchema.parse(tx));
}

export const DEFAULT_TRANSACTIONS: Transaction[] = createDefaultTransactions();
