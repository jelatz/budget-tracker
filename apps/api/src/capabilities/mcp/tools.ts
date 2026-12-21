import { createHash, randomUUID } from 'node:crypto';
import {
  computeCommitmentNetPayment,
  computeCreditCardBillSummary,
  computeSafeToSpend,
  formatCalendarDateShort,
  formatCalendarDateString,
  formatMinorUnits,
  getCommitmentDueStatus,
  getNextPaydayHorizonDate,
  isCommitmentPaidForPeriod,
  isCommitmentPaidOff,
  isSubMonthlyFrequency,
  MAX_SAFE_MONEY_MINOR,
  parseCalendarDate,
  parseDecimalToMinorUnits,
  resolveEffectiveCommitmentCycles,
  transactionSchema,
  type Account,
  type Category,
  type RecurringCommitment,
} from '@repo/contracts';
import { z } from 'zod';
import { AppError } from '../../core/errors';
import type { SyncRepository } from '../sync/repository';
import type { TransactionsRepository } from '../transactions/repository';
import type { McpScope } from './oauth';

const READ_ONLY_MCP_TOOLS = new Set([
  'get_budget_context',
  'list_recent_transactions',
  'get_spending_summary',
]);

export interface McpToolDependencies {
  userId: string;
  transactionsRepo: TransactionsRepository;
  syncRepo: SyncRepository;
  scopes: readonly McpScope[];
  now?: () => Date;
}

export function getRequiredMcpToolScope(toolName: string): McpScope {
  return READ_ONLY_MCP_TOOLS.has(toolName) ? 'budget:read' : 'budget:write';
}

export function filterMcpToolsByScopes(
  scopes: readonly McpScope[],
): McpToolDefinition[] {
  return MCP_TOOL_DEFINITIONS.filter((def) =>
    scopes.includes(getRequiredMcpToolScope(def.name)),
  );
}

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
}

