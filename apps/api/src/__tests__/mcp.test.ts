import { createHash } from 'node:crypto';
import {
  applySyncMutations,
  createInitialSyncDataState,
  DEFAULT_CURRENCY,
  type AuthUser,
  type SyncDataState,
  type Transaction,
} from '@repo/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { executeMcpTool } from '../capabilities/mcp/tools';
import type { AuthRepository } from '../capabilities/auth/repository';
import type { SyncRepository } from '../capabilities/sync/repository';
import type { TransactionsRepository } from '../capabilities/transactions/repository';
import { hashPassword, hashSessionToken } from '../core/auth/crypto';
import { AppError } from '../core/errors';

function createTestHarness(options?: {
  mcpStaticClient?: {
    clientId: string;
    clientSecret?: string;
    redirectUris: readonly string[];
  };
  mcpOAuthSecret?: string;
  mcpOAuthPreviousSecret?: string;
  publicApiOrigin?: string;
  now?: () => Date;
}) {
  const usersById = new Map<
    string,
    {
      user: AuthUser;
      passwordHash: string;
      revision: number;
      state: SyncDataState;
      appliedOpIds: Set<string>;
    }
  >();
  const userIdByEmail = new Map<string, string>();
  const sessionsByHash = new Map<
    string,
    { sessionId: string; userId: string; expiresAt: Date; revokedAt: Date | null }
  >();

  const authRepo: AuthRepository = {
    async findUserByEmail(email) {
      const id = userIdByEmail.get(email);
      if (!id) return null;
      const rec = usersById.get(id);
      if (!rec) return null;
      return { user: rec.user, passwordHash: rec.passwordHash };
    },
    async findUserById() {
      return null;
    },
    async createUserWithSessionAndState(params) {
      const user: AuthUser = {
        id: params.userId,
        email: params.email,
        name: params.name,
        createdAt: new Date().toISOString(),
      };
      usersById.set(params.userId, {
        user,
        passwordHash: params.passwordHash,
        revision: 1,
        state: params.initialState,
        appliedOpIds: new Set<string>(),
      });
      userIdByEmail.set(params.email, params.userId);
      sessionsByHash.set(params.tokenHash, {
        sessionId: params.sessionId,
        userId: params.userId,
        expiresAt: params.expiresAt,
        revokedAt: null,
      });
      return user;
    },
    async createSession(params) {
      sessionsByHash.set(params.tokenHash, {
        sessionId: params.sessionId,
        userId: params.userId,
        expiresAt: params.expiresAt,
        revokedAt: null,
      });
    },
    async verifySessionTokenHash(tokenHash) {
      const session = sessionsByHash.get(tokenHash);
      if (!session || session.revokedAt || session.expiresAt <= new Date()) {
        return null;
      }
      const userRec = usersById.get(session.userId);
      if (!userRec) return null;
      return {
        sessionId: session.sessionId,
        user: userRec.user,
      };
    },
    async consumeSessionTokenHash(tokenHash) {
      const session = sessionsByHash.get(tokenHash);
      if (!session || session.revokedAt || session.expiresAt <= new Date()) {
        return null;
      }
      session.revokedAt = new Date();
      const userRec = usersById.get(session.userId);
      if (!userRec) return null;
      return {
        sessionId: session.sessionId,
        user: userRec.user,
      };
    },
    async findSessionOwnerByTokenHash(tokenHash) {
      const session = sessionsByHash.get(tokenHash);
      if (!session) return null;
      return {
        sessionId: session.sessionId,
        userId: session.userId,
        revokedAt: session.revokedAt ?? null,
      };
    },
    async revokeSessionsByIdPrefix(userId, sessionIdPrefix) {
      for (const session of sessionsByHash.values()) {
        if (
          session.userId === userId &&
          session.sessionId.startsWith(sessionIdPrefix) &&
          !session.revokedAt
        ) {
          session.revokedAt = new Date();
        }
      }
    },
    async revokeSession(sessionId, userId) {
      for (const session of sessionsByHash.values()) {
        if (session.sessionId === sessionId && session.userId === userId) {
          session.revokedAt = new Date();
        }
      }
    },
    async updatePasswordAndRevokeOtherSessions() {
      return false;
    },
    async updatePasswordHash() {},
  };

  const syncRepo: SyncRepository = {
    async getUserRevision(userId) {
      return usersById.get(userId)?.revision ?? null;
    },
    async pullState(userId) {
      const rec = usersById.get(userId);
      if (!rec) return null;
      return { revision: rec.revision, state: rec.state };
    },
    async pushMutations({ userId, mutations }) {
      const rec = usersById.get(userId);
      if (!rec) throw new AppError('UNAUTHORIZED', 'Account not found.');
      const fresh = mutations.filter((m) => !rec.appliedOpIds.has(m.opId));
      if (fresh.length === 0) {
        return {
          revision: rec.revision,
          appliedOpIds: mutations.map((m) => m.opId),
          state: rec.state,
        };
      }
      rec.state = applySyncMutations(rec.state, fresh);
      rec.revision += 1;
      for (const m of fresh) rec.appliedOpIds.add(m.opId);
      return {
        revision: rec.revision,
        appliedOpIds: mutations.map((m) => m.opId),
        state: rec.state,
      };
    },
  };

  const transactionsRepo: TransactionsRepository = {
    async listTransactions(userId, query) {
      const rec = usersById.get(userId);
      if (!rec) throw new AppError('UNAUTHORIZED', 'Account not found.');
      const filtered = rec.state.transactions.filter((tx) => {
        if (query.accountId && tx.accountId !== query.accountId) return false;
        if (query.type && tx.type !== query.type) return false;
        return true;
      });
      return {
        transactions: filtered.slice(query.offset, query.offset + query.limit),
        total: filtered.length,
        revision: rec.revision,
      };
    },
    async getTransactionById(userId, transactionId) {
      const rec = usersById.get(userId);
      if (!rec) throw new AppError('UNAUTHORIZED', 'Account not found.');
      const tx = rec.state.transactions.find((t) => t.id === transactionId);
      if (!tx) return null;
      return { transaction: tx, revision: rec.revision };
    },
    async createTransaction(userId, txData: Transaction) {
      const rec = usersById.get(userId);
      if (!rec) throw new AppError('UNAUTHORIZED', 'Account not found.');
      rec.state = applySyncMutations(rec.state, [
        {
          opId: `op-tx-${txData.id}`,
          clientTimestamp: new Date().toISOString(),
          type: 'transaction.create',
          transaction: txData,
        },
      ]);
      rec.revision += 1;
      return { transaction: txData, revision: rec.revision };
    },
    async updateTransaction() {
      return null;
    },
    async deleteTransactionById(userId, transactionId) {
      const rec = usersById.get(userId);
      if (!rec) throw new AppError('UNAUTHORIZED', 'Account not found.');
      const exists = rec.state.transactions.some((t) => t.id === transactionId);
      if (!exists) return null;
      rec.state = applySyncMutations(rec.state, [
        {
          opId: `op-del-${transactionId}-${Date.now()}`,
          clientTimestamp: new Date().toISOString(),
          type: 'transaction.delete',
          id: transactionId,
        },
      ]);
      rec.revision += 1;
      return { deletedTransactionId: transactionId, revision: rec.revision };
    },
    async clearAllTransactions() {
      return { clearedCount: 0, revision: 1 };
    },
  };

  const app = createApp({
    authRepo,
    syncRepo,
    transactionsRepo,
    disableRateLimit: true,
    mcpOAuthSecret:
      options?.mcpOAuthSecret ?? 'test-mcp-oauth-secret-0123456789abcdef',
    ...(options?.mcpOAuthPreviousSecret !== undefined
      ? { mcpOAuthPreviousSecret: options.mcpOAuthPreviousSecret }
      : {}),
    ...(options?.publicApiOrigin
      ? { publicApiOrigin: options.publicApiOrigin }
      : {}),
    now: options?.now ?? (() => new Date('2026-11-27T12:00:00.000Z')),
    ...(options?.mcpStaticClient ? { mcpStaticClient: options.mcpStaticClient } : {}),
  });

  const seedUser = async () => {
    const initial = createInitialSyncDataState(new Date('2026-11-27T12:00:00.000Z'));
    const seeded = applySyncMutations(initial, [
      {
        opId: 'op-seed-acc',
        clientTimestamp: '2026-11-27T12:00:00.000Z',
        type: 'account.upsert',
        account: {
          id: 'acc-maribank-cc',
          name: 'Maribank CC',
          accountType: 'CREDIT_CARD',
          icon: '💳',
          color: '#2C5F6E',
          currency: DEFAULT_CURRENCY,
          balanceMinor: 0,
          dueDay: 7,
        },
      },
      {
        opId: 'op-seed-bank-bal',
        clientTimestamp: '2026-11-27T12:00:01.000Z',
        type: 'account.setBalance',
        accountId: 'account-bank',
        balanceMinor: 500000, // PHP 5,000.00
      },
      {
        opId: 'op-seed-loan',
        clientTimestamp: '2026-11-27T12:00:02.000Z',
        type: 'commitment.upsert',
        commitment: {
          id: 'commitment-jbl-partybox',
          name: 'JBL Partybox',
          kind: 'LOAN',
          amountMinor: 250000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          categoryId: 'cat-loans',
          frequency: 'MONTHLY',
          dueDay: 25,
          nextDueDate: '2026-11-25',
          isAutoPaid: false,
          isActive: true,
          totalInstallments: 6,
          paidInstallments: 1,
          advanceCreditMinor: 0,
        },
      },
      {
        opId: 'op-seed-helper-biweekly',
        clientTimestamp: '2026-11-27T12:00:03.000Z',
        type: 'commitment.upsert',
        commitment: {
          id: 'commitment-helper',
          name: 'Helper',
          kind: 'BILL',
          amountMinor: 200000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          categoryId: 'cat-dues',
          frequency: 'BIWEEKLY',
          dueDay: 12,
          nextDueDate: '2026-12-12',
          isAutoPaid: false,
          isActive: true,
          paidInstallments: 0,
          advanceCreditMinor: 0,
        },
      },
    ]);

    const passwordHash = await hashPassword('CorrectHorseBattery99!');
    await authRepo.createUserWithSessionAndState({
      userId: 'user-mcp-1',
      email: 'alice@example.com',
      name: 'Alice',
      passwordHash,
      initialState: seeded,
      sessionId: 'sess-seed',
      tokenHash: 'seed-hash',
      expiresAt: new Date(Date.now() + 86400_000),
    });
  };

  return { app, seedUser, usersById, authRepo };
}

function pkcePair(verifier: string) {
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function extractHiddenInput(html: string, name: string): string {
  const regex = new RegExp(`<input[^>]+name="${name}"[^>]+value="([^"]*)"`, 'i');
  const match = html.match(regex);
  if (!match) {
    throw new Error(`Could not find hidden input "${name}" in HTML`);
  }
  return match[1];
}

function extractCookiePair(res: Response, name: string): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const regex = new RegExp(`(?:^|,\\s*)(${name}=[^;]+)`, 'i');
  const match = setCookie.match(regex);
  if (!match) {
    throw new Error(`Could not find cookie "${name}" in Set-Cookie: ${setCookie}`);
  }
  return match[1];
}

function extractMetaRefreshUrl(html: string): string {
  const match = html.match(
    /<meta\s+http-equiv="refresh"\s+content="0;url=([^"]+)"/i,
  );
  if (!match) {
    throw new Error('Could not find meta refresh redirect URL in HTML');
  }
  return match[1].replace(/&amp;/g, '&');
}

