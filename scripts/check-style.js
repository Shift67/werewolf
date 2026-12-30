// 視覺規則檢查：node scripts/check-style.js
// 1. 沒有任何 3D 變形（Safari 容易出事，也是之前「詞中間出現左右相反的字」的原因）
// 2. 漸層只有一個：紙條的摺痕
// 3. 紅色只代表狼人：色碼只定義一次，用到的選擇器都要有 wolf，看身分的紙條一律不能用
// 4. 只有兩種字體，各切成 core、rest 兩個檔案
// 5. 動畫與過渡只動 transform、opacity、clip-path（外加 visibility 開關與交接畫面名字的模糊）

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
const cssFiles = ['css/fonts.css', 'css/style.css'];
const jsFiles = [
  ...readdirSync(join(root, 'js')).filter((f) => f.endsWith('.js')).map((f) => `js/${f}`),
  ...readdirSync(join(root, 'js/ui')).filter((f) => f.endsWith('.js')).map((f) => `js/ui/${f}`),
  ...readdirSync(join(root, 'js/roles')).map((f) => `js/roles/${f}`),
  'index.html',
];
const problems = [];

// 1. 3D
const THREE_D = /rotate[XYZ]\s*\(|rotate3d|perspective|preserve-3d|backface-visibility|translate3d|translateZ|scale3d|scaleZ|matrix3d/i;
for (const f of [...cssFiles, ...jsFiles]) {
  read(f).split('\n').forEach((line, i) => {
    if (THREE_D.test(line)) problems.push(`${f}:${i + 1} 有 3D 變形：${line.trim()}`);
  });
}

// 把 CSS 拆成 [選擇器, 內容]（@keyframes、@media 裡面的也算）
const css = cssFiles.map(read).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [];
const re = /([^{}]+)\{([^{}]*)\}/g;
let m;
while ((m = re.exec(css))) rules.push([m[1].trim().replace(/^@media[^{]*\{/, '').trim(), m[2]]);

// 2. 漸層
const grads = rules.filter(([, body]) => /gradient\(/.test(body));
if (grads.length !== 1 || !grads[0][0].includes('.note-crease')) {
  problems.push(`漸層只能出現在 .note-crease，現在在：${grads.map(([s]) => s).join('、') || '（沒有）'}`);
}

// 3. 紅色只代表狼人
/** 色碼看起來是不是紅的：色相在 0 度左右 18 度內，而且夠鮮豔。橘色和桃紅不算。 */
function isRed(hex) {
  const full = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16));
  const span = r - Math.min(g, b);
  return r > Math.max(g, b) && span > 90 && Math.abs(((g - b) / span) * 60) < 18;
}
const HEX = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi;
const reds = (css.match(HEX) || []).filter(isRed);
if (reds.length !== 1) problems.push(`紅色色碼只能定義一次（--wolf），現在有：${reds.join('、')}`);
for (const [sel, body] of rules) {
  if (!body.includes('var(--wolf)')) continue;
  for (const one of sel.split(',')) {
    if (!/wolf/.test(one)) problems.push(`狼人紅用在狼人以外：${one.trim()}`);
    if (/\.note\b/.test(one)) problems.push(`看身分的紙條不能用紅色：${one.trim()}`);
  }
}
for (const f of jsFiles) {
  const list = (read(f).match(HEX) || []).filter(isRed);
  if (list.length || /--wolf/.test(read(f))) problems.push(`${f} 直接用了紅色：${list.join('、')}`);
}

// 4. 字體
const fams = new Set();
for (const [, body] of rules) {
  for (const fm of body.matchAll(/font-family:\s*([^;]+);/g)) fams.add(fm[1].trim());
}
for (const f of fams) {
  if (!/var\(--font-(ui|card)\)/.test(f) && !/^"(LXGW WenKai TC|Noto Sans TC)"$/.test(f)) problems.push(`多了一個字體：${f}`);
}
const faces = (css.match(/@font-face/g) || []).length;
if (faces !== 4) problems.push(`@font-face 應該是 4 個（兩種字體各 core、rest），現在 ${faces} 個`);
// 介面用到的字都要在 core 裡，不然第一次打開要多載一個 1.5 MB 的檔案。缺字就重跑 scripts/build-fonts.py
const uiText = [...jsFiles, 'data/voice-lines.json'].map((f) => (f.endsWith('.js')
  ? read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*/gm, '') : read(f))).join('');
for (const [, list] of css.matchAll(/unicode-range:\s*([^;]+);/g)) {
  const ranges = list.split(',').map((x) => x.trim().slice(2).split('-').map((n) => parseInt(n, 16)));
  const missing = [...new Set(uiText)].filter((c) => c.codePointAt(0) >= 0x80
    && !ranges.some(([a, b = a]) => c.codePointAt(0) >= a && c.codePointAt(0) <= b));
  if (missing.length) problems.push(`core 字型缺字：${missing.join('')}`);
}

// 5. 動畫只動 transform、opacity、clip-path
const vars = Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((x) => [x[1], x[2]]));
const OK_PROPS = new Set(['transform', 'opacity', 'clip-path', '-webkit-clip-path', 'visibility', 'filter']);
for (const [sel, body] of rules) {
  for (const tm of body.matchAll(/transition:\s*([^;]+);/g)) {
    if (tm[1].trim() === 'none' || tm[1].includes('!important')) continue;
    for (const part of tm[1].split(/,(?![^(]*\))/)) {
      const text = part.trim().replace(/^var\((--[\w-]+)\)/, (_, v) => vars[v] ?? _);
      const prop = text.split(/\s+/)[0];
      if (!OK_PROPS.has(prop)) problems.push(`${sel} 的過渡動到 ${prop}`);
    }
  }
}
const kfRe = /@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g;
while ((m = kfRe.exec(css))) {
  for (const pm of m[2].matchAll(/([a-z-]+)\s*:/g)) {
    if (!OK_PROPS.has(pm[1])) problems.push(`@keyframes ${m[1]} 動到 ${pm[1]}`);
  }
}

if (problems.length) {
  for (const p of problems) console.log(`  - ${p}`);
  process.exit(1);
}
console.log('沒有 3D 變形；漸層只有摺痕；紅色只有狼人；只有兩種字體；動畫只動 transform、opacity、clip-path');
