/* Offline mode for the review site.
   After someone opens the site once with internet, a copy is kept on their device so it opens without internet.
   - The page: try the internet first so updates arrive; if there's no internet (or no answer within 6 seconds),
     open the saved copy and keep downloading the new one in the background for next time.
   - Fonts: use the saved copy, refresh it in the background.
   - Login log, progress sync and online tracking (script.google.com) always go to the internet and are never saved.
   Bump CACHE when this file changes in a way that needs old copies thrown away. */
const CACHE = 'ptrp-offline-v1';
const PAGE_KEY = 'page';
const PAGE_TIMEOUT_MS = 6000;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('ptrp-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/(^|\.)(script\.google\.com|googleusercontent\.com|zgo\.at)$/.test(url.hostname)) return;

  if (req.mode === 'navigate' && url.origin === location.origin) {
    e.respondWith(page(req, e));
    return;
  }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(savedThenRefresh(req, e));
  }
});

async function page(req, e) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(PAGE_KEY);
  const fromNet = fetch(req).then((res) => {
    // Save in the background. Waiting here for the whole download made slower connections show the old page.
    if (res.ok && res.type === 'basic') e.waitUntil(cache.put(PAGE_KEY, res.clone()).catch(() => {}));
    return res;
  });
  e.waitUntil(fromNet.catch(() => {}));
  if (!saved) return fromNet; // first visit: nothing saved yet, so it has to come from the internet
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), PAGE_TIMEOUT_MS));
  try {
    const res = await Promise.race([fromNet, timeout]);
    return res || saved; // no answer yet: open the saved copy now, the new one finishes saving in the background
  } catch (err) {
    return saved; // no internet
  }
}

async function savedThenRefresh(req, e) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(req);
  const fromNet = fetch(req).then(async (res) => {
    if (res.ok || res.type === 'opaque') await cache.put(req, res.clone());
    return res;
  });
  e.waitUntil(fromNet.catch(() => {}));
  if (saved) return saved;
  try { return await fromNet; } catch (err) { return Response.error(); }
}
