import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

let mockToken: string | null = 'mobile-token';

vi.mock('expo-constants', () => ({
  default: {
    expoConfig: {
      extra: {},
    },
  },
}));

vi.mock('@/common/lib/token-storage', () => ({
  getAuthToken: async () => mockToken,
}));

import { apiFetch, getApiBaseUrl } from '../api-client';

describe('mobile api-client', () => {
  const originalEnvUrl = process.env.EXPO_PUBLIC_API_URL;
  const originalDev = (globalThis as { __DEV__?: boolean }).__DEV__;

  beforeEach(() => {
    mockToken = 'mobile-token';
    process.env.EXPO_PUBLIC_API_URL = 'https://api.example.com';
    (globalThis as { __DEV__?: boolean }).__DEV__ = true;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    process.env.EXPO_PUBLIC_API_URL = originalEnvUrl;
    if (originalDev === undefined) {
      delete (globalThis as { __DEV__?: boolean }).__DEV__;
    } else {
      (globalThis as { __DEV__?: boolean }).__DEV__ = originalDev;
    }
  });

  it('adds X-Requested-With and Bearer token headers and validates response schema', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const data = await apiFetch('/v1/test', z.object({ ok: z.boolean() }), {
      method: 'GET',
    });
    expect(data).toEqual({ ok: true });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Headers;
    expect(headers.get('X-Requested-With')).toBe('budget-tracker');
    expect(headers.get('Authorization')).toBe('Bearer mobile-token');
  });

  it('rejects non-HTTPS non-loopback API URLs in non-dev builds and allows loopback HTTP', () => {
    (globalThis as { __DEV__?: boolean }).__DEV__ = false;
    process.env.EXPO_PUBLIC_API_URL = 'http://api.example.com';
    expect(() => getApiBaseUrl()).toThrowError(/https:\/\//);

    process.env.EXPO_PUBLIC_API_URL = 'http://localhost:3000';
    expect(getApiBaseUrl()).toBe('http://localhost:3000');

    process.env.EXPO_PUBLIC_API_URL = 'https://api.example.com/';
    expect(getApiBaseUrl()).toBe('https://api.example.com');

    process.env.EXPO_PUBLIC_API_URL = 'ftp://api.example.com';
    expect(() => getApiBaseUrl()).toThrowError(/https:\/\//);

    process.env.EXPO_PUBLIC_API_URL = 'not-a-url';
    expect(() => getApiBaseUrl()).toThrowError(/https:\/\//);
  });

  it('maps request timeout to ApiClientError with NETWORK_ERROR', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const promise = apiFetch('/v1/slow', z.object({ ok: z.boolean() }));
    const expectation = expect(promise).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      isNetworkError: true,
    });
    await vi.advanceTimersByTimeAsync(15_500);
    await expectation;
  });
});
