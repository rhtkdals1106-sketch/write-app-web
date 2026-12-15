// 오프라인에서도 앱이 열리도록 앱 파일을 기기에 보관한다. 온라인이면 새 파일을 먼저 받는다.
const C = 'sjnote-v2';
const CORE = ['./', 'app.css', 'js/config.js', 'js/db.js', 'js/store.js', 'js/ink.js', 'js/editor.js', 'js/explorer.js', 'js/pdf.js', 'js/sync.js', 'js/native.js', 'js/app.js', 'manifest.webmanifest', 'icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(C), key = u.pathname.endsWith('/') ? './' : e.request;
    if (u.pathname.includes('/vendor/')) { const hit = await c.match(key); if (hit) return hit; }      // 바뀌지 않는 큰 파일은 보관본 먼저
    try { const r = await fetch(e.request, { cache: 'no-cache' }); if (r.ok) c.put(key, r.clone()); return r; }
    catch (err) { const hit = await c.match(key, { ignoreSearch: true }); if (hit) return hit; throw err; }
  })());
});
