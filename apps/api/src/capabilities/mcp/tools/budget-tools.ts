import { randomUUID } from 'node:crypto';
import {
  formatMinorUnits,
  positiveAmountMinorSchema,
} from '@repo/contracts';
import {
  decimalAmountToMinorUnits,
  requireUserState,
  resolveNamedItem,
  toolError,
  toolSuccess,
  updateMonthlyBudgetArgsSchema,
} from './helpers';
import type { McpToolCallResult, McpToolHandlerContext } from './types';

export async function handleBudgetTool(
  toolName: string,
  { args, deps, canRead, getNow }: McpToolHandlerContext,
): Promise<McpToolCallResult | null> {
  switch (toolName) {
    case 'update_monthly_budget': {
      const parsed = updateMonthlyBudgetArgsSchema.safeParse(args);
      if (!parsed.success) {
        return toolError(
          parsed.error.issues[0]?.message ?? 'Invalid arguments for update_monthly_budget.',
        );
      }

      if (!parsed.data.category) {
        if (parsed.data.amount === null) {
          return toolError(
            'Global monthly budget target cannot be null. Pass a positive amount or specify an expense category to clear its cap.',
          );
        }
        const minor = decimalAmountToMinorUnits(parsed.data.amount);
        const validMinor = minor !== null ? positiveAmountMinorSchema.safeParse(minor) : null;
        if (!validMinor || !validMinor.success) {
          return toolError(
            'Amount must be a positive number with up to 2 decimal places within supported bounds.',
          );
        }

        const pulled = await requireUserState(deps.syncRepo, deps.userId);
        const currency = pulled.state.accounts[0]?.currency ?? 'PHP';
        const pushed = await deps.syncRepo.pushMutations({
          userId: deps.userId,
          lastKnownRevision: pulled.revision,
          mutations: [
            {
              opId: `op-mcp-${randomUUID()}`,
              clientTimestamp: getNow().toISOString(),
              type: 'budget.updateMonthly',
              monthlyBudgetMinor: validMinor.data,
            },
          ],
        });

        return toolSuccess({
          revision: pushed.revision,
          scope: 'global',
          monthlyBudgetMinor: pushed.state.smartDefaults.monthlyBudgetMinor,
          monthlyBudgetFormatted: formatMinorUnits(
            pushed.state.smartDefaults.monthlyBudgetMinor,
            currency,
          ),
          summary: `Updated global monthly budget target to ${formatMinorUnits(
            pushed.state.smartDefaults.monthlyBudgetMinor,
            currency,
          )}.`,
        });
      }

      const pulled = await requireUserState(deps.syncRepo, deps.userId);
      const expenseCategories = pulled.state.categories.filter(
        (c) => c.type === 'EXPENSE',
      );
      const catMatch = resolveNamedItem(
        expenseCategories,
        parsed.data.category,
        'expense category',
        canRead,
      );
      if ('error' in catMatch) {
        return toolError(catMatch.error, {
          needsUserInput: true,
          promptForUser: 'Ask the user which expense category cap to update.',
          ...(canRead ? { availableCategories: catMatch.candidates } : {}),
        });
      }
      const targetCategory = catMatch.item;
      const currency = pulled.state.accounts[0]?.currency ?? 'PHP';

      let nextCapMinor: number | null = null;
      if (parsed.data.amount !== null) {
        const minor = decimalAmountToMinorUnits(parsed.data.amount);
        const validMinor = minor !== null ? positiveAmountMinorSchema.safeParse(minor) : null;
        if (!validMinor || !validMinor.success) {
          return toolError(
            'Amount must be a positive number with up to 2 decimal places within supported bounds.',
          );
        }
        nextCapMinor = validMinor.data;
      }

      const pushed = await deps.syncRepo.pushMutations({
        userId: deps.userId,
        lastKnownRevision: pulled.revision,
        mutations: [
          {
            opId: `op-mcp-${randomUUID()}`,
            clientTimestamp: getNow().toISOString(),
            type: 'category.updateBudget',
            categoryId: targetCategory.id,
            monthlyBudgetMinor: nextCapMinor,
          },
        ],
      });

      const updatedCat = pushed.state.categories.find((c) => c.id === targetCategory.id);
      const displayCategoryLabel = canRead ? targetCategory.name : 'category';
      return toolSuccess({
        revision: pushed.revision,
        scope: 'category',
        category: {
          id: targetCategory.id,
          ...(canRead ? { name: targetCategory.name } : {}),
          monthlyBudgetMinor: updatedCat?.monthlyBudgetMinor ?? null,
          monthlyBudgetFormatted:
            typeof updatedCat?.monthlyBudgetMinor === 'number'
              ? formatMinorUnits(updatedCat.monthlyBudgetMinor, currency)
              : null,
        },
        summary:
          nextCapMinor === null
            ? `Cleared monthly budget cap for ${displayCategoryLabel}.`
            : `Set ${displayCategoryLabel} monthly budget cap to ${formatMinorUnits(nextCapMinor, currency)}.`,
      });
    }

    default:
      return null;
  }
}
