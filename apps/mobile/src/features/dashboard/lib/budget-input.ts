import {
  MAX_SAFE_MONEY_MINOR,
  parseDecimalToMinorUnits,
  positiveAmountMinorSchema,
  type BudgetSummary,
} from '@repo/contracts';

export type BudgetHealthTier = 'healthy' | 'caution' | 'over';

export type ParseMonthlyBudgetResult =
  | { ok: true; minor: number }
  | { ok: false; error: string };

export function parseMonthlyBudgetInput(raw: string): ParseMonthlyBudgetResult {
  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned) {
    return { ok: false, error: 'Enter a monthly budget amount.' };
  }

  let minor: number | null;
  try {
    minor = parseDecimalToMinorUnits(cleaned);
  } catch {
    return { ok: false, error: 'Budget amount is outside the supported range.' };
  }

  if (minor === null) {
    if (/^-?\d+(?:\.\d{1,2})?$/.test(cleaned)) {
      return { ok: false, error: 'Budget amount is outside the supported range.' };
    }
    return { ok: false, error: 'Enter a valid number (up to 2 decimal places).' };
  }

  if (!Number.isSafeInteger(minor) || minor > MAX_SAFE_MONEY_MINOR) {
    return { ok: false, error: 'Budget amount is outside the supported range.' };
  }

  const parsed = positiveAmountMinorSchema.safeParse(minor);
  if (!parsed.success) {
    return { ok: false, error: 'Budget target must be greater than zero.' };
  }

  return { ok: true, minor: parsed.data };
}

export function formatMinorForBudgetInput(minor: number): string {
  if (!Number.isFinite(minor) || minor <= 0) {
    return '';
  }
  const rounded = Math.round(minor);
  const whole = Math.floor(rounded / 100);
  const fraction = rounded % 100;
  if (fraction === 0) {
    return String(whole);
  }
  return `${whole}.${String(fraction).padStart(2, '0')}`;
}

export function getBudgetHealthTier(
  budget: Pick<BudgetSummary, 'utilizationPercent' | 'isOverBudget'>,
): BudgetHealthTier {
  if (budget.isOverBudget) {
    return 'over';
  }
  if (budget.utilizationPercent >= 80) {
    return 'caution';
  }
  return 'healthy';
}
