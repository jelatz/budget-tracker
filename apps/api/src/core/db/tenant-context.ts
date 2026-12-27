import { sql } from 'drizzle-orm';
import { ensureRuntimeDbRoleChecked, getPool } from './client';

/**
 * Sets transaction-local `app.current_user_id` so Postgres FORCE ROW LEVEL SECURITY
 * policies scope all tenant-table reads and writes to the authenticated user.
 * No-ops gracefully when executed against lightweight unit-test mock transactions
 * that do not implement `execute`.
 */
export async function setTenantContext(
  tx: { execute?: (query: ReturnType<typeof sql>) => Promise<unknown> },
  userId: string,
): Promise<void> {
  if (typeof tx.execute !== 'function') {
    if (process.env.NODE_ENV === 'test' || process.env.VITEST === 'true') {
      return;
    }
    throw new Error('Cannot set tenant context: transaction does not support SQL execution.');
  }
  if (process.env.ENFORCE_RLS_RUNTIME_ROLE === 'true') {
    const pool = getPool();
    if (pool) {
      await ensureRuntimeDbRoleChecked(pool);
    }
  }
  await tx.execute(sql`SELECT set_config('app.current_user_id', ${userId}, true)`);
}
