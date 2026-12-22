const CACHE_NAME = 'editor-lo-mobile-v2.3.0';
const ASSETS = [
  './', './index.html', './styles.css', './manifest.json',
  './capcut-template-bundle.js', './theme-packs.js', './audio-engine.js',
  './color-lut-engine.js', './broll-analyzer.js', './ref-video-engine.js',
  './director-engine.js', './capcut-engine.js', './mobile-exporter.js',
  './native-bridge.js', './app.js',
  './icons/icon-192.png', './icons/icon-512.png'
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(ASSETS)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (e.request.url.startsWith('https://generativelanguage.googleapis.com') || e.request.url.includes('youtube.com/oembed')) return;
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).catch(() => hit)));
});
