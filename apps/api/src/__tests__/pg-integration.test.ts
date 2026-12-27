import { resolve } from 'node:path';
import { createInitialSyncDataState } from '@repo/contracts';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgAuthRepository } from '../capabilities/auth/repository';
import { createPgSyncRepository } from '../capabilities/sync/repository';
import { createMoneyCipher } from '../core/crypto/field-encryption';
import * as schema from '../core/db/schema';
import {
  accounts,
  categories,
  incomeSources,
  rateLimits,
  recurringCommitments,
  syncOperations,
  transactions,
  users,
  userSettings,
} from '../core/db/schema';
import { inspectRuntimeDbRole } from '../core/db/client';
import { setTenantContext } from '../core/db/tenant-context';
import { createPgRateLimitStore } from '../core/rate-limit';

const DATABASE_URL_TEST = process.env.DATABASE_URL_TEST?.trim();

describe.skipIf(!DATABASE_URL_TEST)('real Postgres integration (migrations, RLS, encryption, rate limits)', () => {
  let pool: Pool;
  const cipher = createMoneyCipher({
    primaryKey: Buffer.from('0123456789abcdef'.repeat(4), 'hex'),
  });

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL_TEST });
    const db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: resolve(__dirname, '../../drizzle') });
    await db.execute(sql`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rls_app_user') THEN
          CREATE ROLE rls_app_user NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
        END IF;
      END
      $$;
    `);
    await db.execute(sql`GRANT USAGE ON SCHEMA public TO rls_app_user`);
    await db.execute(
      sql`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO rls_app_user`,
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  it('enforces FORCE ROW LEVEL SECURITY tenant isolation, encrypted category caps, and atomic rate limits', async () => {
    const db = drizzle(pool, { schema });
    const authRepo = createPgAuthRepository(db);
    const syncRepo = createPgSyncRepository(db, cipher);

    const userA = `rls-a-${Date.now()}`;
    const userB = `rls-b-${Date.now()}`;
    const now = new Date();
    const stateA = createInitialSyncDataState(now);
    const stateB = createInitialSyncDataState(now);

    await authRepo.createUserWithSessionAndState({
      userId: userA,
      email: `${userA}@example.com`,
      name: 'User A',
      passwordHash: 'scrypt$32768$8$1$00$00',
      initialState: stateA,
      sessionId: `sess-${userA}`,
      tokenHash: `hash-${userA}`,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await authRepo.createUserWithSessionAndState({
      userId: userB,
      email: `${userB}@example.com`,
      name: 'User B',
      passwordHash: 'scrypt$32768$8$1$00$00',
      initialState: stateB,
      sessionId: `sess-${userB}`,
      tokenHash: `hash-${userB}`,
      expiresAt: new Date(Date.now() + 60_000),
    });

    const rlKey = `test:${Date.now()}`;
    try {
      // Encrypted category budget round-trip
      const catId = stateA.categories.find((c) => c.type === 'EXPENSE')!.id;
      const pulledA = await syncRepo.pullState(userA);
      await syncRepo.pushMutations({
        userId: userA,
        lastKnownRevision: pulledA!.revision,
        mutations: [
          {
            opId: `op-${userA}-cap`,
            clientTimestamp: now.toISOString(),
            type: 'category.updateBudget',
            categoryId: catId,
            monthlyBudgetMinor: 75_000,
          },
        ],
      });
      const reloadedA = await syncRepo.pullState(userA);
      expect(
        reloadedA!.state.categories.find((c) => c.id === catId)?.monthlyBudgetMinor,
      ).toBe(75_000);

      // RLS isolation under a non-superuser role (FORCE ROW LEVEL SECURITY applies):
      // User A context cannot see User B rows across all 7 tenant tables; unset context sees 0 rows.
      await db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL ROLE rls_app_user`);
        await setTenantContext(tx, userA);
        const visibleAccounts = await tx.select().from(accounts);
        expect(visibleAccounts.length).toBeGreaterThan(0);
        expect(visibleAccounts.every((a) => a.userId === userA)).toBe(true);
        const crossTenantCats = await tx
          .select()
          .from(categories)
          .where(eq(categories.userId, userB));
        expect(crossTenantCats).toHaveLength(0);
        const crossTenantSettings = await tx
          .select()
          .from(userSettings)
          .where(eq(userSettings.userId, userB));
        expect(crossTenantSettings).toHaveLength(0);
        const crossTenantTxs = await tx
          .select()
          .from(transactions)
          .where(eq(transactions.userId, userB));
        expect(crossTenantTxs).toHaveLength(0);
        const crossTenantCommitments = await tx
          .select()
          .from(recurringCommitments)
          .where(eq(recurringCommitments.userId, userB));
        expect(crossTenantCommitments).toHaveLength(0);
        const crossTenantIncome = await tx
          .select()
          .from(incomeSources)
          .where(eq(incomeSources.userId, userB));
        expect(crossTenantIncome).toHaveLength(0);
        const crossTenantOps = await tx
          .select()
          .from(syncOperations)
          .where(eq(syncOperations.userId, userB));
        expect(crossTenantOps).toHaveLength(0);
      });

      // Cross-tenant INSERT must be rejected by RLS WITH CHECK policy (42501).
      await expect(
        db.transaction(async (tx) => {
          await tx.execute(sql`SET LOCAL ROLE rls_app_user`);
          await setTenantContext(tx, userA);
          await tx.insert(accounts).values({
            userId: userB,
            id: `cross-${Date.now()}`,
            name: 'Injected',
            accountType: 'CASH',
            icon: '💵',
            color: '#1B4332',
            currency: 'PHP',
            balanceMinor: '0',
            sortOrder: 99,
          });
        }),
      ).rejects.toMatchObject({ code: '42501' });

      await db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL ROLE rls_app_user`);
        await tx.execute(sql`SELECT set_config('app.current_user_id', '', true)`);
        const hidden = await tx.select().from(accounts);
        expect(hidden).toHaveLength(0);
      });

      // Empty-string GUC INSERT must also fail under NULLIF policy (42501)
      await expect(
        db.transaction(async (tx) => {
          await tx.execute(sql`SET LOCAL ROLE rls_app_user`);
          await tx.execute(sql`SELECT set_config('app.current_user_id', '', true)`);
          await tx.insert(accounts).values({
            userId: '',
            id: `empty-${Date.now()}`,
            name: 'Empty Tenant',
            accountType: 'CASH',
            icon: '💵',
            color: '#1B4332',
            currency: 'PHP',
            balanceMinor: '0',
            sortOrder: 99,
          });
        }),
      ).rejects.toMatchObject({ code: '42501' });

      // Direct non-superuser login role inspection + rate_limits write access
      await db.execute(
        sql`ALTER ROLE rls_app_user WITH LOGIN PASSWORD 'rls_ci_test_only_pw'`,
      );
      const appUrl = new URL(DATABASE_URL_TEST!);
      appUrl.username = 'rls_app_user';
      appUrl.password = 'rls_ci_test_only_pw';
      const appPool = new Pool({ connectionString: appUrl.toString() });
      try {
        const roleInfo = await inspectRuntimeDbRole(appPool);
        expect(roleInfo).toEqual({
          role: 'rls_app_user',
          isSuperuser: false,
          canBypassRls: false,
        });
        const appRlStore = createPgRateLimitStore(() => appPool);
        const appHit = await appRlStore.increment(`${rlKey}:app`, 60_000, Date.now());
        expect(appHit.count).toBe(1);
      } finally {
        await appPool.end();
        await db.delete(rateLimits).where(eq(rateLimits.key, `${rlKey}:app`));
      }

      // Atomic PG rate limiting
      const rlStore = createPgRateLimitStore(() => pool);
      const hit1 = await rlStore.increment(rlKey, 60_000, Date.now());
      const hit2 = await rlStore.increment(rlKey, 60_000, Date.now());
      expect(hit1.count).toBe(1);
      expect(hit2.count).toBe(2);
    } finally {
      await db.delete(rateLimits).where(eq(rateLimits.key, rlKey));
      await db.delete(users).where(eq(users.id, userA));
      await db.delete(users).where(eq(users.id, userB));
    }
  });
});
