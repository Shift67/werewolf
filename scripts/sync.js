// 把重複的東西自動寫好：npm run sync。改了角色、台詞、版本號，或多了少了 js 檔案之後跑一次。
// 加 --check 只檢查，不寫檔案（npm run check 會跑）。
//
// - data/voice-lines.json：共用台詞（data/common-lines.json）加上每個角色檔案的 lines
// - sw.js：快取版本、js 檔案清單
// - index.html：js 檔案預載清單
// - CHANGELOG.md：照 js/version.js
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { ROLE } from '../js/roles/index.js';
import { VERSION, CHANGELOG } from '../js/version.js';

const at = (f) => new URL(`../${f}`, import.meta.url);
const read = (f) => readFileSync(at(f), 'utf8');
const js = ['js', 'js/roles', 'js/ui'].flatMap((d) => readdirSync(at(`${d}/`)).filter((f) => f.endsWith('.js')).sort().map((f) => `${d}/${f}`));

/** 整段一樣開頭的連續幾行，換成新的一整段。 */
const swap = (text, line, rows) => {
  let first = true;
  return text.replace(new RegExp(`(?:^${line}\\n)+`, 'gm'), () => { const out = first ? `${rows.join('\n')}\n` : ''; first = false; return out; });
};

const common = JSON.parse(read('data/common-lines.json'));
const lines = { ...common.lines };
for (const r of Object.values(ROLE)) for (const [k, text] of Object.entries(r.lines)) lines[k === 'is' ? `is_${r.id}` : `${r.id}_${k}`] = text;

const files = {
  'data/voice-lines.json': `${JSON.stringify({ ...common, lines }, null, 2)}\n`,
  'sw.js': swap(read('sw.js').replace(/'werewolf-v[\d.]+'/, `'werewolf-v${VERSION}'`), "  '\\./js/.*',", ['js/main.js', ...js.filter((f) => f !== 'js/main.js')].map((f) => `  './${f}',`)),
  'index.html': swap(read('index.html'), '<link rel="modulepreload".*>', js.filter((f) => f !== 'js/main.js').map((f) => `<link rel="modulepreload" href="${f}">`)),
  'CHANGELOG.md': `${read('CHANGELOG.md').split(/^## /m)[0]}${CHANGELOG.map((v) => `## v${v.version}\n\n${v.items.map((x) => `- ${x}`).join('\n')}\n`).join('\n')}`,
};
const old = Object.entries(files).filter(([f, text]) => read(f) !== text).map(([f]) => f);
if (process.argv.includes('--check')) {
  if (old.length) { console.error(`先跑 npm run sync：${old.join('、')} 不是最新的`); process.exit(1); }
  console.log('台詞、快取清單、更新紀錄都是最新的');
} else {
  for (const f of old) writeFileSync(at(f), files[f]);
  console.log(old.length ? `已更新 ${old.join('、')}` : '都是最新的');
}
