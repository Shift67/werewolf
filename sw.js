// Service worker：第一次打開時把所有檔案（包含主持人語音）存起來，之後沒有網路也能玩。
// 每次上線都要把這裡的版本改成跟 js/version.js 一樣（npm run check 會檢查），玩家才會換到新版。

const CACHE = 'werewolf-v1.1';

const FILES = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './js/main.js',
  './js/config.js',
  './js/game.js',
  './js/night.js',
  './js/voice.js',
  './js/audio.js',
  './js/state.js',
  './js/storage.js',
  './js/settings.js',
  './js/device.js',
  './js/version.js',
  './js/ui/dom.js',
  './js/ui/credit.js',
  './js/ui/menu.js',
  './js/ui/caption.js',
  './js/ui/lid.js',
  './js/ui/note.js',
  './js/ui/peek.js',
  './js/ui/seatmap.js',
  './js/ui/table.js',
  './js/ui/talktimer.js',
  './js/ui/setup.js',
  './js/ui/dealing.js',
  './js/ui/night.js',
  './js/ui/day.js',
  './js/ui/voting.js',
  './js/ui/verdict.js',
  './js/ui/result.js',
  './data/voice-lines.json',
  './fonts/noto-sans-tc.woff2',
  './fonts/lxgw-wenkai-tc-bold.woff2',
  './img/paper-noise.png',
  './img/stamp-mask.png',
  './icons/favicon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

const fresh = (f) => new Request(f, { cache: 'reload' });

/** 語音檔照 voice-lines.json 展開，改台詞時不用再改這裡。 */
async function voiceFiles() {
  const { lines, numbers } = await (await fetch(fresh('./data/voice-lines.json'))).json();
  return Object.keys(lines).flatMap((k) => (k.endsWith('_N')
    ? Array.from({ length: numbers }, (_, i) => `${k.slice(0, -1)}${i + 1}`) : [k]))
    .map((id) => `./audio/${id}.mp3`);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll([...FILES, ...await voiceFiles()].map(fresh));
    await self.skipWaiting();
  })());
});

// 同一個網域還有別的遊戲，只能刪 werewolf 開頭的舊快取
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('werewolf') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

// 先用快取，快取裡沒有才上網拿
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      return await fetch(req);
    } catch (err) {
      const shell = req.mode === 'navigate' && await cache.match('./index.html');
      if (shell) return shell;
      throw err;
    }
  })());
});
