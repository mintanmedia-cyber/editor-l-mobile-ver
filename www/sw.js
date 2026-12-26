const CACHE_NAME = 'editor-lo-mobile-v3.7.1';
const CORE_ASSETS = [
  './', './index.html', './styles.css', './manifest.json', './version.json',
  './capcut-template-bundle.js', './theme-packs.js', './audio-engine.js',
  './color-lut-engine.js', './broll-analyzer.js', './ref-video-engine.js',
  './pro-tools.js', './smart-workflow.js', './director-engine.js', './ai-agent-engine.js', './capcut-engine.js',
  './vendor/mp4-muxer.js', './webcodecs-exporter.js', './mobile-exporter.js', './native-bridge.js', './editorial-qc.js', './smart-editor.js',
  './app.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((c) => c.addAll(CORE_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('message', (e) => {
  if (!e.data) return;
  if (e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (e.data.type === 'CLEAR_CACHES') {
    e.waitUntil(caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))));
  }
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = e.request.url;
  // Never intercept external API calls (Gemini / YouTube oEmbed)
  if (url.startsWith('https://generativelanguage.googleapis.com') || url.includes('youtube.com/oembed')) return;
  // Always hit network directly for version.json (no stale cache!)
  if (url.includes('version.json')) {
    e.respondWith(fetch(e.request, { cache: 'no-store' }).catch(() => caches.match(e.request)));
    return;
  }
  // Network-First for app shell/scripts/CSS so GitHub Pages updates appear immediately when online,
  // with seamless offline fallback to cache when there is no internet!
  e.respondWith(
    fetch(e.request)
      .then((resp) => {
        if (resp && resp.status === 200 && resp.type === 'basic') {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((c) => c.put(e.request, clone)).catch(() => {});
        }
        return resp;
      })
      .catch(() => caches.match(e.request))
  );
});
