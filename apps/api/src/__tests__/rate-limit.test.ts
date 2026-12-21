import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import {
  createMemoryRateLimitStore,
  createPgRateLimitStore,
} from '../core/rate-limit';

describe('rate limit stores', () => {
  it('increments, resets after window expiration, and caps memory entries', async () => {
    const store = createMemoryRateLimitStore(2);

    const h1 = await store.increment('auth:ip-1', 1000, 1000);
    expect(h1).toEqual({ count: 1, resetAt: 2000 });
    const h2 = await store.increment('auth:ip-1', 1000, 1200);
    expect(h2).toEqual({ count: 2, resetAt: 2000 });

    // Window expired -> resets count to 1
    const h3 = await store.increment('auth:ip-1', 1000, 2100);
    expect(h3).toEqual({ count: 1, resetAt: 3100 });

    // Evicts oldest when exceeding maxEntries
    await store.increment('auth:ip-2', 1000, 2200);
    await store.increment('auth:ip-3', 1000, 2300);
    const evictedReset = await store.increment('auth:ip-1', 1000, 2400);
    expect(evictedReset.count).toBe(1);
  });

  it('uses atomic Postgres upsert and falls back to memory on DB outage', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ count: '3', reset_at_ms: '5000' }] })
      .mockResolvedValueOnce({ rows: [] }) // cleanup query
      .mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const pool = { query } as unknown as Pool;
    const fallback = createMemoryRateLimitStore();
    const store = createPgRateLimitStore(() => pool, fallback);

    const pgHit = await store.increment('api:ip-1', 60_000, 61_000);
    expect(pgHit).toEqual({ count: 3, resetAt: 5000 });
    expect(String(query.mock.calls[0]?.[0])).toContain('INSERT INTO rate_limits');
    expect(query.mock.calls[0]?.[1]).toEqual(['api:ip-1', 60_000]);

    // DB error falls back cleanly without throwing
    const fallbackHit = await store.increment('api:ip-1', 60_000, 62_000);
    expect(fallbackHit.count).toBe(1);
  });
});
