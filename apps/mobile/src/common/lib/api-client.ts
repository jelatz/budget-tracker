import {
  accountResponseSchema,
  accountsListResponseSchema,
  apiErrorResponseSchema,
  clearTransactionsResponseSchema,
  createDestructiveConfirmation,
  deleteAccountResponseSchema,
  deleteTransactionResponseSchema,
  healthResponseSchema,
  transactionResponseSchema,
  transactionsListResponseSchema,
  type AccountResponse,
  type AccountsListResponse,
  type AppErrorCode,
  type ClearTransactionsResponse,
  type CreateAccountRequest,
  type CreateTransactionRequest,
  type DeleteAccountResponse,
  type DeleteTransactionResponse,
  type HealthResponse,
  type ListTransactionsQuery,
  type PatchTransactionRequest,
  type TransactionResponse,
  type TransactionsListResponse,
  type UpdateAccountRequest,
} from '@repo/contracts';
import Constants from 'expo-constants';
import type { z } from 'zod';
import { getAuthToken } from './token-storage';

export type ClientErrorCode =
  | AppErrorCode
  | 'CONFIG_ERROR'
  | 'NETWORK_ERROR'
  | 'HTTP_ERROR';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ClientErrorCode | string;
  readonly requestId?: string;
  readonly isNetworkError: boolean;

  constructor(
    message: string,
    opts: {
      status: number;
      code: ClientErrorCode | string;
      requestId?: string;
      isNetworkError: boolean;
    },
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = opts.status;
    this.code = opts.code;
    this.requestId = opts.requestId;
    this.isNetworkError = opts.isNetworkError;
  }
}

function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]'
  );
}

function isLoopbackUrl(rawUrl: string): boolean {
  try {
    return isLoopbackHostname(new URL(rawUrl).hostname);
  } catch {
    return false;
  }
}

const DEFAULT_FETCH_TIMEOUT_MS = 15_000;

function assertSafeApiBaseUrl(url: string): string {
  const normalized = url.replace(/\/+$/, '');
  const isProd =
    typeof __DEV__ !== 'undefined'
      ? !__DEV__
      : process.env.NODE_ENV === 'production';
  if (isProd) {
    let parsed: URL;
    try {
      parsed = new URL(normalized);
    } catch {
      throw new ApiClientError('Production API URL must use https://.', {
        status: 0,
        code: 'CONFIG_ERROR',
        isNetworkError: false,
      });
    }
    const isSafe =
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' && isLoopbackHostname(parsed.hostname));
    if (!isSafe) {
      throw new ApiClientError('Production API URL must use https://.', {
        status: 0,
        code: 'CONFIG_ERROR',
        isNetworkError: false,
      });
    }
  }
  return normalized;
}

export function getApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  const extraApiUrl = Constants.expoConfig?.extra?.apiUrl;
  const raw =
    typeof envUrl === 'string' && envUrl.trim().length > 0
      ? envUrl.trim()
      : typeof extraApiUrl === 'string' && extraApiUrl.trim().length > 0
        ? extraApiUrl.trim()
        : '';

  const hasWebOrigin =
    typeof window !== 'undefined' &&
    typeof window.location?.origin === 'string' &&
    /^https?:\/\//i.test(window.location.origin);

  if (raw) {
    if (
      hasWebOrigin &&
      isLoopbackUrl(raw) &&
      !isLoopbackHostname(window.location.hostname)
    ) {
      return assertSafeApiBaseUrl(window.location.origin);
    }
    return assertSafeApiBaseUrl(raw);
  }

  if (hasWebOrigin) {
    return assertSafeApiBaseUrl(window.location.origin);
  }

  throw new ApiClientError(
    'API URL is not configured (EXPO_PUBLIC_API_URL).',
    {
      status: 0,
      code: 'CONFIG_ERROR',
      isNetworkError: false,
    },
  );
}

