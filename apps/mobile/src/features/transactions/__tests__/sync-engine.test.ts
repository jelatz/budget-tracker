import { DEFAULT_CURRENCY, createInitialSyncDataState } from '@repo/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const kvStore = new Map<string, string>();
let mockToken: string | null = 'test-token';
let mockCookieMode = false;

vi.mock('expo-constants', () => ({
  default: {
    expoConfig: {
      extra: {},
    },
  },
}));

vi.mock('@/common/lib/kv-storage', () => ({
  getItemSync: (key: string) => kvStore.get(key) ?? null,
  setItemSync: (key: string, value: string) => {
    kvStore.set(key, value);
  },
  removeItemSync: (key: string) => {
    kvStore.delete(key);
  },
}));

vi.mock('@/common/lib/token-storage', () => ({
  getAuthToken: async () => mockToken,
  isCookieAuthMode: () => mockCookieMode,
}));

const apiFetchMock = vi.fn();
vi.mock('@/common/lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/common/lib/api-client')>();
  return {
    ...actual,
    apiFetch: (...args: unknown[]) => apiFetchMock(...args),
  };
});

import { ApiClientError } from '@/common/lib/api-client';
import {
  clearSyncCacheForUser,
  discardPendingMutation,
  enqueueSyncMutation,
  getCurrentSyncRevision,
  getCurrentSyncState,
  getPendingMutationsSnapshot,
  getSyncStatusSnapshot,
  registerSyncHandlers,
  setActiveSyncUser,
  syncNow,
} from '../sync-engine';

