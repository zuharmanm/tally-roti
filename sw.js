// Caches the app shell so the form opens without signal.
// Google Apps Script calls always go to the network.
const CACHE = 'tally-v3';
const ASSETS = ['./', 'index.html', 'app.js', 'manifest.json', 'icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (e.request.url.includes('script.google') || e.request.url.includes('googleusercontent')) return;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
