import { describe, expect, it } from 'vitest';
import {
  formatUnsyncedChangesLabel,
  shouldWarnBeforeSignOut,
} from '../lib/signout-guard';

describe('signout-guard helpers', () => {
  it('warns only when there are pending unsynced mutations', () => {
    expect(shouldWarnBeforeSignOut({ pendingCount: 0 })).toBe(false);
    expect(shouldWarnBeforeSignOut({ pendingCount: 1 })).toBe(true);
    expect(shouldWarnBeforeSignOut({ pendingCount: 5 })).toBe(true);
  });

  it('formats singular and plural unsynced change labels', () => {
    expect(formatUnsyncedChangesLabel(1)).toBe('1 unsynced change');
    expect(formatUnsyncedChangesLabel(3)).toBe('3 unsynced changes');
  });
});
