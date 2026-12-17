/* 2027 九州行程｜離線快取 Service Worker
   - 頁面：網路優先（3 秒沒回應就改用快取），所以有網路時永遠看到最新版
   - 字型、景點縮圖：第一次載入後存起來，之後離線也能顯示
   - 天氣等其他網路請求：不處理（天氣頁本來就會自己存最後一次結果） */
const PAGES = 'kyushu-pages-v1';
const RUNTIME = 'kyushu-runtime-v1';
const IMGS = 'kyushu-imgs-v1';
const IMG_MAX = 150;
const PRECACHE = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(RUNTIME)
      .then(c => Promise.all(PRECACHE.map(u => c.add(u).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  const keep = [PAGES, RUNTIME, IMGS];
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k.startsWith('kyushu-') && !keep.includes(k)).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function timeout(ms) { return new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)); }

async function pageStrategy(req) {
  const cache = await caches.open(PAGES);
  const key = req.url.split('#')[0];
  try {
    const res = await Promise.race([fetch(req), timeout(3000)]);
    if (res && res.ok) cache.put(key, res.clone());
    return res;
  } catch (err) {
    const hit = (await cache.match(key, { ignoreSearch: true }))
      || (await caches.match(key, { ignoreSearch: true }));
    if (hit) return hit;
    const any = await cache.keys();
    if (any.length) return cache.match(any[any.length - 1]);
    throw err;
  }
}

async function staleWhileRevalidate(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  const net = fetch(req).then(res => { if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await net) || Response.error();
}

async function imageStrategy(req) {
  const cache = await caches.open(IMGS);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) {
      await cache.put(req, res.clone());
      const ks = await cache.keys();
      if (ks.length > IMG_MAX) await cache.delete(ks[0]);
    }
    return res;
  } catch (err) { return Response.error(); }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!/^https?:$/.test(url.protocol)) return;
  if (url.hostname.endsWith('open-meteo.com')) return;

  if (req.mode === 'navigate') { e.respondWith(pageStrategy(req)); return; }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') { e.respondWith(staleWhileRevalidate(req, RUNTIME)); return; }
  if (req.destination === 'image' && url.origin !== location.origin) { e.respondWith(imageStrategy(req)); return; }
  if (url.origin === location.origin) { e.respondWith(staleWhileRevalidate(req, RUNTIME)); }
});