export interface McpToolCallResult {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export const MCP_TOOL_DEFINITIONS: readonly McpToolDefinition[] = [
  {
    name: 'get_budget_context',
    title: 'Get Budget Context',
    description:
      'Fetch the user accounts, expense/income categories, active loans/bills/installments, and current Safe-to-Spend metrics. Always call this first when you need exact account, category, or obligation names/IDs.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'log_transaction',
    title: 'Log Transaction',
    description:
      'Log an EXPENSE, INCOME, or TRANSFER transaction in the user budget tracker. Required: type, amount (> 0 in major units), and account; plus category for EXPENSE/INCOME, or toAccount for TRANSFER. NEVER guess missing required fields—if any required field is empty or omitted by the user, ask the user for it first (using get_budget_context to offer valid account/category choices).',
    inputSchema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['EXPENSE', 'INCOME', 'TRANSFER'],
          description: 'Transaction type.',
        },
        amount: {
          type: 'number',
          exclusiveMinimum: 0,
          description:
            'Amount in major currency units (e.g. 350 for PHP 350.00, 12.5 for 12.50). Up to 2 decimal places.',
        },
        account: {
          type: 'string',
          description:
            'Source account name or ID (e.g. "Maribank CC", "Cash on Hand", "Unionbank Debit").',
        },
        toAccount: {
          type: 'string',
          description:
            'Destination account name or ID (required when type is TRANSFER).',
        },
        category: {
          type: 'string',
          description:
            'Category name or ID (required for EXPENSE and INCOME; omit for TRANSFER).',
        },
        merchant: {
          type: 'string',
          maxLength: 80,
          description: 'Merchant or payee name (e.g. "Starbucks", "Grab").',
        },
        note: {
          type: 'string',
          maxLength: 280,
          description: 'Optional short note or memo.',
        },
        occurredAt: {
          type: 'string',
          description:
            'Optional ISO-8601 timestamp or YYYY-MM-DD date. Defaults to current time.',
        },
        idempotencyKey: {
          type: 'string',
          maxLength: 120,
          description:
            'Optional unique key for safe retries without creating duplicate transactions.',
        },
      },
      required: ['type', 'amount', 'account'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'list_recent_transactions',
    title: 'List Recent Transactions',
    description:
      'List recent transactions, optionally filtered by type, account name/ID, or search keyword.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          default: 10,
          description: 'Maximum number of transactions to return (1-50).',
        },
        type: {
          type: 'string',
          enum: ['EXPENSE', 'INCOME', 'TRANSFER'],
          description: 'Optional filter by transaction type.',
        },
        account: {
          type: 'string',
          description: 'Optional filter by account name or ID.',
        },
        search: {
          type: 'string',
          description:
            'Optional case-insensitive keyword filter matching merchant, note, category, or account.',
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'get_spending_summary',
    title: 'Get Spending Summary',
    description:
      'Summarize spending, income, transfers, net cashflow, monthly budget progress, and breakdowns by category, account, and top merchants for a month (YYYY-MM) or custom date range (from/to YYYY-MM-DD).',
    inputSchema: {
      type: 'object',
      properties: {
        period: {
          type: 'string',
          pattern: '^\\d{4}-(0[1-9]|1[0-2])$',
          description:
            'Optional calendar month as YYYY-MM (defaults to current month). Ignored when from/to are provided.',
        },
        from: {
          type: 'string',
          description: 'Optional inclusive start date as YYYY-MM-DD.',
        },
        to: {
          type: 'string',
          description: 'Optional inclusive end date as YYYY-MM-DD.',
        },
        account: {
          type: 'string',
          description: 'Optional filter by account name or ID.',
        },
        topLimit: {
          type: 'integer',
          minimum: 1,
          maximum: 20,
          default: 10,
          description: 'Maximum rows to return in category and merchant lists (1-20).',
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'delete_transaction',
    title: 'Delete Transaction',
    description:
      'Delete a transaction by its ID and revert its balance impact. Required: transactionId. If transactionId is unknown, call list_recent_transactions first and ask the user which transaction to delete. Set confirm: true ONLY after the user explicitly confirms deletion; omitting confirm returns a preview without modifying data.',
    inputSchema: {
      type: 'object',
      properties: {
        transactionId: {
          type: 'string',
          minLength: 1,
          description: 'Exact ID of the transaction to delete.',
        },
        confirm: {
          type: 'boolean',
          description:
            'Must be set to true ONLY after the user explicitly confirms this destructive action. Omit or set false to preview impact without modifying data.',
        },
      },
      required: ['transactionId'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'pay_obligation',
    title: 'Pay Obligation',
    description:
      'Record a monthly or advance payment for a loan, recurring bill, or credit card installment (e.g. "JBL Partybox", "House Rent"). Supports paying multiple cycles ahead (cycles > 1 or advance: true). Required: obligation. Never guess which obligation—ask the user if missing or ambiguous.',
    inputSchema: {
      type: 'object',
      properties: {
        obligation: {
          type: 'string',
          minLength: 1,
          description: 'Obligation name or ID.',
        },
        amount: {
          type: 'number',
          minimum: 0,
          description:
            'Optional actual cash payment amount in major currency units. Defaults to the scheduled obligation amount times cycles minus any applied advance credit (can be 0 if advance credit covers 100%).',
        },
        account: {
          type: 'string',
          description:
            'Optional payment account name or ID. Defaults to the obligation default account.',
        },
        paidAt: {
          type: 'string',
          description:
            'Optional ISO-8601 timestamp or YYYY-MM-DD date. Defaults to current time.',
        },
        cycles: {
          type: 'integer',
          minimum: 1,
          maximum: 120,
          default: 1,
          description:
            'Optional number of cycles/months to pay or advance pay (1-120). Defaults to 1.',
        },
        advance: {
          type: 'boolean',
          default: false,
          description:
            'Set true to advance-pay the next upcoming cycle even if already paid for the current month.',
        },
        advanceApplied: {
          type: 'number',
          minimum: 0,
          description:
            'Optional amount of accumulated cash advance ("bale") credit to deduct from this payment (in major currency units). Defaults to applying as much available advance credit as possible.',
        },
      },
      required: ['obligation'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'unpay_obligation',
    title: 'Undo Obligation Payment',
    description:
      'Undo the most recent payment status for a loan, recurring bill, or credit card installment. Required: obligation. Never guess which obligation—ask the user if missing or ambiguous. Set confirm: true ONLY after the user explicitly confirms undoing this payment.',
    inputSchema: {
      type: 'object',
      properties: {
        obligation: {
          type: 'string',
          minLength: 1,
          description: 'Obligation name or ID.',
        },
        confirm: {
          type: 'boolean',
          description:
            'Must be set to true ONLY after the user explicitly confirms this destructive action. Omit or set false to preview impact without modifying data.',
        },
      },
      required: ['obligation'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'record_obligation_advance',
    title: 'Record Obligation Advance',
    description:
      'Record a cash advance ("bale") given against a recurring obligation (e.g. Helper). Required: obligation, amount. Optional: account, occurredAt, note.',
    inputSchema: {
      type: 'object',
      properties: {
        obligation: {
          type: 'string',
          minLength: 1,
          description: 'Obligation name or ID.',
        },
        amount: {
          type: 'number',
          exclusiveMinimum: 0,
          description:
            'Advance amount in major currency units (must be greater than 0, up to 2 decimal places).',
        },
        account: {
          type: 'string',
          description:
            'Optional source account name or ID. Defaults to the obligation default account.',
        },
        occurredAt: {
          type: 'string',
          description:
            'Optional ISO-8601 timestamp or YYYY-MM-DD date. Defaults to current time.',
        },
        note: {
          type: 'string',
          maxLength: 280,
          description: 'Optional short note or memo.',
        },
      },
      required: ['obligation', 'amount'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'pay_credit_card',
    title: 'Pay Credit Card',
    description:
      'Record a credit card bill or paydown payment from a bank, e-wallet, or cash account, with optional advance payment for 1 or multiple months. Required: card and paymentAccount. Never guess missing required fields—ask the user first.',
    inputSchema: {
      type: 'object',
      properties: {
        card: {
          type: 'string',
          minLength: 1,
          description: 'Credit card account name or ID.',
        },
        paymentAccount: {
          type: 'string',
          minLength: 1,
          description: 'Source bank, e-wallet, or cash account name or ID to pay from.',
        },
        amount: {
          type: 'number',
          exclusiveMinimum: 0,
          description:
            'Optional payment amount in major currency units. Defaults to the card upcoming bill / paydown plan times advanceMonths (or full owed bill).',
        },
        advanceMonths: {
          type: 'integer',
          minimum: 1,
          maximum: 120,
          description:
            'Optional number of months to cover/advance pay (1-120). Advances card due date and active card installments.',
        },
        paidAt: {
          type: 'string',
          description:
            'Optional ISO-8601 timestamp or YYYY-MM-DD date. Defaults to current time.',
        },
      },
      required: ['card', 'paymentAccount'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'unpay_credit_card',
    title: 'Undo Credit Card Payment',
    description:
      'Undo the most recent credit card bill, paydown, or advance payment (reverting the transfer, any installment slices recorded with it, and paid-through period). Required: card. Never guess which card—ask the user if missing or ambiguous. Set confirm: true ONLY after the user explicitly confirms undoing this payment.',
    inputSchema: {
      type: 'object',
      properties: {
        card: {
          type: 'string',
          minLength: 1,
          description: 'Credit card account name or ID.',
        },
        confirm: {
          type: 'boolean',
          description:
            'Must be set to true ONLY after the user explicitly confirms this destructive action. Omit or set false to preview impact without modifying data.',
        },
      },
      required: ['card'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
];

function toolSuccess(payload: Record<string, unknown>): McpToolCallResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

function toolError(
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

function decimalAmountToMinorUnits(amount: number): number | null {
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

function resolveDateInput(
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

function resolveNamedItem<T extends { id: string; name: string }>(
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

const logTransactionArgsSchema = z.object({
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

const listRecentArgsSchema = z.object({
  limit: z.number().int().min(1).max(50).default(10),
  type: z.enum(['EXPENSE', 'INCOME', 'TRANSFER']).optional(),
  account: z.string().trim().min(1).optional(),
  search: z.string().trim().min(1).optional(),
});

const getSpendingSummaryArgsSchema = z.object({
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

const deleteTransactionArgsSchema = z.object({
  transactionId: z.string().trim().min(1).max(120),
  confirm: z.boolean().optional(),
});

const payObligationArgsSchema = z.object({
  obligation: z.string().trim().min(1),
  amount: z.number().finite().nonnegative().optional(),
  account: z.string().trim().min(1).optional(),
  paidAt: z.string().trim().optional(),
  cycles: z.number().int().min(1).max(120).optional(),
  advance: z.boolean().optional(),
  advanceApplied: z.number().finite().nonnegative().optional(),
});

const unpayObligationArgsSchema = z.object({
  obligation: z.string().trim().min(1),
  confirm: z.boolean().optional(),
});

const recordObligationAdvanceArgsSchema = z.object({
  obligation: z.string().trim().min(1),
  amount: z.number().finite().positive(),
  account: z.string().trim().min(1).optional(),
  occurredAt: z.string().trim().optional(),
  note: z.string().trim().max(280).optional(),
});

const payCreditCardArgsSchema = z.object({
  card: z.string().trim().min(1),
  paymentAccount: z.string().trim().min(1),
  amount: z.number().finite().positive().optional(),
  advanceMonths: z.number().int().min(1).max(120).optional(),
  paidAt: z.string().trim().optional(),
});

const unpayCreditCardArgsSchema = z.object({
  card: z.string().trim().min(1),
  confirm: z.boolean().optional(),
});

async function requireUserState(syncRepo: SyncRepository, userId: string) {
  const pulled = await syncRepo.pullState(userId);
  if (!pulled) {
    throw new AppError('UNAUTHORIZED', 'Account not found.');
  }
  return pulled;
}

function summarizeAccount(account: Account) {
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

function summarizeCategory(cat: Category) {
  return {
    id: cat.id,
    name: cat.name,
    type: cat.type,
  };
}

function summarizeCommitment(c: RecurringCommitment, now: Date) {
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

export async function executeMcpTool(
  toolName: string,
  rawArgs: unknown,
  deps: McpToolDependencies,
): Promise<McpToolCallResult> {
  const args = rawArgs ?? {};
  const getNow = deps.now ?? (() => new Date());

  const requiredScope = getRequiredMcpToolScope(toolName);
  if (!deps.scopes.includes(requiredScope)) {
    return toolError(
      `Insufficient OAuth scope: "${requiredScope}" is required for ${toolName}.`,
      {
        code: 'insufficient_scope',
        requiredScope,
      },
    );
  }
  const canRead = deps.scopes.includes('budget:read');

  switch (toolName) {
    case 'get_budget_context': {
      const { revision, state } = await requireUserState(deps.syncRepo, deps.userId);
      const now = getNow();
      const nextPaydayDate = getNextPaydayHorizonDate({
        sources: state.incomeSources,
        transactions: state.transactions,
        fromDate: now,
      });
      const safeToSpend = computeSafeToSpend({
        accounts: state.accounts,
        commitments: state.recurringCommitments,
        transactions: state.transactions,
        nextPaydayDate,
        currentDate: now,
      });
      const currency = state.accounts[0]?.currency ?? 'PHP';

      return toolSuccess({
        revision,
        currency,
        accounts: state.accounts.map(summarizeAccount),
        categories: {
          expense: state.categories
            .filter((c) => c.type === 'EXPENSE')
            .map(summarizeCategory),
          income: state.categories
            .filter((c) => c.type === 'INCOME')
            .map(summarizeCategory),
        },
        obligations: state.recurringCommitments.map((c) =>
          summarizeCommitment(c, now),
        ),
        safeToSpend: {
          ...safeToSpend,
          totalLiquidBalanceFormatted: formatMinorUnits(
            safeToSpend.totalLiquidBalanceMinor,
            currency,
          ),
          dueBeforeNextPaydayFormatted: formatMinorUnits(
            safeToSpend.dueBeforeNextPaydayMinor,
            currency,
          ),
          safeToSpendFormatted: formatMinorUnits(
            safeToSpend.safeToSpendMinor,
            currency,
          ),
        },
      });
    }

    case 'log_transaction': {
      const rawObj =
        typeof args === 'object' && args !== null && !Array.isArray(args)
          ? (args as Record<string, unknown>)
          : {};
      const rawType = rawObj.type;
      const hasValidType =
        rawType === 'EXPENSE' || rawType === 'INCOME' || rawType === 'TRANSFER';
      const hasValidAmount =
        typeof rawObj.amount === 'number' &&
        Number.isFinite(rawObj.amount) &&
        rawObj.amount > 0;
      const hasValidAccount =
        typeof rawObj.account === 'string' && rawObj.account.trim().length > 0;
      const hasValidToAccount =
        typeof rawObj.toAccount === 'string' && rawObj.toAccount.trim().length > 0;
      const hasValidCategory =
        typeof rawObj.category === 'string' && rawObj.category.trim().length > 0;

      const missingFields: string[] = [];
      if (!hasValidType) missingFields.push('type');
      if (!hasValidAmount) missingFields.push('amount');
      if (!hasValidAccount) missingFields.push('account');
      if (rawType === 'TRANSFER' && !hasValidToAccount) {
        missingFields.push('toAccount');
      } else if (
        (rawType === 'EXPENSE' || rawType === 'INCOME') &&
        !hasValidCategory
      ) {
        missingFields.push('category');
      }

      if (missingFields.length > 0) {
        if (!canRead) {
          return toolError(
            `Missing required field(s): ${missingFields.join(', ')}. Ask the user to provide them instead of guessing.`,
            {
              needsUserInput: true,
              missingFields,
              promptForUser: `Please ask the user for: ${missingFields.join(', ')}. Do not guess or fill defaults.`,
            },
          );
        }
        const { state } = await requireUserState(deps.syncRepo, deps.userId);
        const includeAccounts =
          missingFields.includes('account') || missingFields.includes('toAccount');
        const includeCategoryType =
          rawType === 'EXPENSE' || rawType === 'INCOME' ? rawType : null;
        return toolError(
          `Missing required field(s): ${missingFields.join(', ')}. Ask the user to provide them instead of guessing.`,
          {
            needsUserInput: true,
            missingFields,
            promptForUser: `Please ask the user for: ${missingFields.join(', ')}. Do not guess or fill defaults.`,
            ...(includeAccounts
              ? { availableAccounts: state.accounts.map((a) => a.name) }
              : {}),
            ...(missingFields.includes('category') && includeCategoryType
              ? {
                  availableCategories: state.categories
                    .filter((c) => c.type === includeCategoryType)
                    .map((c) => c.name),
                }
              : !hasValidType
                ? {
                    availableCategories: {
                      expense: state.categories
                        .filter((c) => c.type === 'EXPENSE')
                        .map((c) => c.name),
                      income: state.categories
                        .filter((c) => c.type === 'INCOME')
                        .map((c) => c.name),
                    },
                  }
                : {}),
          },
        );
      }

      const parsed = logTransactionArgsSchema.safeParse(args);
      if (!parsed.success) {
        return toolError(
          parsed.error.issues[0]?.message ?? 'Invalid transaction arguments.',
          {
            needsUserInput: true,
            promptForUser: 'Ask the user to clarify the invalid field.',
          },
        );
      }

      const input = parsed.data;
      const amountMinor = decimalAmountToMinorUnits(input.amount);
      if (amountMinor === null) {
        return toolError(
          'Invalid amount: must be greater than 0 with at most 2 decimal places.',
          {
            needsUserInput: true,
            missingFields: ['amount'],
            promptForUser: 'Ask the user for a valid positive amount (up to 2 decimal places).',
          },
        );
      }

      const resolvedDate = resolveDateInput(input.occurredAt, getNow());
      if (!resolvedDate) {
        return toolError(
          'Invalid occurredAt date. Use ISO-8601 or YYYY-MM-DD format.',
        );
      }

      const { state } = await requireUserState(deps.syncRepo, deps.userId);
      const sourceMatch = resolveNamedItem(
        state.accounts,
        input.account,
        'account',
        canRead,
      );
      if ('error' in sourceMatch) {
        return toolError(sourceMatch.error, {
          needsUserInput: true,
          promptForUser: 'Ask the user which account they want to use.',
          ...(canRead ? { availableAccounts: sourceMatch.candidates } : {}),
        });
      }
      const sourceAccount = sourceMatch.item;

      let toAccount: Account | undefined;
      let categoryId: string | undefined;

      if (input.type === 'TRANSFER') {
        if (!input.toAccount) {
          return toolError('toAccount is required when type is TRANSFER.', {
            needsUserInput: true,
            missingFields: ['toAccount'],
            promptForUser: 'Ask the user which destination account to transfer to.',
            ...(canRead
              ? { availableAccounts: state.accounts.map((a) => a.name) }
              : {}),
          });
        }
        const destMatch = resolveNamedItem(
          state.accounts,
          input.toAccount,
          'destination account',
          canRead,
        );
        if ('error' in destMatch) {
          return toolError(destMatch.error, {
            needsUserInput: true,
            promptForUser: 'Ask the user to clarify the destination account.',
            ...(canRead ? { availableAccounts: destMatch.candidates } : {}),
          });
        }
        toAccount = destMatch.item;
        if (toAccount.id === sourceAccount.id) {
          return toolError(
            'Destination account must be different from source account.',
            {
              needsUserInput: true,
              promptForUser: 'Ask the user for a different destination account.',
              ...(canRead
                ? {
                    availableAccounts: state.accounts
                      .filter((a) => a.id !== sourceAccount.id)
                      .map((a) => a.name),
                  }
                : {}),
            },
          );
        }
        if (toAccount.currency !== sourceAccount.currency) {
          return toolError(
            `Account currency mismatch (${sourceAccount.currency} vs ${toAccount.currency}).`,
          );
        }
      } else {
        const eligibleCategories = state.categories.filter(
          (c) => c.type === input.type,
        );
        if (!input.category) {
          return toolError(
            canRead
              ? `Category is required for ${input.type}. Available categories: ${eligibleCategories.map((c) => c.name).join(', ')}.`
              : `Category is required for ${input.type}.`,
            {
              needsUserInput: true,
              missingFields: ['category'],
              promptForUser: `Ask the user which ${input.type.toLowerCase()} category to use.`,
              ...(canRead
                ? {
                    availableCategories: eligibleCategories.map((c) => c.name),
                  }
                : {}),
            },
          );
        }
        const catMatch = resolveNamedItem(
          eligibleCategories,
          input.category,
          `${input.type.toLowerCase()} category`,
          canRead,
        );
        if ('error' in catMatch) {
          return toolError(catMatch.error, {
            needsUserInput: true,
            promptForUser: `Ask the user which ${input.type.toLowerCase()} category to use.`,
            ...(canRead ? { availableCategories: catMatch.candidates } : {}),
          });
        }
        categoryId = catMatch.item.id;
      }

      const deterministicId = input.idempotencyKey
        ? `tx-mcp-${createHash('sha256')
            .update(`${deps.userId}:${input.idempotencyKey}`)
            .digest('hex')
            .slice(0, 24)}`
        : `tx-${randomUUID()}`;

      if (input.idempotencyKey) {
        const existing = await deps.transactionsRepo.getTransactionById(
          deps.userId,
          deterministicId,
        );
        if (existing) {
          return toolSuccess({
            deduplicated: true,
            revision: existing.revision,
            transaction: existing.transaction,
            summary: `Already logged ${existing.transaction.type.toLowerCase()} of ${formatMinorUnits(existing.transaction.amountMinor, existing.transaction.currency)} on ${sourceAccount.name}.`,
          });
        }
      }

      const tx = transactionSchema.parse({
        id: deterministicId,
        type: input.type,
        amountMinor,
        currency: sourceAccount.currency,
        accountId: sourceAccount.id,
        ...(toAccount ? { toAccountId: toAccount.id } : {}),
        ...(categoryId ? { categoryId } : {}),
        ...(input.merchant ? { merchant: input.merchant } : {}),
        ...(input.note ? { note: input.note } : {}),
        occurredAt: resolvedDate.iso,
        createdAt: getNow().toISOString(),
      });

      const created = await deps.transactionsRepo.createTransaction(deps.userId, tx);
      return toolSuccess({
        deduplicated: false,
        revision: created.revision,
        transaction: created.transaction,
        summary:
          input.type === 'TRANSFER' && toAccount
            ? `Logged transfer of ${formatMinorUnits(amountMinor, sourceAccount.currency)} from ${sourceAccount.name} to ${toAccount.name}.`
            : `Logged ${input.type.toLowerCase()} of ${formatMinorUnits(amountMinor, sourceAccount.currency)} on ${sourceAccount.name}${input.merchant ? ` (${input.merchant})` : ''}.`,
      });
    }

    case 'list_recent_transactions': {
      const parsed = listRecentArgsSchema.safeParse(args);
      if (!parsed.success) {
        return toolError(
          parsed.error.issues[0]?.message ?? 'Invalid list_recent_transactions arguments.',
        );
      }

      const input = parsed.data;
      const { state } = await requireUserState(deps.syncRepo, deps.userId);
      const accountById = new Map(state.accounts.map((a) => [a.id, a]));
      const categoryById = new Map(state.categories.map((c) => [c.id, c]));

      let filterAccountId: string | undefined;
      if (input.account) {
        const accMatch = resolveNamedItem(
          state.accounts,
          input.account,
          'account',
          canRead,
        );
        if ('error' in accMatch) {
          return toolError(accMatch.error, { availableAccounts: accMatch.candidates });
        }
        filterAccountId = accMatch.item.id;
      }

      const fetchLimit = input.search ? 200 : input.limit;
      const listed = await deps.transactionsRepo.listTransactions(deps.userId, {
        limit: fetchLimit,
        offset: 0,
        ...(input.type ? { type: input.type } : {}),
        ...(filterAccountId ? { accountId: filterAccountId } : {}),
      });

      const enriched = listed.transactions.map((tx) => {
        const accountName = accountById.get(tx.accountId)?.name ?? tx.accountId;
        const toAccountName = tx.toAccountId
          ? (accountById.get(tx.toAccountId)?.name ?? tx.toAccountId)
          : undefined;
        const categoryName = tx.categoryId
          ? (categoryById.get(tx.categoryId)?.name ?? tx.categoryId)
          : undefined;
        return {
          ...tx,
          amountFormatted: formatMinorUnits(tx.amountMinor, tx.currency),
          accountName,
          ...(toAccountName ? { toAccountName } : {}),
          ...(categoryName ? { categoryName } : {}),
        };
      });

      const searchLower = input.search?.toLowerCase();
      const filtered = searchLower
        ? enriched.filter((tx) =>
            [
              tx.merchant,
              tx.note,
              tx.accountName,
              tx.toAccountName,
              tx.categoryName,
            ]
              .filter(Boolean)
              .some((field) => field!.toLowerCase().includes(searchLower)),
          )
        : enriched;

      const sliced = filtered.slice(0, input.limit);
      return toolSuccess({
        revision: listed.revision,
        count: sliced.length,
        totalMatching: input.search ? filtered.length : listed.total,
        transactions: sliced,
      });
    }

    case 'get_spending_summary': {
      const parsed = getSpendingSummaryArgsSchema.safeParse(args);
      if (!parsed.success) {
        return toolError(
          parsed.error.issues[0]?.message ?? 'Invalid arguments for get_spending_summary.',
        );
      }

      const now = getNow();
      const todayStr = formatCalendarDateString(now);
      const hasCustomRange = Boolean(parsed.data.from || parsed.data.to);

      let fromDate: string | null = null;
      let toDate: string | null = null;
      let activePeriod: string | null = null;

      if (hasCustomRange) {
        if (parsed.data.from) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(parsed.data.from) || !parseCalendarDate(parsed.data.from)) {
            return toolError('Invalid "from" date. Use YYYY-MM-DD format.');
          }
          fromDate = parsed.data.from;
        }
        if (parsed.data.to) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(parsed.data.to) || !parseCalendarDate(parsed.data.to)) {
            return toolError('Invalid "to" date. Use YYYY-MM-DD format.');
          }
          toDate = parsed.data.to;
        } else {
          toDate = todayStr;
        }
        if (fromDate && fromDate > toDate) {
          return toolError('"from" date must be on or before "to" date.');
        }
      } else {
        activePeriod = parsed.data.period ?? todayStr.slice(0, 7);
      }

      const { revision, state } = await requireUserState(deps.syncRepo, deps.userId);
      const currency = state.accounts[0]?.currency ?? 'PHP';

      let accountFilterId: string | null = null;
      let accountFilterName: string | null = null;
      if (parsed.data.account) {
        const accMatch = resolveNamedItem(
          state.accounts,
          parsed.data.account,
          'account',
          true,
        );
        if ('error' in accMatch) {
          return toolError(accMatch.error, {
            needsUserInput: true,
            promptForUser: 'Ask the user which account they meant.',
            availableAccounts: accMatch.candidates,
          });
        }
        accountFilterId = accMatch.item.id;
        accountFilterName = accMatch.item.name;
      }

      const accountLookup = new Map(state.accounts.map((a) => [a.id, a]));
      const categoryLookup = new Map(state.categories.map((c) => [c.id, c]));

      const fromBound = fromDate ?? '0000-01-01';
      const matching = state.transactions.filter((tx) => {
        if (accountFilterId && tx.accountId !== accountFilterId && tx.toAccountId !== accountFilterId) {
          return false;
        }
        let txDate: string;
        if (/^\d{4}-\d{2}-\d{2}$/.test(tx.occurredAt)) {
          txDate = parseCalendarDate(tx.occurredAt) ? tx.occurredAt : '';
        } else {
          const parsedDate = new Date(tx.occurredAt);
          txDate = Number.isNaN(parsedDate.getTime())
            ? ''
            : formatCalendarDateString(parsedDate);
        }
        if (!txDate) {
          return false;
        }
        if (hasCustomRange && toDate) {
          return txDate >= fromBound && txDate <= toDate;
        }
        return activePeriod ? txDate.startsWith(activePeriod) : false;
      });

      let expenseMinor = 0;
      let incomeMinor = 0;
      let transferMinor = 0;
      let expenseCount = 0;

      const byCategoryMap = new Map<string, { name: string; amountMinor: number; count: number }>();
      const byAccountMap = new Map<string, { name: string; amountMinor: number; count: number }>();
      const byMerchantMap = new Map<string, { merchant: string; amountMinor: number; count: number }>();

      for (const tx of matching) {
        if (tx.type === 'INCOME') {
          incomeMinor += tx.amountMinor;
          continue;
        }
        if (tx.type === 'TRANSFER') {
          transferMinor += tx.amountMinor;
          continue;
        }
        if (tx.type === 'EXPENSE') {
          expenseMinor += tx.amountMinor;
          expenseCount += 1;

          const catKey = tx.categoryId ?? 'uncategorized';
          const catName = (tx.categoryId ? categoryLookup.get(tx.categoryId)?.name : undefined) ?? 'Uncategorized';
          const catEntry = byCategoryMap.get(catKey) ?? { name: catName, amountMinor: 0, count: 0 };
          catEntry.amountMinor += tx.amountMinor;
          catEntry.count += 1;
          byCategoryMap.set(catKey, catEntry);

          const accName = accountLookup.get(tx.accountId)?.name ?? 'Unknown Account';
          const accEntry = byAccountMap.get(tx.accountId) ?? { name: accName, amountMinor: 0, count: 0 };
          accEntry.amountMinor += tx.amountMinor;
          accEntry.count += 1;
          byAccountMap.set(tx.accountId, accEntry);

          const trimmedMerchant = tx.merchant?.trim();
          if (trimmedMerchant) {
            const merchantKey = trimmedMerchant.toLowerCase();
            const merchantEntry = byMerchantMap.get(merchantKey) ?? {
              merchant: trimmedMerchant,
              amountMinor: 0,
              count: 0,
            };
            merchantEntry.amountMinor += tx.amountMinor;
            merchantEntry.count += 1;
            byMerchantMap.set(merchantKey, merchantEntry);
          }
        }
      }

      const netCashflowMinor = incomeMinor - expenseMinor;
      const topLimit = parsed.data.topLimit;

      const byCategory = Array.from(byCategoryMap.entries())
        .map(([categoryId, data]) => ({
          categoryId,
          name: data.name,
          amountMinor: data.amountMinor,
          amountFormatted: formatMinorUnits(data.amountMinor, currency),
          percentage: expenseMinor > 0 ? Math.round((data.amountMinor * 100) / expenseMinor) : 0,
          transactionCount: data.count,
        }))
        .sort((a, b) => b.amountMinor - a.amountMinor || b.transactionCount - a.transactionCount)
        .slice(0, topLimit);

      const byAccount = Array.from(byAccountMap.entries())
        .map(([accountId, data]) => ({
          accountId,
          name: data.name,
          amountMinor: data.amountMinor,
          amountFormatted: formatMinorUnits(data.amountMinor, currency),
          percentage: expenseMinor > 0 ? Math.round((data.amountMinor * 100) / expenseMinor) : 0,
          transactionCount: data.count,
        }))
        .sort((a, b) => b.amountMinor - a.amountMinor || b.transactionCount - a.transactionCount);

      const topMerchants = Array.from(byMerchantMap.values())
        .map((data) => ({
          merchant: data.merchant,
          amountMinor: data.amountMinor,
          amountFormatted: formatMinorUnits(data.amountMinor, currency),
          transactionCount: data.count,
        }))
        .sort((a, b) => b.amountMinor - a.amountMinor || b.transactionCount - a.transactionCount)
        .slice(0, topLimit);

      const budgetMinor = state.smartDefaults.monthlyBudgetMinor;
      const includeMonthlyBudget = !hasCustomRange && !accountFilterId;
      const monthlyBudget = includeMonthlyBudget
        ? {
            budgetMinor,
            budgetFormatted: formatMinorUnits(budgetMinor, currency),
            spentMinor: expenseMinor,
            spentFormatted: formatMinorUnits(expenseMinor, currency),
            remainingMinor: budgetMinor - expenseMinor,
            remainingFormatted: formatMinorUnits(budgetMinor - expenseMinor, currency),
            utilizationPercent:
              budgetMinor > 0 ? Math.round((expenseMinor * 100) / budgetMinor) : 0,
            isOverBudget: expenseMinor > budgetMinor,
          }
        : undefined;

      return toolSuccess({
        revision,
        currency,
        period: activePeriod,
        from: hasCustomRange ? fromDate : null,
        to: hasCustomRange ? toDate : null,
        accountFilter: accountFilterName,
        totals: {
          expenseMinor,
          expenseFormatted: formatMinorUnits(expenseMinor, currency),
          incomeMinor,
          incomeFormatted: formatMinorUnits(incomeMinor, currency),
          transferMinor,
          transferFormatted: formatMinorUnits(transferMinor, currency),
          netCashflowMinor,
          netCashflowFormatted: formatMinorUnits(netCashflowMinor, currency),
          transactionCount: matching.length,
          expenseCount,
        },
        ...(monthlyBudget ? { monthlyBudget } : {}),
        byCategory,
        byAccount,
        topMerchants,
      });
    }

    case 'delete_transaction': {
      const rawObj =
        typeof args === 'object' && args !== null && !Array.isArray(args)
          ? (args as Record<string, unknown>)
          : {};
      if (
        typeof rawObj.transactionId !== 'string' ||
        rawObj.transactionId.trim().length === 0
      ) {
        return toolError('Missing required field: transactionId.', {
          needsUserInput: true,
          missingFields: ['transactionId'],
          promptForUser:
            'Call list_recent_transactions first and ask the user to confirm which transaction to delete.',
        });
      }

      const parsed = deleteTransactionArgsSchema.safeParse(args);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const invalidField = String(issue?.path[0] ?? 'transactionId');
        return toolError(
          issue?.message ?? 'Invalid arguments for delete_transaction.',
          invalidField === 'confirm'
            ? {
                needsConfirmation: true,
                requiresConfirm: true,
                invalidFields: ['confirm'],
                promptForUser:
                  'confirm must be a boolean. Pass confirm: true only after the user explicitly confirms deletion.',
              }
            : {
                needsUserInput: true,
                missingFields: [invalidField],
                promptForUser:
                  'Call list_recent_transactions first and ask the user to confirm which transaction to delete.',
              },
        );
      }

      if (parsed.data.confirm !== true) {
        if (!canRead) {
          return toolError(
            `Confirmation required before deleting transaction "${parsed.data.transactionId}". Re-run with confirm: true after the user confirms.`,
            {
              needsConfirmation: true,
              requiresConfirm: true,
              promptForUser: `Ask the user to explicitly confirm deleting transaction "${parsed.data.transactionId}".`,
            },
          );
        }
        const pulled = await requireUserState(deps.syncRepo, deps.userId);
        const tx = pulled.state.transactions.find(
          (item) => item.id === parsed.data.transactionId,
        );
        if (!tx) {
          return toolError(
            `Transaction "${parsed.data.transactionId}" not found.`,
          );
        }
        const accountName =
          pulled.state.accounts.find((a) => a.id === tx.accountId)?.name ??
          tx.accountId;
        const categoryName = tx.categoryId
          ? (pulled.state.categories.find((c) => c.id === tx.categoryId)?.name ??
            tx.categoryId)
          : null;
        return toolError(
          `Confirmation required before deleting ${tx.type} transaction (${formatMinorUnits(tx.amountMinor, tx.currency)}) on ${accountName}. Re-run with confirm: true after the user confirms.`,
          {
            needsConfirmation: true,
            requiresConfirm: true,
            promptForUser: `Ask the user to confirm deleting this ${tx.type} of ${formatMinorUnits(tx.amountMinor, tx.currency)} (${accountName}${tx.merchant ? `, ${tx.merchant}` : ''}).`,
            preview: {
              id: tx.id,
              type: tx.type,
              amountMinor: tx.amountMinor,
              amountFormatted: formatMinorUnits(tx.amountMinor, tx.currency),
              accountName,
              categoryName,
              merchant: tx.merchant ?? null,
              occurredAt: tx.occurredAt,
            },
          },
        );
      }

      const deleted = await deps.transactionsRepo.deleteTransactionById(
        deps.userId,
        parsed.data.transactionId,
      );
      if (!deleted) {
        return toolError(
          `Transaction "${parsed.data.transactionId}" not found.`,
        );
      }
      return toolSuccess({
        deletedTransactionId: deleted.deletedTransactionId,
        revision: deleted.revision,
        summary: `Deleted transaction ${deleted.deletedTransactionId} and reverted account balances.`,
      });
    }

    case 'pay_obligation': {
      const rawObj =
        typeof args === 'object' && args !== null && !Array.isArray(args)
          ? (args as Record<string, unknown>)
          : {};
      if (
        typeof rawObj.obligation !== 'string' ||
        rawObj.obligation.trim().length === 0
      ) {
        if (!canRead) {
          return toolError(
            'Missing required field: obligation. Ask the user which loan, bill, or installment they want to pay.',
            {
              needsUserInput: true,
              missingFields: ['obligation'],
              promptForUser:
                'Ask the user which obligation to mark as paid. Do not guess.',
            },
          );
        }
        const pulled = await requireUserState(deps.syncRepo, deps.userId);
        const now = getNow();
        const unpaidNames = pulled.state.recurringCommitments
          .filter((c) => {
            const st = getCommitmentDueStatus(c, now);
            return c.isActive && !st.isPaid && !st.isPaidOff;
          })
          .map((c) => c.name);
        const availableObligations =
          unpaidNames.length > 0
            ? unpaidNames
            : pulled.state.recurringCommitments.map((c) => c.name);
        return toolError(
          'Missing required field: obligation. Ask the user which loan, bill, or installment they want to pay.',
          {
            needsUserInput: true,
            missingFields: ['obligation'],
            promptForUser:
              'Ask the user which obligation to mark as paid. Do not guess.',
            availableObligations,
          },
        );
      }

      const parsed = payObligationArgsSchema.safeParse(args);
      if (!parsed.success) {
        return toolError(
          parsed.error.issues[0]?.message ?? 'Invalid pay_obligation arguments.',
          {
            needsUserInput: true,
            promptForUser: 'Ask the user to clarify the payment details.',
          },
        );
      }

      const input = parsed.data;
      const resolvedDate = resolveDateInput(input.paidAt, getNow());
      if (!resolvedDate) {
        return toolError(
          'Invalid paidAt date. Use ISO-8601 or YYYY-MM-DD format.',
        );
      }

      let actualAmountMinor: number | undefined;
      if (input.amount !== undefined) {
        if (input.amount === 0) {
          actualAmountMinor = 0;
        } else {
          const converted = decimalAmountToMinorUnits(input.amount);
          if (converted === null) {
            return toolError(
              'Invalid amount: must be greater than 0 with at most 2 decimal places.',
              {
                needsUserInput: true,
                missingFields: ['amount'],
                promptForUser: 'Ask the user for a valid positive payment amount.',
              },
            );
          }
          actualAmountMinor = converted;
        }
      }

      const pulled = await requireUserState(deps.syncRepo, deps.userId);
      const match = resolveNamedItem(
        pulled.state.recurringCommitments,
        input.obligation,
        'obligation',
        canRead,
      );
      if ('error' in match) {
        return toolError(match.error, {
          needsUserInput: true,
          promptForUser: 'Ask the user to clarify which obligation they want to pay.',
          ...(canRead ? { availableObligations: match.candidates } : {}),
        });
      }
      const commitment = match.item;

      const requestedCycles = input.cycles ?? 1;
      const isAdvance = input.advance === true || requestedCycles > 1;

      if (isCommitmentPaidOff(commitment)) {
        return toolError(`"${commitment.name}" is already paid off.`);
      }
      if (
        !isAdvance &&
        isCommitmentPaidForPeriod(commitment, resolvedDate.periodMonth)
      ) {
        return toolError(
          `"${commitment.name}" is already marked paid through ${commitment.lastPaidPeriod}. Pass advance: true or cycles > 1 to advance pay.`,
        );
      }

      const effectiveCycles = resolveEffectiveCommitmentCycles(
        commitment,
        requestedCycles,
      );
      if (effectiveCycles <= 0) {
        return toolError(`"${commitment.name}" has no remaining installments to pay.`);
      }

      const grossMinor = commitment.amountMinor * effectiveCycles;
      let advanceAppliedMinor: number;
      if (input.advanceApplied !== undefined) {
        if (input.advanceApplied === 0) {
          advanceAppliedMinor = 0;
        } else {
          const convertedAdvance = decimalAmountToMinorUnits(input.advanceApplied);
          if (convertedAdvance === null) {
            return toolError(
              'Invalid advanceApplied: must be 0 or greater with at most 2 decimal places.',
              {
                needsUserInput: true,
                promptForUser:
                  'Ask the user for a valid advance credit amount to deduct.',
              },
            );
          }
          const maxApplicableMinor = Math.min(
            commitment.advanceCreditMinor ?? 0,
            grossMinor,
          );
          advanceAppliedMinor = Math.max(
            0,
            Math.min(maxApplicableMinor, convertedAdvance),
          );
        }
      } else {
        advanceAppliedMinor = computeCommitmentNetPayment(
          commitment,
          effectiveCycles,
        ).appliedAdvanceMinor;
      }

      const netCashDueMinor = Math.max(0, grossMinor - advanceAppliedMinor);
      if (actualAmountMinor === 0 && netCashDueMinor > 0) {
        return toolError(
          'Invalid amount: must be greater than 0 when net cash due is positive.',
          {
            needsUserInput: true,
            missingFields: ['amount'],
            promptForUser: 'Ask the user for a valid positive payment amount.',
          },
        );
      }

      let accountId: string | undefined;
      if (input.account) {
        const accMatch = resolveNamedItem(
          pulled.state.accounts,
          input.account,
          'account',
          canRead,
        );
        if ('error' in accMatch) {
          return toolError(accMatch.error, {
            needsUserInput: true,
            promptForUser: 'Ask the user which account to pay from.',
            ...(canRead ? { availableAccounts: accMatch.candidates } : {}),
          });
        }
        if (accMatch.item.currency !== commitment.currency) {
          return toolError(
            `Account currency (${accMatch.item.currency}) must match obligation currency (${commitment.currency}).`,
          );
        }
        accountId = accMatch.item.id;
      }

      const transactionId = `tx-${randomUUID()}`;
      const pushed = await deps.syncRepo.pushMutations({
        userId: deps.userId,
        lastKnownRevision: pulled.revision,
        mutations: [
          {
            opId: `op-mcp-${randomUUID()}`,
            clientTimestamp: getNow().toISOString(),
            type: 'commitment.pay',
            commitmentId: commitment.id,
            transactionId,
            paidAtIso: resolvedDate.iso,
            periodMonth: resolvedDate.periodMonth,
            cyclesCount: effectiveCycles,
            isAdvancePayment: isAdvance,
            ...(accountId ? { accountId } : {}),
            ...(actualAmountMinor !== undefined && actualAmountMinor > 0
              ? { actualAmountMinor }
              : {}),
            ...(advanceAppliedMinor > 0 ? { advanceAppliedMinor } : {}),
          },
        ],
      });

      const updated = pushed.state.recurringCommitments.find(
        (c) => c.id === commitment.id,
      );
      const createdTx = pushed.state.transactions.find(
        (t) => t.id === transactionId,
      );
      const paidMinor =
        actualAmountMinor ?? Math.max(0, grossMinor - advanceAppliedMinor);
      const amountLabel =
        advanceAppliedMinor > 0
          ? `${formatMinorUnits(paidMinor, commitment.currency)} cash, ${formatMinorUnits(advanceAppliedMinor, commitment.currency)} advance deducted`
          : formatMinorUnits(paidMinor, commitment.currency);
      const summary =
        isSubMonthlyFrequency(commitment.frequency) && updated?.nextDueDate
          ? isAdvance
            ? `Advance paid ${commitment.name} for ${effectiveCycles} ${
                effectiveCycles === 1 ? 'payment' : 'payments'
              } (${amountLabel}). Next due ${formatCalendarDateShort(updated.nextDueDate)}.`
            : `Marked ${commitment.name} as paid (${amountLabel}). Next due ${formatCalendarDateShort(updated.nextDueDate)}.`
          : isAdvance
            ? `Advance paid ${commitment.name} for ${effectiveCycles} ${
                effectiveCycles === 1 ? 'cycle' : 'cycles'
              } through ${updated?.lastPaidPeriod ?? resolvedDate.periodMonth} (${amountLabel}).`
            : `Marked ${commitment.name} as paid for ${resolvedDate.periodMonth} (${amountLabel}).`;

      return toolSuccess({
        revision: pushed.revision,
        obligation: updated ? summarizeCommitment(updated, getNow()) : null,
        transaction: createdTx ?? null,
        summary,
      });
    }

    case 'unpay_obligation': {
      const rawObj =
        typeof args === 'object' && args !== null && !Array.isArray(args)
          ? (args as Record<string, unknown>)
          : {};
      if (
        typeof rawObj.obligation !== 'string' ||
        rawObj.obligation.trim().length === 0
      ) {
        if (!canRead) {
          return toolError(
            'Missing required field: obligation. Ask the user which paid obligation they want to undo.',
            {
              needsUserInput: true,
              missingFields: ['obligation'],
              promptForUser:
                'Ask the user which paid obligation to mark as unpaid. Do not guess.',
            },
          );
        }
        const pulled = await requireUserState(deps.syncRepo, deps.userId);
        const paidObligations = pulled.state.recurringCommitments
          .filter((c) => Boolean(c.lastPaidPeriod || c.lastPaidTransactionId))
          .map((c) => c.name);
        return toolError(
          'Missing required field: obligation. Ask the user which paid obligation they want to undo.',
          {
            needsUserInput: true,
            missingFields: ['obligation'],
            promptForUser:
              'Ask the user which paid obligation to mark as unpaid. Do not guess.',
            paidObligations,
          },
        );
      }

      const parsed = unpayObligationArgsSchema.safeParse(args);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const invalidField = String(issue?.path[0] ?? 'obligation');
        return toolError(
          issue?.message ?? 'Invalid arguments for unpay_obligation.',
          invalidField === 'confirm'
            ? {
                needsConfirmation: true,
                requiresConfirm: true,
                invalidFields: ['confirm'],
                promptForUser:
                  'confirm must be a boolean. Pass confirm: true only after the user explicitly confirms undoing the payment.',
              }
            : {
                needsUserInput: true,
                missingFields: [invalidField],
                promptForUser: 'Ask the user which obligation to mark as unpaid.',
              },
        );
      }

      if (parsed.data.confirm !== true && !canRead) {
        return toolError(
          `Confirmation required before undoing payment for obligation "${parsed.data.obligation}". Re-run with confirm: true after the user confirms.`,
          {
            needsConfirmation: true,
            requiresConfirm: true,
            promptForUser: `Ask the user to explicitly confirm undoing the most recent payment for "${parsed.data.obligation}".`,
          },
        );
      }

      const pulled = await requireUserState(deps.syncRepo, deps.userId);
      const match = resolveNamedItem(
        pulled.state.recurringCommitments,
        parsed.data.obligation,
        'obligation',
        canRead,
      );
      if ('error' in match) {
        return toolError(match.error, {
          needsUserInput: true,
          promptForUser: 'Ask the user to clarify which obligation they meant.',
          ...(canRead ? { availableObligations: match.candidates } : {}),
        });
      }
      const commitment = match.item;

      if (!commitment.lastPaidPeriod && !commitment.lastPaidTransactionId) {
        return toolError(`"${commitment.name}" does not have a recent payment to undo.`);
      }

      if (parsed.data.confirm !== true) {
        const currency =
          pulled.state.accounts.find((a) => a.id === commitment.accountId)?.currency ??
          pulled.state.accounts[0]?.currency ??
          'PHP';
        return toolError(
          `Confirmation required before undoing the most recent payment for "${commitment.name}". Re-run with confirm: true after the user confirms.`,
          {
            needsConfirmation: true,
            requiresConfirm: true,
            promptForUser: `Ask the user to confirm undoing the latest payment for "${commitment.name}" (period: ${commitment.lastPaidPeriod ?? 'unknown'}).`,
            preview: {
              id: commitment.id,
              name: commitment.name,
              amountMinor: commitment.amountMinor,
              amountFormatted: formatMinorUnits(commitment.amountMinor, currency),
              lastPaidPeriod: commitment.lastPaidPeriod ?? null,
              lastPaidCycles: commitment.lastPaidCycles ?? null,
              lastPaidTransactionId: commitment.lastPaidTransactionId ?? null,
            },
          },
        );
      }

      const pushed = await deps.syncRepo.pushMutations({
        userId: deps.userId,
        lastKnownRevision: pulled.revision,
        mutations: [
          {
            opId: `op-mcp-${randomUUID()}`,
            clientTimestamp: getNow().toISOString(),
            type: 'commitment.unpay',
            commitmentId: commitment.id,
          },
        ],
      });

      const updated = pushed.state.recurringCommitments.find(
        (c) => c.id === commitment.id,
      );
      return toolSuccess({
        revision: pushed.revision,
        obligation: updated ? summarizeCommitment(updated, getNow()) : null,
        summary: `Marked ${commitment.name} as unpaid.`,
      });
    }

    case 'record_obligation_advance': {
      const rawObj =
        typeof args === 'object' && args !== null && !Array.isArray(args)
          ? (args as Record<string, unknown>)
          : {};
      const hasValidObligation =
        typeof rawObj.obligation === 'string' &&
        rawObj.obligation.trim().length > 0;
      const hasValidAmount =
        typeof rawObj.amount === 'number' &&
        Number.isFinite(rawObj.amount) &&
        rawObj.amount > 0;

      const missingFields: string[] = [];
      if (!hasValidObligation) missingFields.push('obligation');
      if (!hasValidAmount) missingFields.push('amount');

      if (missingFields.length > 0) {
        if (!canRead) {
          return toolError(
            `Missing required field(s): ${missingFields.join(', ')}. Ask the user to provide them instead of guessing.`,
            {
              needsUserInput: true,
              missingFields,
              promptForUser: `Please ask the user for: ${missingFields.join(', ')}. Do not guess.`,
            },
          );
        }
        const pulled = await requireUserState(deps.syncRepo, deps.userId);
        const activeObligations = pulled.state.recurringCommitments
          .filter((c) => c.isActive && !isCommitmentPaidOff(c))
          .map((c) => c.name);
        const availableObligations =
          activeObligations.length > 0
            ? activeObligations
            : pulled.state.recurringCommitments.map((c) => c.name);
        return toolError(
          `Missing required field(s): ${missingFields.join(', ')}. Ask the user to provide them instead of guessing.`,
          {
            needsUserInput: true,
            missingFields,
            promptForUser: `Please ask the user for: ${missingFields.join(', ')}. Do not guess.`,
            ...(missingFields.includes('obligation')
              ? { availableObligations }
              : {}),
          },
        );
      }

      const parsed = recordObligationAdvanceArgsSchema.safeParse(args);
      if (!parsed.success) {
        return toolError(
          parsed.error.issues[0]?.message ??
            'Invalid record_obligation_advance arguments.',
          {
            needsUserInput: true,
            promptForUser: 'Ask the user to clarify the cash advance details.',
          },
        );
      }

      const input = parsed.data;
      const amountMinor = decimalAmountToMinorUnits(input.amount);
      if (amountMinor === null) {
        return toolError(
          'Invalid amount: must be greater than 0 with at most 2 decimal places.',
          {
            needsUserInput: true,
            missingFields: ['amount'],
            promptForUser:
              'Ask the user for a valid positive advance amount (up to 2 decimal places).',
          },
        );
      }

      const resolvedDate = resolveDateInput(input.occurredAt, getNow());
      if (!resolvedDate) {
        return toolError(
          'Invalid occurredAt date. Use ISO-8601 or YYYY-MM-DD format.',
        );
      }

      const pulled = await requireUserState(deps.syncRepo, deps.userId);
      const match = resolveNamedItem(
        pulled.state.recurringCommitments,
        input.obligation,
        'obligation',
        canRead,
      );
      if ('error' in match) {
        return toolError(match.error, {
          needsUserInput: true,
          promptForUser:
            'Ask the user to clarify which obligation the cash advance is for.',
          ...(canRead ? { availableObligations: match.candidates } : {}),
        });
      }
      const commitment = match.item;

      if (isCommitmentPaidOff(commitment)) {
        return toolError(`"${commitment.name}" is already paid off.`);
      }

      let accountId: string | undefined;
      if (input.account) {
        const accMatch = resolveNamedItem(
          pulled.state.accounts,
          input.account,
          'account',
          canRead,
        );
        if ('error' in accMatch) {
          return toolError(accMatch.error, {
            needsUserInput: true,
            promptForUser: 'Ask the user which account to pay the advance from.',
            ...(canRead ? { availableAccounts: accMatch.candidates } : {}),
          });
        }
        if (accMatch.item.currency !== commitment.currency) {
          return toolError(
            `Account currency (${accMatch.item.currency}) must match obligation currency (${commitment.currency}).`,
          );
        }
        accountId = accMatch.item.id;
      }

      const transactionId = `tx-${randomUUID()}`;
      const pushed = await deps.syncRepo.pushMutations({
        userId: deps.userId,
        lastKnownRevision: pulled.revision,
        mutations: [
          {
            opId: `op-mcp-${randomUUID()}`,
            clientTimestamp: getNow().toISOString(),
            type: 'commitment.advance',
            commitmentId: commitment.id,
            transactionId,
            amountMinor,
            occurredAt: resolvedDate.iso,
            ...(accountId ? { accountId } : {}),
            ...(input.note ? { note: input.note } : {}),
          },
        ],
      });

      const updated = pushed.state.recurringCommitments.find(
        (c) => c.id === commitment.id,
      );
      const createdTx = pushed.state.transactions.find(
        (t) => t.id === transactionId,
      );
      const totalCreditMinor =
        updated?.advanceCreditMinor ??
        (commitment.advanceCreditMinor ?? 0) + amountMinor;

      return toolSuccess({
        revision: pushed.revision,
        obligation: updated ? summarizeCommitment(updated, getNow()) : null,
        transaction: createdTx ?? null,
        summary: `Recorded cash advance of ${formatMinorUnits(amountMinor, commitment.currency)} for ${commitment.name}. Total advance credit: ${formatMinorUnits(totalCreditMinor, commitment.currency)}.`,
      });
    }

    case 'pay_credit_card': {
      const rawObj =
        typeof args === 'object' && args !== null && !Array.isArray(args)
          ? (args as Record<string, unknown>)
          : {};
      const hasCard =
        typeof rawObj.card === 'string' && rawObj.card.trim().length > 0;
      const hasPaymentAccount =
        typeof rawObj.paymentAccount === 'string' &&
        rawObj.paymentAccount.trim().length > 0;
      const missingFields: string[] = [];
      if (!hasCard) missingFields.push('card');
      if (!hasPaymentAccount) missingFields.push('paymentAccount');

      if (missingFields.length > 0) {
        if (!canRead) {
          return toolError(
            `Missing required field(s): ${missingFields.join(', ')}. Ask the user instead of guessing.`,
            {
              needsUserInput: true,
              missingFields,
              promptForUser: `Ask the user for: ${missingFields.join(', ')}. Do not guess.`,
            },
          );
        }
        const pulled = await requireUserState(deps.syncRepo, deps.userId);
        const creditCards = pulled.state.accounts
          .filter((a) => a.accountType === 'CREDIT_CARD')
          .map((a) => a.name);
        const paymentAccounts = pulled.state.accounts
          .filter((a) => a.accountType !== 'CREDIT_CARD')
          .map((a) => a.name);
        return toolError(
          `Missing required field(s): ${missingFields.join(', ')}. Ask the user instead of guessing.`,
          {
            needsUserInput: true,
            missingFields,
            promptForUser: `Ask the user for: ${missingFields.join(', ')}. Do not guess.`,
            availableCreditCards: creditCards,
            availablePaymentAccounts: paymentAccounts,
          },
        );
      }

      const parsed = payCreditCardArgsSchema.safeParse(args);
      if (!parsed.success) {
        return toolError(
          parsed.error.issues[0]?.message ?? 'Invalid pay_credit_card arguments.',
          {
            needsUserInput: true,
            promptForUser: 'Ask the user to clarify the credit card payment details.',
          },
        );
      }

      const input = parsed.data;
      const resolvedDate = resolveDateInput(input.paidAt, getNow());
      if (!resolvedDate) {
        return toolError(
          'Invalid paidAt date. Use ISO-8601 or YYYY-MM-DD format.',
        );
      }

      let explicitAmountMinor: number | undefined;
      if (input.amount !== undefined) {
        const converted = decimalAmountToMinorUnits(input.amount);
        if (converted === null) {
          return toolError(
            'Invalid amount: must be greater than 0 with at most 2 decimal places.',
            {
              needsUserInput: true,
              missingFields: ['amount'],
              promptForUser: 'Ask the user for a valid positive payment amount.',
            },
          );
        }
        explicitAmountMinor = converted;
      }

      const pulled = await requireUserState(deps.syncRepo, deps.userId);
      const creditCardAccounts = pulled.state.accounts.filter(
        (a) => a.accountType === 'CREDIT_CARD',
      );
      const liquidAccounts = pulled.state.accounts.filter(
        (a) => a.accountType !== 'CREDIT_CARD',
      );

      const cardMatch = resolveNamedItem(
        creditCardAccounts,
        input.card,
        'credit card',
        canRead,
      );
      if ('error' in cardMatch) {
        return toolError(cardMatch.error, {
          needsUserInput: true,
          promptForUser: 'Ask the user which credit card they want to pay.',
          ...(canRead ? { availableCreditCards: cardMatch.candidates } : {}),
        });
      }
      const cardAccount = cardMatch.item;

      const payerMatch = resolveNamedItem(
        liquidAccounts,
        input.paymentAccount,
        'payment account',
        canRead,
      );
      if ('error' in payerMatch) {
        return toolError(payerMatch.error, {
          needsUserInput: true,
          promptForUser: 'Ask the user which account to pay from.',
          ...(canRead ? { availablePaymentAccounts: payerMatch.candidates } : {}),
        });
      }
      const paymentAccount = payerMatch.item;

      if (paymentAccount.currency !== cardAccount.currency) {
        return toolError(
          `Payment account currency (${paymentAccount.currency}) must match ${cardAccount.name} currency (${cardAccount.currency}).`,
        );
      }

      const refDate = new Date(resolvedDate.iso);
      const summaryBefore = computeCreditCardBillSummary({
        account: cardAccount,
        commitments: pulled.state.recurringCommitments,
        transactions: pulled.state.transactions,
        currentDate: refDate,
      });

      if (explicitAmountMinor === undefined && summaryBefore.totalCardDebtMinor <= 0) {
        return toolError(
          `"${cardAccount.name}" has no remaining balance or installments to pay.`,
        );
      }

      let amountOverrideMinor = explicitAmountMinor;
      if (amountOverrideMinor === undefined) {
        if (input.advanceMonths !== undefined) {
          if (summaryBefore.isPaydownPlan && summaryBefore.monthlyPaymentTargetMinor) {
            const targetMinor = Math.min(
              summaryBefore.totalCardDebtMinor,
              summaryBefore.monthlyPaymentTargetMinor * input.advanceMonths,
            );
            if (targetMinor > 0) {
              amountOverrideMinor = targetMinor;
            }
          }
        } else if (summaryBefore.isPaydownPlan && summaryBefore.upcomingBillMinor > 0) {
          amountOverrideMinor = summaryBefore.upcomingBillMinor;
        }
      }

      const transferTransactionId = `tx-${randomUUID()}`;
      const installmentTxPrefix = `tx-inst-${randomUUID().slice(0, 8)}`;

      const pushed = await deps.syncRepo.pushMutations({
        userId: deps.userId,
        lastKnownRevision: pulled.revision,
        mutations: [
          {
            opId: `op-mcp-${randomUUID()}`,
            clientTimestamp: getNow().toISOString(),
            type: 'creditCard.payBill',
            creditCardAccountId: cardAccount.id,
            paymentAccountId: paymentAccount.id,
            transferTransactionId,
            installmentTxPrefix,
            paidAtIso: resolvedDate.iso,
            periodMonth: resolvedDate.periodMonth,
            ...(amountOverrideMinor !== undefined ? { amountOverrideMinor } : {}),
            ...(input.advanceMonths !== undefined
              ? { advanceMonths: input.advanceMonths }
              : {}),
          },
        ],
      });

      const updatedCard = pushed.state.accounts.find((a) => a.id === cardAccount.id)!;
      const summaryAfter = computeCreditCardBillSummary({
        account: updatedCard,
        commitments: pushed.state.recurringCommitments,
        transactions: pushed.state.transactions,
        currentDate: refDate,
      });
      const transferTx =
        pushed.state.transactions.find((t) => t.id === transferTransactionId) ?? null;
      const paidMinor = transferTx?.amountMinor ?? amountOverrideMinor ?? 0;

      return toolSuccess({
        revision: pushed.revision,
        creditCard: {
          id: updatedCard.id,
          name: updatedCard.name,
          balanceMinor: updatedCard.balanceMinor,
          totalCardDebtMinor: summaryAfter.totalCardDebtMinor,
          upcomingBillMinor: summaryAfter.upcomingBillMinor,
          dueDate: summaryAfter.dueDate,
          paidThroughPeriod: summaryAfter.paidThroughPeriod,
          isPaidAhead: summaryAfter.isPaidAhead,
        },
        transferTransaction: transferTx,
        summary: input.advanceMonths
          ? `Advance paid ${cardAccount.name} for ${input.advanceMonths} ${
              input.advanceMonths === 1 ? 'month' : 'months'
            } (${formatMinorUnits(paidMinor, cardAccount.currency)}).${
              summaryAfter.dueDate ? ` Next due: ${summaryAfter.dueDate}.` : ''
            }`
          : `Paid ${cardAccount.name} (${formatMinorUnits(paidMinor, cardAccount.currency)}) from ${paymentAccount.name}.`,
      });
    }

    case 'unpay_credit_card': {
      const rawObj =
        typeof args === 'object' && args !== null && !Array.isArray(args)
          ? (args as Record<string, unknown>)
          : {};
      if (typeof rawObj.card !== 'string' || rawObj.card.trim().length === 0) {
        if (!canRead) {
          return toolError(
            'Missing required field: card. Ask the user which credit card payment to undo.',
            {
              needsUserInput: true,
              missingFields: ['card'],
              promptForUser:
                'Ask the user which credit card payment to undo. Do not guess.',
            },
          );
        }
        const pulled = await requireUserState(deps.syncRepo, deps.userId);
        const creditCards = pulled.state.accounts.filter(
          (a) => a.accountType === 'CREDIT_CARD',
        );
        const undoableCards = creditCards
          .filter((a) =>
            Boolean(
              a.lastPaymentTransactionId ||
                a.lastPaymentInstallmentTxPrefix ||
                a.paidThroughPeriod,
            ),
          )
          .map((a) => a.name);
        return toolError(
          'Missing required field: card. Ask the user which credit card payment to undo.',
          {
            needsUserInput: true,
            missingFields: ['card'],
            promptForUser:
              'Ask the user which credit card payment to undo. Do not guess.',
            availableCreditCards:
              undoableCards.length > 0
                ? undoableCards
                : creditCards.map((a) => a.name),
          },
        );
      }

      const parsed = unpayCreditCardArgsSchema.safeParse(args);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const invalidField = String(issue?.path[0] ?? 'card');
        return toolError(
          issue?.message ?? 'Invalid arguments for unpay_credit_card.',
          invalidField === 'confirm'
            ? {
                needsConfirmation: true,
                requiresConfirm: true,
                invalidFields: ['confirm'],
                promptForUser:
                  'confirm must be a boolean. Pass confirm: true only after the user explicitly confirms undoing the payment.',
              }
            : {
                needsUserInput: true,
                missingFields: [invalidField],
                promptForUser: 'Ask the user which credit card payment to undo.',
              },
        );
      }

      if (parsed.data.confirm !== true && !canRead) {
        return toolError(
          `Confirmation required before undoing payment for credit card "${parsed.data.card}". Re-run with confirm: true after the user confirms.`,
          {
            needsConfirmation: true,
            requiresConfirm: true,
            promptForUser: `Ask the user to explicitly confirm undoing the most recent bill payment for credit card "${parsed.data.card}".`,
          },
        );
      }

      const pulled = await requireUserState(deps.syncRepo, deps.userId);
      const creditCards = pulled.state.accounts.filter(
        (a) => a.accountType === 'CREDIT_CARD',
      );
      const cardMatch = resolveNamedItem(
        creditCards,
        parsed.data.card,
        'credit card',
        canRead,
      );
      if ('error' in cardMatch) {
        return toolError(cardMatch.error, {
          needsUserInput: true,
          promptForUser: 'Ask the user to clarify which credit card they meant.',
          ...(canRead ? { availableCreditCards: cardMatch.candidates } : {}),
        });
      }
      const cardAccount = cardMatch.item;

      if (
        !cardAccount.lastPaymentTransactionId &&
        !cardAccount.lastPaymentInstallmentTxPrefix &&
        !cardAccount.paidThroughPeriod
      ) {
        return toolError(
          `"${cardAccount.name}" does not have a recent bill payment to undo.`,
        );
      }

      if (parsed.data.confirm !== true) {
        return toolError(
          `Confirmation required before undoing the most recent bill payment for "${cardAccount.name}". Re-run with confirm: true after the user confirms.`,
          {
            needsConfirmation: true,
            requiresConfirm: true,
            promptForUser: `Ask the user to confirm undoing the latest bill payment for "${cardAccount.name}" (paid through: ${cardAccount.paidThroughPeriod ?? 'unknown'}).`,
            preview: {
              id: cardAccount.id,
              name: cardAccount.name,
              balanceMinor: cardAccount.balanceMinor,
              balanceFormatted: formatMinorUnits(
                cardAccount.balanceMinor,
                cardAccount.currency,
              ),
              paidThroughPeriod: cardAccount.paidThroughPeriod ?? null,
              lastPaymentTransactionId:
                cardAccount.lastPaymentTransactionId ?? null,
            },
          },
        );
      }

      const pushed = await deps.syncRepo.pushMutations({
        userId: deps.userId,
        lastKnownRevision: pulled.revision,
        mutations: [
          {
            opId: `op-mcp-${randomUUID()}`,
            clientTimestamp: getNow().toISOString(),
            type: 'creditCard.unpayBill',
            creditCardAccountId: cardAccount.id,
          },
        ],
      });

      const updatedCard = pushed.state.accounts.find(
        (a) => a.id === cardAccount.id,
      )!;
      const summaryAfter = computeCreditCardBillSummary({
        account: updatedCard,
        commitments: pushed.state.recurringCommitments,
        transactions: pushed.state.transactions,
        currentDate: getNow(),
      });

      return toolSuccess({
        revision: pushed.revision,
        creditCard: {
          id: updatedCard.id,
          name: updatedCard.name,
          balanceMinor: updatedCard.balanceMinor,
          totalCardDebtMinor: summaryAfter.totalCardDebtMinor,
          upcomingBillMinor: summaryAfter.upcomingBillMinor,
          dueDate: summaryAfter.dueDate,
          paidThroughPeriod: summaryAfter.paidThroughPeriod,
          isPaidAhead: summaryAfter.isPaidAhead,
        },
        summary: `Undid the most recent payment for ${cardAccount.name}.`,
      });
    }

    default:
      return toolError(`Unknown tool "${toolName}".`);
  }
}
