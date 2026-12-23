/* GranthSetu Service Worker
 *
 * Caching rules:
 * 1. App shell (versioned separately): network-first for HTML navigations so
 *    app updates always reach users promptly; cache-first for immutable hashed
 *    Vite bundles (/assets/*) and static UI icons/manifest.
 * 2. Verified legal PDFs (/books/*.pdf): NEVER auto-cached. They are stored
 *    ONLY in `granthsetu-offline-books-v1` when the user explicitly clicks
 *    "Save offline". App shell upgrades never delete saved offline books.
 * 3. Range requests (HTTP 206): PDF.js requests 64 KB byte slices; when a PDF
 *    is saved offline, we synthesize proper 206 Partial Content responses from
 *    the cached Blob so offline reading stays fast and works on large PDFs.
 * 4. API routes (/api/*) and dev modules (/@vite/*, /src/*, /node_modules/*):
 *    always go straight to the network.
 */

const APP_CACHE_VERSION = 'v1';
const APP_SHELL_CACHE = `granthsetu-app-shell-${APP_CACHE_VERSION}`;
const OFFLINE_BOOKS_CACHE = 'granthsetu-offline-books-v1';

const APP_SHELL_URLS = [
  '/',
  '/manifest.webmanifest',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
  '/favicon.ico',
];

function isDevAsset(pathname) {
  return (
    pathname.startsWith('/@vite') ||
    pathname.startsWith('/@id') ||
    pathname.startsWith('/@fs') ||
    pathname.startsWith('/@react-refresh') ||
    pathname.startsWith('/node_modules/') ||
    pathname.startsWith('/src/')
  );
}

function isLegalLocalPdf(pathname) {
  return pathname.startsWith('/books/') && pathname.toLowerCase().endsWith('.pdf');
}

function isHashedAsset(pathname) {
  return pathname.startsWith('/assets/');
}

function isStaticShellAsset(pathname) {
  return (
    pathname === '/manifest.webmanifest' ||
    pathname === '/favicon.ico' ||
    pathname === '/apple-touch-icon.png' ||
    pathname === '/pwa-192x192.png' ||
    pathname === '/pwa-512x512.png' ||
    pathname === '/pwa-maskable-512x512.png'
  );
}

/**
 * Parse a single HTTP byte Range header (e.g. "bytes=0-65535" or "bytes=65536-").
 * Returns null if missing or unsupported.
 */
function parseByteRange(rangeHeader, totalSize) {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=') || totalSize <= 0) {
    return null;
  }
  const spec = rangeHeader.slice('bytes='.length).split(',')[0].trim();
  const parts = spec.split('-');
  if (parts.length !== 2) return null;

  const startStr = parts[0].trim();
  const endStr = parts[1].trim();

  let start;
  let end;

  if (startStr === '') {
    // Suffix range: bytes=-N
    const suffixLength = Number(endStr);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return null;
    start = Math.max(0, totalSize - Math.floor(suffixLength));
    end = totalSize - 1;
  } else {
    start = Number(startStr);
    end = endStr === '' ? totalSize - 1 : Number(endStr);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
    start = Math.floor(start);
    end = Math.min(Math.floor(end), totalSize - 1);
  }

  if (start < 0 || start >= totalSize || end < start) {
    return { invalid: true };
  }
  return { start, end, invalid: false };
}

/**
 * Build a 200 or 206 Response from a full cached PDF Response.
 */
async function buildPdfResponse(cachedResponse, request) {
  const rangeHeader = request.headers.get('range');
  if (!rangeHeader) {
    return cachedResponse;
  }

  const blob = await cachedResponse.blob();
  const totalSize = blob.size;
  const range = parseByteRange(rangeHeader, totalSize);

  if (!range) {
    return cachedResponse;
  }
  if (range.invalid) {
    return new Response(null, {
      status: 416,
      headers: {
        'Content-Range': `bytes */${totalSize}`,
        'Accept-Ranges': 'bytes',
      },
    });
  }

  const slice = blob.slice(range.start, range.end + 1, 'application/pdf');
  return new Response(slice, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Range': `bytes ${range.start}-${range.end}/${totalSize}`,
      'Content-Length': String(slice.size),
      'Accept-Ranges': 'bytes',
      'X-GranthSetu-Offline': '1',
    },
  });
}

