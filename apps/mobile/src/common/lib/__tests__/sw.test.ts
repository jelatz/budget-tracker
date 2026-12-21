import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const SW_PATH = path.resolve(__dirname, '../../../../public/sw.js');
const ORIGIN = 'https://budget.example.com';

type Listener = (event: Record<string, unknown>) => void;

function createMockCache() {
  const store = new Map<string, Response>();
  const keyOf = (req: string | Request) =>
    typeof req === 'string' ? req : req.url;

  return {
    store,
    put: vi.fn(async (req: string | Request, res: Response) => {
      store.set(keyOf(req), res);
    }),
    match: vi.fn(async (req: string | Request) => {
      return store.get(keyOf(req));
    }),
  };
}

function makeBasicResponse(
  body: string,
  status = 200,
  contentType = 'text/plain; charset=utf-8',
): Response {
  const res = new Response(body, {
    status,
    headers: { 'Content-Type': contentType },
  });
  Object.defineProperty(res, 'type', { value: 'basic' });
  return res;
}

function loadServiceWorker(fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  const listeners = new Map<string, Listener>();
  const cacheMap = new Map<string, ReturnType<typeof createMockCache>>();

  const caches = {
    open: vi.fn(async (name: string) => {
      let existing = cacheMap.get(name);
      if (!existing) {
        existing = createMockCache();
        cacheMap.set(name, existing);
      }
      return existing;
    }),
    keys: vi.fn(async () => Array.from(cacheMap.keys())),
    delete: vi.fn(async (name: string) => cacheMap.delete(name)),
  };

  const selfObj = {
    location: { origin: ORIGIN },
    skipWaiting: vi.fn(async () => undefined),
    clients: { claim: vi.fn(async () => undefined) },
    addEventListener: (type: string, fn: Listener) => {
      listeners.set(type, fn);
    },
  };

  const source = fs.readFileSync(SW_PATH, 'utf8');
  const context = vm.createContext({
    self: selfObj,
    caches,
    fetch: fetchImpl,
    URL,
    Response,
    Headers,
    Set,
    Promise,
  });

  vm.runInContext(source, context, { filename: 'sw.js' });

  const dispatchFetch = (
    url: string,
    opts?: { method?: string; mode?: string; headers?: Record<string, string> },
  ) => {
    let responsePromise: Promise<Response> | null = null;
    const waitPromises: Promise<unknown>[] = [];
    const req = {
      url,
      method: opts?.method ?? 'GET',
      mode: opts?.mode ?? 'cors',
      headers: new Headers(opts?.headers),
    };
    const event = {
      request: req,
      respondWith: (p: Promise<Response>) => {
        responsePromise = p;
      },
      waitUntil: (p: Promise<unknown>) => {
        waitPromises.push(p);
      },
    };
    listeners.get('fetch')?.(event);
    return {
      responsePromise: responsePromise as Promise<Response> | null,
      waitPromises,
    };
  };

  return { listeners, cacheMap, caches, selfObj, dispatchFetch };
}

