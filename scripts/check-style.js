// 視覺規則檢查：node scripts/check-style.js
// 1. 沒有任何 3D 變形（Safari 容易出事，也是之前「詞中間出現左右相反的字」的原因）
// 2. 漸層只有一個：紙條的摺痕
// 3. 印章紅只用在印章
// 4. 只有兩種字體
// 5. 動畫與過渡只動 transform、opacity、clip-path（外加 visibility 開關與交接畫面名字的模糊）

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(root, 'css/style.css'), 'utf8');
const jsFiles = [
  ...readdirSync(join(root, 'js')).filter((f) => f.endsWith('.js')).map((f) => `js/${f}`),
  ...readdirSync(join(root, 'js/ui')).filter((f) => f.endsWith('.js')).map((f) => `js/ui/${f}`),
  'index.html',
];
const problems = [];

// 1. 3D
const THREE_D = /rotate[XYZ]\s*\(|rotate3d|perspective|preserve-3d|backface-visibility|translate3d|translateZ|scale3d|scaleZ|matrix3d/i;
for (const [name, text] of [['css/style.css', css], ...jsFiles.map((f) => [f, readFileSync(join(root, f), 'utf8')])]) {
  text.split('\n').forEach((line, i) => {
    if (THREE_D.test(line)) problems.push(`${name}:${i + 1} 有 3D 變形：${line.trim()}`);
  });
}

// 把 CSS 拆成 [選擇器, 內容]（@keyframes、@media 裡面的也算）
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [];
const re = /([^{}]+)\{([^{}]*)\}/g;
let m;
while ((m = re.exec(noComments))) rules.push([m[1].trim().replace(/^@media[^{]*\{/, '').trim(), m[2]]);

// 2. 漸層
const grads = rules.filter(([, body]) => /gradient\(/.test(body));
if (grads.length !== 1 || !grads[0][0].includes('.note-crease')) {
  problems.push(`漸層只能出現在 .note-crease，現在在：${grads.map(([s]) => s).join('、') || '（沒有）'}`);
}

// 3. 印章紅
const redHex = (noComments.match(/#E0362C/gi) || []).length;
if (redHex !== 1) problems.push(`#E0362C 只能定義一次（--stamp），現在出現 ${redHex} 次`);
for (const [sel, body] of rules) {
  if (body.includes('var(--stamp)') && !/stamp/.test(sel)) problems.push(`印章紅用在印章以外：${sel}`);
}
for (const f of jsFiles) {
  if (/E0362C|--stamp/i.test(readFileSync(join(root, f), 'utf8'))) problems.push(`${f} 直接用了印章紅`);
}

// 4. 字體
const fams = new Set();
for (const [, body] of rules) {
  for (const fm of body.matchAll(/font-family:\s*([^;]+);/g)) fams.add(fm[1].trim());
}
for (const f of fams) {
  if (!/var\(--font-(ui|card)\)/.test(f) && !/^"(LXGW WenKai TC|Noto Sans TC)"$/.test(f)) problems.push(`多了一個字體：${f}`);
}
const faces = (noComments.match(/@font-face/g) || []).length;
if (faces !== 2) problems.push(`@font-face 應該只有 2 個，現在 ${faces} 個`);

// 5. 動畫只動 transform、opacity、clip-path
const OK_PROPS = new Set(['transform', 'opacity', 'clip-path', '-webkit-clip-path', 'visibility', 'filter']);
for (const [sel, body] of rules) {
  for (const tm of body.matchAll(/transition:\s*([^;]+);/g)) {
    if (tm[1].trim() === 'none' || tm[1].includes('!important')) continue;
    for (const part of tm[1].split(/,(?![^(]*\))/)) {
      const prop = part.trim().split(/\s+/)[0];
      if (!OK_PROPS.has(prop)) problems.push(`${sel} 的過渡動到 ${prop}`);
    }
  }
}
const kfRe = /@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g;
while ((m = kfRe.exec(noComments))) {
  for (const pm of m[2].matchAll(/([a-z-]+)\s*:/g)) {
    if (!OK_PROPS.has(pm[1])) problems.push(`@keyframes ${m[1]} 動到 ${pm[1]}`);
  }
}

if (problems.length) {
  for (const p of problems) console.log(`  - ${p}`);
  process.exit(1);
}
console.log('沒有 3D 變形；漸層只有摺痕；印章紅只在印章；只有兩種字體；動畫只動 transform、opacity、clip-path');
