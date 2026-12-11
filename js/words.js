// 詞庫：載入、組成抽詞池、抽詞、避免最近用過的詞組重複出現。
// 除了 loadWords 用到 fetch，其他都是純函式。

import { cryptoRandomInt } from './game.js';
import { load, save } from './storage.js';

export const CATEGORIES = [
  '食物飲料', '零食甜點', '日常用品', '地點場所', '動物', '交通',
  '職業', '校園生活', '台灣在地', '娛樂休閒', '科技產品', '運動',
];

export const RECENT_MAX = 60;

let builtinCache = null;

/** 載入內建詞庫。失敗時回傳空陣列（設定頁會說明原因），不丟錯。 */
export async function loadWords(url = 'data/words.json') {
  if (builtinCache) return builtinCache;
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    builtinCache = sanitizeWords(data);
  } catch {
    builtinCache = [];
  }
  return builtinCache;
}

export function sanitizeWords(data) {
  if (!Array.isArray(data)) return [];
  return data.filter((p) => p
    && typeof p.id === 'string' && p.id
    && typeof p.a === 'string' && p.a.trim()
    && typeof p.b === 'string' && p.b.trim()
    && CATEGORIES.includes(p.category));
}

/** 依設定組出可以抽的詞組。mode：'mix' 自訂與內建混合；'custom' 只用自訂。 */
export function buildPool({ builtin = [], custom = [], categories = CATEGORIES, mode = 'mix' }) {
  const pool = [];
  if (mode !== 'custom') {
    const set = new Set(categories);
    for (const p of builtin) if (set.has(p.category)) pool.push(p);
  }
  for (const p of custom) pool.push(p);
  return pool;
}

/** 抽詞池是空的時候，用一句白話說明為什麼。 */
export function poolProblem({ builtin = [], custom = [], categories = CATEGORIES, mode = 'mix' }) {
  if (mode === 'custom' && custom.length === 0) return '選了只用自訂詞組，但還沒有新增任何自訂詞組';
  if (mode !== 'custom' && categories.length === 0) return '詞庫至少要選一個分類';
  if (buildPool({ builtin, custom, categories, mode }).length === 0) {
    return '詞庫沒有載入成功，請新增自訂詞組，或連上網路後重新整理';
  }
  return '';
}

/**
 * 抽一組詞。
 * - 最近 RECENT_MAX 組用過的不會再抽到
 * - 可用的不夠時，從最舊的紀錄開始清掉
 * - 隨機決定哪個詞給平民、哪個給臥底
 * 回傳 null 代表池子是空的。
 */
export function pickPair(pool, recent = [], randInt = cryptoRandomInt) {
  if (!pool || pool.length === 0) return null;
  const rec = Array.isArray(recent) ? recent.filter((x) => typeof x === 'string') : [];
  let used = new Set(rec);
  let available = pool.filter((p) => !used.has(p.id));
  while (available.length === 0 && rec.length > 0) {
    rec.shift();
    used = new Set(rec);
    available = pool.filter((p) => !used.has(p.id));
  }
  const pair = available[randInt(available.length)];
  const swap = randInt(2) === 1;
  rec.push(pair.id);
  while (rec.length > RECENT_MAX) rec.shift();
  return {
    pairId: pair.id,
    category: pair.category,
    civilian: swap ? pair.b : pair.a,
    undercover: swap ? pair.a : pair.b,
    recent: rec,
  };
}

export function loadRecent() {
  const r = load('recent', []);
  return Array.isArray(r) ? r.filter((x) => typeof x === 'string').slice(-RECENT_MAX) : [];
}

export function saveRecent(list) {
  save('recent', list.slice(-RECENT_MAX));
}
