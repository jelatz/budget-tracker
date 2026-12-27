import type { SyncDataState, SyncMutation } from '../sync.schema';
import { applyAccountMutation } from './accounts';
import { applyCommitmentMutation } from './commitments';
import {
  createInitialSyncDataState,
  formatAccountLinkedErrorMessage,
  getAccountLinkedRecords,
  isTransactionLinkedForDelete,
  isTransactionLinkedForEdit,
  type AccountLinkedRecordsSummary,
} from './helpers';
import { applyIncomeOrBackupMutation } from './income-and-backup';
import { applyTransactionMutation } from './transactions';

export {
  createInitialSyncDataState,
  formatAccountLinkedErrorMessage,
  getAccountLinkedRecords,
  isTransactionLinkedForDelete,
  isTransactionLinkedForEdit,
  type AccountLinkedRecordsSummary,
};

const REDUCERS = [
  applyAccountMutation,
  applyTransactionMutation,
  applyCommitmentMutation,
  applyIncomeOrBackupMutation,
] as const;

export function applySyncMutation(
  state: SyncDataState,
  mutation: SyncMutation,
): SyncDataState {
  for (const reducer of REDUCERS) {
    const next = reducer(state, mutation);
    if (next !== null) {
      return next;
    }
  }
  return state;
}

export function applySyncMutations(
  initialState: SyncDataState,
  mutations: readonly SyncMutation[],
): SyncDataState {
  let current = initialState;
  for (const mutation of mutations) {
    current = applySyncMutation(current, mutation);
  }
  return current;
}

