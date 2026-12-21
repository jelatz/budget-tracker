import {
  computeCommitmentNetPayment,
  formatCalendarDateString,
  formatMinorUnits,
  getCommitmentDueStatus,
  MAX_SAFE_MONEY_MINOR,
  parseCalendarDate,
  parseDecimalToMinorUnits,
  type Account,
  type Category,
  type RecurringCommitment,
} from '@repo/contracts';
import { z } from 'zod';
import { AppError } from '../../../core/errors';
import type { SyncRepository } from '../../sync/repository';
import type { McpToolCallResult } from './types';

export function toolSuccess(payload: Record<string, unknown>): McpToolCallResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

export function toolError(
  message: string,
  details?: Record<string, unknown>,
): McpToolCallResult {
  const payload = { error: message, ...(details ?? {}) };
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    isError: true,
  };
}

export function decimalAmountToMinorUnits(amount: number): number | null {
  if (!Number.isFinite(amount) || amount <= 0) {
    return null;
  }
  const fixed = amount.toFixed(2);
  const parsedFromString = parseDecimalToMinorUnits(amount.toString());
  if (parsedFromString !== null) {
    if (parsedFromString <= 0 || parsedFromString > MAX_SAFE_MONEY_MINOR) {
      return null;
    }
    return parsedFromString;
  }
  if (Math.abs(Number(fixed) - amount) < 1e-9) {
    const fallback = parseDecimalToMinorUnits(fixed);
    if (fallback !== null && fallback > 0 && fallback <= MAX_SAFE_MONEY_MINOR) {
      return fallback;
    }
  }
  return null;
}

export function resolveDateInput(
  rawInput?: string,
  now = new Date(),
): { iso: string; periodMonth: string } | null {
  if (!rawInput || rawInput.trim().length === 0) {
    return {
      iso: now.toISOString(),
      periodMonth: formatCalendarDateString(now).slice(0, 7),
    };
  }
  const trimmed = rawInput.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const cal = parseCalendarDate(trimmed);
    if (!cal) {
      return null;
    }
    return {
      iso: `${trimmed}T12:00:00.000Z`,
      periodMonth: trimmed.slice(0, 7),
    };
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return {
    iso: parsed.toISOString(),
    periodMonth: parsed.toISOString().slice(0, 7),
  };
}

export function resolveNamedItem<T extends { id: string; name: string }>(
  items: readonly T[],
  query: string,
  label: string,
  canRead = true,
): { item: T } | { error: string; candidates: string[] } {
  const trimmed = query.trim();
  const byId = items.find((i) => i.id === trimmed);
  if (byId) {
    return { item: byId };
  }

  const lower = trimmed.toLowerCase();
  const exactMatches = items.filter((i) => i.name.trim().toLowerCase() === lower);
  if (exactMatches.length === 1) {
    return { item: exactMatches[0] };
  }
  if (exactMatches.length > 1) {
    if (!canRead) {
      return {
        error: `Multiple ${label}s match "${trimmed}". Please specify by ID or exact name.`,
        candidates: [],
      };
    }
    return {
      error: `Multiple ${label}s match "${trimmed}": ${exactMatches.map((m) => m.name).join(', ')}.`,
      candidates: exactMatches.map((m) => m.name),
    };
  }

  const partialMatches = items.filter((i) =>
    i.name.trim().toLowerCase().includes(lower),
  );
  if (partialMatches.length === 1) {
    return { item: partialMatches[0] };
  }
  if (partialMatches.length > 1) {
    if (!canRead) {
      return {
        error: `Ambiguous ${label} "${trimmed}". Please specify by ID or exact name.`,
        candidates: [],
      };
    }
    return {
      error: `Ambiguous ${label} "${trimmed}". Matches: ${partialMatches.map((m) => m.name).join(', ')}.`,
      candidates: partialMatches.map((m) => m.name),
    };
  }

  if (!canRead) {
    return {
      error: `${label} "${trimmed}" not found.`,
      candidates: [],
    };
  }
  return {
    error: `${label} "${trimmed}" not found. Available ${label}s: ${items.map((i) => i.name).join(', ')}.`,
    candidates: items.map((i) => i.name),
  };
}

export const logTransactionArgsSchema = z.object({
  type: z.enum(['EXPENSE', 'INCOME', 'TRANSFER']),
  amount: z.number().finite().positive(),
  account: z.string().trim().min(1),
  toAccount: z.string().trim().min(1).optional(),
  category: z.string().trim().min(1).optional(),
  merchant: z.string().trim().max(80).optional(),
  note: z.string().trim().max(280).optional(),
  occurredAt: z.string().trim().optional(),
  idempotencyKey: z.string().trim().min(1).max(120).optional(),
});

export const listRecentArgsSchema = z.object({
  limit: z.number().int().min(1).max(50).default(10),
  type: z.enum(['EXPENSE', 'INCOME', 'TRANSFER']).optional(),
  account: z.string().trim().min(1).optional(),
  search: z.string().trim().min(1).optional(),
});

