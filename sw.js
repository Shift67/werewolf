// Service worker：第一次打開時把所有檔案（包含主持人語音）存起來，之後沒有網路也能玩。
// 每次上線都要把這裡的版本改成跟 js/version.js 一樣（npm run check 會檢查），玩家才會換到新版。

const CACHE = 'werewolf-v2.1';

const FILES = [
  './',
  './index.html',
  './manifest.json',
  './css/fonts.css',
  './css/style.css',
  './js/main.js',
  './js/audio.js',
  './js/awake-video.js',
  './js/config.js',
  './js/device.js',
  './js/effects.js',
  './js/game.js',
  './js/modes.js',
  './js/night.js',
  './js/old-saves.js',
  './js/rules.js',
  './js/settings.js',
  './js/state.js',
  './js/storage.js',
  './js/version.js',
  './js/voice.js',
  './js/roles/guard.js',
  './js/roles/hunter.js',
  './js/roles/index.js',
  './js/roles/seer.js',
  './js/roles/villager.js',
  './js/roles/witch.js',
  './js/roles/wolf.js',
  './js/ui/caption.js',
  './js/ui/controls.js',
  './js/ui/credit.js',
  './js/ui/day.js',
  './js/ui/dealing.js',
  './js/ui/deck.js',
  './js/ui/dom.js',
  './js/ui/howto.js',
  './js/ui/lid.js',
  './js/ui/menu.js',
  './js/ui/namegrid.js',
  './js/ui/names.js',
  './js/ui/night.js',
  './js/ui/note.js',
  './js/ui/outact.js',
  './js/ui/peek.js',
  './js/ui/press.js',
  './js/ui/result.js',
  './js/ui/roleart.js',
  './js/ui/scene.js',
  './js/ui/seatmap.js',
  './js/ui/setup.js',
  './js/ui/soundcheck.js',
  './js/ui/table.js',
  './js/ui/talktimer.js',
  './js/ui/verdict.js',
  './js/ui/voting.js',
  './data/voice-lines.json',
  './fonts/noto-sans-tc-core.woff2',
  './fonts/noto-sans-tc-rest.woff2',
  './fonts/lxgw-wenkai-tc-bold-core.woff2',
  './fonts/lxgw-wenkai-tc-bold-rest.woff2',
  './img/paper-noise.png',
  './img/stamp-mask.png',
  './icons/favicon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

// no-cache：每個檔案都問過伺服器有沒有變，沒變就用剛剛下載過的，不會整份再載一次
const fresh = (f) => new Request(f, { cache: 'no-cache' });

/**
 * 剛上線的那幾分鐘，伺服器可能還會給舊檔。網址加上版本號再拿，
 * 才不會新舊混在一起存下來，之後一直是壞的。語音很少改、檔案又多，不用這樣。
 */
async function saveExact(cache, f) {
  const res = await fetch(fresh(`${f}?${CACHE}`));
  if (!res.ok) throw new Error(`載不到 ${f}`);
  await cache.put(f, new Response(await res.arrayBuffer(), { headers: res.headers }));
}

/** 語音檔照 voice-lines.json 展開，改台詞時不用再改這裡。 */
async function voiceFiles(cache) {
  const { lines, numbers } = await (await cache.match('./data/voice-lines.json')).json();
  return Object.keys(lines).flatMap((k) => (k.endsWith('_N')
    ? Array.from({ length: numbers }, (_, i) => `${k.slice(0, -1)}${i + 1}`) : [k]))
    .map((id) => `./audio/${id}.mp3`);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map((f) => saveExact(cache, f)));
    await cache.addAll((await voiceFiles(cache)).map(fresh));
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
      // 沒有網路又打錯網址：回到遊戲，不要停在錯誤頁
      if (req.mode === 'navigate') return Response.redirect(self.registration.scope);
      throw err;
    }
  })());
});
