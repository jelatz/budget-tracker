import type { SyncStatusSnapshot } from '@/features/transactions/sync-engine';

export function shouldWarnBeforeSignOut(
  status: Pick<SyncStatusSnapshot, 'pendingCount'>,
): boolean {
  return status.pendingCount > 0;
}

export function formatUnsyncedChangesLabel(pendingCount: number): string {
  return pendingCount === 1
    ? '1 unsynced change'
    : `${pendingCount} unsynced changes`;
}
