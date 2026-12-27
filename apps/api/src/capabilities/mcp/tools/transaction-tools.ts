import { createHash, randomUUID } from 'node:crypto';
import {
  formatMinorUnits,
  positiveAmountMinorSchema,
  transactionSchema,
  type Account,
} from '@repo/contracts';
import { AppError } from '../../../core/errors';
import {
  decimalAmountToMinorUnits,
  deleteTransactionArgsSchema,
  logTransactionArgsSchema,
  requireUserState,
  resolveDateInput,
  resolveNamedItem,
  toolError,
  toolSuccess,
  updateTransactionArgsSchema,
} from './helpers';
import type { McpToolCallResult, McpToolHandlerContext } from './types';

export async function handleTransactionTool(
  toolName: string,
  { args, deps, canRead, getNow }: McpToolHandlerContext,
): Promise<McpToolCallResult | null> {
  switch (toolName) {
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
          if (!canRead) {
            return toolSuccess({
              deduplicated: true,
              revision: existing.revision,
              transactionId: existing.transaction.id,
              summary: `Transaction ${existing.transaction.id} was already logged.`,
            });
          }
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

      let created: { transaction: typeof tx; revision: number };
      try {
        created = await deps.transactionsRepo.createTransaction(deps.userId, tx);
      } catch (error: unknown) {
        const isConflict =
          error instanceof AppError && error.code === 'CONFLICT';
        if (input.idempotencyKey && isConflict) {
          const existing = await deps.transactionsRepo.getTransactionById(
            deps.userId,
            deterministicId,
          );
          if (existing) {
            if (!canRead) {
              return toolSuccess({
                deduplicated: true,
                revision: existing.revision,
                transactionId: existing.transaction.id,
                summary: `Transaction ${existing.transaction.id} was already logged.`,
              });
            }
            return toolSuccess({
              deduplicated: true,
              revision: existing.revision,
              transaction: existing.transaction,
              summary: `Already logged ${existing.transaction.type.toLowerCase()} of ${formatMinorUnits(existing.transaction.amountMinor, existing.transaction.currency)} on ${sourceAccount.name}.`,
            });
          }
        }
        throw error;
      }
      if (!canRead) {
        return toolSuccess({
          deduplicated: false,
          revision: created.revision,
          transactionId: created.transaction.id,
          summary: `Logged transaction ${created.transaction.id}.`,
        });
      }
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

    case 'update_transaction': {
      const parsed = updateTransactionArgsSchema.safeParse(args);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return toolError(
          issue?.message ?? 'Invalid arguments for update_transaction.',
        );
      }

      const input = parsed.data;
      const hasAnyUpdate =
        input.amount !== undefined ||
        input.account !== undefined ||
        input.toAccount !== undefined ||
        input.category !== undefined ||
        input.merchant !== undefined ||
        input.note !== undefined ||
        input.occurredAt !== undefined;

      if (!hasAnyUpdate) {
        return toolError(
          'Provide at least one field to update (amount, account, toAccount, category, merchant, note, or occurredAt).',
        );
      }

      const pulled = await requireUserState(deps.syncRepo, deps.userId);
      const existing = pulled.state.transactions.find(
        (tx) => tx.id === input.transactionId,
      );
      if (!existing) {
        return toolError(`Transaction "${input.transactionId}" not found.`);
      }

      const isLinkedToObligation =
        Boolean(existing.commitmentId) ||
        pulled.state.recurringCommitments.some(
          (c) =>
            c.lastPaidTransactionId === existing.id ||
            c.lastAdvanceTransactionId === existing.id,
        );
      const isLinkedToCardPayment = pulled.state.accounts.some(
        (a) =>
          a.lastPaymentTransactionId === existing.id ||
          (a.lastPaymentInstallmentTxPrefix &&
            existing.id.startsWith(a.lastPaymentInstallmentTxPrefix)),
      );
      if (isLinkedToObligation || isLinkedToCardPayment) {
        return toolError(
          'This transaction is linked to an obligation or credit card payment and cannot be edited directly. Use the corresponding unpay/pay tool instead.',
        );
      }

      let nextAmountMinor = existing.amountMinor;
      if (input.amount !== undefined) {
        const minor = decimalAmountToMinorUnits(input.amount);
        const validMinor = minor !== null ? positiveAmountMinorSchema.safeParse(minor) : null;
        if (!validMinor || !validMinor.success) {
          return toolError(
            'Amount must be a positive number with up to 2 decimal places within supported bounds.',
          );
        }
        nextAmountMinor = validMinor.data;
      }

      let nextAccountId = existing.accountId;
      let nextCurrency = existing.currency;
      if (input.account !== undefined) {
        const accMatch = resolveNamedItem(
          pulled.state.accounts,
          input.account,
          'account',
          canRead,
        );
        if ('error' in accMatch) {
          return toolError(accMatch.error, {
            needsUserInput: true,
            promptForUser: 'Ask the user which account to use.',
            ...(canRead ? { availableAccounts: accMatch.candidates } : {}),
          });
        }
        nextAccountId = accMatch.item.id;
        nextCurrency = accMatch.item.currency;
      }

      let nextToAccountId = existing.toAccountId;
      if (input.toAccount !== undefined) {
        if (existing.type !== 'TRANSFER') {
          return toolError('toAccount can only be updated on TRANSFER transactions.');
        }
        const toMatch = resolveNamedItem(
          pulled.state.accounts,
          input.toAccount,
          'destination account',
          canRead,
        );
        if ('error' in toMatch) {
          return toolError(toMatch.error, {
            needsUserInput: true,
            promptForUser: 'Ask the user which destination account to use.',
            ...(canRead ? { availableAccounts: toMatch.candidates } : {}),
          });
        }
        nextToAccountId = toMatch.item.id;
      }

      let nextCategoryId = existing.categoryId;
      if (input.category !== undefined) {
        if (existing.type === 'TRANSFER') {
          return toolError('category cannot be set on TRANSFER transactions.');
        }
        const scopedCategories = pulled.state.categories.filter(
          (c) => c.type === existing.type,
        );
        const catMatch = resolveNamedItem(
          scopedCategories,
          input.category,
          `${existing.type.toLowerCase()} category`,
          canRead,
        );
        if ('error' in catMatch) {
          return toolError(catMatch.error, {
            needsUserInput: true,
            promptForUser: `Ask the user which ${existing.type.toLowerCase()} category to use.`,
            ...(canRead ? { availableCategories: catMatch.candidates } : {}),
          });
        }
        nextCategoryId = catMatch.item.id;
      }

      let nextOccurredAt = existing.occurredAt;
      if (input.occurredAt !== undefined) {
        const resolvedDate = resolveDateInput(input.occurredAt, getNow());
        if (!resolvedDate) {
          return toolError('Invalid occurredAt date. Use ISO-8601 or YYYY-MM-DD format.');
        }
        nextOccurredAt = resolvedDate.iso;
      }

      const nextMerchant =
        input.merchant === null
          ? undefined
          : input.merchant !== undefined
            ? input.merchant
            : existing.merchant;
      const nextNote =
        input.note === null
          ? undefined
          : input.note !== undefined
            ? input.note
            : existing.note;

      if (existing.type === 'TRANSFER') {
        const srcAcc = pulled.state.accounts.find((a) => a.id === nextAccountId);
        const dstAcc = nextToAccountId
          ? pulled.state.accounts.find((a) => a.id === nextToAccountId)
          : undefined;
        if (srcAcc && dstAcc && srcAcc.currency !== dstAcc.currency) {
          return toolError(
            'Cross-currency transfers are not supported. Both accounts must use the same currency.',
          );
        }
      }

      const candidateParse = transactionSchema.safeParse({
        id: existing.id,
        createdAt: existing.createdAt,
        type: existing.type,
        amountMinor: nextAmountMinor,
        currency: nextCurrency,
        accountId: nextAccountId,
        ...(nextToAccountId ? { toAccountId: nextToAccountId } : {}),
        ...(nextCategoryId ? { categoryId: nextCategoryId } : {}),
        ...(existing.incomeSourceId ? { incomeSourceId: existing.incomeSourceId } : {}),
        ...(nextMerchant ? { merchant: nextMerchant } : {}),
        ...(nextNote ? { note: nextNote } : {}),
        occurredAt: nextOccurredAt,
      });
      if (!candidateParse.success) {
        return toolError(
          candidateParse.error.issues[0]?.message ?? 'Updated transaction is invalid.',
        );
      }

      const { id: _id, createdAt: _createdAt, ...nextData } = candidateParse.data;
      let updated: Awaited<
        ReturnType<typeof deps.transactionsRepo.updateTransaction>
      >;
      try {
        updated = await deps.transactionsRepo.updateTransaction(
          deps.userId,
          existing.id,
          nextData,
          { expectedRevision: pulled.revision },
        );
      } catch (error: unknown) {
        if (error instanceof AppError && error.code === 'CONFLICT') {
          return toolError(error.message);
        }
        throw error;
      }
      if (!updated) {
        return toolError(`Transaction "${input.transactionId}" not found.`);
      }

      if (!canRead) {
        return toolSuccess({
          revision: updated.revision,
          updated: true,
          transactionId: updated.transaction.id,
          summary: `Updated transaction ${updated.transaction.id}.`,
        });
      }

      return toolSuccess({
        revision: updated.revision,
        transaction: {
          id: updated.transaction.id,
          type: updated.transaction.type,
          amountMinor: updated.transaction.amountMinor,
          amountFormatted: formatMinorUnits(
            updated.transaction.amountMinor,
            updated.transaction.currency,
          ),
          currency: updated.transaction.currency,
          accountId: updated.transaction.accountId,
          toAccountId: updated.transaction.toAccountId ?? null,
          categoryId: updated.transaction.categoryId ?? null,
          merchant: updated.transaction.merchant ?? null,
          note: updated.transaction.note ?? null,
          occurredAt: updated.transaction.occurredAt,
        },
        summary: `Updated transaction ${updated.transaction.id} (${formatMinorUnits(
          updated.transaction.amountMinor,
          updated.transaction.currency,
        )}).`,
      });
    }
    default:
      return null;
  }
}
