/* Language Hub service worker — cache-first / stale-while-revalidate PWA cache */
'use strict';

const CACHE_VERSION = 'lang-hub-v1';
const CACHE_PREFIX = 'lang-hub-';

/* App shell: HTML, manifests, icons, small pictures (cached first, required for offline start) */
const PRECACHE_SHELL = [
  "./es/icons/favicon-32.png",
  "./es/icons/icon-192.png",
  "./es/icons/icon-512.png",
  "./es/icons/icon-maskable-512.png",
  "./es/index.html",
  "./es/manifest.webmanifest",
  "./icons/favicon-32.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./index.html",
  "./jp/icons/favicon-32.png",
  "./jp/icons/icon-192.png",
  "./jp/icons/icon-512.png",
  "./jp/icons/icon-maskable-512.png",
  "./jp/index.html",
  "./jp/manifest.webmanifest",
  "./jp/pictures/map.png",
  "./jp/pictures/plate-cutlery.png",
  "./jp/pictures/shopping-bag.png",
  "./jp/pictures/speech-bubbles.png",
  "./manifest.webmanifest",
  "./tr/icons/favicon-32.png",
  "./tr/icons/icon-192.png",
  "./tr/icons/icon-512.png",
  "./tr/icons/icon-maskable-512.png",
  "./tr/index.html",
  "./tr/manifest.webmanifest",
  "./zh/icons/favicon-32.png",
  "./zh/icons/icon-192.png",
  "./zh/icons/icon-512.png",
  "./zh/icons/icon-maskable-512.png",
  "./zh/index.html",
  "./zh/manifest.webmanifest"
];

/* Media: audio lessons + PDF guides (cached after the shell, only when quota allows) */
const PRECACHE_MEDIA = [
  "./es/spanish_dele_guide.pdf",
  "./es/spanish_lesson1.mp3",
  "./es/spanish_lesson2.mp3",
  "./jp/jlpt_lesson1.mp3",
  "./jp/jlpt_lesson2.mp3",
  "./jp/jlpt_lesson3.mp3",
  "./jp/jlpt_n2_guide.pdf",
  "./tr/turkish_travel.mp3",
  "./zh/chinese_hsk_guide.pdf",
  "./zh/chinese_lesson1.mp3",
  "./zh/chinese_lesson2.mp3"
];

/* Rough total for the quota guard (bundle is about 12.89MB) */
const APPROX_TOTAL_BYTES = Math.ceil(12.89 * 1024 * 1024);
const MAX_SINGLE_FILE_BYTES = 25 * 1024 * 1024;
const BATCH_SIZE = 3;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);

    // 1) Shell first so the app can open offline as soon as possible.
    await Promise.all(PRECACHE_SHELL.map((url) => addSafe(cache, url)));

    // 2) Media only if the browser reports enough free quota.
    if (await hasRoomForBundle()) {
      for (let i = 0; i < PRECACHE_MEDIA.length; i += BATCH_SIZE) {
        await Promise.all(PRECACHE_MEDIA.slice(i, i + BATCH_SIZE).map((url) => addSafe(cache, url)));
      }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_VERSION)
        .map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (data === 'SKIP_WAITING' || (data && data.type === 'SKIP_WAITING')) {
    self.skipWaiting();
  }
});

/* ---------- helpers ---------- */

function absUrl(url) {
  return new URL(url, self.registration.scope).href;
}

async function hasRoomForBundle() {
  try {
    if (self.navigator && navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      if (est && est.quota) {
        const free = est.quota - (est.usage || 0);
        // keep 50% headroom so the browser never rejects the cache for quota
        return free > APPROX_TOTAL_BYTES * 1.5;
      }
    }
  } catch (e) { /* ignore */ }
  return true;
}

/* Cache one URL safely: a single missing/oversized file never breaks install. */
async function addSafe(cache, url) {
  try {
    const key = absUrl(url);
    if (await cache.match(key)) return true;
    const res = await fetch(key, { cache: 'no-cache' });
    if (!res || !res.ok) return false;
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_SINGLE_FILE_BYTES) return false;
    await cache.put(key, res);
    return true;
  } catch (e) {
    return false;
  }
}

