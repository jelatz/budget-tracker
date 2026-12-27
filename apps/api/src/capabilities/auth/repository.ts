import type { AuthUser, SyncDataState } from '@repo/contracts';
import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import type { AuthenticatedSession } from '../../core/auth/middleware';
import type { AppDatabase } from '../../core/db/client';
import { sessions, users } from '../../core/db/schema';
import { setTenantContext } from '../../core/db/tenant-context';
import { AppError } from '../../core/errors';
import { saveUserSyncStateInTx } from '../sync/repository';

export interface StoredUserRecord {
  user: AuthUser;
  passwordHash: string;
}

export interface AuthRepository {
  findUserByEmail(email: string): Promise<StoredUserRecord | null>;
  findUserById(userId: string): Promise<StoredUserRecord | null>;
  createUserWithSessionAndState(params: {
    userId: string;
    email: string;
    name: string;
    passwordHash: string;
    initialState: SyncDataState;
    sessionId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<AuthUser>;
  createSession(params: {
    sessionId: string;
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void>;
  verifySessionTokenHash(tokenHash: string): Promise<AuthenticatedSession | null>;
  consumeSessionTokenHash(tokenHash: string): Promise<AuthenticatedSession | null>;
  findSessionOwnerByTokenHash(
    tokenHash: string,
  ): Promise<{ sessionId: string; userId: string; revokedAt: Date | null } | null>;
  revokeSessionsByIdPrefix(userId: string, sessionIdPrefix: string): Promise<void>;
  revokeSession(sessionId: string, userId: string): Promise<void>;
  updatePasswordAndRevokeOtherSessions(params: {
    userId: string;
    passwordHash: string;
    keepSessionId: string;
  }): Promise<boolean>;
  updatePasswordHash(userId: string, passwordHash: string): Promise<void>;
}

function isEmailUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const pgError = error as { code?: unknown; constraint?: unknown; detail?: unknown };
  if (pgError.code !== '23505') {
    return false;
  }
  if (typeof pgError.constraint === 'string') {
    return pgError.constraint === 'users_email_unique';
  }
  if (typeof pgError.detail === 'string') {
    return pgError.detail.includes('(email)');
  }
  return false;
}

export function createPgAuthRepository(db: AppDatabase): AuthRepository {
  return {
    async findUserByEmail(email) {
      const rows = await db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          passwordHash: users.passwordHash,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.email, email));

      const row = rows[0];
      if (!row) {
        return null;
      }

      return {
        user: {
          id: row.id,
          email: row.email,
          name: row.name,
          createdAt: row.createdAt.toISOString(),
        },
        passwordHash: row.passwordHash,
      };
    },

    async findUserById(userId) {
      const rows = await db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          passwordHash: users.passwordHash,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.id, userId));

      const row = rows[0];
      if (!row) {
        return null;
      }

      return {
        user: {
          id: row.id,
          email: row.email,
          name: row.name,
          createdAt: row.createdAt.toISOString(),
        },
        passwordHash: row.passwordHash,
      };
    },

    async createUserWithSessionAndState({
      userId,
      email,
      name,
      passwordHash,
      initialState,
      sessionId,
      tokenHash,
      expiresAt,
    }) {
      try {
        return await db.transaction(async (tx) => {
          const [createdUser] = await tx
            .insert(users)
            .values({
              id: userId,
              email,
              name,
              passwordHash,
              stateRevision: 1,
            })
            .returning({
              id: users.id,
              email: users.email,
              name: users.name,
              createdAt: users.createdAt,
            });

          await setTenantContext(tx, userId);
          await saveUserSyncStateInTx(tx, userId, initialState);

          await tx.insert(sessions).values({
            id: sessionId,
            userId,
            tokenHash,
            expiresAt,
          });

          return {
            id: createdUser.id,
            email: createdUser.email,
            name: createdUser.name,
            createdAt: createdUser.createdAt.toISOString(),
          };
        });
      } catch (error: unknown) {
        if (isEmailUniqueViolation(error)) {
          throw new AppError(
            'CONFLICT',
            'An account with this email already exists.',
          );
        }
        throw error;
      }
    },

