// Service worker：第一次打開時把所有檔案存起來，之後沒有網路也能玩。
// 更新程式碼後，把 VERSION 加一，玩家下次打開就會換成新版。

const VERSION = 'v10';
const CACHE = `who-is-undercover-${VERSION}`;

const FILES = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './js/main.js',
  './js/state.js',
  './js/game.js',
  './js/words.js',
  './js/storage.js',
  './js/track.js',
  './js/version.js',
  './js/settings.js',
  './js/audio.js',
  './js/device.js',
  './js/ui/dom.js',
  './js/ui/menu.js',
  './js/ui/credit.js',
  './js/ui/seatmap.js',
  './js/ui/setup.js',
  './js/ui/note.js',
  './js/ui/dealing.js',
  './js/ui/describing.js',
  './js/ui/voting.js',
  './js/ui/tiebreak.js',
  './js/ui/eliminated.js',
  './js/ui/blankguess.js',
  './js/ui/result.js',
  './data/words.json',
  './fonts/noto-sans-tc.woff2',
  './fonts/lxgw-wenkai-tc-bold.woff2',
  './img/paper-noise.png',
  './img/stamp-mask.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((k) => k.startsWith('who-is-undercover-') && k !== CACHE)
      .map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

// 先用快取（離線也能玩），快取裡沒有才上網拿。
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      try {
        return await fetch(req);
      } catch {
        if (shell) return shell;
        throw new Error('offline');
      }
    }
    return fetch(req);
  })());
});