/* Map a navigation URL to the cached index.html key (…/ → …/index.html). */
function navKey(urlStr) {
  const u = new URL(urlStr);
  if (u.pathname.endsWith('/')) return u.origin + u.pathname + 'index.html';
  const last = u.pathname.split('/').pop() || '';
  if (last.indexOf('.') === -1) return u.origin + u.pathname + '/index.html';
  return u.origin + u.pathname;
}

async function matchNavigation(urlStr) {
  const cache = await caches.open(CACHE_VERSION);
  return (await cache.match(navKey(urlStr))) || null;
}

/* ---------- fetch strategies ---------- */

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  // Audio / PDF range requests: network first, cached byte range when offline.
  if (req.headers.has('range')) {
    event.respondWith(rangeFetch(req));
    return;
  }
  if (req.mode === 'navigate') {
    event.respondWith(navigateFetch(event, req));
    return;
  }
  event.respondWith(assetFetch(event, req));
});

/* Navigations: cache-first (instant offline), revalidate in the background. */
async function navigateFetch(event, req) {
  const cached = await matchNavigation(req.url);
  if (cached) {
    const refresh = fetch(req).then(async (res) => {
      if (res && res.ok) {
        const cache = await caches.open(CACHE_VERSION);
        await cache.put(navKey(req.url), res.clone());
      }
    }).catch(() => {});
    event.waitUntil(refresh);
    return cached;
  }
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      const copy = res.clone();
      const put = caches.open(CACHE_VERSION).then((cache) => cache.put(navKey(req.url), copy)).catch(() => {});
      event.waitUntil(put);
    }
    return res;
  } catch (e) {
    const fallback = await caches.match(absUrl('./index.html'));
    if (fallback) return fallback;
    return new Response(
      '<!doctype html><meta charset="utf-8"><title>오프라인</title><h1>오프라인 상태입니다</h1><p>아직 저장되지 않은 페이지예요. 인터넷에 연결한 뒤 다시 열어 주세요.</p>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

/* Static assets: stale-while-revalidate (cache-first, background refresh). */
async function assetFetch(event, req) {
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(req);
  if (cached) {
    const refresh = fetch(req).then(async (res) => {
      if (res && res.ok) await cache.put(req, res.clone());
    }).catch(() => {});
    event.waitUntil(refresh);
    return cached;
  }
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      const copy = res.clone();
      const put = cache.put(req, copy).catch(() => {});
      event.waitUntil(put);
    }
    return res;
  } catch (e) {
    const loose = await cache.match(req, { ignoreSearch: true });
    if (loose) return loose;
    return new Response('', { status: 503, statusText: 'Offline' });
  }
}

/* Range requests: try network; fall back to slicing the cached full response. */
async function rangeFetch(req) {
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.status === 206 || res.status === 416)) return res;
  } catch (e) { /* offline → serve from cache */ }
  return serveCachedRange(req);
}

async function serveCachedRange(req) {
  let cached = await matchNavigation(req.url).catch(() => null);
  if (!cached) {
    const cache = await caches.open(CACHE_VERSION);
    cached = await cache.match(req, { ignoreSearch: true });
  }
  if (!cached) return new Response('', { status: 503, statusText: 'Offline' });

  const range = req.headers.get('range');
  if (!range) return cached;

  try {
    const buf = await cached.arrayBuffer();
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (m[1] === '' && m[2] === '')) return cached;

    let start, end;
    if (m[1] === '') {
      start = Math.max(0, buf.byteLength - Number(m[2]));
      end = buf.byteLength - 1;
    } else {
      start = Number(m[1]);
      end = m[2] === '' ? buf.byteLength - 1 : Math.min(Number(m[2]), buf.byteLength - 1);
    }
    if (!(start >= 0) || start >= buf.byteLength || start > end) {
      return new Response('', { status: 416, headers: { 'Content-Range': 'bytes */' + buf.byteLength } });
    }
    const chunk = buf.slice(start, end + 1);
    const headers = new Headers();
    headers.set('Content-Type', cached.headers.get('Content-Type') || 'application/octet-stream');
    headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + buf.byteLength);
    headers.set('Content-Length', String(chunk.byteLength));
    headers.set('Accept-Ranges', 'bytes');
    return new Response(chunk, { status: 206, statusText: 'Partial Content', headers });
  } catch (e) {
    return cached;
  }
}
