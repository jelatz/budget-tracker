import { Hono } from 'hono';
import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { handleApiError } from '../core/errors';
import {
  consumeRateLimit,
  createMemoryRateLimitStore,
  createPgRateLimitStore,
  createRateLimitMiddleware,
  getClientIp,
  hashRateLimitIdentifier,
} from '../core/rate-limit';
import { restoreVercelRequestUrl } from '../vercel';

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

  it('prevents leftmost X-Forwarded-For spoofing across direct, proxy, and Vercel modes', async () => {
    const app = new Hono();
    app.get('/direct', (c) =>
      c.text(getClientIp(c, { trustedProxyCount: 0, env: {} })),
    );
    app.get('/proxy', (c) =>
      c.text(getClientIp(c, { trustedProxyCount: 1, env: {} })),
    );
    app.get('/vercel', (c) =>
      c.text(getClientIp(c, { env: { VERCEL: '1' } })),
    );

    const directRes = await app.request('/direct', {
      headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.9' },
    });
    expect(await directRes.text()).toBe('local');

    const proxyRes = await app.request('/proxy', {
      headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.9' },
    });
    expect(await proxyRes.text()).toBe('203.0.113.9');

    const vercelRes = await app.request('/vercel', {
      headers: {
        'x-forwarded-for': '1.2.3.4, 198.51.100.7',
        'x-vercel-forwarded-for': '203.0.113.42',
      },
    });
    expect(await vercelRes.text()).toBe('203.0.113.42');

    // Rotating the leftmost hop still hits 429 under TRUSTED_PROXY_COUNT=1
    const store = createMemoryRateLimitStore();
    const limitedApp = new Hono();
    limitedApp.onError((error, c) => handleApiError(error, c));
    limitedApp.use(
      '/login',
      createRateLimitMiddleware({
        keyPrefix: 'auth',
        windowMs: 60_000,
        maxRequests: 2,
        store,
        keyGenerator: (c) => getClientIp(c, { trustedProxyCount: 1, env: {} }),
      }),
    );
    limitedApp.post('/login', (c) => c.json({ ok: true }));

    const r1 = await limitedApp.request('/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': '10.0.0.1, 203.0.113.9' },
    });
    const r2 = await limitedApp.request('/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': '10.0.0.2, 203.0.113.9' },
    });
    const r3 = await limitedApp.request('/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': '10.0.0.3, 203.0.113.9' },
    });
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
  });

  it('throttles repeated per-email attempts and collapses leading slashes in restoreVercelRequestUrl', async () => {
    const store = createMemoryRateLimitStore();
    const key = `auth-email:${hashRateLimitIdentifier('User@Example.com')}`;
    expect(key).not.toContain('example.com');
    await consumeRateLimit({ store, key, windowMs: 60_000, maxRequests: 2 });
    await consumeRateLimit({ store, key, windowMs: 60_000, maxRequests: 2 });
    await expect(
      consumeRateLimit({ store, key, windowMs: 60_000, maxRequests: 2 }),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });

    expect(restoreVercelRequestUrl('/api/index?__path=//evil.example/steal&a=1')).toBe(
      '/evil.example/steal?a=1',
    );
    expect(
      restoreVercelRequestUrl('/api/index?__path=/%5Cevil.example/v1/health'),
    ).toBe('/evil.example/v1/health');
    expect(
      restoreVercelRequestUrl('/api/index?__path=\\\\evil.example/steal'),
    ).toBe('/evil.example/steal');
  });

  it('sets retryAfterSeconds on consumeRateLimit and fails closed/retries in ensureRuntimeDbRoleChecked', async () => {
    const store = createMemoryRateLimitStore();
    await consumeRateLimit({ store, key: 'auth-email:retry', windowMs: 60_000, maxRequests: 1 });
    await expect(
      consumeRateLimit({ store, key: 'auth-email:retry', windowMs: 60_000, maxRequests: 1 }),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryAfterSeconds: expect.any(Number),
    });

    const { closeDbPool, ensureRuntimeDbRoleChecked } = await import(
      '../core/db/client'
    );
    const prevFlag = process.env.ENFORCE_RLS_RUNTIME_ROLE;
    process.env.ENFORCE_RLS_RUNTIME_ROLE = 'true';
    try {
      await closeDbPool();
      // Transient failure must fail closed AND must NOT permanently cache null
      const flakyPool = {
        query: vi
          .fn()
          .mockRejectedValueOnce(new Error('transient timeout'))
          .mockResolvedValueOnce({
            rows: [{ role: 'postgres', is_superuser: true, can_bypass_rls: true }],
          }),
      } as unknown as Pool;
      await expect(ensureRuntimeDbRoleChecked(flakyPool)).rejects.toThrow(
        /Unable to verify Postgres runtime role/,
      );
      await expect(ensureRuntimeDbRoleChecked(flakyPool)).rejects.toThrow(
        /FORCE ROW LEVEL SECURITY is bypassed/,
      );
      expect(flakyPool.query).toHaveBeenCalledTimes(2);
    } finally {
      if (prevFlag === undefined) {
        delete process.env.ENFORCE_RLS_RUNTIME_ROLE;
      } else {
        process.env.ENFORCE_RLS_RUNTIME_ROLE = prevFlag;
      }
      await closeDbPool();
    }
  });
});
