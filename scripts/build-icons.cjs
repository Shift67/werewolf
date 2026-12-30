// 重新產生主畫面圖示和分享預覽圖：先開 python3 -m http.server 8765，再 node scripts/build-icons.cjs
// 圖案是半夜睜開的眼睛：黑底、白色眼白、狼人紅的瞳孔，跟首頁一樣。
const { chromium } = require('playwright');

const eye = (w) => `<svg width="${w}" viewBox="0 0 100 100"><path d="M8 50Q50 8 92 50Q50 92 8 50Z" fill="#fff"/><circle cx="50" cy="50" r="13" fill="#D8231C"/></svg>`;
const page = (body, extra = '') => `<link rel="stylesheet" href="http://127.0.0.1:8765/css/fonts.css"><link rel="stylesheet" href="http://127.0.0.1:8765/css/style.css"><style>body{margin:0;min-height:0;height:100vh;background:#111;display:flex;align-items:center;justify-content:center;${extra}}svg{display:block}</style>${body}`;

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto('http://127.0.0.1:8765/manifest.json');
  const shot = async (w, hgt, html, out) => {
    await p.setViewportSize({ width: w, height: hgt });
    await p.setContent(html);
    await p.evaluate(() => document.fonts.load('700 100px "LXGW WenKai TC"', '狼人殺').then(() => document.fonts.ready));
    await p.screenshot({ path: out });
    console.log(out);
  };
  for (const [size, k, name] of [[64, 0.94, 'favicon'], [180, 0.84, 'apple-touch-icon'], [192, 0.84, 'icon-192'], [512, 0.84, 'icon-512'], [512, 0.66, 'icon-maskable-512']]) {
    await shot(size, size, page(eye(size * k)), `icons/${name}.png`);
  }
  await shot(1200, 630, page(`<div style="color:#fff"><p style="font:700 190px/1.1 var(--font-card)">狼人殺</p><p style="font-size:38px;margin-top:24px;color:#BDBDBD">平板就是主持人，放在桌子中間</p></div>${eye(340)}`, 'gap:72px'), 'img/share.png');
  await b.close();
})();