describe('MCP OAuth 2.1 + StreamableHTTP Server', () => {
  it('returns 401 with RFC 9728 WWW-Authenticate on unauthenticated /mcp and serves discovery metadata', async () => {
    const { app } = createTestHarness();

    const unauthPost = await app.request('https://budget.example.com/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: 'budget.example.com',
        'x-forwarded-proto': 'https',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    expect(unauthPost.status).toBe(401);
    expect(unauthPost.headers.get('www-authenticate')).toContain(
      'resource_metadata="https://budget.example.com/.well-known/oauth-protected-resource"',
    );

    const unauthGet = await app.request('https://budget.example.com/mcp', {
      method: 'GET',
      headers: { host: 'budget.example.com', 'x-forwarded-proto': 'https' },
    });
    expect(unauthGet.status).toBe(401);

    const prRes = await app.request(
      'https://budget.example.com/.well-known/oauth-protected-resource',
      { headers: { host: 'budget.example.com', 'x-forwarded-proto': 'https' } },
    );
    expect(prRes.status).toBe(200);
    expect(await prRes.json()).toMatchObject({
      resource: 'https://budget.example.com/mcp',
      authorization_servers: ['https://budget.example.com'],
    });

    const asRes = await app.request(
      'https://budget.example.com/.well-known/oauth-authorization-server',
      { headers: { host: 'budget.example.com', 'x-forwarded-proto': 'https' } },
    );
    expect(asRes.status).toBe(200);
    expect(await asRes.json()).toMatchObject({
      issuer: 'https://budget.example.com',
      authorization_endpoint: 'https://budget.example.com/oauth/authorize',
      token_endpoint: 'https://budget.example.com/oauth/token',
      registration_endpoint: 'https://budget.example.com/oauth/register',
      code_challenge_methods_supported: ['S256'],
    });
  });

  it('completes OAuth 2.1 DCR + PKCE S256 flow, enforces token isolation & rotation, and runs MCP tools', async () => {
    const { app, seedUser, usersById } = createTestHarness();
    await seedUser();

    // 1. Dynamic Client Registration
    const regRes = await app.request('https://budget.example.com/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Gemini Connected Apps',
        redirect_uris: ['https://gemini.google.com/callback'],
        token_endpoint_auth_method: 'client_secret_post',
      }),
    });
    expect(regRes.status).toBe(201);
    expect(regRes.headers.get('cache-control')).toBe('no-store');
    expect(regRes.headers.get('pragma')).toBe('no-cache');
    const regJson = (await regRes.json()) as {
      client_id: string;
      client_secret: string;
    };
    expect(regJson.client_id.startsWith('dcr_')).toBe(true);
    expect(regJson.client_secret.startsWith('dcs_')).toBe(true);

    // 2. GET /oauth/authorize
    const { verifier, challenge } = pkcePair('super-secret-pkce-verifier-string-1234567890');
    const authUrl = new URL('https://budget.example.com/oauth/authorize');
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', regJson.client_id);
    authUrl.searchParams.set('redirect_uri', 'https://gemini.google.com/callback');
    authUrl.searchParams.set('code_challenge', challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('state', 'xyz-state');

    const getAuthRes = await app.request(authUrl.toString());
    expect(getAuthRes.status).toBe(200);
    const authCsrfCookie = extractCookiePair(getAuthRes, 'bt_oauth_csrf');
    const authHtml = await getAuthRes.text();
    expect(authHtml.indexOf('value="approve"')).toBeLessThan(
      authHtml.indexOf('value="deny"'),
    );
    const csrfToken = extractHiddenInput(authHtml, 'csrf_token');

    // 3. Missing CSRF cookie is rejected with 400
    const missingCookieRes = await app.request('https://budget.example.com/oauth/authorize', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        csrf_token: csrfToken,
        client_id: regJson.client_id,
        redirect_uri: 'https://gemini.google.com/callback',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state: 'xyz-state',
        scope: 'budget:read budget:write',
        resource: '',
        email: 'alice@example.com',
        password: 'CorrectHorseBattery99!',
        decision: 'approve',
      }).toString(),
    });
    expect(missingCookieRes.status).toBe(400);

    // 3b. Invalid password returns 401 inline error and rotates CSRF cookie
    const badLoginBody = new URLSearchParams({
      csrf_token: csrfToken,
      client_id: regJson.client_id,
      redirect_uri: 'https://gemini.google.com/callback',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'xyz-state',
      scope: 'budget:read budget:write',
      resource: '',
      email: 'alice@example.com',
      password: 'WrongPassword!',
      decision: 'approve',
    });
    const badLoginRes = await app.request('https://budget.example.com/oauth/authorize', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie: authCsrfCookie,
      },
      body: badLoginBody.toString(),
    });
    expect(badLoginRes.status).toBe(401);
    const retryCsrfCookie = extractCookiePair(badLoginRes, 'bt_oauth_csrf');
    const retryCsrf = extractHiddenInput(await badLoginRes.text(), 'csrf_token');

    // 4. Valid login redirects with bt_code_
    const goodLoginBody = new URLSearchParams({
      csrf_token: retryCsrf,
      client_id: regJson.client_id,
      redirect_uri: 'https://gemini.google.com/callback',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'xyz-state',
      scope: 'budget:read budget:write',
      resource: '',
      email: 'alice@example.com',
      password: 'CorrectHorseBattery99!',
      decision: 'approve',
    });
    const goodLoginRes = await app.request('https://budget.example.com/oauth/authorize', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie: retryCsrfCookie,
      },
      body: goodLoginBody.toString(),
    });
    expect(goodLoginRes.status).toBe(200);
    const location = extractMetaRefreshUrl(await goodLoginRes.text());
    const redirected = new URL(location);
    const code = redirected.searchParams.get('code')!;
    expect(code.startsWith('bt_code_')).toBe(true);
    expect(redirected.searchParams.get('state')).toBe('xyz-state');

    // Auth code cannot be used as Bearer token
    const codeAsBearer = await app.request('https://budget.example.com/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${code}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(codeAsBearer.status).toBe(401);

    // 5. Wrong PKCE verifier rejected
    const badVerifierRes = await app.request('https://budget.example.com/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'https://gemini.google.com/callback',
        client_id: regJson.client_id,
        client_secret: regJson.client_secret,
        code_verifier: 'wrong-verifier-value',
      }).toString(),
    });
    expect(badVerifierRes.status).toBe(400);

    // 6. Valid token exchange
    const tokenRes = await app.request('https://budget.example.com/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'https://gemini.google.com/callback',
        client_id: regJson.client_id,
        client_secret: regJson.client_secret,
        code_verifier: verifier,
      }).toString(),
    });
    expect(tokenRes.status).toBe(200);
    const tokens = (await tokenRes.json()) as {
      access_token: string;
      refresh_token: string;
      token_type: string;
    };
    expect(tokens.token_type).toBe('Bearer');
    expect(tokens.access_token.startsWith('bt_at_')).toBe(true);
    expect(tokens.refresh_token.startsWith('bt_rt_')).toBe(true);

    // Replaying single-use code fails
    const replayRes = await app.request('https://budget.example.com/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'https://gemini.google.com/callback',
        client_id: regJson.client_id,
        client_secret: regJson.client_secret,
        code_verifier: verifier,
      }).toString(),
    });
    expect(replayRes.status).toBe(400);

    // Refresh token cannot be used as Bearer token on /mcp or /v1/accounts
    const rtOnMcp = await app.request('https://budget.example.com/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${tokens.refresh_token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(rtOnMcp.status).toBe(401);

    const rtOnV1 = await app.request('https://budget.example.com/v1/accounts', {
      headers: { authorization: `Bearer ${tokens.refresh_token}` },
    });
    expect(rtOnV1.status).toBe(401);

    // 7. Refresh token rotation
    const refreshRes = await app.request('https://budget.example.com/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token,
        client_id: regJson.client_id,
        client_secret: regJson.client_secret,
      }).toString(),
    });
    expect(refreshRes.status).toBe(200);
    const rotated = (await refreshRes.json()) as {
      access_token: string;
      refresh_token: string;
    };
    expect(rotated.access_token.startsWith('bt_at_')).toBe(true);

    // 8. MCP initialize + notification + GET/DELETE + tools/list
    const callMcp = (body: unknown) =>
      app.request('https://budget.example.com/mcp', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${rotated.access_token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      });

    const initRes = await callMcp({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'gemini', version: '1.0' },
      },
    });
    expect(initRes.status).toBe(200);
    expect(initRes.headers.get('mcp-protocol-version')).toBe('2025-06-18');
    const initJson = (await initRes.json()) as {
      jsonrpc: string;
      id: number;
      result: { protocolVersion: string; instructions: string };
    };
    expect(initJson).toMatchObject({
      jsonrpc: '2.0',
      id: 1,
      result: { protocolVersion: '2025-06-18' },
    });
    expect(initJson.result.instructions).toContain('NEVER guess');

    const notifRes = await callMcp({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(notifRes.status).toBe(202);

    const authGetMcp = await app.request('https://budget.example.com/mcp', {
      method: 'GET',
      headers: { authorization: `Bearer ${rotated.access_token}` },
    });
    expect(authGetMcp.status).toBe(405);

    const listRes = await callMcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const listJson = (await listRes.json()) as {
      result: { tools: Array<{ name: string }> };
    };
    expect(listJson.result.tools.map((t) => t.name)).toEqual([
      'get_budget_context',
      'log_transaction',
      'list_recent_transactions',
      'get_spending_summary',
      'delete_transaction',
      'pay_obligation',
      'unpay_obligation',
      'record_obligation_advance',
      'pay_credit_card',
      'unpay_credit_card',
      'get_debt_summary',
      'update_monthly_budget',
      'update_transaction',
    ]);

    // 9. Tool calls: get_budget_context, log_transaction (+ idempotency), list, delete, pay/unpay
    const ctxRes = await callMcp({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'get_budget_context', arguments: {} },
    });
    const ctxJson = (await ctxRes.json()) as {
      result: {
        structuredContent: {
          accounts: Array<{ name: string }>;
          obligations: Array<{ name: string; frequency: string; nextDueDate: string | null }>;
        };
      };
    };
    expect(ctxJson.result.structuredContent.accounts.map((a) => a.name)).toContain(
      'Maribank CC',
    );
    expect(ctxJson.result.structuredContent.obligations).toContainEqual(
      expect.objectContaining({
        name: 'Helper',
        frequency: 'BIWEEKLY',
        nextDueDate: '2026-12-12',
      }),
    );

    const logArgs = {
      type: 'EXPENSE',
      amount: 350.5,
      account: 'Maribank CC',
      category: 'Daily Living',
      merchant: 'Starbucks',
      idempotencyKey: 'voice-coffee-1',
    };
    const log1 = await callMcp({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'log_transaction', arguments: logArgs },
    });
    const log1Json = (await log1.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          deduplicated: boolean;
          transaction: { id: string; amountMinor: number };
        };
      };
    };
    expect(log1Json.result.isError).toBeUndefined();
    expect(log1Json.result.structuredContent.deduplicated).toBe(false);
    expect(log1Json.result.structuredContent.transaction.amountMinor).toBe(35050);

    const log2 = await callMcp({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'log_transaction', arguments: logArgs },
    });
    const log2Json = (await log2.json()) as {
      result: { structuredContent: { deduplicated: boolean } };
    };
    expect(log2Json.result.structuredContent.deduplicated).toBe(true);

    const ccBalanceAfter = usersById
      .get('user-mcp-1')!
      .state.accounts.find((a) => a.id === 'acc-maribank-cc')!.balanceMinor;
    expect(ccBalanceAfter).toBe(-35050);

    const recentRes = await callMcp({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'list_recent_transactions',
        arguments: { search: 'starbucks', limit: 5 },
      },
    });
    const recentJson = (await recentRes.json()) as {
      result: { structuredContent: { count: number } };
    };
    expect(recentJson.result.structuredContent.count).toBe(1);

    // Unconfirmed delete_transaction previews impact without mutating balances
    const delPreviewRes = await callMcp({
      jsonrpc: '2.0',
      id: 70,
      method: 'tools/call',
      params: {
        name: 'delete_transaction',
        arguments: {
          transactionId: log1Json.result.structuredContent.transaction.id,
        },
      },
    });
    const delPreviewJson = (await delPreviewRes.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          needsConfirmation?: boolean;
          requiresConfirm?: boolean;
          preview?: { id: string; amountMinor: number };
        };
      };
    };
    expect(delPreviewJson.result.isError).toBe(true);
    expect(delPreviewJson.result.structuredContent.needsConfirmation).toBe(true);
    expect(delPreviewJson.result.structuredContent.requiresConfirm).toBe(true);
    expect(delPreviewJson.result.structuredContent.preview?.id).toBe(
      log1Json.result.structuredContent.transaction.id,
    );
    expect(
      usersById
        .get('user-mcp-1')!
        .state.accounts.find((a) => a.id === 'acc-maribank-cc')!.balanceMinor,
    ).toBe(-35050);

    const delRes = await callMcp({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'delete_transaction',
        arguments: {
          transactionId: log1Json.result.structuredContent.transaction.id,
          confirm: true,
        },
      },
    });
    expect(delRes.status).toBe(200);
    expect(
      usersById
        .get('user-mcp-1')!
        .state.accounts.find((a) => a.id === 'acc-maribank-cc')!.balanceMinor,
    ).toBe(0);

    const payRes = await callMcp({
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: {
        name: 'pay_obligation',
        arguments: { obligation: 'JBL Partybox', paidAt: '2026-11-27' },
      },
    });
    const payJson = (await payRes.json()) as {
      result: {
        structuredContent: {
          obligation: { paidInstallments: number; lastPaidPeriod: string };
        };
      };
    };
    expect(payJson.result.structuredContent.obligation.paidInstallments).toBe(2);
    expect(payJson.result.structuredContent.obligation.lastPaidPeriod).toBe('2026-11');

    // Unconfirmed unpay_obligation returns preview without undoing payment
    const unpayPreviewRes = await callMcp({
      jsonrpc: '2.0',
      id: 90,
      method: 'tools/call',
      params: {
        name: 'unpay_obligation',
        arguments: { obligation: 'JBL Partybox' },
      },
    });
    const unpayPreviewJson = (await unpayPreviewRes.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          needsConfirmation?: boolean;
          preview?: { name: string; lastPaidPeriod: string | null };
        };
      };
    };
    expect(unpayPreviewJson.result.isError).toBe(true);
    expect(unpayPreviewJson.result.structuredContent.needsConfirmation).toBe(true);
    expect(unpayPreviewJson.result.structuredContent.preview?.name).toBe('JBL Partybox');

    const unpayRes = await callMcp({
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: {
        name: 'unpay_obligation',
        arguments: { obligation: 'JBL Partybox', confirm: true },
      },
    });
    const unpayJson = (await unpayRes.json()) as {
      result: {
        structuredContent: {
          obligation: { paidInstallments: number; lastPaidPeriod: string | null };
        };
      };
    };
    expect(unpayJson.result.structuredContent.obligation.paidInstallments).toBe(1);
    expect(unpayJson.result.structuredContent.obligation.lastPaidPeriod).toBeNull();

    // 9b. Advance pay obligation for 2 cycles, then undo back to original state
    const advPayRes = await callMcp({
      jsonrpc: '2.0',
      id: 91,
      method: 'tools/call',
      params: {
        name: 'pay_obligation',
        arguments: {
          obligation: 'JBL Partybox',
          paidAt: '2026-11-27',
          cycles: 2,
          advance: true,
        },
      },
    });
    const advPayJson = (await advPayRes.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          obligation: {
            paidInstallments: number;
            lastPaidPeriod: string;
            isPaidAhead: boolean;
            lastPaidCycles: number;
          };
        };
      };
    };
    expect(advPayJson.result.isError).toBeUndefined();
    expect(advPayJson.result.structuredContent.obligation.paidInstallments).toBe(3);
    expect(advPayJson.result.structuredContent.obligation.lastPaidPeriod).toBe('2026-12');
    expect(advPayJson.result.structuredContent.obligation.isPaidAhead).toBe(true);
    expect(advPayJson.result.structuredContent.obligation.lastPaidCycles).toBe(2);

    const undoAdvRes = await callMcp({
      jsonrpc: '2.0',
      id: 92,
      method: 'tools/call',
      params: {
        name: 'unpay_obligation',
        arguments: { obligation: 'JBL Partybox', confirm: true },
      },
    });
    const undoAdvJson = (await undoAdvRes.json()) as {
      result: {
        structuredContent: {
          obligation: { paidInstallments: number; lastPaidPeriod: string | null };
        };
      };
    };
    expect(undoAdvJson.result.structuredContent.obligation.paidInstallments).toBe(1);
    expect(undoAdvJson.result.structuredContent.obligation.lastPaidPeriod).toBeNull();

    // 9b2. Biweekly obligation can be paid twice in December without advance: true
    const biweeklyPay1Res = await callMcp({
      jsonrpc: '2.0',
      id: 921,
      method: 'tools/call',
      params: {
        name: 'pay_obligation',
        arguments: { obligation: 'Helper', paidAt: '2026-12-12' },
      },
    });
    const biweeklyPay1Json = (await biweeklyPay1Res.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          obligation: {
            frequency: string;
            nextDueDate: string | null;
            lastPaidPeriod: string | null;
          };
        };
      };
    };
    expect(biweeklyPay1Json.result.isError).toBeUndefined();
    expect(biweeklyPay1Json.result.structuredContent.obligation.frequency).toBe('BIWEEKLY');
    expect(biweeklyPay1Json.result.structuredContent.obligation.nextDueDate).toBe(
      '2026-12-26',
    );
    expect(biweeklyPay1Json.result.structuredContent.obligation.lastPaidPeriod).toBe(
      '2026-12',
    );

    const biweeklyPay2Res = await callMcp({
      jsonrpc: '2.0',
      id: 922,
      method: 'tools/call',
      params: {
        name: 'pay_obligation',
        arguments: { obligation: 'Helper', paidAt: '2026-12-26' },
      },
    });
    const biweeklyPay2Json = (await biweeklyPay2Res.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          obligation: {
            frequency: string;
            nextDueDate: string | null;
            lastPaidPeriod: string | null;
          };
        };
      };
    };
    expect(biweeklyPay2Json.result.isError).toBeUndefined();
    expect(biweeklyPay2Json.result.structuredContent.obligation.nextDueDate).toBe(
      '2027-01-09',
    );
    expect(biweeklyPay2Json.result.structuredContent.obligation.lastPaidPeriod).toBe(
      '2026-12',
    );

    // 9b3. Cash advance (bale) tracking on Helper via MCP tools
    const baleRec = usersById.get('user-mcp-1')!;
    baleRec.state = applySyncMutations(baleRec.state, [
      {
        opId: 'op-mcp-reset-helper-bale',
        clientTimestamp: '2026-12-01T12:00:00.000Z',
        type: 'commitment.upsert',
        commitment: {
          id: 'commitment-helper',
          name: 'Helper',
          kind: 'BILL',
          amountMinor: 200000,
          currency: DEFAULT_CURRENCY,
          accountId: 'account-bank',
          categoryId: 'cat-dues',
          frequency: 'BIWEEKLY',
          dueDay: 12,
          nextDueDate: '2026-12-12',
          isAutoPaid: false,
          isActive: true,
          paidInstallments: 0,
          advanceCreditMinor: 0,
        },
      },
      {
        opId: 'op-mcp-seed-bank-bale',
        clientTimestamp: '2026-12-01T12:00:01.000Z',
        type: 'account.setBalance',
        accountId: 'account-bank',
        balanceMinor: 1_000_000,
      },
    ]);

    const adv500Res = await callMcp({
      jsonrpc: '2.0',
      id: 923,
      method: 'tools/call',
      params: {
        name: 'record_obligation_advance',
        arguments: {
          obligation: 'Helper',
          amount: 500,
          occurredAt: '2026-12-05',
        },
      },
    });
    const adv500Json = (await adv500Res.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          obligation: {
            advanceCreditMinor: number;
          };
        };
      };
    };
    expect(adv500Json.result.isError).toBeUndefined();
    expect(adv500Json.result.structuredContent.obligation.advanceCreditMinor).toBe(50000);

    const ctxBaleRes = await callMcp({
      jsonrpc: '2.0',
      id: 924,
      method: 'tools/call',
      params: { name: 'get_budget_context', arguments: {} },
    });
    const ctxBaleJson = (await ctxBaleRes.json()) as {
      result: {
        structuredContent: {
          obligations: Array<{
            name: string;
            advanceCreditMinor: number;
            nextPaymentNetDueMinor: number;
          }>;
        };
      };
    };
    expect(ctxBaleJson.result.structuredContent.obligations).toContainEqual(
      expect.objectContaining({
        name: 'Helper',
        advanceCreditMinor: 50000,
        nextPaymentNetDueMinor: 150000,
      }),
    );

    const payBale1Res = await callMcp({
      jsonrpc: '2.0',
      id: 925,
      method: 'tools/call',
      params: {
        name: 'pay_obligation',
        arguments: { obligation: 'Helper', paidAt: '2026-12-12' },
      },
    });
    const payBale1Json = (await payBale1Res.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          obligation: {
            advanceCreditMinor: number;
            nextDueDate: string | null;
          };
          transaction: {
            amountMinor: number;
          } | null;
        };
      };
    };
    expect(payBale1Json.result.isError).toBeUndefined();
    expect(payBale1Json.result.structuredContent.transaction?.amountMinor).toBe(150000);
    expect(payBale1Json.result.structuredContent.obligation.advanceCreditMinor).toBe(0);
    expect(payBale1Json.result.structuredContent.obligation.nextDueDate).toBe(
      '2026-12-26',
    );

    const adv2500Res = await callMcp({
      jsonrpc: '2.0',
      id: 926,
      method: 'tools/call',
      params: {
        name: 'record_obligation_advance',
        arguments: {
          obligation: 'Helper',
          amount: 2500,
          occurredAt: '2026-12-15',
        },
      },
    });
    const adv2500Json = (await adv2500Res.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          obligation: {
            advanceCreditMinor: number;
          };
        };
      };
    };
    expect(adv2500Json.result.isError).toBeUndefined();
    expect(adv2500Json.result.structuredContent.obligation.advanceCreditMinor).toBe(
      250000,
    );

    const payBale2Res = await callMcp({
      jsonrpc: '2.0',
      id: 927,
      method: 'tools/call',
      params: {
        name: 'pay_obligation',
        arguments: { obligation: 'Helper', paidAt: '2026-12-26' },
      },
    });
    const payBale2Json = (await payBale2Res.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          obligation: {
            advanceCreditMinor: number;
            nextDueDate: string | null;
          };
          transaction: {
            amountMinor: number;
          } | null;
        };
      };
    };
    expect(payBale2Json.result.isError).toBeUndefined();
    expect(payBale2Json.result.structuredContent.transaction).toBeNull();
    expect(payBale2Json.result.structuredContent.obligation.advanceCreditMinor).toBe(50000);
    expect(payBale2Json.result.structuredContent.obligation.nextDueDate).toBe(
      '2027-01-09',
    );

    // 9c. pay_credit_card missing required fields prompts user, then advance-paying updates paidThroughPeriod
    const missingCardRes = await callMcp({
      jsonrpc: '2.0',
      id: 93,
      method: 'tools/call',
      params: {
        name: 'pay_credit_card',
        arguments: { card: '', paymentAccount: '' },
      },
    });
    const missingCardJson = (await missingCardRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: {
          needsUserInput: boolean;
          missingFields: string[];
          availableCreditCards: string[];
        };
      };
    };
    expect(missingCardJson.result.isError).toBe(true);
    expect(missingCardJson.result.structuredContent.needsUserInput).toBe(true);
    expect(missingCardJson.result.structuredContent.missingFields).toEqual([
      'card',
      'paymentAccount',
    ]);
    expect(missingCardJson.result.structuredContent.availableCreditCards).toContain(
      'Maribank CC',
    );

    // Seed swipe balance on Maribank CC and cash on Main Bank for card payment
    const seededRec = usersById.get('user-mcp-1')!;
    seededRec.state = applySyncMutations(seededRec.state, [
      {
        opId: 'op-mcp-seed-bank',
        clientTimestamp: '2026-11-27T10:00:00.000Z',
        type: 'account.setBalance',
        accountId: 'account-bank',
        balanceMinor: 2_000_000,
      },
      {
        opId: 'op-mcp-seed-cc',
        clientTimestamp: '2026-11-27T10:01:00.000Z',
        type: 'account.setBalance',
        accountId: 'acc-maribank-cc',
        balanceMinor: -1_000_000,
      },
    ]);

    const payCardRes = await callMcp({
      jsonrpc: '2.0',
      id: 94,
      method: 'tools/call',
      params: {
        name: 'pay_credit_card',
        arguments: {
          card: 'Maribank CC',
          paymentAccount: 'Main Bank',
          amount: 4000,
          advanceMonths: 2,
          paidAt: '2026-11-27',
        },
      },
    });
    const payCardJson = (await payCardRes.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          creditCard: {
            balanceMinor: number;
            paidThroughPeriod: string;
            isPaidAhead: boolean;
          };
        };
      };
    };
    expect(payCardJson.result.isError).toBeUndefined();
    expect(payCardJson.result.structuredContent.creditCard.balanceMinor).toBe(-600_000);
    expect(payCardJson.result.structuredContent.creditCard.paidThroughPeriod).toBe(
      '2026-12',
    );
    expect(payCardJson.result.structuredContent.creditCard.isPaidAhead).toBe(true);

    // Unconfirmed unpay_credit_card returns preview without reverting payment
    const unpayCardPreviewRes = await callMcp({
      jsonrpc: '2.0',
      id: 950,
      method: 'tools/call',
      params: {
        name: 'unpay_credit_card',
        arguments: { card: 'Maribank CC' },
      },
    });
    const unpayCardPreviewJson = (await unpayCardPreviewRes.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          needsConfirmation?: boolean;
          preview?: { name: string; paidThroughPeriod: string | null };
        };
      };
    };
    expect(unpayCardPreviewJson.result.isError).toBe(true);
    expect(unpayCardPreviewJson.result.structuredContent.needsConfirmation).toBe(true);
    expect(unpayCardPreviewJson.result.structuredContent.preview?.name).toBe('Maribank CC');

    const unpayCardRes = await callMcp({
      jsonrpc: '2.0',
      id: 95,
      method: 'tools/call',
      params: {
        name: 'unpay_credit_card',
        arguments: { card: 'Maribank CC', confirm: true },
      },
    });
    const unpayCardJson = (await unpayCardRes.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          creditCard: {
            balanceMinor: number;
            paidThroughPeriod: string | null;
            isPaidAhead: boolean;
          };
        };
      };
    };
    expect(unpayCardJson.result.isError).toBeUndefined();
    expect(unpayCardJson.result.structuredContent.creditCard.balanceMinor).toBe(
      -1_000_000,
    );
    expect(unpayCardJson.result.structuredContent.creditCard.paidThroughPeriod).toBeNull();
    expect(unpayCardJson.result.structuredContent.creditCard.isPaidAhead).toBe(false);

    // 10. Missing/empty required fields return structured needsUserInput prompts without mutating state
    const missingExpenseRes = await callMcp({
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: {
        name: 'log_transaction',
        arguments: { type: 'EXPENSE', amount: 350, account: '', category: '' },
      },
    });
    const missingExpenseJson = (await missingExpenseRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: {
          needsUserInput: boolean;
          missingFields: string[];
          availableAccounts: string[];
          availableCategories: string[];
        };
      };
    };
    expect(missingExpenseJson.result.isError).toBe(true);
    expect(missingExpenseJson.result.structuredContent.needsUserInput).toBe(true);
    expect(missingExpenseJson.result.structuredContent.missingFields).toEqual([
      'account',
      'category',
    ]);
    expect(missingExpenseJson.result.structuredContent.availableAccounts).toContain(
      'Maribank CC',
    );
    expect(missingExpenseJson.result.structuredContent.availableCategories).toContain(
      'Daily Living',
    );

    const missingTransferRes = await callMcp({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: {
        name: 'log_transaction',
        arguments: { type: 'TRANSFER', amount: 500, account: 'Main Bank' },
      },
    });
    const missingTransferJson = (await missingTransferRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: { needsUserInput: boolean; missingFields: string[] };
      };
    };
    expect(missingTransferJson.result.isError).toBe(true);
    expect(missingTransferJson.result.structuredContent.needsUserInput).toBe(true);
    expect(missingTransferJson.result.structuredContent.missingFields).toEqual([
      'toAccount',
    ]);

    const ambiguousAccountRes = await callMcp({
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: {
        name: 'log_transaction',
        arguments: {
          type: 'EXPENSE',
          amount: 100,
          account: 'a',
          category: 'Daily Living',
        },
      },
    });
    const ambiguousAccountJson = (await ambiguousAccountRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: { needsUserInput: boolean; availableAccounts: string[] };
      };
    };
    expect(ambiguousAccountJson.result.isError).toBe(true);
    expect(ambiguousAccountJson.result.structuredContent.needsUserInput).toBe(true);
    expect(
      ambiguousAccountJson.result.structuredContent.availableAccounts.length,
    ).toBeGreaterThan(1);

    const missingObligationRes = await callMcp({
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/call',
      params: { name: 'pay_obligation', arguments: { obligation: '' } },
    });
    const missingObligationJson = (await missingObligationRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: {
          needsUserInput: boolean;
          missingFields: string[];
          availableObligations: string[];
        };
      };
    };
    expect(missingObligationJson.result.isError).toBe(true);
    expect(missingObligationJson.result.structuredContent.needsUserInput).toBe(true);
    expect(missingObligationJson.result.structuredContent.missingFields).toEqual([
      'obligation',
    ]);
    expect(
      missingObligationJson.result.structuredContent.availableObligations,
    ).toContain('JBL Partybox');

    // Replaying old refresh token fails AND revokes the rotated token family
    const oldRefreshReplay = await app.request('https://budget.example.com/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token,
        client_id: regJson.client_id,
        client_secret: regJson.client_secret,
      }).toString(),
    });
    expect(oldRefreshReplay.status).toBe(400);

    const revokedAfterReplay = await callMcp({
      jsonrpc: '2.0',
      id: 14,
      method: 'tools/call',
      params: { name: 'get_budget_context', arguments: {} },
    });
    expect(revokedAfterReplay.status).toBe(401);
  });

  it('supports static Client ID + Client Secret via HTTP Basic Auth and enforces redirect URI allowlist', async () => {
    const { app, seedUser } = createTestHarness({
      mcpStaticClient: {
        clientId: 'gemini-static-id',
        clientSecret: 'gemini-static-secret',
        redirectUris: ['https://gemini.google.com/callback'],
      },
    });
    await seedUser();

    const { verifier, challenge } = pkcePair('static-client-pkce-verifier-0123456789abcdefgh');
    const badRedirectUrl = new URL('https://budget.example.com/oauth/authorize');
    badRedirectUrl.searchParams.set('response_type', 'code');
    badRedirectUrl.searchParams.set('client_id', 'gemini-static-id');
    badRedirectUrl.searchParams.set('redirect_uri', 'https://evil.example.com/cb');
    badRedirectUrl.searchParams.set('code_challenge', challenge);
    badRedirectUrl.searchParams.set('code_challenge_method', 'S256');
    const badRedirectRes = await app.request(badRedirectUrl.toString());
    expect(badRedirectRes.status).toBe(400);

    const authUrl = new URL('https://budget.example.com/oauth/authorize');
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', 'gemini-static-id');
    authUrl.searchParams.set('redirect_uri', 'https://gemini.google.com/callback');
    authUrl.searchParams.set('code_challenge', challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('state', 'static-state');

    const getRes = await app.request(authUrl.toString());
    expect(getRes.status).toBe(200);
    const csrfCookie = extractCookiePair(getRes, 'bt_oauth_csrf');
    const csrfToken = extractHiddenInput(await getRes.text(), 'csrf_token');

    const postRes = await app.request('https://budget.example.com/oauth/authorize', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie: csrfCookie,
      },
      body: new URLSearchParams({
        csrf_token: csrfToken,
        client_id: 'gemini-static-id',
        redirect_uri: 'https://gemini.google.com/callback',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state: 'static-state',
        scope: 'budget:read budget:write',
        resource: '',
        email: 'alice@example.com',
        password: 'CorrectHorseBattery99!',
        decision: 'approve',
      }).toString(),
    });
    expect(postRes.status).toBe(200);
    const code = new URL(extractMetaRefreshUrl(await postRes.text())).searchParams.get(
      'code',
    )!;

    const basicHeader = `Basic ${Buffer.from('gemini-static-id:gemini-static-secret').toString('base64')}`;
    const tokenRes = await app.request('https://budget.example.com/oauth/token', {
      method: 'POST',
      headers: {
        authorization: basicHeader,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'https://gemini.google.com/callback',
        code_verifier: verifier,
      }).toString(),
    });
    expect(tokenRes.status).toBe(200);
    const tokens = (await tokenRes.json()) as { access_token: string };
    expect(tokens.access_token.startsWith('bt_at_')).toBe(true);
  });

  it('fails closed when static client has an empty redirect URI allowlist', async () => {
    const { app, seedUser } = createTestHarness({
      mcpStaticClient: {
        clientId: 'gemini-static-id',
        clientSecret: 'gemini-static-secret',
        redirectUris: [],
      },
    });
    await seedUser();

    const { challenge } = pkcePair('empty-allowlist-pkce-verifier-0123456789abcd');
    const authUrl = new URL('https://budget.example.com/oauth/authorize');
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', 'gemini-static-id');
    authUrl.searchParams.set('redirect_uri', 'https://gemini.google.com/callback');
    authUrl.searchParams.set('code_challenge', challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');

    const res = await app.request(authUrl.toString());
    expect(res.status).toBe(400);
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  });

  it('enforces /v1 vs /mcp token isolation, read-only scopes across refresh, atomic replay protection, no-store headers, and origin override', async () => {
    const { app, seedUser } = createTestHarness({
      publicApiOrigin: 'https://canonical.example.com',
    });
    await seedUser();

    // Spoofed x-forwarded-host must be ignored when publicApiOrigin is configured
    const metaRes = await app.request(
      'https://canonical.example.com/.well-known/oauth-protected-resource',
      {
        headers: {
          'x-forwarded-host': 'evil.example.com',
          'x-forwarded-proto': 'https',
        },
      },
    );
    expect(metaRes.status).toBe(200);
    expect(await metaRes.json()).toMatchObject({
      resource: 'https://canonical.example.com/mcp',
      authorization_servers: ['https://canonical.example.com'],
    });

    const unauthMcp = await app.request('https://canonical.example.com/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-host': 'evil.example.com',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    expect(unauthMcp.status).toBe(401);
    expect(unauthMcp.headers.get('cache-control')).toBe('private, no-store');
    expect(unauthMcp.headers.get('www-authenticate')).toContain(
      'https://canonical.example.com/.well-known/oauth-protected-resource',
    );

    // Regular app session token must NOT be accepted on /mcp
    const loginRes = await app.request('https://canonical.example.com/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.com',
        password: 'CorrectHorseBattery99!',
      }),
    });
    expect(loginRes.status).toBe(200);
    const appSession = (await loginRes.json()) as { token: string };
    const appTokenOnMcp = await app.request('https://canonical.example.com/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${appSession.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(appTokenOnMcp.status).toBe(401);

    // Register DCR client and authorize read-only scope
    const regRes = await app.request('https://canonical.example.com/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Read Only Client',
        redirect_uris: ['https://gemini.google.com/callback'],
        token_endpoint_auth_method: 'client_secret_post',
      }),
    });
    const regJson = (await regRes.json()) as {
      client_id: string;
      client_secret: string;
    };

    const { verifier, challenge } = pkcePair('readonly-pkce-verifier-0123456789abcdefghijk');
    const authUrl = new URL('https://canonical.example.com/oauth/authorize');
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', regJson.client_id);
    authUrl.searchParams.set('redirect_uri', 'https://gemini.google.com/callback');
    authUrl.searchParams.set('code_challenge', challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('scope', 'budget:read');
    const getAuthRes = await app.request(authUrl.toString());
    expect(getAuthRes.status).toBe(200);
    expect(getAuthRes.headers.get('content-security-policy')).toContain(
      "default-src 'none'",
    );
    const readOnlyAuthHtml = await getAuthRes.text();
    const readOnlyCsrfCookie = extractCookiePair(getAuthRes, 'bt_oauth_csrf');
    expect(readOnlyAuthHtml).toContain('read-only access');
    expect(readOnlyAuthHtml).not.toContain('Delete transactions');
    const csrfToken = extractHiddenInput(readOnlyAuthHtml, 'csrf_token');

    const approveRes = await app.request('https://canonical.example.com/oauth/authorize', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie: readOnlyCsrfCookie,
      },
      body: new URLSearchParams({
        csrf_token: csrfToken,
        client_id: regJson.client_id,
        redirect_uri: 'https://gemini.google.com/callback',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state: '',
        scope: 'budget:read',
        resource: '',
        email: 'alice@example.com',
        password: 'CorrectHorseBattery99!',
        decision: 'approve',
      }).toString(),
    });
    expect(approveRes.status).toBe(200);
    const code = new URL(extractMetaRefreshUrl(await approveRes.text())).searchParams.get(
      'code',
    )!;

    // Concurrent code replay: exactly one 200, one 400
    const exchangeBody = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'https://gemini.google.com/callback',
      client_id: regJson.client_id,
      client_secret: regJson.client_secret,
      code_verifier: verifier,
    }).toString();
    const [ex1, ex2] = await Promise.all([
      app.request('https://canonical.example.com/oauth/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: exchangeBody,
      }),
      app.request('https://canonical.example.com/oauth/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: exchangeBody,
      }),
    ]);
    expect([ex1.status, ex2.status].sort()).toEqual([200, 400]);
    const okExchange = ex1.status === 200 ? ex1 : ex2;
    const tokens = (await okExchange.json()) as {
      access_token: string;
      refresh_token: string;
      scope: string;
    };
    expect(tokens.scope).toBe('budget:read');

    // OAuth bt_at_ token must NOT work on /v1/* endpoints
    for (const [method, path, body] of [
      ['GET', '/v1/accounts', undefined],
      ['GET', '/v1/sync', undefined],
      [
        'POST',
        '/v1/auth/change-password',
        JSON.stringify({
          currentPassword: 'CorrectHorseBattery99!',
          newPassword: 'AnotherStrongPassword99!',
        }),
      ],
    ] as const) {
      const res = await app.request(`https://canonical.example.com${path}`, {
        method,
        headers: {
          authorization: `Bearer ${tokens.access_token}`,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        ...(body ? { body } : {}),
      });
      expect(res.status).toBe(401);
    }

    // Single refresh succeeds and keeps read-only scope (family reuse tested after tool checks)
    const refreshBody = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token,
      client_id: regJson.client_id,
      client_secret: regJson.client_secret,
    }).toString();
    const refreshRes = await app.request('https://canonical.example.com/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: refreshBody,
    });
    expect(refreshRes.status).toBe(200);
    const rotated = (await refreshRes.json()) as {
      access_token: string;
      scope: string;
    };
    expect(rotated.scope).toBe('budget:read');

    // tools/list filters down to read-only tools only
    const filteredListRes = await app.request('https://canonical.example.com/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rotated.access_token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'tools/list' }),
    });
    const filteredListJson = (await filteredListRes.json()) as {
      result: { tools: Array<{ name: string }> };
    };
    expect(filteredListJson.result.tools.map((t) => t.name)).toEqual([
      'get_budget_context',
      'list_recent_transactions',
      'get_spending_summary',
      'get_debt_summary',
    ]);

    // Read tool succeeds, write tools fail with insufficient_scope
    const readRes = await app.request('https://canonical.example.com/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rotated.access_token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_budget_context', arguments: {} },
      }),
    });
    expect(readRes.status).toBe(200);
    expect(readRes.headers.get('cache-control')).toBe('private, no-store');
    const readJson = (await readRes.json()) as { result: { isError?: boolean } };
    expect(readJson.result.isError).toBeUndefined();

    const listTxRes = await app.request('https://canonical.example.com/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rotated.access_token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'list_recent_transactions', arguments: {} },
      }),
    });
    const listTxJson = (await listTxRes.json()) as { result: { isError?: boolean } };
    expect(listTxJson.result.isError).toBeUndefined();

    const writeRes = await app.request('https://canonical.example.com/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rotated.access_token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'log_transaction',
          arguments: {
            type: 'EXPENSE',
            amount: 100,
            account: 'Main Bank',
            category: 'Daily Living',
          },
        },
      }),
    });
    const writeJson = (await writeRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: { code: string; requiredScope: string };
      };
    };
    expect(writeJson.result.isError).toBe(true);
    expect(writeJson.result.structuredContent.code).toBe('insufficient_scope');
    expect(writeJson.result.structuredContent.requiredScope).toBe('budget:write');

    const delRes = await app.request('https://canonical.example.com/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rotated.access_token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'delete_transaction', arguments: { transactionId: 'tx-1' } },
      }),
    });
    const delJson = (await delRes.json()) as {
      result: { isError: boolean; structuredContent: { code: string } };
    };
    expect(delJson.result.isError).toBe(true);
    expect(delJson.result.structuredContent.code).toBe('insufficient_scope');

    // Replaying the already-rotated refresh token revokes the entire token family
    const reuseRes = await app.request('https://canonical.example.com/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: refreshBody,
    });
    expect(reuseRes.status).toBe(400);

    const revokedAccessRes = await app.request('https://canonical.example.com/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rotated.access_token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'get_budget_context', arguments: {} },
      }),
    });
    expect(revokedAccessRes.status).toBe(401);
  });

  it('accepts previous OAuth signing secret during key rotation', async () => {
    const oldSecret = 'old-mcp-oauth-signing-secret-0123456789abcdef';
    const newSecret = 'new-mcp-oauth-signing-secret-fedcba9876543210';

    const sessions = new Map<
      string,
      { sessionId: string; userId: string; expiresAt: Date; revokedAt: Date | null }
    >();
    const passwordHash = await hashPassword('CorrectHorseBattery99!');
    const aliceUser: AuthUser = {
      id: 'user-rot-1',
      email: 'alice@example.com',
      name: 'Alice',
      createdAt: new Date().toISOString(),
    };
    const sharedAuthRepo: AuthRepository = {
      async findUserByEmail(email) {
        return email === 'alice@example.com'
          ? { user: aliceUser, passwordHash }
          : null;
      },
      async findUserById() {
        return null;
      },
      async createUserWithSessionAndState() {
        return aliceUser;
      },
      async createSession(params) {
        sessions.set(params.tokenHash, {
          sessionId: params.sessionId,
          userId: params.userId,
          expiresAt: params.expiresAt,
          revokedAt: null,
        });
      },
      async verifySessionTokenHash(tokenHash) {
        const s = sessions.get(tokenHash);
        if (!s || s.revokedAt || s.expiresAt <= new Date()) return null;
        return { sessionId: s.sessionId, user: aliceUser };
      },
      async consumeSessionTokenHash(tokenHash) {
        const s = sessions.get(tokenHash);
        if (!s || s.revokedAt || s.expiresAt <= new Date()) return null;
        s.revokedAt = new Date();
        return { sessionId: s.sessionId, user: aliceUser };
      },
      async findSessionOwnerByTokenHash(tokenHash) {
        const s = sessions.get(tokenHash);
        if (!s) return null;
        return {
          sessionId: s.sessionId,
          userId: s.userId,
          revokedAt: s.revokedAt ?? null,
        };
      },
      async revokeSessionsByIdPrefix(userId, sessionIdPrefix) {
        for (const s of sessions.values()) {
          if (
            s.userId === userId &&
            s.sessionId.startsWith(sessionIdPrefix) &&
            !s.revokedAt
          ) {
            s.revokedAt = new Date();
          }
        }
      },
      async revokeSession() {},
      async updatePasswordAndRevokeOtherSessions() {
        return false;
      },
      async updatePasswordHash() {},
    };
    const emptySyncRepo: SyncRepository = {
      async getUserRevision() {
        return 1;
      },
      async pullState() {
        return { revision: 1, state: createInitialSyncDataState() };
      },
      async pushMutations() {
        throw new AppError('INTERNAL_ERROR', 'Not implemented');
      },
    };
    const emptyTxRepo: TransactionsRepository = {
      async listTransactions() {
        return { transactions: [], total: 0, revision: 1 };
      },
      async getTransactionById() {
        return null;
      },
      async createTransaction() {
        throw new AppError('INTERNAL_ERROR', 'Not implemented');
      },
      async updateTransaction() {
        return null;
      },
      async deleteTransactionById() {
        return null;
      },
      async clearAllTransactions() {
        return { clearedCount: 0, revision: 1 };
      },
    };

    const oldApp = createApp({
      authRepo: sharedAuthRepo,
      syncRepo: emptySyncRepo,
      transactionsRepo: emptyTxRepo,
      disableRateLimit: true,
      mcpOAuthSecret: oldSecret,
    });

    const regRes = await oldApp.request('https://budget.example.com/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Rotation Client',
        redirect_uris: ['https://gemini.google.com/callback'],
        token_endpoint_auth_method: 'client_secret_post',
      }),
    });
    const regJson = (await regRes.json()) as {
      client_id: string;
      client_secret: string;
    };
    const { verifier, challenge } = pkcePair('rotation-pkce-verifier-0123456789abcdefghijk');
    const authUrl = new URL('https://budget.example.com/oauth/authorize');
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', regJson.client_id);
    authUrl.searchParams.set('redirect_uri', 'https://gemini.google.com/callback');
    authUrl.searchParams.set('code_challenge', challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    const getAuthRes = await oldApp.request(authUrl.toString());
    const oldCsrfCookie = extractCookiePair(getAuthRes, 'bt_oauth_csrf');
    const csrfToken = extractHiddenInput(await getAuthRes.text(), 'csrf_token');
    const approveRes = await oldApp.request('https://budget.example.com/oauth/authorize', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie: oldCsrfCookie,
      },
      body: new URLSearchParams({
        csrf_token: csrfToken,
        client_id: regJson.client_id,
        redirect_uri: 'https://gemini.google.com/callback',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state: '',
        scope: 'budget:read budget:write',
        resource: '',
        email: 'alice@example.com',
        password: 'CorrectHorseBattery99!',
        decision: 'approve',
      }).toString(),
    });
    const code = new URL(extractMetaRefreshUrl(await approveRes.text())).searchParams.get(
      'code',
    )!;
    const tokenRes = await oldApp.request('https://budget.example.com/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'https://gemini.google.com/callback',
        client_id: regJson.client_id,
        client_secret: regJson.client_secret,
        code_verifier: verifier,
      }).toString(),
    });
    const oldTokens = (await tokenRes.json()) as {
      access_token: string;
      refresh_token: string;
    };

    // Rotate signing secret with oldSecret kept as previous
    const rotatedApp = createApp({
      authRepo: sharedAuthRepo,
      syncRepo: emptySyncRepo,
      transactionsRepo: emptyTxRepo,
      disableRateLimit: true,
      mcpOAuthSecret: newSecret,
      mcpOAuthPreviousSecret: oldSecret,
    });

    const refreshRes = await rotatedApp.request('https://budget.example.com/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: oldTokens.refresh_token,
        client_id: regJson.client_id,
        client_secret: regJson.client_secret,
      }).toString(),
    });
    expect(refreshRes.status).toBe(200);
    const refreshed = (await refreshRes.json()) as { access_token: string };
    expect(refreshed.access_token.startsWith('bt_at_')).toBe(true);
  });

  it('does not revoke active family sessions on expired unrevoked refresh token, and hides read hints for write-only tokens', async () => {
    const aliceUser = {
      id: 'alice-exp',
      email: 'alice@example.com',
      name: 'Alice',
      createdAt: '2026-11-01T00:00:00.000Z',
    };
    const aliceHash = await hashPassword('CorrectHorseBattery99!');
    const sessions = new Map<
      string,
      { sessionId: string; userId: string; expiresAt: Date; revokedAt: Date | null }
    >();
    const revokedPrefixes: string[] = [];
    const authRepo: AuthRepository = {
      async findUserByEmail(email) {
        return email === aliceUser.email
          ? { user: aliceUser, passwordHash: aliceHash }
          : null;
      },
      async findUserById(id) {
        return id === aliceUser.id
          ? { user: aliceUser, passwordHash: aliceHash }
          : null;
      },
      async createUserWithSessionAndState() {
        return aliceUser;
      },
      async createSession({ sessionId, userId, tokenHash, expiresAt }) {
        sessions.set(tokenHash, {
          sessionId,
          userId,
          expiresAt,
          revokedAt: null,
        });
      },
      async verifySessionTokenHash(tokenHash) {
        const s = sessions.get(tokenHash);
        if (!s || s.revokedAt || s.expiresAt <= new Date()) return null;
        return { sessionId: s.sessionId, user: aliceUser };
      },
      async consumeSessionTokenHash(tokenHash) {
        const s = sessions.get(tokenHash);
        if (!s || s.revokedAt || s.expiresAt <= new Date()) return null;
        s.revokedAt = new Date();
        return { sessionId: s.sessionId, user: aliceUser };
      },
      async findSessionOwnerByTokenHash(tokenHash) {
        const s = sessions.get(tokenHash);
        if (!s) return null;
        return {
          sessionId: s.sessionId,
          userId: s.userId,
          revokedAt: s.revokedAt,
        };
      },
      async revokeSessionsByIdPrefix(userId, sessionIdPrefix) {
        revokedPrefixes.push(sessionIdPrefix);
        for (const s of sessions.values()) {
          if (
            s.userId === userId &&
            s.sessionId.startsWith(sessionIdPrefix) &&
            !s.revokedAt
          ) {
            s.revokedAt = new Date();
          }
        }
      },
      async revokeSession() {},
      async updatePasswordAndRevokeOtherSessions() {
        return false;
      },
      async updatePasswordHash() {},
    };
    const state = createInitialSyncDataState();
    state.accounts.push({
      id: 'acc-secret',
      name: 'Secret Checking',
      accountType: 'BANK',
      icon: '🏦',
      color: '#1B4332',
      currency: 'PHP',
      balanceMinor: 123456,
    });
    state.recurringCommitments.push({
      id: 'rc-secret',
      name: 'Secret Loan',
      kind: 'LOAN',
      amountMinor: 50000,
      currency: 'PHP',
      accountId: 'acc-secret',
      categoryId: 'cat-food',
      frequency: 'MONTHLY',
      dueDay: 15,
      isAutoPaid: false,
      isActive: true,
      paidInstallments: 0,
      advanceCreditMinor: 0,
    });
    const syncRepo: SyncRepository = {
      async getUserRevision() {
        return 1;
      },
      async pullState() {
        return { revision: 1, state };
      },
      async pushMutations() {
        throw new AppError('INTERNAL_ERROR', 'Not implemented');
      },
    };
    const txRepo: TransactionsRepository = {
      async listTransactions() {
        return { transactions: [], total: 0, revision: 1 };
      },
      async getTransactionById() {
        return null;
      },
      async createTransaction() {
        throw new Error('unused');
      },
      async updateTransaction() {
        return null;
      },
      async deleteTransactionById() {
        return null;
      },
      async clearAllTransactions() {
        return { clearedCount: 0, revision: 1 };
      },
    };

    const app = createApp({
      authRepo,
      syncRepo,
      transactionsRepo: txRepo,
      disableRateLimit: true,
      mcpOAuthSecret: 'secret-for-write-only-and-expiry-tests-123456',
    });

    const regRes = await app.request('https://budget.example.com/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        redirect_uris: ['https://gemini.google.com/callback'],
        client_name: 'WriteOnly Client',
      }),
    });
    const regJson = (await regRes.json()) as {
      client_id: string;
      client_secret: string;
    };
    const { verifier, challenge } = pkcePair(
      'write-only-and-expiry-verifier-0123456789abcdefghijk',
    );
    const authUrl = new URL('https://budget.example.com/oauth/authorize');
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', regJson.client_id);
    authUrl.searchParams.set('redirect_uri', 'https://gemini.google.com/callback');
    authUrl.searchParams.set('code_challenge', challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('scope', 'budget:write');
    const getAuthRes = await app.request(authUrl.toString());
    const csrfCookie = extractCookiePair(getAuthRes, 'bt_oauth_csrf');
    const csrfToken = extractHiddenInput(await getAuthRes.text(), 'csrf_token');
    const approveRes = await app.request('https://budget.example.com/oauth/authorize', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie: csrfCookie,
      },
      body: new URLSearchParams({
        csrf_token: csrfToken,
        client_id: regJson.client_id,
        redirect_uri: 'https://gemini.google.com/callback',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state: '',
        scope: 'budget:write',
        resource: '',
        email: 'alice@example.com',
        password: 'CorrectHorseBattery99!',
        decision: 'approve',
      }).toString(),
    });
    const code = new URL(extractMetaRefreshUrl(await approveRes.text())).searchParams.get(
      'code',
    )!;
    const tokenRes = await app.request('https://budget.example.com/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'https://gemini.google.com/callback',
        client_id: regJson.client_id,
        client_secret: regJson.client_secret,
        code_verifier: verifier,
      }).toString(),
    });
    const tokens = (await tokenRes.json()) as {
      access_token: string;
      refresh_token: string;
    };

    // Write-only token calling log_transaction / pay_obligation with missing fields must not leak read hints
    const missingTxRes = await app.request('https://budget.example.com/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'log_transaction', arguments: { type: 'EXPENSE' } },
      }),
    });
    const missingTxJson = (await missingTxRes.json()) as {
      result: { isError: boolean; structuredContent: Record<string, unknown> };
    };
    expect(missingTxJson.result.isError).toBe(true);
    expect(missingTxJson.result.structuredContent.availableAccounts).toBeUndefined();
    expect(
      missingTxJson.result.structuredContent.availableCategories,
    ).toBeUndefined();

    const missingPayRes = await app.request('https://budget.example.com/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'pay_obligation', arguments: {} },
      }),
    });
    const missingPayJson = (await missingPayRes.json()) as {
      result: { isError: boolean; structuredContent: Record<string, unknown> };
    };
    expect(missingPayJson.result.isError).toBe(true);
    expect(
      missingPayJson.result.structuredContent.availableObligations,
    ).toBeUndefined();

    // Verify all other write tools omit catalog hints on missing fields and non-matching probes
    for (const [id, name, args] of [
      [3, 'unpay_obligation', {}],
      [4, 'record_obligation_advance', {}],
      [5, 'pay_credit_card', {}],
      [6, 'unpay_credit_card', {}],
    ] as const) {
      const res = await app.request('https://budget.example.com/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${tokens.access_token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id,
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      });
      const json = (await res.json()) as {
        result: {
          isError: boolean;
          content: Array<{ text: string }>;
          structuredContent: Record<string, unknown>;
        };
      };
      expect(json.result.isError).toBe(true);
      expect(json.result.structuredContent.paidObligations).toBeUndefined();
      expect(json.result.structuredContent.availableObligations).toBeUndefined();
      expect(json.result.structuredContent.availableCreditCards).toBeUndefined();
      expect(
        json.result.structuredContent.availablePaymentAccounts,
      ).toBeUndefined();
    }

    const probeRes = await app.request('https://budget.example.com/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'log_transaction',
          arguments: {
            type: 'EXPENSE',
            amount: 100,
            account: '__probe__',
            category: 'Food',
          },
        },
      }),
    });
    const probeJson = (await probeRes.json()) as {
      result: {
        isError: boolean;
        content: Array<{ text: string }>;
        structuredContent: Record<string, unknown>;
      };
    };
    expect(probeJson.result.isError).toBe(true);
    expect(probeJson.result.content[0]?.text ?? '').not.toContain(
      'Secret Checking',
    );
    expect(probeJson.result.structuredContent.availableAccounts).toBeUndefined();

    // Expire the refresh token WITHOUT revoking it — family must NOT be revoked
    const rtHash = hashSessionToken(tokens.refresh_token);
    const rtSession = sessions.get(rtHash)!;
    rtSession.expiresAt = new Date(Date.now() - 1000);
    rtSession.revokedAt = null;

    const expiredRefreshRes = await app.request(
      'https://budget.example.com/oauth/token',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: tokens.refresh_token,
          client_id: regJson.client_id,
          client_secret: regJson.client_secret,
        }).toString(),
      },
    );
    expect(expiredRefreshRes.status).toBe(400);
    expect(revokedPrefixes).toEqual([]);

    const atHash = hashSessionToken(tokens.access_token);
    expect(sessions.get(atHash)?.revokedAt).toBeNull();

    // Now mark the RT revoked — replaying it MUST revoke the family
    rtSession.revokedAt = new Date();
    const replayedRefreshRes = await app.request(
      'https://budget.example.com/oauth/token',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: tokens.refresh_token,
          client_id: regJson.client_id,
          client_secret: regJson.client_secret,
        }).toString(),
      },
    );
    expect(replayedRefreshRes.status).toBe(400);
    expect(revokedPrefixes.length).toBe(1);
    expect(sessions.get(atHash)?.revokedAt).not.toBeNull();
  });

  it('computes get_spending_summary accurately and blocks write-only access and unconfirmed destructive leaks', async () => {
    const state = createInitialSyncDataState();
    state.accounts = [
      {
        id: 'acc-cash',
        name: 'Cash Wallet',
        accountType: 'CASH',
        icon: 'wallet',
        color: '#10b981',
        currency: 'PHP',
        balanceMinor: 500_000,
      },
      {
        id: 'acc-card',
        name: 'Secret Card',
        accountType: 'CREDIT_CARD',
        icon: 'creditCard',
        color: '#ef4444',
        currency: 'PHP',
        balanceMinor: -120_000,
        paidThroughPeriod: '2026-11',
      },
    ];
    state.categories = [
      {
        id: 'cat-food',
        name: 'Food',
        type: 'EXPENSE',
        icon: '🍔',
        color: '#ef4444',
        usageCount: 0,
        defaultOrder: 0,
        isCustom: false,
      },
      {
        id: 'cat-salary',
        name: 'Salary',
        type: 'INCOME',
        icon: '💼',
        color: '#10b981',
        usageCount: 0,
        defaultOrder: 1,
        isCustom: false,
      },
    ];
    state.smartDefaults = {
      ...state.smartDefaults,
      monthlyBudgetMinor: 100_000,
    };
    state.transactions = [
      {
        id: 'tx-nov-1',
        type: 'EXPENSE',
        amountMinor: 40_000,
        currency: 'PHP',
        accountId: 'acc-cash',
        categoryId: 'cat-food',
        merchant: 'Jollibee',
        occurredAt: '2026-11-10T12:00:00.000Z',
        createdAt: '2026-11-10T12:00:00.000Z',
      },
      {
        id: 'tx-nov-2',
        type: 'EXPENSE',
        amountMinor: 80_000,
        currency: 'PHP',
        accountId: 'acc-card',
        categoryId: 'cat-food',
        merchant: 'jollibee',
        occurredAt: '2026-11-20T12:00:00.000Z',
        createdAt: '2026-11-20T12:00:00.000Z',
      },
      {
        id: 'tx-nov-inc',
        type: 'INCOME',
        amountMinor: 300_000,
        currency: 'PHP',
        accountId: 'acc-cash',
        categoryId: 'cat-salary',
        merchant: 'Employer',
        occurredAt: '2026-11-15T12:00:00.000Z',
        createdAt: '2026-11-15T12:00:00.000Z',
      },
      {
        id: 'tx-oct-1',
        type: 'EXPENSE',
        amountMinor: 25_000,
        currency: 'PHP',
        accountId: 'acc-cash',
        categoryId: 'cat-food',
        merchant: 'Cafe',
        occurredAt: '2026-10-05T12:00:00.000Z',
        createdAt: '2026-10-05T12:00:00.000Z',
      },
    ];

    const syncRepo = {
      pullState: vi.fn(async () => ({ revision: 3, state })),
      pushMutations: vi.fn(),
    } as unknown as SyncRepository;
    const transactionsRepo = {
      deleteTransactionById: vi.fn(),
    } as unknown as TransactionsRepository;
    const fixedNow = () => new Date('2026-11-27T12:00:00.000Z');

    // Default current month summary (2026-11)
    const novRes = await executeMcpTool(
      'get_spending_summary',
      {},
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:read'], now: fixedNow },
    );
    expect(novRes.isError).toBeUndefined();
    const nov = novRes.structuredContent as {
      period: string;
      totals: { expenseMinor: number; incomeMinor: number; netCashflowMinor: number; expenseCount: number };
      monthlyBudget: { budgetMinor: number; remainingMinor: number; isOverBudget: boolean; utilizationPercent: number };
      byCategory: Array<{ name: string; amountMinor: number; percentage: number }>;
      byAccount: Array<{ name: string; amountMinor: number }>;
      topMerchants: Array<{ merchant: string; amountMinor: number; transactionCount: number }>;
    };
    expect(nov.period).toBe('2026-11');
    expect(nov.totals.expenseMinor).toBe(120_000);
    expect(nov.totals.incomeMinor).toBe(300_000);
    expect(nov.totals.netCashflowMinor).toBe(180_000);
    expect(nov.totals.expenseCount).toBe(2);
    expect(nov.monthlyBudget).toMatchObject({
      budgetMinor: 100_000,
      remainingMinor: -20_000,
      isOverBudget: true,
      utilizationPercent: 120,
    });
    expect(nov.byCategory).toHaveLength(1);
    expect(nov.byCategory[0]?.amountMinor).toBe(120_000);
    expect(nov.topMerchants).toHaveLength(1);
    expect(nov.topMerchants[0]?.amountMinor).toBe(120_000);
    expect(nov.topMerchants[0]?.transactionCount).toBe(2);

    // Explicit period (2026-10)
    const octRes = await executeMcpTool(
      'get_spending_summary',
      { period: '2026-10' },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:read'], now: fixedNow },
    );
    expect((octRes.structuredContent as { totals: { expenseMinor: number } }).totals.expenseMinor).toBe(25_000);

    // Custom date range + account filter (omits monthlyBudget)
    const rangeRes = await executeMcpTool(
      'get_spending_summary',
      { from: '2026-10-01', to: '2026-11-12', account: 'Cash Wallet' },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:read'], now: fixedNow },
    );
    const range = rangeRes.structuredContent as {
      totals: { expenseMinor: number };
      monthlyBudget?: unknown;
      accountFilter: string;
    };
    expect(range.totals.expenseMinor).toBe(65_000);
    expect(range.accountFilter).toBe('Cash Wallet');
    expect(range.monthlyBudget).toBeUndefined();

    // Only `to` provided returns from: null (no synthetic 0000-01-01)
    const toOnlyRes = await executeMcpTool(
      'get_spending_summary',
      { to: '2026-10-31' },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:read'], now: fixedNow },
    );
    expect((toOnlyRes.structuredContent as { from: string | null }).from).toBeNull();
    expect((toOnlyRes.structuredContent as { totals: { expenseMinor: number } }).totals.expenseMinor).toBe(25_000);

    // Non-boolean confirm reports invalidFields: ['confirm']
    const badConfirmRes = await executeMcpTool(
      'delete_transaction',
      { transactionId: 'tx-nov-1', confirm: 'yes' },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:read', 'budget:write'], now: fixedNow },
    );
    expect(badConfirmRes.isError).toBe(true);
    expect(badConfirmRes.structuredContent?.invalidFields).toEqual(['confirm']);

    // Invalid range rejected
    const badRangeRes = await executeMcpTool(
      'get_spending_summary',
      { from: '2026-11-20', to: '2026-11-01' },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:read'], now: fixedNow },
    );
    expect(badRangeRes.isError).toBe(true);

    // Write-only token is denied get_spending_summary
    const writeOnlySummary = await executeMcpTool(
      'get_spending_summary',
      {},
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:write'], now: fixedNow },
    );
    expect(writeOnlySummary.isError).toBe(true);
    expect(writeOnlySummary.structuredContent?.code).toBe('insufficient_scope');

    // Write-only token unconfirmed destructive calls return needsConfirmation WITHOUT querying state or leaking existence
    vi.mocked(syncRepo.pullState).mockClear();
    for (const [toolName, toolArgs] of [
      ['delete_transaction', { transactionId: 'tx-nov-1' }],
      ['unpay_obligation', { obligation: 'Secret Rent' }],
      ['unpay_credit_card', { card: 'Secret Card' }],
    ] as const) {
      const res = await executeMcpTool(toolName, toolArgs, {
        userId: 'u-1',
        syncRepo,
        transactionsRepo,
        scopes: ['budget:write'],
        now: fixedNow,
      });
      expect(res.isError).toBe(true);
      expect(res.structuredContent?.needsConfirmation).toBe(true);
      expect(res.structuredContent?.preview).toBeUndefined();
      expect(res.content[0]?.text ?? '').not.toContain('Jollibee');
      expect(res.content[0]?.text ?? '').not.toContain('400.00');
    }
    expect(syncRepo.pullState).not.toHaveBeenCalled();
    expect(transactionsRepo.deleteTransactionById).not.toHaveBeenCalled();
  });

  it('supports get_debt_summary, update_monthly_budget, update_transaction, and MoM + category caps in get_spending_summary', async () => {
    let state = createInitialSyncDataState(new Date('2026-11-27T12:00:00.000Z'));
    let revision = 4;
    state.accounts = [
      {
        id: 'acc-cash',
        name: 'Cash Wallet',
        accountType: 'CASH',
        icon: 'wallet',
        color: '#10b981',
        currency: 'PHP',
        balanceMinor: 500_000,
      },
      {
        id: 'acc-cc',
        name: 'Main Card',
        accountType: 'CREDIT_CARD',
        icon: 'creditCard',
        color: '#ef4444',
        currency: 'PHP',
        balanceMinor: -200_000,
        dueDay: 15,
      },
    ];
    state.categories = [
      {
        id: 'cat-food',
        name: 'Food',
        type: 'EXPENSE',
        icon: '🍔',
        color: '#ef4444',
        usageCount: 2,
        defaultOrder: 0,
        isCustom: false,
        monthlyBudgetMinor: 100_000,
      },
    ];
    state.transactions = [
      {
        id: 'tx-nov-1',
        type: 'EXPENSE',
        amountMinor: 120_000,
        currency: 'PHP',
        accountId: 'acc-cash',
        categoryId: 'cat-food',
        merchant: 'Market',
        occurredAt: '2026-11-10T12:00:00.000Z',
        createdAt: '2026-11-10T12:00:00.000Z',
      },
      {
        id: 'tx-oct-1',
        type: 'EXPENSE',
        amountMinor: 80_000,
        currency: 'PHP',
        accountId: 'acc-cash',
        categoryId: 'cat-food',
        merchant: 'Cafe',
        occurredAt: '2026-10-12T12:00:00.000Z',
        createdAt: '2026-10-12T12:00:00.000Z',
      },
      {
        id: 'tx-linked',
        type: 'EXPENSE',
        amountMinor: 50_000,
        currency: 'PHP',
        accountId: 'acc-cash',
        categoryId: 'cat-food',
        commitmentId: 'com-1',
        occurredAt: '2026-11-15T12:00:00.000Z',
        createdAt: '2026-11-15T12:00:00.000Z',
      },
    ];

    const syncRepo = {
      pullState: vi.fn(async () => ({ revision, state })),
      pushMutations: vi.fn(async (params: { mutations: Parameters<typeof applySyncMutations>[1] }) => {
        state = applySyncMutations(state, params.mutations);
        revision += 1;
        return { revision, state, appliedOpIds: params.mutations.map((m) => m.opId), serverTime: '2026-11-27T12:00:00.000Z' };
      }),
    } as unknown as SyncRepository;
    const transactionsRepo = {
      updateTransaction: vi.fn(async (_uid: string, id: string, nextData: Omit<Transaction, 'id' | 'createdAt'>) => {
        const idx = state.transactions.findIndex((t) => t.id === id);
        if (idx < 0) return null;
        const updated: Transaction = { ...state.transactions[idx]!, ...nextData };
        state.transactions[idx] = updated;
        revision += 1;
        return { transaction: updated, revision };
      }),
      deleteTransactionById: vi.fn(),
    } as unknown as TransactionsRepository;
    const fixedNow = () => new Date('2026-11-27T12:00:00.000Z');

    // Enriched get_spending_summary includes per-category budget progress and MoM delta
    const summaryRes = await executeMcpTool(
      'get_spending_summary',
      {},
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:read'], now: fixedNow },
    );
    expect(summaryRes.isError).toBeUndefined();
    const summary = summaryRes.structuredContent as {
      monthOverMonth: { previousPeriod: string; previousExpenseMinor: number; expenseDeltaMinor: number; direction: string };
      byCategory: Array<{ budgetMinor?: number; isOverBudget?: boolean }>;
    };
    expect(summary.monthOverMonth).toMatchObject({
      previousPeriod: '2026-10',
      previousExpenseMinor: 80_000,
      expenseDeltaMinor: 90_000,
      direction: 'up',
    });
    expect(summary.byCategory[0]?.budgetMinor).toBe(100_000);
    expect(summary.byCategory[0]?.isOverBudget).toBe(true);

    // get_debt_summary requires budget:read
    const debtDenied = await executeMcpTool(
      'get_debt_summary',
      {},
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:write'], now: fixedNow },
    );
    expect(debtDenied.isError).toBe(true);
    expect(debtDenied.structuredContent?.code).toBe('insufficient_scope');

    const debtRes = await executeMcpTool(
      'get_debt_summary',
      {},
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:read'], now: fixedNow },
    );
    expect(debtRes.isError).toBeUndefined();
    const debt = debtRes.structuredContent as {
      creditCards: Array<{ name: string; totalCardDebtMinor: number }>;
      totals: { totalDebtRemainingMinor: number };
    };
    expect(debt.creditCards).toHaveLength(1);
    expect(debt.creditCards[0]?.name).toBe('Main Card');
    expect(debt.totals.totalDebtRemainingMinor).toBe(200_000);

    // update_monthly_budget: global + category set + category clear
    const globalBudgetRes = await executeMcpTool(
      'update_monthly_budget',
      { amount: 3000 },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:write'], now: fixedNow },
    );
    expect(globalBudgetRes.isError).toBeUndefined();
    expect(state.smartDefaults.monthlyBudgetMinor).toBe(300_000);

    const catCapRes = await executeMcpTool(
      'update_monthly_budget',
      { category: 'Food', amount: 1500 },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:write'], now: fixedNow },
    );
    expect(catCapRes.isError).toBeUndefined();
    expect(state.categories.find((c) => c.id === 'cat-food')?.monthlyBudgetMinor).toBe(150_000);
    // Write-only response must NOT echo category.name
    expect((catCapRes.structuredContent?.category as { name?: string }).name).toBeUndefined();
    expect(catCapRes.content[0]?.text ?? '').not.toContain('Food');

    // Write-only probe does NOT leak category names
    const catProbe = await executeMcpTool(
      'update_monthly_budget',
      { category: '__missing__', amount: 500 },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:write'], now: fixedNow },
    );
    expect(catProbe.isError).toBe(true);
    expect(catProbe.structuredContent?.availableCategories).toBeUndefined();
    expect(catProbe.content[0]?.text ?? '').not.toContain('Food');

    const catClearRes = await executeMcpTool(
      'update_monthly_budget',
      { category: 'Food', amount: null },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:write'], now: fixedNow },
    );
    expect(catClearRes.isError).toBeUndefined();
    expect(state.categories.find((c) => c.id === 'cat-food')?.monthlyBudgetMinor).toBeUndefined();

    // update_transaction edits unlinked entry; write-only token does NOT receive untouched fields
    const editRes = await executeMcpTool(
      'update_transaction',
      { transactionId: 'tx-nov-1', amount: 950.5, merchant: 'Supermarket', note: null },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:write'], now: fixedNow },
    );
    expect(editRes.isError).toBeUndefined();
    expect(editRes.structuredContent?.updated).toBe(true);
    expect(editRes.structuredContent?.transaction).toBeUndefined();
    expect(state.transactions.find((t) => t.id === 'tx-nov-1')?.amountMinor).toBe(95_050);
    expect(state.transactions.find((t) => t.id === 'tx-nov-1')?.merchant).toBe('Supermarket');

    // Cross-currency TRANSFER edit rejected before calling transactionsRepo
    state.accounts.push({
      id: 'acc-usd',
      name: 'USD Bank',
      accountType: 'BANK',
      icon: 'wallet',
      color: '#3b82f6',
      currency: 'USD',
      balanceMinor: 10_000,
    });
    state.transactions.push({
      id: 'tx-tr-1',
      type: 'TRANSFER',
      amountMinor: 10_000,
      currency: 'PHP',
      accountId: 'acc-cash',
      toAccountId: 'acc-cc',
      occurredAt: '2026-11-12T12:00:00.000Z',
      createdAt: '2026-11-12T12:00:00.000Z',
    });
    const xCurrencyRes = await executeMcpTool(
      'update_transaction',
      { transactionId: 'tx-tr-1', toAccount: 'acc-usd' },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:read', 'budget:write'], now: fixedNow },
    );
    expect(xCurrencyRes.isError).toBe(true);
    expect(xCurrencyRes.content[0]?.text ?? '').toContain('Cross-currency');

    const linkedEdit = await executeMcpTool(
      'update_transaction',
      { transactionId: 'tx-linked', amount: 100 },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:write'], now: fixedNow },
    );
    expect(linkedEdit.isError).toBe(true);
    expect(linkedEdit.content[0]?.text ?? '').toContain('linked');
  });

  it('rejects oversized MCP JSON-RPC batch arrays (>20 items) with HTTP 400 / -32600', async () => {
    const { app, seedUser } = createTestHarness({
      mcpOAuthSecret: 'test-mcp-secret-32-chars-minimum-xyz',
      publicApiOrigin: 'https://budget.example.com',
    });
    await seedUser();

    const regRes = await app.request('https://budget.example.com/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Batch Test Client',
        redirect_uris: ['https://gemini.google.com/callback'],
        token_endpoint_auth_method: 'client_secret_post',
      }),
    });
    expect(regRes.status).toBe(201);
    const regJson = (await regRes.json()) as {
      client_id: string;
      client_secret: string;
    };

    const { verifier, challenge } = pkcePair('batch-pkce-verifier-0123456789abcdefghijk');
    const authUrl = new URL('https://budget.example.com/oauth/authorize');
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', regJson.client_id);
    authUrl.searchParams.set('redirect_uri', 'https://gemini.google.com/callback');
    authUrl.searchParams.set('code_challenge', challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('scope', 'budget:read');
    const getAuthRes = await app.request(authUrl.toString());
    const authHtml = await getAuthRes.text();
    const csrfCookie = extractCookiePair(getAuthRes, 'bt_oauth_csrf');
    const csrfToken = extractHiddenInput(authHtml, 'csrf_token');

    const approveRes = await app.request('https://budget.example.com/oauth/authorize', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie: csrfCookie,
      },
      body: new URLSearchParams({
        csrf_token: csrfToken,
        client_id: regJson.client_id,
        redirect_uri: 'https://gemini.google.com/callback',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state: '',
        scope: 'budget:read',
        resource: '',
        email: 'alice@example.com',
        password: 'CorrectHorseBattery99!',
        decision: 'approve',
      }).toString(),
    });
    expect(approveRes.status).toBe(200);
    const code = new URL(extractMetaRefreshUrl(await approveRes.text())).searchParams.get(
      'code',
    )!;

    const tokenRes = await app.request('https://budget.example.com/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'https://gemini.google.com/callback',
        client_id: regJson.client_id,
        client_secret: regJson.client_secret,
        code_verifier: verifier,
      }).toString(),
    });
    expect(tokenRes.status).toBe(200);
    const { access_token: accessToken } = (await tokenRes.json()) as {
      access_token: string;
    };

    const oversizedBatch = Array.from({ length: 21 }, (_, idx) => ({
      jsonrpc: '2.0',
      id: idx + 1,
      method: 'tools/list',
    }));

    const res = await app.request('https://budget.example.com/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(oversizedBatch),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error?: { code?: number } };
    expect(body.error?.code).toBe(-32600);
  });

  it('returns CONFLICT on stale update_transaction revision and deduplicates 23505 log_transaction race', async () => {
    const fixedNow = () => new Date('2026-11-27T12:00:00.000Z');
    const state = createInitialSyncDataState(fixedNow());
    state.accounts = [
      {
        id: 'acc-cash',
        name: 'Cash',
        accountType: 'CASH',
        icon: 'wallet',
        color: '#10b981',
        currency: 'PHP',
        balanceMinor: 500_000,
      },
    ];
    state.transactions = [
      {
        id: 'tx-race-1',
        type: 'EXPENSE',
        amountMinor: 10_000,
        currency: 'PHP',
        accountId: 'acc-cash',
        categoryId: 'cat-daily-living',
        merchant: 'Cafe',
        occurredAt: '2026-11-25T12:00:00.000Z',
        createdAt: '2026-11-25T12:00:00.000Z',
      },
    ];
    const revision = 7;

    const syncRepo: SyncRepository = {
      async getUserRevision() {
        return revision;
      },
      async pullState() {
        return { revision, state };
      },
      async pushMutations() {
        throw new AppError('INTERNAL_ERROR', 'Unexpected push');
      },
    };

    const transactionsRepo: TransactionsRepository = {
      async listTransactions() {
        return { transactions: state.transactions, total: state.transactions.length, revision };
      },
      async getTransactionById(_userId, id) {
        const tx = state.transactions.find((t) => t.id === id);
        return tx ? { transaction: tx, revision } : null;
      },
      async createTransaction() {
        throw new AppError('CONFLICT', 'Transaction with this ID already exists.');
      },
      async updateTransaction(_userId, _id, _nextData, opts) {
        if (opts?.expectedRevision !== undefined && opts.expectedRevision !== revision - 1) {
          throw new AppError(
            'CONFLICT',
            'Your data changed concurrently. Refresh and retry the update.',
          );
        }
        return null;
      },
      async deleteTransactionById() {
        return null;
      },
      async clearAllTransactions() {
        return { clearedCount: 0, revision };
      },
    };

    // Simulate stale revision drift on update_transaction
    const staleRes = await executeMcpTool(
      'update_transaction',
      { transactionId: 'tx-race-1', amount: 250 },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:write'], now: fixedNow },
    );
    expect(staleRes.isError).toBe(true);
    expect(staleRes.content[0]?.text ?? '').toContain('concurrently');

    // Simulate concurrent idempotent create conflict -> deduplicated: true & redacted for write-only
    const deterministicId = `tx-mcp-${createHash('sha256')
      .update('u-1:idem-race-1')
      .digest('hex')
      .slice(0, 24)}`;
    state.transactions.push({
      id: deterministicId,
      type: 'EXPENSE',
      amountMinor: 12_300,
      currency: 'PHP',
      accountId: 'acc-cash',
      categoryId: 'cat-daily-living',
      merchant: 'Secret Merchant',
      occurredAt: '2026-11-27T12:00:00.000Z',
      createdAt: '2026-11-27T12:00:00.000Z',
    });

    let getCount = 0;
    transactionsRepo.getTransactionById = async (_userId, id) => {
      getCount += 1;
      if (getCount === 1) {
        return null; // initial pre-insert check missed the racing writer
      }
      const tx = state.transactions.find((t) => t.id === id);
      return tx ? { transaction: tx, revision } : null;
    };

    const dupRes = await executeMcpTool(
      'log_transaction',
      {
        type: 'EXPENSE',
        amount: 123,
        account: 'Cash',
        category: 'Daily Living',
        idempotencyKey: 'idem-race-1',
      },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:write'], now: fixedNow },
    );
    expect(dupRes.isError).toBeUndefined();
    expect(dupRes.structuredContent?.deduplicated).toBe(true);
    expect(dupRes.structuredContent?.transaction).toBeUndefined();
    expect(dupRes.content[0]?.text ?? '').not.toContain('Secret Merchant');

    // Non-deduplicated write-only log_transaction must also redact transaction & account names
    transactionsRepo.createTransaction = async (_userId, txData) => ({
      transaction: txData,
      revision: revision + 1,
    });
    const freshWriteOnlyRes = await executeMcpTool(
      'log_transaction',
      {
        type: 'EXPENSE',
        amount: 45,
        account: 'Cash',
        category: 'Daily Living',
      },
      { userId: 'u-1', syncRepo, transactionsRepo, scopes: ['budget:write'], now: fixedNow },
    );
    expect(freshWriteOnlyRes.isError).toBeUndefined();
    expect(freshWriteOnlyRes.structuredContent?.deduplicated).toBe(false);
    expect(freshWriteOnlyRes.structuredContent?.transaction).toBeUndefined();
    expect(freshWriteOnlyRes.content[0]?.text ?? '').not.toContain('Cash');
  });
});
