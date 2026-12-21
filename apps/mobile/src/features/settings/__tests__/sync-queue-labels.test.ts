import { describe, expect, it } from 'vitest';
import { formatMutationTypeLabel } from '../lib/sync-queue-labels';

describe('formatMutationTypeLabel', () => {
  it('returns plain user-facing labels with no internal dot-slugs', () => {
    expect(formatMutationTypeLabel('budget.updateMonthly')).toBe('Update monthly budget');
    expect(formatMutationTypeLabel('category.updateBudget')).toBe('Update category budget cap');
    expect(formatMutationTypeLabel('transaction.create')).toBe('Log transaction');
    expect(formatMutationTypeLabel('transaction.update')).toBe('Edit transaction');
    expect(formatMutationTypeLabel('creditCard.payBill')).toBe('Pay credit card bill');
    expect(formatMutationTypeLabel('commitment.advance')).toBe('Record cash advance');
  });
});
