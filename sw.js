// Приложение открывается и при плохой связи: сначала сеть, если её нет - сохранённая копия. Цены не сохраняются
const NAME = 'terminal', FILES = ['./', 'style.css', 'api.js', 'chart.js', 'drawings.js', 'replay.js', 'replay.css', 'ui.js', 'lightweight-charts.standalone.production.js', 'icon-192.png', 'icon-180.png', 'manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, {cache:'no-cache'}).then(r => { if (r.ok) { const copy = r.clone(); caches.open(NAME).then(c => c.put(e.request, copy)) } return r }).catch(() => caches.match(e.request, {ignoreSearch:true}).then(r => r || Response.error())));
});