/**
 * Cache HTML shell plus any referenced /assets/* files (including the PDF.js worker
 * when discovered via runtime fetches) so the app opens cleanly offline.
 */
async function cacheShellResources(cache) {
  await Promise.allSettled(
    APP_SHELL_URLS.map(async (url) => {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) return;
        if (url === '/') {
          const html = await res.clone().text();
          await cache.put(url, res);
          // Also precache hashed JS/CSS referenced by this fresh HTML shell
          const assetMatches = html.match(/\/assets\/[A-Za-z0-9._-]+\.(?:js|css|mjs)/g) || [];
          const uniqueAssets = Array.from(new Set(assetMatches)).slice(0, 30);
          await Promise.allSettled(
            uniqueAssets.map(async (assetUrl) => {
              const assetRes = await fetch(assetUrl);
              if (assetRes.ok) await cache.put(assetUrl, assetRes);
            }),
          );
          return;
        }
        await cache.put(url, res);
      } catch {
        // Ignore individual asset failure during install
      }
    }),
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_SHELL_CACHE).then((cache) => cacheShellResources(cache)),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(
            (key) =>
              key.startsWith('granthsetu-app-shell-') && key !== APP_SHELL_CACHE,
          )
          .map((oldKey) => caches.delete(oldKey)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Only handle same-origin requests; never cache external sites, pirated links, or fonts blindly
  if (url.origin !== self.location.origin) return;

  const { pathname } = url;

  // Never intercept API calls, service worker updates, or Vite dev-mode modules
  if (
    pathname.startsWith('/api/') ||
    pathname === '/sw.js' ||
    isDevAsset(pathname)
  ) {
    return;
  }

  // 1. Verified legal PDFs: serve from offline cache ONLY if user explicitly saved the book
  if (isLegalLocalPdf(pathname)) {
    event.respondWith(
      (async () => {
        const bookCache = await caches.open(OFFLINE_BOOKS_CACHE);
        // Match by normalized pathname URL (ignoring Range headers)
        const cached = await bookCache.match(url.origin + pathname);
        if (cached) {
          return buildPdfResponse(cached, request);
        }
        return fetch(request);
      })(),
    );
    return;
  }

  // 2. HTML navigations: network-first so app updates always arrive promptly,
  //    falling back to cached app shell when offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const shellCache = await caches.open(APP_SHELL_CACHE);
        try {
          const fresh = await fetch(request, { cache: 'no-cache' });
          if (fresh.ok) {
            await shellCache.put('/', fresh.clone());
          }
          return fresh;
        } catch {
          const cached =
            (await shellCache.match('/')) ||
            (await shellCache.match(request));
          if (cached) return cached;
          return new Response(
            '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GranthSetu — Offline</title><style>body{font-family:system-ui,sans-serif;background:#F7F4EE;color:#1C1917;padding:2rem;max-width:34rem;margin:3rem auto;line-height:1.6}h1{font-family:Georgia,serif}</style></head><body><h1>You are offline</h1><p>Reconnect once to load GranthSetu, then save any legal PDF book from the Free Library for offline reading.</p></body></html>',
            {
              status: 503,
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            },
          );
        }
      })(),
    );
    return;
  }

  // 3. Hashed production assets (JS, CSS, PDF.js worker): cache-first with background refresh safety
  if (isHashedAsset(pathname)) {
    event.respondWith(
      (async () => {
        const shellCache = await caches.open(APP_SHELL_CACHE);
        const cached = await shellCache.match(request);
        if (cached) return cached;
        const fresh = await fetch(request);
        if (fresh.ok) {
          await shellCache.put(request, fresh.clone());
        }
        return fresh;
      })(),
    );
    return;
  }

  // 4. Static shell icons & manifest: stale-while-revalidate
  if (isStaticShellAsset(pathname)) {
    event.respondWith(
      (async () => {
        const shellCache = await caches.open(APP_SHELL_CACHE);
        const cached = await shellCache.match(request);
        const fetchPromise = fetch(request)
          .then(async (fresh) => {
            if (fresh.ok) await shellCache.put(request, fresh.clone());
            return fresh;
          })
          .catch(() => cached);
        return cached || (await fetchPromise) || new Response(null, { status: 504 });
      })(),
    );
  }
});
