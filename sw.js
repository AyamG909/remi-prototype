// Keeps a copy of the app on the device so it opens offline.
// Change the number in CACHE with every release, or phones will keep the old version.
const CACHE = 'remi-v1.5.1';
const FILES = [
  './', './index.html', './style.css', './app.js', './strings.js', './engine.js', './practice.js', './requests.js', './steps.json', './manifest.json',
  './fonts/NotoSansDevanagari.woff2', './icons/icon-192.png', './icons/icon-512.png',
];
self.addEventListener('install', (e) => {
  // 'reload' skips the browser's own cache, so we always store the newest files.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  // Remove our own old copies only. Other pages on this web address may have their own.
  const old = (k) => k !== CACHE && /^(remi|mitgen)-/.test(k);
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter(old).map((k) => caches.delete(k)))));
});
self.addEventListener('fetch', (e) => { e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))); });
