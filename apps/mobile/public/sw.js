const SHELL_CACHE = 'budget-tracker-shell-v1';
const ASSET_CACHE = 'budget-tracker-assets-v1';
const CACHE_PREFIX = 'budget-tracker-';

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
];

const BYPASS_EXACT_PATHS = new Set([
  '/sw.js',
  '/version.json',
  '/health',
  '/v1',
  '/mcp',
  '/oauth',
]);

const BYPASS_PREFIXES = ['/v1/', '/mcp/', '/oauth/', '/.well-known/'];

function shouldBypassPath(pathname) {
  const lower = pathname.toLowerCase();
  const normalized =
    lower.length > 1 && lower.endsWith('/') ? lower.slice(0, -1) : lower;
  if (BYPASS_EXACT_PATHS.has(normalized)) {
    return true;
  }
  for (const prefix of BYPASS_PREFIXES) {
    if (lower.startsWith(prefix)) {
      return true;
    }
  }
  return false;
}

function isCacheableBasicResponse(response, kind) {
  if (
    !response ||
    response.type !== 'basic' ||
    response.status !== 200 ||
    response.redirected
  ) {
    return false;
  }

  const cacheControl = (response.headers?.get?.('cache-control') || '').toLowerCase();
  if (cacheControl.includes('private') || cacheControl.includes('no-store')) {
    return false;
  }

  const contentType = (response.headers?.get?.('content-type') || '').toLowerCase();
  if (kind === 'html') {
    return !contentType || contentType.includes('text/html');
  }
  if (kind === 'asset') {
    return !contentType.includes('text/html');
  }
  return true;
}

async function safeCachePut(cache, key, response) {
  try {
    await cache.put(key, response);
  } catch {
    // Ignore storage quota or transient CacheStorage failures so online traffic never breaks.
  }
}

function isPublicStaticAsset(pathname) {
  return (
    pathname.startsWith('/icons/') ||
    pathname.startsWith('/assets/') ||
    pathname === '/manifest.webmanifest'
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map(async (url) => {
            const response = await fetch(url, { cache: 'reload' });
            const kind = url === '/' || url.endsWith('.html') ? 'html' : 'asset';
            if (isCacheableBasicResponse(response, kind)) {
              await safeCachePut(cache, url, response.clone());
            }
          }),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  const keepCaches = new Set([SHELL_CACHE, ASSET_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && !keepCaches.has(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!request || request.method !== 'GET') {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  if (request.headers && request.headers.has('Authorization')) {
    return;
  }

  if (shouldBypassPath(url.pathname)) {
    return;
  }

  // 1. Navigations: Network-First with cached app-shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (isCacheableBasicResponse(response, 'html')) {
            const cache = await caches.open(SHELL_CACHE);
            await safeCachePut(cache, url.pathname, response.clone());
            await safeCachePut(cache, '/', response.clone());
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          const cached =
            (await cache.match(url.pathname)) ||
            (await cache.match('/')) ||
            (await cache.match('/index.html'));
          if (cached) {
            return cached;
          }
          return new Response('Offline — app shell is not cached yet.', {
            status: 503,
            statusText: 'Service Unavailable',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }),
    );
    return;
  }

  // 2. Immutable hashed Expo bundles: Cache-First
  if (url.pathname.startsWith('/_expo/static/')) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) {
          return cached;
        }
        const response = await fetch(request);
        if (isCacheableBasicResponse(response, 'asset')) {
          await safeCachePut(cache, request, response.clone());
        }
        return response;
      }),
    );
    return;
  }

  // 3. Public static shell assets: Stale-While-Revalidate
  if (isPublicStaticAsset(url.pathname)) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then(async (response) => {
            if (isCacheableBasicResponse(response, 'asset')) {
              await safeCachePut(cache, request, response.clone());
            }
            return response;
          })
          .catch(() => null);

        if (cached) {
          if (typeof event.waitUntil === 'function') {
            event.waitUntil(networkPromise);
          }
          return cached;
        }

        const fresh = await networkPromise;
        if (fresh) {
          return fresh;
        }
        return new Response('Offline', {
          status: 503,
          statusText: 'Service Unavailable',
        });
      }),
    );
  }
});
