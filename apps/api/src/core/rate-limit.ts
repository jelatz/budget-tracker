import { createHash } from 'node:crypto';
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
const DEFAULT_MAX_ACTIVE_PG_ROWS = 50_000;
const CLEANUP_INTERVAL_MS = 60_000;

export interface GetClientIpOptions {
  trustedProxyCount?: number;
  env?: NodeJS.ProcessEnv;
}

export interface ConsumeRateLimitOptions {
  store: RateLimitStore;
  key: string;
  windowMs: number;
  maxRequests: number;
  nowMs?: number;
}

export interface PgRateLimitStoreOptions {
  maxActiveRows?: number;
}

const ATOMIC_INCREMENT_SQL = `
INSERT INTO rate_limits (key, count, reset_at)
VALUES ($1, 1, NOW() + ($2::double precision * interval '1 millisecond'))
ON CONFLICT (key) DO UPDATE SET
  count = CASE WHEN rate_limits.reset_at <= NOW() THEN 1 ELSE rate_limits.count + 1 END,
  reset_at = CASE WHEN rate_limits.reset_at <= NOW() THEN NOW() + ($2::double precision * interval '1 millisecond') ELSE rate_limits.reset_at END
RETURNING count, (EXTRACT(EPOCH FROM reset_at) * 1000)::bigint AS reset_at_ms
`;

function parseTrustedProxyCount(
  raw: number | string | undefined,
): number {
  if (typeof raw === 'number' && Number.isInteger(raw)) {
    return Math.max(0, Math.min(5, raw));
  }
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (Number.isInteger(parsed)) {
      return Math.max(0, Math.min(5, parsed));
    }
  }
  return 0;
}

function getRightmostHeaderHop(raw: string | undefined): string | null {
  if (!raw) {
    return null;
  }
  const hops = raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (hops.length === 0) {
    return null;
  }
  return hops[hops.length - 1] ?? null;
}

function getSocketRemoteAddress(c: Context): string | null {
  const env = c.env as
    | { incoming?: { socket?: { remoteAddress?: unknown } } }
    | undefined;
  const address = env?.incoming?.socket?.remoteAddress;
  return typeof address === 'string' && address.trim().length > 0
    ? address.trim()
    : null;
}

/**
 * Extracts the client IP without trusting spoofable leftmost X-Forwarded-For hops.
 * - On Vercel (`VERCEL=1`), trusts Vercel's edge-set `x-vercel-forwarded-for`,
 *   then `x-real-ip`, then the rightmost `x-forwarded-for` hop.
 * - Behind a known reverse proxy (`TRUSTED_PROXY_COUNT > 0`), reads `x-forwarded-for`
 *   from the right so proxy-appended client IPs cannot be spoofed by rotating the left hop.
 * - Otherwise (`TRUSTED_PROXY_COUNT=0`), ignores forwarded headers and falls back
 *   to the socket remote address or `'local'`.
 */
export function getClientIp(
  c: Context,
  options?: GetClientIpOptions,
): string {
  const env = options?.env ?? process.env;

  if (env.VERCEL === '1') {
    const vercelIp = getRightmostHeaderHop(
      c.req.header('x-vercel-forwarded-for'),
    );
    if (vercelIp) {
      return vercelIp.slice(0, 64);
    }
    const realIp = c.req.header('x-real-ip')?.trim();
    if (realIp) {
      return realIp.slice(0, 64);
    }
    const rightmostXff = getRightmostHeaderHop(c.req.header('x-forwarded-for'));
    if (rightmostXff) {
      return rightmostXff.slice(0, 64);
    }
    return (getSocketRemoteAddress(c) ?? 'local').slice(0, 64);
  }

  const trustedProxyCount = parseTrustedProxyCount(
    options?.trustedProxyCount ?? env.TRUSTED_PROXY_COUNT,
  );
  if (trustedProxyCount > 0) {
    const forwarded = c.req.header('x-forwarded-for');
    if (forwarded) {
      const hops = forwarded
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
      if (hops.length > 0) {
        const idx = Math.max(0, hops.length - trustedProxyCount);
        const hop = hops[idx];
        if (hop) {
          return hop.slice(0, 64);
        }
      }
    }
    const realIp = c.req.header('x-real-ip')?.trim();
    if (realIp) {
      return realIp.slice(0, 64);
    }
  }

  return (getSocketRemoteAddress(c) ?? 'local').slice(0, 64);
}

/**
 * Hashes a user identifier (such as an email address) for rate-limit keys so
 * raw emails are never persisted in `rate_limits`.
 */
export function hashRateLimitIdentifier(value: string): string {
  return createHash('sha256')
    .update(value.trim().toLowerCase())
    .digest('hex')
    .slice(0, 32);
}

/**
 * Consumes one token for an arbitrary rate-limit key and throws `RATE_LIMITED`
 * when the configured threshold is exceeded.
 */
export async function consumeRateLimit(
  options: ConsumeRateLimitOptions,
): Promise<void> {
  const now = options.nowMs ?? Date.now();
  const hit = await options.store.increment(options.key, options.windowMs, now);
  if (hit.count > options.maxRequests) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((hit.resetAt - now) / 1000),
    );
    throw new AppError(
      'RATE_LIMITED',
      `Too many requests. Please try again in ${retryAfterSeconds}s.`,
      { retryAfterSeconds },
    );
  }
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
  options?: PgRateLimitStoreOptions,
): RateLimitStore {
  const maxActiveRows = options?.maxActiveRows ?? DEFAULT_MAX_ACTIVE_PG_ROWS;
  let lastCleanupAt = 0;
  let pgOverCapacity = false;

  const runCleanupAndCapacityCheck = (pool: Pool): void => {
    void pool
      .query('DELETE FROM rate_limits WHERE reset_at <= NOW()')
      .then(async () => {
        const countRes = await pool.query<{ active_count: string | number }>(
          'SELECT COUNT(*)::bigint AS active_count FROM rate_limits',
        );
        const activeCount = Number(countRes.rows[0]?.active_count ?? 0);
        pgOverCapacity = activeCount >= maxActiveRows;
      })
      .catch(() => {
        // Ignore opportunistic cleanup failures.
      });
  };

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

      if (pgOverCapacity && nowMs - lastCleanupAt < CLEANUP_INTERVAL_MS) {
        return fallback.increment(key, windowMs, nowMs);
      }

      if (nowMs - lastCleanupAt >= CLEANUP_INTERVAL_MS && lastCleanupAt > 0) {
        lastCleanupAt = nowMs;
        runCleanupAndCapacityCheck(pool);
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

        if (lastCleanupAt === 0) {
          lastCleanupAt = nowMs;
          runCleanupAndCapacityCheck(pool);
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
