import { randomUUID } from 'node:crypto';
import {
  computeCreditCardBillSummary,
  formatMinorUnits,
} from '@repo/contracts';
import {
  decimalAmountToMinorUnits,
  payCreditCardArgsSchema,
  requireUserState,
  resolveDateInput,
  resolveNamedItem,
  toolError,
  toolSuccess,
  unpayCreditCardArgsSchema,
} from './helpers';
import type { McpToolCallResult, McpToolHandlerContext } from './types';

export async function handleCreditCardTool(
  toolName: string,
  { args, deps, canRead, getNow }: McpToolHandlerContext,
): Promise<McpToolCallResult | null> {
  switch (toolName) {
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
          canRead
            ? `"${cardAccount.name}" has no remaining balance or installments to pay.`
            : 'The selected credit card has no remaining balance or installments to pay.',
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

      if (!canRead) {
        return toolSuccess({
          revision: pushed.revision,
          paid: true,
          cardId: updatedCard.id,
          summary: `Recorded payment for credit card ${updatedCard.id}.`,
        });
      }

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
          canRead
            ? `"${cardAccount.name}" does not have a recent bill payment to undo.`
            : 'The selected credit card does not have a recent bill payment to undo.',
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

      if (!canRead) {
        return toolSuccess({
          revision: pushed.revision,
          undone: true,
          cardId: updatedCard.id,
          summary: `Undid the most recent payment for credit card ${updatedCard.id}.`,
        });
      }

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
      return null;
  }
}