export const getSpendingSummaryArgsSchema = z.object({
  period: z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'period must be formatted as YYYY-MM.')
    .optional(),
  from: z.string().trim().min(1).optional(),
  to: z.string().trim().min(1).optional(),
  account: z.string().trim().min(1).optional(),
  topLimit: z.number().int().min(1).max(20).default(10),
});

export const deleteTransactionArgsSchema = z.object({
  transactionId: z.string().trim().min(1).max(120),
  confirm: z.boolean().optional(),
});

export const payObligationArgsSchema = z.object({
  obligation: z.string().trim().min(1),
  amount: z.number().finite().nonnegative().optional(),
  account: z.string().trim().min(1).optional(),
  paidAt: z.string().trim().optional(),
  cycles: z.number().int().min(1).max(120).optional(),
  advance: z.boolean().optional(),
  advanceApplied: z.number().finite().nonnegative().optional(),
});

export const unpayObligationArgsSchema = z.object({
  obligation: z.string().trim().min(1),
  confirm: z.boolean().optional(),
});

export const recordObligationAdvanceArgsSchema = z.object({
  obligation: z.string().trim().min(1),
  amount: z.number().finite().positive(),
  account: z.string().trim().min(1).optional(),
  occurredAt: z.string().trim().optional(),
  note: z.string().trim().max(280).optional(),
});

export const payCreditCardArgsSchema = z.object({
  card: z.string().trim().min(1),
  paymentAccount: z.string().trim().min(1),
  amount: z.number().finite().positive().optional(),
  advanceMonths: z.number().int().min(1).max(120).optional(),
  paidAt: z.string().trim().optional(),
});

export const unpayCreditCardArgsSchema = z.object({
  card: z.string().trim().min(1),
  confirm: z.boolean().optional(),
});

export const getDebtSummaryArgsSchema = z.object({
  includePaidOff: z.boolean().default(false),
});

export const updateMonthlyBudgetArgsSchema = z.object({
  amount: z.number().finite().positive().nullable(),
  category: z.string().trim().min(1).optional(),
});

export const updateTransactionArgsSchema = z.object({
  transactionId: z.string().trim().min(1).max(120),
  amount: z.number().finite().positive().optional(),
  account: z.string().trim().min(1).optional(),
  toAccount: z.string().trim().min(1).optional(),
  category: z.string().trim().min(1).optional(),
  merchant: z.string().trim().max(80).nullable().optional(),
  note: z.string().trim().max(280).nullable().optional(),
  occurredAt: z.string().trim().min(1).optional(),
});

export async function requireUserState(syncRepo: SyncRepository, userId: string) {
  const pulled = await syncRepo.pullState(userId);
  if (!pulled) {
    throw new AppError('UNAUTHORIZED', 'Account not found.');
  }
  return pulled;
}

export function summarizeAccount(account: Account) {
  return {
    id: account.id,
    name: account.name,
    accountType: account.accountType,
    currency: account.currency,
    balanceMinor: account.balanceMinor,
    balanceFormatted: formatMinorUnits(account.balanceMinor, account.currency),
    monthlyPaymentTargetMinor: account.monthlyPaymentTargetMinor ?? null,
    paidThroughPeriod: account.paidThroughPeriod ?? null,
    canUndoLastPayment: Boolean(
      account.lastPaymentTransactionId ||
        account.lastPaymentInstallmentTxPrefix ||
        account.paidThroughPeriod,
    ),
  };
}

export function summarizeCategory(cat: Category) {
  return {
    id: cat.id,
    name: cat.name,
    type: cat.type,
    ...(typeof cat.monthlyBudgetMinor === 'number'
      ? { monthlyBudgetMinor: cat.monthlyBudgetMinor }
      : {}),
  };
}

export function summarizeCommitment(c: RecurringCommitment, now: Date) {
  const status = getCommitmentDueStatus(c, now);
  return {
    id: c.id,
    name: c.name,
    kind: c.kind,
    frequency: c.frequency,
    amountMinor: c.amountMinor,
    amountFormatted: formatMinorUnits(c.amountMinor, c.currency),
    currency: c.currency,
    accountId: c.accountId,
    dueDay: c.dueDay,
    nextDueDate: c.nextDueDate ?? null,
    paidInstallments: c.paidInstallments,
    totalInstallments: c.totalInstallments ?? null,
    lastPaidPeriod: c.lastPaidPeriod ?? null,
    lastPaidCycles: c.lastPaidCycles ?? null,
    paidThroughPeriod: status.paidThroughPeriod,
    isPaidThisMonth: status.isPaid,
    isPaidAhead: status.isPaidAhead,
    isPaidOff: status.isPaidOff,
    dueState: status.state,
    isActive: c.isActive,
    advanceCreditMinor: c.advanceCreditMinor ?? 0,
    advanceCreditFormatted: formatMinorUnits(
      c.advanceCreditMinor ?? 0,
      c.currency,
    ),
    nextPaymentNetDueMinor: computeCommitmentNetPayment(c, 1).netCashMinor,
  };
}