    async createSession({ sessionId, userId, tokenHash, expiresAt }) {
      await db.insert(sessions).values({
        id: sessionId,
        userId,
        tokenHash,
        expiresAt,
      });
    },

    async verifySessionTokenHash(tokenHash) {
      const now = new Date();
      const rows = await db
        .select({
          sessionId: sessions.id,
          userId: users.id,
          email: users.email,
          name: users.name,
          createdAt: users.createdAt,
        })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(
          and(
            eq(sessions.tokenHash, tokenHash),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, now),
          ),
        );

      const row = rows[0];
      if (!row) {
        return null;
      }

      return {
        sessionId: row.sessionId,
        user: {
          id: row.userId,
          email: row.email,
          name: row.name,
          createdAt: row.createdAt.toISOString(),
        },
      };
    },

    async consumeSessionTokenHash(tokenHash) {
      return db.transaction(async (tx) => {
        const now = new Date();
        const consumedRows = await tx
          .update(sessions)
          .set({ revokedAt: now })
          .where(
            and(
              eq(sessions.tokenHash, tokenHash),
              isNull(sessions.revokedAt),
              gt(sessions.expiresAt, now),
            ),
          )
          .returning({
            sessionId: sessions.id,
            userId: sessions.userId,
          });

        const consumed = consumedRows[0];
        if (!consumed) {
          return null;
        }

        const userRows = await tx
          .select({
            id: users.id,
            email: users.email,
            name: users.name,
            createdAt: users.createdAt,
          })
          .from(users)
          .where(eq(users.id, consumed.userId))
          .limit(1);

        const userRow = userRows[0];
        if (!userRow) {
          return null;
        }

        return {
          sessionId: consumed.sessionId,
          user: {
            id: userRow.id,
            email: userRow.email,
            name: userRow.name,
            createdAt: userRow.createdAt.toISOString(),
          },
        };
      });
    },

    async findSessionOwnerByTokenHash(tokenHash) {
      const rows = await db
        .select({
          sessionId: sessions.id,
          userId: sessions.userId,
          revokedAt: sessions.revokedAt,
        })
        .from(sessions)
        .where(eq(sessions.tokenHash, tokenHash))
        .limit(1);
      return rows[0] ?? null;
    },

    async revokeSessionsByIdPrefix(userId, sessionIdPrefix) {
      if (!sessionIdPrefix) {
        return;
      }
      const escapedPrefix = sessionIdPrefix.replace(/[\\%_]/g, '\\$&');
      await db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(sessions.userId, userId),
            sql`${sessions.id} LIKE ${`${escapedPrefix}%`} ESCAPE '\\'`,
            isNull(sessions.revokedAt),
          ),
        );
    },

    async revokeSession(sessionId, userId) {
      await db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)));
    },

    async updatePasswordAndRevokeOtherSessions({
      userId,
      passwordHash,
      keepSessionId,
    }) {
      return db.transaction(async (tx) => {
        const now = new Date();
        const updated = await tx
          .update(users)
          .set({ passwordHash, updatedAt: now })
          .where(eq(users.id, userId))
          .returning({ id: users.id });

        if (updated.length === 0) {
          return false;
        }

        await tx
          .update(sessions)
          .set({ revokedAt: now })
          .where(
            and(
              eq(sessions.userId, userId),
              ne(sessions.id, keepSessionId),
              isNull(sessions.revokedAt),
            ),
          );

        return true;
      });
    },

    async updatePasswordHash(userId, passwordHash) {
      await db
        .update(users)
        .set({ passwordHash, updatedAt: new Date() })
        .where(eq(users.id, userId));
    },
  };
}
