import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { getEnv } from '../env';
import { logWarn } from '../logger';
import * as schema from './schema';

export type AppDatabase = NodePgDatabase<typeof schema>;

export interface RuntimeDbRoleInfo {
  role: string;
  isSuperuser: boolean;
  canBypassRls: boolean;
}

let cachedPool: Pool | null = null;
let cachedDb: AppDatabase | null = null;
let roleCheckPromise: Promise<RuntimeDbRoleInfo | null> | null = null;

/**
 * Queries the active Postgres role's privilege flags so deployments can verify
 * that `FORCE ROW LEVEL SECURITY` is actually enforced (`NOSUPERUSER NOBYPASSRLS`).
 */
export async function inspectRuntimeDbRole(
  poolOverride?: Pool | null,
): Promise<RuntimeDbRoleInfo | null> {
  const pool = poolOverride !== undefined ? poolOverride : cachedPool;
  if (!pool) {
    return null;
  }
  const result = await pool.query<{
    role: string;
    is_superuser: boolean;
    can_bypass_rls: boolean;
  }>(
    'SELECT current_user AS role, rolsuper AS is_superuser, rolbypassrls AS can_bypass_rls FROM pg_roles WHERE rolname = current_user',
  );
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return {
    role: String(row.role),
    isSuperuser: Boolean(row.is_superuser),
    canBypassRls: Boolean(row.can_bypass_rls),
  };
}

export async function ensureRuntimeDbRoleChecked(
  poolOverride?: Pool | null,
): Promise<void> {
  if (process.env.NODE_ENV === 'test' && poolOverride === undefined) {
    return;
  }
  const pool = poolOverride !== undefined ? poolOverride : cachedPool;
  if (!pool) {
    return;
  }
  if (!roleCheckPromise) {
    roleCheckPromise = inspectRuntimeDbRole(pool).then((info) => {
      if (!info) {
        roleCheckPromise = null;
      }
      return info;
    }).catch((error: unknown) => {
      roleCheckPromise = null;
      throw error;
    });
  }

  let roleInfo: RuntimeDbRoleInfo | null;
  try {
    roleInfo = await roleCheckPromise;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    if (process.env.ENFORCE_RLS_RUNTIME_ROLE === 'true') {
      throw new Error(
        `Unable to verify Postgres runtime role RLS privileges: ${message}`,
      );
    }
    logWarn('db_rls_role_check_failed', { message });
    return;
  }

  if (!roleInfo) {
    if (process.env.ENFORCE_RLS_RUNTIME_ROLE === 'true') {
      throw new Error('Unable to verify Postgres runtime role RLS privileges.');
    }
    return;
  }

  if (roleInfo.isSuperuser || roleInfo.canBypassRls) {
    const message = `Database role "${roleInfo.role}" has superuser=${roleInfo.isSuperuser} bypassrls=${roleInfo.canBypassRls}; Postgres FORCE ROW LEVEL SECURITY is bypassed.`;
    if (process.env.ENFORCE_RLS_RUNTIME_ROLE === 'true') {
      throw new Error(message);
    }
    logWarn('db_rls_bypass_role', {
      role: roleInfo.role,
      isSuperuser: roleInfo.isSuperuser,
      canBypassRls: roleInfo.canBypassRls,
      message,
    });
  }
}

export function getDb(): AppDatabase {
  if (cachedDb) {
    return cachedDb;
  }

  const env = getEnv();
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: env.DB_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    allowExitOnIdle: true,
  });

  cachedPool = pool;
  cachedDb = drizzle(pool, { schema });

  if (process.env.NODE_ENV !== 'test') {
    void ensureRuntimeDbRoleChecked(pool).catch((error: unknown) => {
      logWarn('db_rls_role_check_failed', {
        message: error instanceof Error ? error.message : String(error),
      });
    });
  }

  return cachedDb;
}

export function getPool(): Pool | null {
  return cachedPool;
}

export async function checkDbConnection(): Promise<boolean> {
  try {
    getDb();
    if (!cachedPool) {
      return false;
    }
    await cachedPool.query('SELECT 1');
    await ensureRuntimeDbRoleChecked(cachedPool);
    return true;
  } catch (error: unknown) {
    logWarn('db_health_check_failed', {
      message: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

export async function closeDbPool(): Promise<void> {
  const pool = cachedPool;
  cachedPool = null;
  cachedDb = null;
  roleCheckPromise = null;
  if (pool) {
    await pool.end();
  }
}
