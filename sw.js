/* Powerless service worker: cache the app shell, serve it offline. Forecasts always go to the network. */
const CACHE = 'powerless-v3';
const SHELL = ['./', 'index.html', 'method.html', 'css/style.css', 'js/homes.js', 'js/model.js', 'js/storms.js', 'js/tests-results.js',
  'js/fmt.js', 'js/plan.js', 'js/heatflow.js', 'js/sound.js', 'js/hero.js', 'js/story.js', 'js/app.js', 'js/offline.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || /open-meteo\.com$/.test(u.hostname)) return;
  const fonts = /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (u.origin !== location.origin && !fonts) return;
  // network first for our own files (always fresh when online), cache first for fonts
  e.respondWith(fonts
    ? caches.match(e.request).then(r => r || fetch(e.request).then(res => { const c = res.clone(); caches.open(CACHE).then(k => k.put(e.request, c)); return res; }))
    : fetch(e.request).then(res => { if (res.ok) { const c = res.clone(); caches.open(CACHE).then(k => k.put(e.request, c)); } return res; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
