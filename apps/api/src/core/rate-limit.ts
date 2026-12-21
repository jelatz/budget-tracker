import type { Context, MiddlewareHandler } from 'hono';
import type { Pool } from 'pg';
import { AppError } from './errors';

export interface RateLimitHitResult {
  count: number;
  resetAt: number;
}

export interface RateLimitStore {
  increment(
    key: string,
    windowMs: number,
    nowMs: number,
  ): Promise<RateLimitHitResult>;
}

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  keyGenerator?: (c: Context) => string;
  skip?: (c: Context) => boolean;
  maxEntries?: number;
  store?: RateLimitStore;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const DEFAULT_MAX_ENTRIES = 10_000;
const CLEANUP_INTERVAL_MS = 60_000;

const ATOMIC_INCREMENT_SQL = `
INSERT INTO rate_limits (key, count, reset_at)
VALUES ($1, 1, NOW() + ($2::double precision * interval '1 millisecond'))
ON CONFLICT (key) DO UPDATE SET
  count = CASE WHEN rate_limits.reset_at <= NOW() THEN 1 ELSE rate_limits.count + 1 END,
  reset_at = CASE WHEN rate_limits.reset_at <= NOW() THEN NOW() + ($2::double precision * interval '1 millisecond') ELSE rate_limits.reset_at END
RETURNING count, (EXTRACT(EPOCH FROM reset_at) * 1000)::bigint AS reset_at_ms
`;

/**
 * Extracts the client IP from standard proxy headers without trusting arbitrary
 * extra header chains beyond the first forwarded hop.
 */
export function getClientIp(c: Context): string {
  const forwarded = c.req.header('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) {
      return first.slice(0, 64);
    }
  }
  const realIp = c.req.header('x-real-ip')?.trim();
  if (realIp) {
    return realIp.slice(0, 64);
  }
  const cfIp = c.req.header('cf-connecting-ip')?.trim();
  if (cfIp) {
    return cfIp.slice(0, 64);
  }
  return 'local';
}

export function createMemoryRateLimitStore(
  maxEntries = DEFAULT_MAX_ENTRIES,
): RateLimitStore {
  const buckets = new Map<string, RateLimitBucket>();

  return {
    async increment(key, windowMs, nowMs) {
      if (buckets.size >= maxEntries) {
        for (const [k, bucket] of buckets.entries()) {
          if (bucket.resetAt <= nowMs) {
            buckets.delete(k);
          }
        }
        if (buckets.size >= maxEntries) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey !== undefined) {
            buckets.delete(oldestKey);
          }
        }
      }

      const existing = buckets.get(key);
      if (!existing || existing.resetAt <= nowMs) {
        const nextBucket = { count: 1, resetAt: nowMs + windowMs };
        buckets.set(key, nextBucket);
        return nextBucket;
      }

      existing.count += 1;
      return { count: existing.count, resetAt: existing.resetAt };
    },
  };
}

export function createPgRateLimitStore(
  getPool: () => Pool | null,
  fallback: RateLimitStore = createMemoryRateLimitStore(),
): RateLimitStore {
  let lastCleanupAt = 0;

  return {
    async increment(key, windowMs, nowMs) {
      let pool: Pool | null;
      try {
        pool = getPool();
      } catch {
        return fallback.increment(key, windowMs, nowMs);
      }
      if (!pool) {
        return fallback.increment(key, windowMs, nowMs);
      }

      try {
        const result = await pool.query<{ count: string | number; reset_at_ms: string | number }>(
          ATOMIC_INCREMENT_SQL,
          [key, windowMs],
        );
        const row = result.rows[0];
        if (!row) {
          return fallback.increment(key, windowMs, nowMs);
        }

        if (nowMs - lastCleanupAt >= CLEANUP_INTERVAL_MS) {
          lastCleanupAt = nowMs;
          void pool
            .query('DELETE FROM rate_limits WHERE reset_at <= NOW()')
            .catch(() => {
              // Ignore opportunistic cleanup failures.
            });
        }

        return {
          count: Number(row.count),
          resetAt: Number(row.reset_at_ms),
        };
      } catch {
        return fallback.increment(key, windowMs, nowMs);
      }
    },
  };
}

export function createRateLimitMiddleware(
  options: RateLimitOptions,
): MiddlewareHandler {
  const store =
    options.store ?? createMemoryRateLimitStore(options.maxEntries ?? DEFAULT_MAX_ENTRIES);

  return async (c, next) => {
    if (options.skip?.(c)) {
      await next();
      return;
    }

    const now = Date.now();
    const identity = options.keyGenerator
      ? options.keyGenerator(c)
      : getClientIp(c);
    const key = `${options.keyPrefix}:${identity}`;
    const hit = await store.increment(key, options.windowMs, now);

    if (hit.count > options.maxRequests) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((hit.resetAt - now) / 1000),
      );
      c.header('Retry-After', String(retryAfterSeconds));
      throw new AppError(
        'RATE_LIMITED',
        'Too many requests. Please try again later.',
      );
    }

    await next();
  };
}