export async function apiFetch<T>(
  path: string,
  schema: z.ZodType<T>,
  init?: RequestInit & { tokenOverride?: string | null },
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const token =
    init?.tokenOverride !== undefined
      ? init.tokenOverride
      : await getAuthToken();

  const headers = new Headers(init?.headers);
  if (!headers.has('Content-Type') && init?.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'budget-tracker');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const shouldApplyTimeout = !init?.signal;
  const timeoutController = shouldApplyTimeout ? new AbortController() : null;
  let timedOut = false;
  const timeoutId = timeoutController
    ? setTimeout(() => {
        timedOut = true;
        timeoutController.abort();
      }, DEFAULT_FETCH_TIMEOUT_MS)
    : null;

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      credentials: 'include',
      ...init,
      headers,
      signal: init?.signal ?? timeoutController?.signal,
    });
  } catch (error: unknown) {
    if (timedOut) {
      throw new ApiClientError('Request timed out. Please try again.', {
        status: 0,
        code: 'NETWORK_ERROR',
        isNetworkError: true,
      });
    }
    const rawMessage =
      error instanceof Error && error.message ? error.message.trim() : '';
    const message =
      !rawMessage ||
      /^(?:failed to fetch|load failed|network request failed)$/i.test(
        rawMessage,
      )
        ? `Cannot reach the API server at ${baseUrl}. Make sure the backend is running and try again.`
        : rawMessage;
    throw new ApiClientError(message, {
      status: 0,
      code: 'NETWORK_ERROR',
      isNetworkError: true,
    });
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }

  let jsonBody: unknown;
  try {
    jsonBody = await response.json();
  } catch (error: unknown) {
    jsonBody = null;
  }

  if (!response.ok) {
    const parsedError = apiErrorResponseSchema.safeParse(jsonBody);
    if (parsedError.success) {
      throw new ApiClientError(parsedError.data.error.message, {
        status: response.status,
        code: parsedError.data.error.code,
        requestId: parsedError.data.error.requestId,
        isNetworkError: false,
      });
    }

    let errorMessage = `Request failed (${response.status})`;
    let errorCode: ClientErrorCode | string = 'HTTP_ERROR';
    if (jsonBody && typeof jsonBody === 'object' && 'error' in jsonBody) {
      const errObj = (jsonBody as { error?: unknown }).error;
      if (errObj && typeof errObj === 'object') {
        const maybeMsg = (errObj as { message?: unknown }).message;
        const maybeCode = (errObj as { code?: unknown }).code;
        if (typeof maybeMsg === 'string' && maybeMsg.trim().length > 0) {
          errorMessage = maybeMsg;
        }
        if (typeof maybeCode === 'string' && maybeCode.trim().length > 0) {
          errorCode = maybeCode;
        }
      }
    }
    throw new ApiClientError(errorMessage, {
      status: response.status,
      code: errorCode,
      requestId: response.headers.get('x-request-id') ?? undefined,
      isNetworkError: false,
    });
  }

  return schema.parse(jsonBody);
}

/**
 * End-to-end typed REST wrappers for core backend capabilities, validated
 * against shared @repo/contracts Zod schemas.
 */
export const apiClient = {
  health: {
    check: (checkDb = false): Promise<HealthResponse> =>
      apiFetch(checkDb ? '/health?check=db' : '/health', healthResponseSchema, {
        method: 'GET',
        tokenOverride: null,
      }),
  },

  accounts: {
    list: (): Promise<AccountsListResponse> =>
      apiFetch('/v1/accounts', accountsListResponseSchema, { method: 'GET' }),

    getById: (id: string): Promise<AccountResponse> =>
      apiFetch(
        `/v1/accounts/${encodeURIComponent(id)}`,
        accountResponseSchema,
        { method: 'GET' },
      ),

    create: (input: CreateAccountRequest): Promise<AccountResponse> =>
      apiFetch('/v1/accounts', accountResponseSchema, {
        method: 'POST',
        body: JSON.stringify(input),
      }),

    update: (
      id: string,
      input: UpdateAccountRequest,
    ): Promise<AccountResponse> =>
      apiFetch(
        `/v1/accounts/${encodeURIComponent(id)}`,
        accountResponseSchema,
        {
          method: 'PATCH',
          body: JSON.stringify(input),
        },
      ),

    delete: (id: string): Promise<DeleteAccountResponse> =>
      apiFetch(
        `/v1/accounts/${encodeURIComponent(id)}`,
        deleteAccountResponseSchema,
        {
          method: 'DELETE',
          body: JSON.stringify(
            createDestructiveConfirmation('delete-account', id),
          ),
        },
      ),
  },

  transactions: {
    list: (
      query?: Partial<ListTransactionsQuery>,
    ): Promise<TransactionsListResponse> => {
      const params = new URLSearchParams();
      if (query?.accountId) params.set('accountId', query.accountId);
      if (query?.type) params.set('type', query.type);
      if (query?.limit !== undefined) params.set('limit', String(query.limit));
      if (query?.offset !== undefined)
        params.set('offset', String(query.offset));
      const qs = params.toString();
      return apiFetch(
        qs ? `/v1/transactions?${qs}` : '/v1/transactions',
        transactionsListResponseSchema,
        { method: 'GET' },
      );
    },

    getById: (id: string): Promise<TransactionResponse> =>
      apiFetch(
        `/v1/transactions/${encodeURIComponent(id)}`,
        transactionResponseSchema,
        { method: 'GET' },
      ),

    create: (input: CreateTransactionRequest): Promise<TransactionResponse> =>
      apiFetch('/v1/transactions', transactionResponseSchema, {
        method: 'POST',
        body: JSON.stringify(input),
      }),

    update: (
      id: string,
      input: PatchTransactionRequest,
    ): Promise<TransactionResponse> =>
      apiFetch(
        `/v1/transactions/${encodeURIComponent(id)}`,
        transactionResponseSchema,
        {
          method: 'PATCH',
          body: JSON.stringify(input),
        },
      ),

    delete: (id: string): Promise<DeleteTransactionResponse> =>
      apiFetch(
        `/v1/transactions/${encodeURIComponent(id)}`,
        deleteTransactionResponseSchema,
        { method: 'DELETE' },
      ),

    clearAll: (): Promise<ClearTransactionsResponse> =>
      apiFetch('/v1/transactions/clear', clearTransactionsResponseSchema, {
        method: 'POST',
        body: JSON.stringify(
          createDestructiveConfirmation('clear-transactions', 'all'),
        ),
      }),
  },
};
