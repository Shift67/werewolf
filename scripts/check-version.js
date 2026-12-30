// 檢查版本號和更新紀錄：CHANGELOG.md 要跟 js/version.js 一致，署名不能被改。
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { VERSION, CREDIT, CHANGELOG } from '../js/version.js';

const fail = (m) => { console.error(m); process.exit(1); };
if (CREDIT !== 'by 大鼻子哥布林') fail('署名被改了');
if (!/^\d+\.\d+$/.test(VERSION)) fail(`版本號格式不對：${VERSION}`);
if (CHANGELOG[0]?.version !== VERSION) fail('更新紀錄最上面一版不是目前版本');
for (const v of CHANGELOG) if (v.items.length < 1 || v.items.length > 6) fail(`v${v.version} 要有 1 到 6 條`);

const md = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
const parsed = [];
for (const line of md.split('\n')) {
  const m = line.match(/^## v(\d+\.\d+)\s*$/);
  if (m) parsed.push({ version: m[1], items: [] });
  else if (line.startsWith('- ') && parsed.length) parsed.at(-1).items.push(line.slice(2).trim());
}
if (JSON.stringify(parsed) !== JSON.stringify(CHANGELOG)) fail('CHANGELOG.md 和畫面上的更新紀錄不一致');
// 離線快取：版本要一致，每個檔案都要列進去；程式檔也要先預載，第一次打開才快
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
if (!sw.includes(`'werewolf-v${VERSION}'`)) fail('sw.js 的快取版本沒有更新');
for (const [dir, ext] of [['js', '.js'], ['js/ui', '.js'], ['js/roles', '.js'], ['css', '.css'], ['fonts', '.woff2'], ['icons', '.png']]) {
  for (const f of readdirSync(new URL(`../${dir}/`, import.meta.url)).filter((x) => x.endsWith(ext))) {
    if (!sw.includes(`'./${dir}/${f}'`)) fail(`sw.js 沒有快取 ${dir}/${f}`);
    if (ext === '.js' && f !== 'main.js' && !html.includes(`<link rel="modulepreload" href="${dir}/${f}">`)) fail(`index.html 沒有預載 ${dir}/${f}`);
  }
}
for (const [, f] of html.matchAll(/(?:href|src)="([^":]+\.\w+)"/g)) if (!existsSync(new URL(`../${f}`, import.meta.url))) fail(`index.html 用了不存在的檔案 ${f}`);
for (const [, f] of sw.matchAll(/'\.\/([^'$]+\.\w+)'/g)) if (!existsSync(new URL(`../${f}`, import.meta.url))) fail(`sw.js 列了不存在的檔案 ${f}`);
console.log(`版本 v${VERSION}，更新紀錄一致，署名正確`);
