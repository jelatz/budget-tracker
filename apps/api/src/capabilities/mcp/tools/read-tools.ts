import {
  computeDebtOverview,
  computeSafeToSpend,
  formatCalendarDateString,
  formatMinorUnits,
  getNextPaydayHorizonDate,
  isCommitmentPaidOff,
  parseCalendarDate,
  summarizeMonthlyPayables,
  type RecurringCommitment,
} from '@repo/contracts';
import {
  getDebtSummaryArgsSchema,
  getSpendingSummaryArgsSchema,
  listRecentArgsSchema,
  requireUserState,
  resolveNamedItem,
  summarizeAccount,
  summarizeCategory,
  summarizeCommitment,
  toolError,
  toolSuccess,
} from './helpers';
import type { McpToolCallResult, McpToolHandlerContext } from './types';

export async function handleReadTool(
  toolName: string,
  { args, deps, canRead, getNow }: McpToolHandlerContext,
): Promise<McpToolCallResult | null> {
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
        .map(([categoryId, data]) => {
          const cat = categoryLookup.get(categoryId);
          const capMinor =
            typeof cat?.monthlyBudgetMinor === 'number' && cat.monthlyBudgetMinor > 0
              ? cat.monthlyBudgetMinor
              : undefined;
          return {
            categoryId,
            name: data.name,
            amountMinor: data.amountMinor,
            amountFormatted: formatMinorUnits(data.amountMinor, currency),
            percentage: expenseMinor > 0 ? Math.round((data.amountMinor * 100) / expenseMinor) : 0,
            transactionCount: data.count,
            ...(capMinor !== undefined
              ? {
                  budgetMinor: capMinor,
                  budgetFormatted: formatMinorUnits(capMinor, currency),
                  remainingMinor: capMinor - data.amountMinor,
                  remainingFormatted: formatMinorUnits(capMinor - data.amountMinor, currency),
                  utilizationPercent: Math.round((data.amountMinor * 100) / capMinor),
                  isOverBudget: data.amountMinor > capMinor,
                }
              : {}),
          };
        })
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

      let monthOverMonth: Record<string, unknown> | undefined;
      if (includeMonthlyBudget && activePeriod) {
        const [yearStr, monthStr] = activePeriod.split('-');
        const prevDate = new Date(Number(yearStr), Number(monthStr) - 2, 1, 12, 0, 0, 0);
        const previousPeriod = formatCalendarDateString(prevDate).slice(0, 7);
        let previousExpenseMinor = 0;
        for (const tx of state.transactions) {
          if (tx.type !== 'EXPENSE') continue;
          let txDate: string;
          if (/^\d{4}-\d{2}-\d{2}$/.test(tx.occurredAt)) {
            txDate = parseCalendarDate(tx.occurredAt) ? tx.occurredAt : '';
          } else {
            const parsedDate = new Date(tx.occurredAt);
            txDate = Number.isNaN(parsedDate.getTime())
              ? ''
              : formatCalendarDateString(parsedDate);
          }
          if (txDate.startsWith(previousPeriod)) {
            previousExpenseMinor += tx.amountMinor;
          }
        }
        const expenseDeltaMinor = expenseMinor - previousExpenseMinor;
        const expenseDeltaPercent =
          previousExpenseMinor > 0
            ? Math.round((expenseDeltaMinor * 100) / previousExpenseMinor)
            : null;
        const direction: 'up' | 'down' | 'flat' =
          expenseDeltaMinor > 0 ? 'up' : expenseDeltaMinor < 0 ? 'down' : 'flat';
        monthOverMonth = {
          previousPeriod,
          previousExpenseMinor,
          previousExpenseFormatted: formatMinorUnits(previousExpenseMinor, currency),
          expenseDeltaMinor,
          expenseDeltaFormatted: formatMinorUnits(expenseDeltaMinor, currency),
          expenseDeltaPercent,
          direction,
        };
      }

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
        ...(monthOverMonth ? { monthOverMonth } : {}),
        byCategory,
        byAccount,
        topMerchants,
      });
    }

    case 'get_debt_summary': {
      const parsed = getDebtSummaryArgsSchema.safeParse(args);
      if (!parsed.success) {
        return toolError(
          parsed.error.issues[0]?.message ?? 'Invalid arguments for get_debt_summary.',
        );
      }

      const { revision, state } = await requireUserState(deps.syncRepo, deps.userId);
      const now = getNow();
      const currency = state.accounts[0]?.currency ?? 'PHP';
      const nextPaydayDate = getNextPaydayHorizonDate({
        sources: state.incomeSources,
        transactions: state.transactions,
        fromDate: now,
      });
      const overview = computeDebtOverview({
        accounts: state.accounts,
        commitments: state.recurringCommitments,
        transactions: state.transactions,
        currentDate: now,
        nextPaydayDate,
      });
      const payables = summarizeMonthlyPayables(state.recurringCommitments, now);

      const filterCommitment = (c: RecurringCommitment) =>
        parsed.data.includePaidOff || (c.isActive && !isCommitmentPaidOff(c));

      return toolSuccess({
        revision,
        currency,
        nextPaydayDate,
        totals: {
          totalDebtRemainingMinor: overview.totalDebtRemainingMinor,
          totalDebtRemainingFormatted: formatMinorUnits(
            overview.totalDebtRemainingMinor,
            currency,
          ),
          totalCreditCardUpcomingBillMinor: overview.totalCreditCardUpcomingBillMinor,
          totalCreditCardUpcomingBillFormatted: formatMinorUnits(
            overview.totalCreditCardUpcomingBillMinor,
            currency,
          ),
          monthlyPayablesRemainingMinor: payables.remainingMinor,
          monthlyPayablesRemainingFormatted: formatMinorUnits(
            payables.remainingMinor,
            currency,
          ),
          monthlyPayablesPaidMinor: payables.paidMinor,
          monthlyPayablesPaidFormatted: formatMinorUnits(payables.paidMinor, currency),
          overdueCount: payables.overdueCount,
          overdueMinor: payables.overdueMinor,
          overdueFormatted: formatMinorUnits(payables.overdueMinor, currency),
          paidPercent: payables.paidPercent,
        },
        creditCards: overview.creditCards.map((card) => ({
          id: card.account.id,
          name: card.account.name,
          balanceMinor: card.account.balanceMinor,
          totalCardDebtMinor: card.totalCardDebtMinor,
          totalCardDebtFormatted: formatMinorUnits(card.totalCardDebtMinor, card.account.currency),
          upcomingBillMinor: card.upcomingBillMinor,
          upcomingBillFormatted: formatMinorUnits(card.upcomingBillMinor, card.account.currency),
          dueDate: card.dueDate,
          isPaidForCurrentMonth: card.isPaidForCurrentMonth,
          paidThroughPeriod: card.paidThroughPeriod,
          isPaidAhead: card.isPaidAhead,
        })),
        loans: overview.loans
          .filter(filterCommitment)
          .map((c) => summarizeCommitment(c, now)),
        bills: overview.bills
          .filter(filterCommitment)
          .map((c) => summarizeCommitment(c, now)),
      });
    }

    default:
      return null;
  }
}
