// 詞庫自檢：node scripts/check-words.js
// 檢查：格式、無空字串、無重複詞組（含 a/b 對調）、每類數量、總數、
//       無簡體字、無大陸用語、無 emoji、兩個詞字數差、不能出現遊戲角色名稱。

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { SIMPLIFIED_CHARS, MAINLAND_TERMS, RESERVED_WORDS, EMOJI_RE } from './simplified-chars.js';

const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, '..', 'data', 'words.json');

const CATEGORIES = [
  '食物飲料', '零食甜點', '日常用品', '地點場所', '動物', '交通',
  '職業', '校園生活', '台灣在地', '娛樂休閒', '科技產品', '運動',
];
const MIN_PER_CATEGORY = 30;
const MIN_TOTAL = 360;
const MAX_LEN_DIFF = 2;

const errors = [];
const notes = [];
const err = (msg) => errors.push(msg);

let data;
try {
  data = JSON.parse(readFileSync(file, 'utf8'));
} catch (e) {
  console.error(`讀不到或無法解析 ${file}：${e.message}`);
  process.exit(1);
}

if (!Array.isArray(data)) {
  console.error('words.json 最外層要是陣列');
  process.exit(1);
}

const norm = (s) => String(s).normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const len = (s) => Array.from(String(s).replace(/\s+/g, '')).length;

const ids = new Set();
const pairKeys = new Map();
const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
const wordUse = new Map();

data.forEach((p, i) => {
  const where = `第 ${i + 1} 筆（${p?.id ?? '沒有 id'}）`;
  if (!p || typeof p !== 'object') { err(`${where}：不是物件`); return; }
  const keys = Object.keys(p).sort().join(',');
  if (keys !== 'a,b,category,id') err(`${where}：欄位要剛好是 id、category、a、b，現在是 ${keys}`);
  for (const k of ['id', 'category', 'a', 'b']) {
    if (typeof p[k] !== 'string' || !p[k].trim()) err(`${where}：${k} 是空字串或不是字串`);
  }
  if (typeof p.a !== 'string' || typeof p.b !== 'string') return;
  if (p.a !== p.a.trim() || p.b !== p.b.trim()) err(`${where}：詞的前後有多餘空白`);

  if (ids.has(p.id)) err(`${where}：id 重複`);
  ids.add(p.id);
  if (!/^[a-z]+-\d{3}$/.test(p.id)) err(`${where}：id 格式要像 food-001`);

  if (!CATEGORIES.includes(p.category)) err(`${where}：未知的分類「${p.category}」`);
  else counts[p.category]++;

  if (norm(p.a) === norm(p.b)) err(`${where}：兩個詞一樣「${p.a}」`);

  const key = [norm(p.a), norm(p.b)].sort().join('|');
  if (pairKeys.has(key)) err(`${where}：和 ${pairKeys.get(key)} 是同一組（含 a/b 對調）「${p.a} / ${p.b}」`);
  else pairKeys.set(key, p.id);

  const d = Math.abs(len(p.a) - len(p.b));
  if (d > MAX_LEN_DIFF) err(`${where}：兩個詞字數差 ${d}（${p.a} / ${p.b}），最多 ${MAX_LEN_DIFF}`);

  for (const w of [p.a, p.b]) {
    const bad = Array.from(w).filter((c) => SIMPLIFIED_CHARS.has(c));
    if (bad.length) err(`${where}：「${w}」有簡體字或非台灣慣用字形：${bad.join('')}`);
    for (const t of MAINLAND_TERMS) if (w.includes(t)) err(`${where}：「${w}」是大陸用語（${t}）`);
    for (const r of RESERVED_WORDS) if (w.includes(r)) err(`${where}：「${w}」含有遊戲角色名稱「${r}」，會跟卡片搞混`);
    if (EMOJI_RE.test(w)) err(`${where}：「${w}」有 emoji`);
    if (len(w) > 6) err(`${where}：「${w}」太長，卡片放不下`);
    wordUse.set(w, (wordUse.get(w) || 0) + 1);
  }
  if (norm(p.a).includes(norm(p.b)) || norm(p.b).includes(norm(p.a))) {
    notes.push(`${p.id}「${p.a} / ${p.b}」一個詞包含另一個詞，請人工確認不是上下位關係`);
  }
});

for (const c of CATEGORIES) {
  if (counts[c] < MIN_PER_CATEGORY) err(`分類「${c}」只有 ${counts[c]} 組，至少要 ${MIN_PER_CATEGORY} 組`);
}
if (data.length < MIN_TOTAL) err(`總共只有 ${data.length} 組，至少要 ${MIN_TOTAL} 組`);

const repeated = [...wordUse].filter(([, n]) => n > 2);
for (const [w, n] of repeated) notes.push(`「${w}」出現在 ${n} 組裡，玩久了可能覺得重複`);

console.log(`詞庫：${data.length} 組`);
for (const c of CATEGORIES) console.log(`  ${c.padEnd(5, '　')} ${String(counts[c]).padStart(3)} 組`);
if (notes.length) {
  console.log('\n提醒（不算錯誤）：');
  for (const n of notes) console.log(`  - ${n}`);
}
if (errors.length) {
  console.log(`\n發現 ${errors.length} 個問題：`);
  for (const e of errors) console.log(`  - ${e}`);
  process.exit(1);
}
console.log('\n全部通過');
