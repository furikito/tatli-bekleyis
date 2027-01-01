/* Site için çevrimdışı açılış. Önce ağ denenir, böylece site hep güncel kalır; ağ yoksa son kopya açılır.
   Android uygulaması bunu kullanmaz. Sunucu (Supabase) istekleri buraya girmez. */
'use strict';
const CACHE = 'tb-site-v1';
const FILES = ['./', 'styles.css', 'config.js', 'cloud.js', 'app.js', 'vendor/supabase.js', 'manifest.webmanifest',
  'img/simge-180.png', 'img/simge-192.png', 'img/simge-512.png', 'img/gebe-genis.webp', 'img/gebe-kare.webp', 'img/olcum-genis.webp', 'img/olcum-kare.webp', 'img/tabak-genis.webp'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('tb-site-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || /\.apk$|surum\.json$/.test(u.pathname)) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const r = await fetch(e.request, { cache: 'no-cache' });
      if (r.ok) e.waitUntil(cache.put(key, r.clone()));
      return r;
    } catch (err) { return (await cache.match(key, { ignoreSearch: true })) || Response.error(); }
  })());
});
