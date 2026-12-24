// 檢查版本號和更新紀錄：CHANGELOG.md 要跟 js/version.js 一致，署名不能被改。
import { readFileSync } from 'node:fs';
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
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
if (!sw.includes('./js/version.js')) fail('sw.js 沒有快取 js/version.js');
console.log(`版本 v${VERSION}，更新紀錄一致，署名正確`);
