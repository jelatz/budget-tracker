import { randomUUID } from 'node:crypto';
import {
  computeCommitmentNetPayment,
  formatCalendarDateShort,
  formatMinorUnits,
  getCommitmentDueStatus,
  isCommitmentPaidForPeriod,
  isCommitmentPaidOff,
  isSubMonthlyFrequency,
  resolveEffectiveCommitmentCycles,
} from '@repo/contracts';
import {
  decimalAmountToMinorUnits,
  payObligationArgsSchema,
  recordObligationAdvanceArgsSchema,
  requireUserState,
  resolveDateInput,
  resolveNamedItem,
  summarizeCommitment,
  toolError,
  toolSuccess,
  unpayObligationArgsSchema,
} from './helpers';
import type { McpToolCallResult, McpToolHandlerContext } from './types';

export async function handleObligationTool(
  toolName: string,
  { args, deps, canRead, getNow }: McpToolHandlerContext,
): Promise<McpToolCallResult | null> {
  switch (toolName) {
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
        return toolError(
          canRead
            ? `"${commitment.name}" is already paid off.`
            : 'The selected obligation is already paid off.',
        );
      }
      if (
        !isAdvance &&
        isCommitmentPaidForPeriod(commitment, resolvedDate.periodMonth)
      ) {
        return toolError(
          canRead
            ? `"${commitment.name}" is already marked paid through ${commitment.lastPaidPeriod}. Pass advance: true or cycles > 1 to advance pay.`
            : 'The selected obligation is already marked paid for this period. Pass advance: true or cycles > 1 to advance pay.',
        );
      }

      const effectiveCycles = resolveEffectiveCommitmentCycles(
        commitment,
        requestedCycles,
      );
      if (effectiveCycles <= 0) {
        return toolError(
          canRead
            ? `"${commitment.name}" has no remaining installments to pay.`
            : 'The selected obligation has no remaining installments to pay.',
        );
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

      if (!canRead) {
        return toolSuccess({
          revision: pushed.revision,
          paid: true,
          obligationId: commitment.id,
          summary: `Recorded payment for obligation ${commitment.id}.`,
        });
      }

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
        return toolError(
          canRead
            ? `"${commitment.name}" does not have a recent payment to undo.`
            : 'The selected obligation does not have a recent payment to undo.',
        );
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
      if (!canRead) {
        return toolSuccess({
          revision: pushed.revision,
          undone: true,
          obligationId: commitment.id,
          summary: `Marked obligation ${commitment.id} as unpaid.`,
        });
      }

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
        return toolError(
          canRead
            ? `"${commitment.name}" is already paid off.`
            : 'The selected obligation is already paid off.',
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

      if (!canRead) {
        return toolSuccess({
          revision: pushed.revision,
          recorded: true,
          obligationId: commitment.id,
          summary: `Recorded cash advance for obligation ${commitment.id}.`,
        });
      }

      return toolSuccess({
        revision: pushed.revision,
        obligation: updated ? summarizeCommitment(updated, getNow()) : null,
        transaction: createdTx ?? null,
        summary: `Recorded cash advance of ${formatMinorUnits(amountMinor, commitment.currency)} for ${commitment.name}. Total advance credit: ${formatMinorUnits(totalCreditMinor, commitment.currency)}.`,
      });
    }

    default:
      return null;
  }
}