describe('mobile sync-engine', () => {
  beforeEach(() => {
    kvStore.clear();
    apiFetchMock.mockReset();
    mockToken = 'test-token';
    mockCookieMode = false;
    setActiveSyncUser(null);
    clearSyncCacheForUser('user-1');
    clearSyncCacheForUser('user-2');
    setActiveSyncUser('user-1');
  });

  it('optimistically applies queued mutations and syncs revision on push', async () => {
    const serverState = createInitialSyncDataState(
      new Date('2026-11-27T12:00:00.000Z'),
    );
    const tx = {
      id: 'tx-opt-1',
      type: 'EXPENSE' as const,
      amountMinor: 2500,
      currency: DEFAULT_CURRENCY,
      accountId: 'account-bank',
      categoryId: 'cat-daily-living',
      merchant: 'Cafe',
      occurredAt: '2026-11-27T12:00:00.000Z',
      createdAt: '2026-11-27T12:00:00.000Z',
    };

    const nextState = enqueueSyncMutation({
      opId: 'op-1',
      clientTimestamp: '2026-11-27T12:00:00.000Z',
      type: 'transaction.create',
      transaction: tx,
    });
    expect(nextState.transactions.some((t) => t.id === 'tx-opt-1')).toBe(true);
    expect(getSyncStatusSnapshot().pendingCount).toBe(1);

    apiFetchMock.mockResolvedValueOnce({
      revision: 2,
      serverTime: '2026-11-27T12:01:00.000Z',
      appliedOpIds: ['op-1'],
      state: {
        ...serverState,
        transactions: [tx],
      },
    });

    await syncNow();
    expect(getCurrentSyncRevision()).toBe(2);
    expect(getSyncStatusSnapshot().pendingCount).toBe(0);
    expect(getSyncStatusSnapshot().phase).toBe('synced');
  });

  it('recovers from 409 CONFLICT by pulling latest state and retrying push', async () => {
    const serverState = createInitialSyncDataState(
      new Date('2026-11-27T12:00:00.000Z'),
    );
    const tx = {
      id: 'tx-retry-1',
      type: 'EXPENSE' as const,
      amountMinor: 1000,
      currency: DEFAULT_CURRENCY,
      accountId: 'account-bank',
      categoryId: 'cat-daily-living',
      occurredAt: '2026-11-27T12:00:00.000Z',
      createdAt: '2026-11-27T12:00:00.000Z',
    };

    enqueueSyncMutation({
      opId: 'op-conflict-1',
      clientTimestamp: '2026-11-27T12:00:00.000Z',
      type: 'transaction.create',
      transaction: tx,
    });

    apiFetchMock
      .mockRejectedValueOnce(
        new ApiClientError('Stale revision', {
          status: 409,
          code: 'CONFLICT',
          isNetworkError: false,
        }),
      )
      .mockResolvedValueOnce({
        unchanged: false,
        revision: 3,
        serverTime: '2026-11-27T12:01:00.000Z',
        state: serverState,
      })
      .mockResolvedValueOnce({
        revision: 4,
        serverTime: '2026-11-27T12:02:00.000Z',
        appliedOpIds: ['op-conflict-1'],
        state: {
          ...serverState,
          transactions: [tx],
        },
      });

    await syncNow();
    expect(apiFetchMock).toHaveBeenCalledTimes(3);
    expect(getCurrentSyncRevision()).toBe(4);
    expect(getSyncStatusSnapshot().pendingCount).toBe(0);
    expect(getSyncStatusSnapshot().phase).toBe('synced');
  });

  it('quarantines 400 invalid batch mutations so future edits are not blocked', async () => {
    const tx = {
      id: 'tx-bad-1',
      type: 'EXPENSE' as const,
      amountMinor: 500,
      currency: DEFAULT_CURRENCY,
      accountId: 'account-bank',
      categoryId: 'cat-daily-living',
      occurredAt: '2026-11-27T12:00:00.000Z',
      createdAt: '2026-11-27T12:00:00.000Z',
    };

    enqueueSyncMutation({
      opId: 'op-bad-1',
      clientTimestamp: '2026-11-27T12:00:00.000Z',
      type: 'transaction.create',
      transaction: tx,
    });

    apiFetchMock.mockRejectedValueOnce(
      new ApiClientError('Invalid mutation payload', {
        status: 400,
        code: 'VALIDATION_ERROR',
        isNetworkError: false,
      }),
    );

    await syncNow();
    expect(getSyncStatusSnapshot().pendingCount).toBe(0);
    expect(getSyncStatusSnapshot().phase).toBe('error');
    expect(getSyncStatusSnapshot().errorMessage).toContain(
      'Dropped invalid sync change',
    );
  });

  it('fires onUnauthorized on 401 and ignores stale responses after user switch', async () => {
    const onUnauthorized = vi.fn();
    const unregister = registerSyncHandlers({ onUnauthorized });

    apiFetchMock.mockRejectedValueOnce(
      new ApiClientError('Unauthorized', {
        status: 401,
        code: 'UNAUTHORIZED',
        isNetworkError: false,
      }),
    );
    await syncNow();
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    // Simulate user switch during an in-flight pull
    let resolvePull!: (value: unknown) => void;
    apiFetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePull = resolve;
        }),
    );

    const syncPromise = syncNow();
    // Wait a tick for getAuthToken() to resolve and apiFetch to start
    await Promise.resolve();
    setActiveSyncUser('user-2');
    resolvePull({
      unchanged: false,
      revision: 99,
      serverTime: '2026-11-27T12:05:00.000Z',
      state: createInitialSyncDataState(new Date('2026-11-27T12:00:00.000Z')),
    });
    await syncPromise;

    expect(getCurrentSyncRevision()).toBe(0);
    expect(getCurrentSyncState().transactions).toHaveLength(0);
    unregister();
  });

  it('snapshots and discards individual pending mutations cleanly', async () => {
    setActiveSyncUser('user-queue-1');
    enqueueSyncMutation({
      opId: 'op-q-1',
      clientTimestamp: '2026-11-27T12:00:00.000Z',
      type: 'budget.updateMonthly',
      monthlyBudgetMinor: 400_000,
    });
    enqueueSyncMutation({
      opId: 'op-q-2',
      clientTimestamp: '2026-11-27T12:01:00.000Z',
      type: 'budget.updateMonthly',
      monthlyBudgetMinor: 500_000,
    });

    const snapshot = getPendingMutationsSnapshot();
    expect(snapshot.map((m) => m.opId)).toEqual(['op-q-1', 'op-q-2']);
    expect(getCurrentSyncState().smartDefaults.monthlyBudgetMinor).toBe(500_000);

    expect(discardPendingMutation('missing-op')).toBe(false);
    expect(discardPendingMutation('op-q-2')).toBe(true);
    expect(getPendingMutationsSnapshot().map((m) => m.opId)).toEqual(['op-q-1']);
    expect(getCurrentSyncState().smartDefaults.monthlyBudgetMinor).toBe(400_000);
    expect(getSyncStatusSnapshot().pendingCount).toBe(1);

    // Discard is blocked while syncNow() is in flight
    let resolvePush!: (value: unknown) => void;
    apiFetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePush = resolve;
        }),
    );
    const inFlight = syncNow();
    expect(discardPendingMutation('op-q-1')).toBe(false);
    await Promise.resolve();
    resolvePush({
      revision: 1,
      serverTime: '2026-11-27T12:02:00.000Z',
      appliedOpIds: ['op-q-1'],
      state: getCurrentSyncState(),
    });
    await inFlight;
    expect(getSyncStatusSnapshot().pendingCount).toBe(0);
  });
});
