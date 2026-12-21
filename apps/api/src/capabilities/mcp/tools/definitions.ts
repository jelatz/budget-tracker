import type { McpScope } from '../oauth';
import type { McpToolDefinition } from './types';

const READ_ONLY_MCP_TOOLS = new Set([
  'get_budget_context',
  'list_recent_transactions',
  'get_spending_summary',
  'get_debt_summary',
]);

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
  {
    name: 'get_debt_summary',
    title: 'Get Debt Summary',
    description:
      'Summarize credit card balances/upcoming bills, active loans, recurring bills, and monthly payables remaining/paid.',
    inputSchema: {
      type: 'object',
      properties: {
        includePaidOff: {
          type: 'boolean',
          default: false,
          description: 'When true, include fully paid-off or inactive commitments.',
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
    name: 'update_monthly_budget',
    title: 'Update Monthly Budget',
    description:
      'Update the global monthly budget target (omit category) or set/clear a monthly cap for an EXPENSE category (pass category and positive amount, or amount: null to clear the category cap).',
    inputSchema: {
      type: 'object',
      properties: {
        amount: {
          type: ['number', 'null'],
          description:
            'New monthly budget cap in major currency units (> 0, up to 2 decimals), or null when clearing a category cap.',
        },
        category: {
          type: 'string',
          minLength: 1,
          description:
            'Optional EXPENSE category name or ID to set/clear a per-category cap instead of the global monthly target.',
        },
      },
      required: ['amount'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'update_transaction',
    title: 'Update Transaction',
    description:
      'Update an existing unlinked transaction by its ID (amount, account, toAccount for TRANSFER, category for EXPENSE/INCOME, merchant, note, or occurredAt). Pass null for merchant or note to clear them. Refuses to edit transactions linked to obligation or credit card payments.',
    inputSchema: {
      type: 'object',
      properties: {
        transactionId: {
          type: 'string',
          minLength: 1,
          description: 'Exact ID of the transaction to update.',
        },
        amount: {
          type: 'number',
          exclusiveMinimum: 0,
          description: 'Optional new amount in major currency units (> 0, up to 2 decimals).',
        },
        account: {
          type: 'string',
          minLength: 1,
          description: 'Optional new source account name or ID.',
        },
        toAccount: {
          type: 'string',
          minLength: 1,
          description: 'Optional new destination account name or ID (TRANSFER only).',
        },
        category: {
          type: 'string',
          minLength: 1,
          description: 'Optional new category name or ID (EXPENSE/INCOME only).',
        },
        merchant: {
          type: ['string', 'null'],
          maxLength: 80,
          description: 'Optional merchant name, or null to clear.',
        },
        note: {
          type: ['string', 'null'],
          maxLength: 280,
          description: 'Optional note/memo, or null to clear.',
        },
        occurredAt: {
          type: 'string',
          description: 'Optional ISO-8601 timestamp or YYYY-MM-DD date.',
        },
      },
      required: ['transactionId'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
];
