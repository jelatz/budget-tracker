import type { SyncMutation } from '@repo/contracts';

const MUTATION_LABELS: Record<SyncMutation['type'], string> = {
  'account.upsert': 'Save account',
  'account.updateMetadata': 'Update account details',
  'account.setBalance': 'Adjust account balance',
  'account.delete': 'Delete account',
  'category.create': 'Create category',
  'transaction.create': 'Log transaction',
  'transaction.createBatch': 'Import transactions',
  'transaction.update': 'Edit transaction',
  'transaction.delete': 'Delete transaction',
  'transactions.clearAll': 'Clear all transactions',
  'budget.updateMonthly': 'Update monthly budget',
  'category.updateBudget': 'Update category budget cap',
  'incomeSource.upsert': 'Save income source',
  'incomeSource.delete': 'Delete income source',
  'incomeSource.logPayday': 'Record payday',
  'commitment.upsert': 'Save bill or loan',
  'commitment.delete': 'Delete bill or loan',
  'commitment.pay': 'Pay bill or loan',
  'commitment.unpay': 'Undo bill or loan payment',
  'commitment.advance': 'Record cash advance',
  'commitment.undoAdvance': 'Undo cash advance',
  'creditCard.payBill': 'Pay credit card bill',
  'creditCard.unpayBill': 'Undo credit card payment',
  'state.resetDemo': 'Reset demo data',
  'backup.import': 'Restore backup',
};

export function formatMutationTypeLabel(type: SyncMutation['type']): string {
  return MUTATION_LABELS[type];
}
