/* Cache only the public, self-contained roadbook within this registration's scope. */
'use strict';

const scope = new URL(self.registration.scope);
const shell = new URL('index.html', scope);
const cachePrefix = 'south-india-trip:roadbook:' + scope.href + ':v';
const cacheName = cachePrefix + '1';
const marker = '<meta name="roadbook-app" content="south-india-trip">';

function isRoadbook(url) {
  const parsed = new URL(url);
  return parsed.origin === scope.origin &&
    (parsed.pathname === scope.pathname || parsed.pathname === shell.pathname);
}

async function isUsable(response) {
  if (!response || response.status !== 200 || response.redirected ||
      !/^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type') || '')) return false;
  if (response.url && !isRoadbook(response.url)) return false;
  return (await response.clone().text()).includes(marker);
}

async function cachedShell() {
  try {
    const cache = await caches.open(cacheName);
    const response = await cache.match(shell.href);
    return await isUsable(response) ? response : undefined;
  } catch {
    return undefined;
  }
}

async function refreshShell() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(scope.href, {
      cache: 'reload', credentials: 'same-origin', redirect: 'error', signal: controller.signal
    });
    if (!await isUsable(response)) return false;
    const cache = await caches.open(cacheName);
    await cache.put(shell.href, response);
    return true;
  } finally {
    clearTimeout(timeout);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    if (!await refreshShell()) throw new Error('Roadbook HTML unavailable');
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name !== cacheName &&
      name.startsWith(cachePrefix) && /^\d+$/.test(name.slice(cachePrefix.length)))
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function navigate(request) {
  const fallback = await cachedShell();
  const controller = new AbortController();
  const timeout = fallback ? setTimeout(() => controller.abort(), 2500) : null;
  try {
    const response = await fetch(request, { cache: 'reload', signal: controller.signal });
    const usable = await isUsable(response);
    if (!usable && fallback) return fallback;
    // Keep the canonical copy free of any query-specific response.
    if (usable && !new URL(request.url).search) {
      try {
        const cache = await caches.open(cacheName);
        await cache.put(shell.href, response.clone());
      } catch {
        // An unavailable cache shouldn't block an otherwise valid online load.
      }
    }
    return response;
  } catch {
    return fallback || Response.error();
  } finally {
    if (timeout !== null) clearTimeout(timeout);
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method === 'GET' && request.mode === 'navigate' && isRoadbook(request.url)) {
    event.respondWith(navigate(request));
  }
});

self.addEventListener('message', (event) => {
  const type = event.data?.type;
  const port = event.ports[0];
  if (!port || !event.source?.url || !isRoadbook(event.source.url) ||
      (type !== 'ROADBOOK_OFFLINE_STATUS' && type !== 'ROADBOOK_OFFLINE_SAVE')) return;
  event.waitUntil((async () => {
    if (type === 'ROADBOOK_OFFLINE_SAVE') await refreshShell().catch(() => false);
    port.postMessage({ ready: Boolean(await cachedShell()) });
  })());
});
