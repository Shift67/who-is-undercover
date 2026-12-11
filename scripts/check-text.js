// 全文檢查：node scripts/check-text.js
// 掃過專案裡所有文字檔，找簡體字、大陸用語、emoji。
// 檢查清單本身（simplified-chars.js）和這兩支檢查程式不掃，因為裡面本來就列著要抓的字。

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, extname } from 'node:path';
import { SIMPLIFIED_CHARS, MAINLAND_TERMS, EMOJI_RE } from './simplified-chars.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const SKIP_DIRS = new Set(['fonts', 'icons', 'node_modules', '.git']);
const SKIP_FILES = new Set(['scripts/simplified-chars.js', 'scripts/check-text.js', 'scripts/check-words.js']);
const TEXT_EXT = new Set(['.html', '.css', '.js', '.json', '.md', '.txt', '.webmanifest', '.py']);

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (!SKIP_DIRS.has(name)) out.push(...walk(p));
    } else if (TEXT_EXT.has(extname(name))) {
      out.push(p);
    }
  }
  return out;
}

const problems = [];
let scanned = 0;
for (const file of walk(root)) {
  const rel = relative(root, file).split('\\').join('/');
  if (SKIP_FILES.has(rel)) continue;
  scanned++;
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const at = `${rel}:${i + 1}`;
    const bad = Array.from(line).filter((c) => SIMPLIFIED_CHARS.has(c));
    if (bad.length) problems.push(`${at} 簡體字或非台灣慣用字形：${[...new Set(bad)].join('')}`);
    for (const t of MAINLAND_TERMS) if (line.includes(t)) problems.push(`${at} 大陸用語：${t}`);
    const m = line.match(new RegExp(EMOJI_RE.source, 'gu'));
    if (m) problems.push(`${at} emoji：${m.join(' ')}`);
  });
}

console.log(`掃過 ${scanned} 個檔案`);
if (problems.length) {
  for (const p of problems) console.log(`  - ${p}`);
  process.exit(1);
}
console.log('沒有簡體字、沒有大陸用語、沒有 emoji');
