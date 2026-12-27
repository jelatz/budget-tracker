import { randomUUID } from 'node:crypto';
import {
  applySyncMutation,
  authSessionResponseSchema,
  changePasswordResponseSchema,
  createInitialSyncDataState,
  type AuthSessionResponse,
  type ChangePasswordInput,
  type ChangePasswordResponse,
  type LoginInput,
  type RegisterInput,
} from '@repo/contracts';
import {
  DUMMY_PASSWORD_HASH,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  needsPasswordRehash,
  verifyPassword,
} from '../../core/auth/crypto';
import type { AuthenticatedSession } from '../../core/auth/middleware';
import { AppError } from '../../core/errors';
import type { AuthRepository } from './repository';

export { DUMMY_PASSWORD_HASH };

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function buildSessionExpiry(): Date {
  return new Date(Date.now() + SESSION_TTL_MS);
}

export async function handleRegister(
  repo: AuthRepository,
  input: RegisterInput,
): Promise<AuthSessionResponse> {
  const existing = await repo.findUserByEmail(input.email);
  if (existing) {
    throw new AppError('CONFLICT', 'An account with this email already exists.');
  }

  const userId = randomUUID();
  const sessionId = randomUUID();
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = buildSessionExpiry();
  const passwordHash = await hashPassword(input.password);

  const baseState = createInitialSyncDataState();
  const initialState = input.initialBackup
    ? applySyncMutation(baseState, {
        opId: 'initial-backup',
        clientTimestamp: new Date().toISOString(),
        type: 'backup.import',
        envelope: input.initialBackup,
        mode: 'overwrite',
      })
    : baseState;

  const user = await repo.createUserWithSessionAndState({
    userId,
    email: input.email,
    name: input.name,
    passwordHash,
    initialState,
    sessionId,
    tokenHash,
    expiresAt,
  });

  return authSessionResponseSchema.parse({
    token,
    expiresAt: expiresAt.toISOString(),
    user,
  });
}

export async function handleLogin(
  repo: AuthRepository,
  input: LoginInput,
): Promise<AuthSessionResponse> {
  const existing = await repo.findUserByEmail(input.email);

  if (!existing) {
    await verifyPassword(input.password, DUMMY_PASSWORD_HASH);
    throw new AppError('UNAUTHORIZED', 'Invalid email or password.');
  }

  const valid = await verifyPassword(input.password, existing.passwordHash);
  if (!valid) {
    throw new AppError('UNAUTHORIZED', 'Invalid email or password.');
  }

  if (needsPasswordRehash(existing.passwordHash)) {
    try {
      const upgradedHash = await hashPassword(input.password);
      await repo.updatePasswordHash(existing.user.id, upgradedHash);
    } catch {
      // Best-effort upgrade; never block a valid login on rehash persistence failure.
    }
  }

  const sessionId = randomUUID();
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = buildSessionExpiry();

  await repo.createSession({
    sessionId,
    userId: existing.user.id,
    tokenHash,
    expiresAt,
  });

  return authSessionResponseSchema.parse({
    token,
    expiresAt: expiresAt.toISOString(),
    user: existing.user,
  });
}

export async function handleDemoLogin(
  _repo: AuthRepository,
): Promise<AuthSessionResponse> {
  throw new AppError('FORBIDDEN', 'Demo login is disabled.');
}

export async function handleChangePassword(
  repo: AuthRepository,
  session: AuthenticatedSession,
  input: ChangePasswordInput,
): Promise<ChangePasswordResponse> {
  const existing = await repo.findUserById(session.user.id);
  if (!existing) {
    throw new AppError('UNAUTHORIZED', 'Account not found.');
  }

  const valid = await verifyPassword(
    input.currentPassword,
    existing.passwordHash,
  );
  if (!valid) {
    throw new AppError('UNAUTHORIZED', 'Current password is incorrect.');
  }

  if (input.currentPassword === input.newPassword) {
    throw new AppError(
      'VALIDATION_ERROR',
      'New password must be different from your current password.',
    );
  }

  const nextPasswordHash = await hashPassword(input.newPassword);
  const updated = await repo.updatePasswordAndRevokeOtherSessions({
    userId: session.user.id,
    passwordHash: nextPasswordHash,
    keepSessionId: session.sessionId,
  });

  if (!updated) {
    throw new AppError('UNAUTHORIZED', 'Account not found.');
  }

  return changePasswordResponseSchema.parse({ success: true });
}
