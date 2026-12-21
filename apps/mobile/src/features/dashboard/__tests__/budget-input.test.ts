import { describe, expect, it } from 'vitest';
import {
  formatMinorForBudgetInput,
  getBudgetHealthTier,
  parseMonthlyBudgetInput,
} from '../lib/budget-input';

describe('budget-input helpers', () => {
  it('parses valid integer, decimal, and comma-formatted monthly budgets', () => {
    expect(parseMonthlyBudgetInput('25000')).toEqual({ ok: true, minor: 2_500_000 });
    expect(parseMonthlyBudgetInput('25,000.50')).toEqual({ ok: true, minor: 2_500_050 });
    expect(parseMonthlyBudgetInput('  100.5  ')).toEqual({ ok: true, minor: 10_050 });
  });

  it('rejects empty, zero, negative, non-numeric, and over-precision values', () => {
    expect(parseMonthlyBudgetInput('')).toEqual({
      ok: false,
      error: 'Enter a monthly budget amount.',
    });
    expect(parseMonthlyBudgetInput('0').ok).toBe(false);
    expect(parseMonthlyBudgetInput('-500').ok).toBe(false);
    expect(parseMonthlyBudgetInput('abc').ok).toBe(false);
    expect(parseMonthlyBudgetInput('100.123').ok).toBe(false);
    expect(parseMonthlyBudgetInput('9999999999999999')).toEqual({
      ok: false,
      error: 'Budget amount is outside the supported range.',
    });
  });

  it('formats minor units for editable input cleanly', () => {
    expect(formatMinorForBudgetInput(250_000)).toBe('2500');
    expect(formatMinorForBudgetInput(250_050)).toBe('2500.50');
    expect(formatMinorForBudgetInput(250_005)).toBe('2500.05');
    expect(formatMinorForBudgetInput(0)).toBe('');
    expect(formatMinorForBudgetInput(-100)).toBe('');
  });

  it('classifies budget health tiers accurately', () => {
    expect(getBudgetHealthTier({ utilizationPercent: 0, isOverBudget: false })).toBe('healthy');
    expect(getBudgetHealthTier({ utilizationPercent: 79, isOverBudget: false })).toBe('healthy');
    expect(getBudgetHealthTier({ utilizationPercent: 80, isOverBudget: false })).toBe('caution');
    expect(getBudgetHealthTier({ utilizationPercent: 100, isOverBudget: false })).toBe('caution');
    expect(getBudgetHealthTier({ utilizationPercent: 101, isOverBudget: true })).toBe('over');
  });
});