describe('offline app-shell service worker (sw.js)', () => {
  it('bypasses API, MCP, OAuth, well-known, version.json, sw.js, POST, Auth headers, and cross-origin requests', () => {
    const fetchMock = vi.fn(async () => makeBasicResponse('ok'));
    const { dispatchFetch } = loadServiceWorker(fetchMock);

    const bypassCases: Array<[string, { method?: string; headers?: Record<string, string> }?]> = [
      [`${ORIGIN}/v1/sync?sinceRevision=1`],
      [`${ORIGIN}/v1/auth/me`],
      [`${ORIGIN}/mcp`],
      [`${ORIGIN}/mcp/stream`],
      [`${ORIGIN}/oauth/authorize?client_id=x`],
      [`${ORIGIN}/.well-known/oauth-protected-resource`],
      [`${ORIGIN}/version.json`],
      [`${ORIGIN}/version.json/`],
      [`${ORIGIN}/sw.js`],
      [`${ORIGIN}/health`],
      [`${ORIGIN}/HEALTH/`],
      [`${ORIGIN}/V1/sync`],
      [`${ORIGIN}/dashboard`, { method: 'POST' }],
      [`${ORIGIN}/_expo/static/js/web/app.js`, { headers: { Authorization: 'Bearer secret' } }],
      ['https://other.example.com/_expo/static/js/web/app.js'],
    ];

    for (const [url, opts] of bypassCases) {
      const result = dispatchFetch(url, opts);
      expect(result.responsePromise, `expected bypass for ${url}`).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses network-first for navigations and falls back to cached shell when offline', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeBasicResponse('<html>shell</html>', 200, 'text/html; charset=utf-8'))
      .mockRejectedValueOnce(new TypeError('offline'));

    const { dispatchFetch } = loadServiceWorker(fetchMock);

    const online = dispatchFetch(`${ORIGIN}/index.html`, { mode: 'navigate' });
    expect(online.responsePromise).not.toBeNull();
    const onlineRes = await online.responsePromise!;
    expect(await onlineRes.text()).toBe('<html>shell</html>');

    const offline = dispatchFetch(`${ORIGIN}/dashboard`, { mode: 'navigate' });
    expect(offline.responsePromise).not.toBeNull();
    const offlineRes = await offline.responsePromise!;
    expect(offlineRes.status).toBe(200);
    expect(await offlineRes.text()).toBe('<html>shell</html>');
  });

  it('serves immutable /_expo/static/ assets cache-first after initial fetch', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeBasicResponse('console.log("app")', 200, 'application/javascript'));

    const { dispatchFetch } = loadServiceWorker(fetchMock);
    const assetUrl = `${ORIGIN}/_expo/static/js/web/app-abc123.js`;

    const first = dispatchFetch(assetUrl);
    expect(await (await first.responsePromise!).text()).toBe('console.log("app")');

    const second = dispatchFetch(assetUrl);
    expect(await (await second.responsePromise!).text()).toBe('console.log("app")');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refuses to cache HTML SPA fallbacks, private/no-store responses, and survives cache.put failures', async () => {
    const htmlChunk = new Response('<html>not-js</html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
    Object.defineProperty(htmlChunk, 'type', { value: 'basic' });

    const privateAsset = new Response('secret', {
      status: 200,
      headers: { 'Content-Type': 'application/javascript', 'Cache-Control': 'private, no-store' },
    });
    Object.defineProperty(privateAsset, 'type', { value: 'basic' });

    const noStoreAsset = new Response('ephemeral', {
      status: 200,
      headers: { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-store' },
    });
    Object.defineProperty(noStoreAsset, 'type', { value: 'basic' });

    const privateHtml = new Response('<html>secret</html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' },
    });
    Object.defineProperty(privateHtml, 'type', { value: 'basic' });

    const noStoreHtml = new Response('<html>ephemeral</html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
    Object.defineProperty(noStoreHtml, 'type', { value: 'basic' });

    const vercelHtml = new Response('<html>spa-shell</html>', {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache, must-revalidate',
      },
    });
    Object.defineProperty(vercelHtml, 'type', { value: 'basic' });

    const navOk = new Response('<html>fresh</html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
    Object.defineProperty(navOk, 'type', { value: 'basic' });

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(htmlChunk)
      .mockResolvedValueOnce(privateAsset)
      .mockResolvedValueOnce(noStoreAsset)
      .mockResolvedValueOnce(privateHtml)
      .mockResolvedValueOnce(noStoreHtml)
      .mockResolvedValueOnce(vercelHtml)
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(navOk);

    const { dispatchFetch, caches, cacheMap } = loadServiceWorker(fetchMock);

    const badChunkUrl = `${ORIGIN}/_expo/static/js/web/missing.js`;
    const r1 = await dispatchFetch(badChunkUrl).responsePromise!;
    expect(r1.status).toBe(200);

    const privUrl = `${ORIGIN}/_expo/static/js/web/priv.js`;
    const r2 = await dispatchFetch(privUrl).responsePromise!;
    expect(r2.status).toBe(200);

    const noStoreUrl = `${ORIGIN}/_expo/static/js/web/nostore.js`;
    const r3 = await dispatchFetch(noStoreUrl).responsePromise!;
    expect(r3.status).toBe(200);

    expect(cacheMap.get('budget-tracker-assets-v1')?.store.size ?? 0).toBe(0);

    // private, no-store and bare no-store HTML must NOT be cached
    const privNav = await dispatchFetch(`${ORIGIN}/private-page`, { mode: 'navigate' }).responsePromise!;
    expect(privNav.status).toBe(200);
    const noStoreNav = await dispatchFetch(`${ORIGIN}/ephemeral-page`, { mode: 'navigate' }).responsePromise!;
    expect(noStoreNav.status).toBe(200);
    expect(cacheMap.get('budget-tracker-shell-v1')?.store.size ?? 0).toBe(0);

    // Vercel public SPA HTML (`no-cache, must-revalidate`) IS cached and served offline
    const vercelNav = await dispatchFetch(`${ORIGIN}/index.html`, { mode: 'navigate' }).responsePromise!;
    expect(await vercelNav.text()).toBe('<html>spa-shell</html>');
    const offlineFallback = await dispatchFetch(`${ORIGIN}/accounts`, { mode: 'navigate' }).responsePromise!;
    expect(offlineFallback.status).toBe(200);
    expect(await offlineFallback.text()).toBe('<html>spa-shell</html>');

    // Simulate QuotaExceededError on navigation cache.put — online response must still succeed
    const shellCache = await caches.open('budget-tracker-shell-v1');
    shellCache.put.mockRejectedValueOnce(new Error('QuotaExceededError'));
    const navRes = await dispatchFetch(`${ORIGIN}/dashboard`, { mode: 'navigate' }).responsePromise!;
    expect(navRes.status).toBe(200);
    expect(await navRes.text()).toBe('<html>fresh</html>');
  });

  it('purges old budget-tracker-* caches on activate while keeping current and unrelated caches', async () => {
    const fetchMock = vi.fn(async () => makeBasicResponse('ok'));
    const { listeners, cacheMap, caches, selfObj } = loadServiceWorker(fetchMock);

    cacheMap.set('budget-tracker-shell-v0', createMockCache());
    cacheMap.set('budget-tracker-shell-v1', createMockCache());
    cacheMap.set('budget-tracker-assets-v1', createMockCache());
    cacheMap.set('other-app-cache-v1', createMockCache());

    let waitPromise: Promise<unknown> | null = null;
    listeners.get('activate')?.({
      waitUntil: (p: Promise<unknown>) => {
        waitPromise = p;
      },
    });
    await waitPromise;

    expect(caches.delete).toHaveBeenCalledWith('budget-tracker-shell-v0');
    expect(cacheMap.has('budget-tracker-shell-v0')).toBe(false);
    expect(cacheMap.has('budget-tracker-shell-v1')).toBe(true);
    expect(cacheMap.has('budget-tracker-assets-v1')).toBe(true);
    expect(cacheMap.has('other-app-cache-v1')).toBe(true);
    expect(selfObj.clients.claim).toHaveBeenCalledTimes(1);
  });
});
