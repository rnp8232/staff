/* School Staff Panel - service worker.
   Bump VERSION whenever you upload a new index.html so phones refresh their copy. */
const VERSION = 'v1';
const CACHE = 'stf-' + VERSION;

const SHELL = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png'];

// libraries index.html loads from CDNs (kept in the phone for offline use)
const CDN = [
  'https://unpkg.com/react@18.3.1/umd/react.production.min.js',
  'https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js',
  'https://unpkg.com/@babel/standalone@7.24.7/babel.min.js',
  'https://cdn.jsdelivr.net/npm/sweetalert2@11.12.4/dist/sweetalert2.all.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
  'https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;600;700&display=swap'
];
const CDN_HOSTS = ['unpkg.com', 'cdn.jsdelivr.net', 'cdnjs.cloudflare.com',
                   'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELL.map(u => cache.add(u).catch(() => {})));
    for (const url of CDN) {
      try {
        const res = await fetch(url, { mode: 'cors' });
        if (!res.ok) continue;
        await cache.put(url, res.clone());
        if (/\.css|css2/.test(url)) {            // also keep the font files the CSS points to
          const css = await res.text();
          const fonts = [...css.matchAll(/url\(([^)]+)\)/g)]
            .map(m => m[1].replace(/['"]/g, '').trim())
            .filter(u => /\.woff2(\?|$)/.test(u) || u.indexOf('fonts.gstatic.com') >= 0)
            .map(u => new URL(u, url).href);
          for (const f of fonts) {
            try { const fr = await fetch(f, { mode: 'cors' }); if (fr.ok) await cache.put(f, fr); } catch (e) {}
          }
        }
      } catch (e) { /* offline during install: it will be cached on first online use */ }
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('stf-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;                 // Apps Script calls are POST -> never touched
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {        // app files: open instantly, refresh in background
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      let hit = await cache.match(req, { ignoreSearch: true });
      if (!hit && req.mode === 'navigate') hit = await cache.match('index.html');
      const net = fetch(req).then(r => { if (r && r.ok) cache.put(req, r.clone()); return r; }).catch(() => null);
      event.waitUntil(net);
      return hit || (await net) || new Response('Offline and not saved yet. Open the app once with internet.',
        { status: 503, headers: { 'Content-Type': 'text/plain' } });
    })());
    return;
  }

  if (CDN_HOSTS.indexOf(url.hostname) >= 0) {       // libraries/fonts: cache first
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
        return res;
      } catch (e) { return new Response('', { status: 504 }); }
    })());
  }
});
