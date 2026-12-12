// Service worker: keeps every app file (audio included) in a versioned cache so the app works offline.
//
// To release a new version: change VERSION below (v1 -> v2) and upload all files.
// A changed sw.js is how the browser notices the update. If you add or rename a file,
// add it to FILES as well.
//
// Update flow: the new version installs in the background and waits. It takes over only
// when the app is opened again (js/app.js asks it to, right at the start, during the splash).

const VERSION = 'v3';
const CACHE = 'neshima-' + VERSION;

const FILES = [
  './',
  'manifest.webmanifest',
  'favicon.ico',
  'design/tokens.css',
  'css/app.css',
  'js/app.js',
  'js/audio.js',
  'js/practice.js',
  'js/storage.js',
  'audio/first_round.mp3',
  'audio/second_round.mp3',
  'audio/third_round.mp3',
  'audio/retention_music.mp3',
  'audio/fifteen_seconds_breath_hold.mp3',
  'audio/end_of_practice.mp3',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  // icons/apple-touch-icon.png is embedded in index.html (data:), so it is not fetched or cached.
];

// Install: download everything, bypassing the HTTP cache. One failure = no install
// (the browser retries later), so the cache is never half full.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(FILES.map((path) => new Request(path, { cache: 'reload' })))
    )
  );
});

// Activate: delete caches of older versions. No clients.claim(): an open page is never
// switched to a new worker mid-way.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('neshima-') && key !== CACHE)
          .map((key) => caches.delete(key))
      )
    )
  );
});

// Only the app's own page (same origin) can message its worker.
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

// Fetch: cache first, for same-origin GET only. Anything else is left to the browser
// untouched and is never stored.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.headers.has('range')) return; // partial media requests go to the network as is

  const root = new URL('./', self.location).pathname;
  if (req.mode === 'navigate' && (url.pathname === root || url.pathname === root + 'index.html')) {
    // Opening the app (with or without a query string) gets the cached index.html.
    event.respondWith(
      caches.open(CACHE)
        .then((cache) => cache.match('./'))
        .then((hit) => hit || fetch(req))
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE)
      .then((cache) => cache.match(req))
      .then((hit) => hit || fetch(req))
  );
});
