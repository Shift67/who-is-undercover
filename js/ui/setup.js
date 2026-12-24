// SETUP 設定畫面：玩家、角色、規則、詞庫、怎麼玩、開始。

import { credit } from './credit.js';
import { h, button } from './dom.js';
import {
  MIN_PLAYERS, MAX_PLAYERS, NAME_MAX, cleanName, fillEmptyName, suggestRoles,
  validateRoles, validateNames, normalizeGuess,
} from '../game.js';
import { CATEGORIES, poolProblem } from '../words.js';
import { cleanWord, CUSTOM_WORD_MAX } from '../settings.js';
import { initAudio } from '../audio.js';
import { createSeatMap } from './seatmap.js';
import { evenAngles, ringOrder, normAngle } from '../game.js';

const CURTAIN_MS = 180;

const HOWTO = [
  '大多數人拿到同一個詞，是平民。少數人拿到相似但不同的詞，是臥底。白板沒有詞。',
  '你不會知道自己是平民還是臥底，只知道自己的詞。',
  '每輪每人用一句話描述自己的詞，不能直接說出詞。',
  '說太明白會被臥底聽懂，說太模糊會被當成臥底。',
  '每輪結束投票，票最多的人出局。',
  '臥底和白板全部出局，平民贏。臥底加白板的人數追上平民，臥底方贏。',
  '白板出局時可以猜平民的詞，猜對就自己贏。',
];

function stepper({ label, value, min, max, onChange, big = false, unit = '' }) {
  const numText = h('span', { class: 'stepper-num' });
  const num = h('span', { class: 'stepper-value', 'aria-live': 'polite' }, numText);
  const minus = h('button', { type: 'button', class: 'stepper-btn', 'aria-label': `${label}減一` }, '−');
  const plus = h('button', { type: 'button', class: 'stepper-btn', 'aria-label': `${label}加一` }, '＋');
  const el = h('div', { class: `stepper${big ? ' stepper-big' : ''}`, role: 'group', 'aria-label': label },
    minus, num, plus);
  let cur = value;
  let lo = min;
  let hi = max;
  let shown = value;
  const paint = () => {
    // 數字變了就上下滾一下（150ms）：變大從下面滾上來，變小從上面滾下來
    if (cur !== shown) {
      numText.classList.remove('roll-up', 'roll-down');
      void numText.offsetWidth;
      numText.classList.add(cur > shown ? 'roll-up' : 'roll-down');
      shown = cur;
    }
    numText.textContent = unit ? `${cur} ${unit}` : String(cur);
    minus.disabled = cur <= lo;
    plus.disabled = cur >= hi;
  };
  minus.addEventListener('click', () => { if (cur > lo) { cur--; paint(); onChange(cur); } });
  plus.addEventListener('click', () => { if (cur < hi) { cur++; paint(); onChange(cur); } });
  paint();
  return {
    el,
    set(v, nlo = lo, nhi = hi) { cur = v; lo = nlo; hi = nhi; paint(); },
  };
}

function toggleRow({ title, desc, value, onChange }) {
  const sw = h('span', { class: 'switch', 'aria-hidden': 'true' }, h('span', { class: 'switch-knob' }));
  const row = h('button', {
    type: 'button',
    class: 'toggle-row',
    role: 'switch',
    'aria-checked': String(value),
  },
  h('span', { class: 'toggle-text' },
    h('span', { class: 'toggle-title' }, title),
    h('span', { class: 'toggle-desc' }, desc)),
  sw);
  let cur = value;
  row.addEventListener('click', () => {
    cur = !cur;
    row.setAttribute('aria-checked', String(cur));
    onChange(cur);
  });
  return row;
}

function segmented({ label, options, value, onChange }) {
  const btns = options.map((o) => h('button', {
    type: 'button',
    class: 'seg-btn',
    'aria-pressed': String(o.value === value),
    onClick: () => {
      for (const b of btns) b.setAttribute('aria-pressed', 'false');
      btns[options.indexOf(o)].setAttribute('aria-pressed', 'true');
      onChange(o.value);
    },
  }, o.label));
  return h('div', { class: 'segmented', role: 'group', 'aria-label': label }, btns);
}

export function mount(root, ctx) {
  const s = ctx.getSettings();
  let custom = ctx.getCustom();
  const save = () => ctx.saveSettings(s);

  // ---------- 玩家 ----------
  const countStepper = stepper({
    label: '人數',
    value: s.count,
    min: MIN_PLAYERS,
    max: MAX_PLAYERS,
    big: true,
    unit: '人',
    onChange: (n) => setCount(n),
  });

  const namesList = h('ol', { class: 'names' });

  // ---------- 座位圖 ----------
  // 平板平放在桌子中間：每個點是一個人，拖到他實際坐的方向。拖過別人，名字清單的順序也跟著改。
  if (!Array.isArray(s.angles) || s.angles.length !== s.count) s.angles = evenAngles(s.count);
  const seatMap = createSeatMap({
    editable: true,
    label: '座位圖（拖動調整每個人坐的位置）',
    center: h('div', null,
      h('div', { class: 'tablet-icon', 'aria-hidden': 'true' }, '平板'),
      h('p', { class: 'tablet-icon-note' }, '平放在桌子中間')),
    onMove: (i, angle) => moveSeat(i, angle),
  });
  const seatBox = h('div', { class: 'seat-setup' }, seatMap.el);

  function paintSeats() {
    seatMap.set({
      names: visibleNames().map((n, i) => cleanName(n) || fillEmptyName(visibleNames(), i)),
      angles: s.angles,
      faceOut: s.rules.faceOut !== false,
    });
  }

  function moveSeat(i, angle) {
    const angles = s.angles.slice();
    angles[i] = normAngle(angle);
    // 依新位置重新排順序（從螢幕下方開始順時針）
    const order = ringOrder(angles);
    const vis = visibleNames();
    s.names = [...order.map((k) => vis[k]), ...s.names.slice(s.count)];
    s.angles = order.map((k) => angles[k]);
    save();
    renderNames();
    refresh();
  }

  function visibleNames() {
    return s.names.slice(0, s.count);
  }

  function setCount(n) {
    s.count = n;
    s.angles = evenAngles(n); // 人數變了，重新平均排一圈
    // 加回來的名字如果跟現有的撞名，換成預設名
    const vis = visibleNames();
    for (let i = 0; i < vis.length; i++) {
      const clean = cleanName(vis[i]);
      const dup = vis.slice(0, i).map(cleanName).includes(clean);
      if (!clean || dup) s.names[i] = fillEmptyName(s.names.slice(0, s.count), i);
    }
    if (!s.rolesManual) {
      const sug = suggestRoles(n);
      s.undercover = sug.undercover;
      s.blank = sug.blank;
    }
    save();
    renderNames();
    refresh();
  }

  function commitName(i, input) {
    let v = cleanName(input.value);
    if (!v) v = fillEmptyName(visibleNames(), i);
    s.names[i] = v;
    if (input.value !== v) input.value = v;
    fitNameInput(input);
    save();
    refresh();
  }

  function renderNames() {
    namesList.replaceChildren();
    visibleNames().forEach((name, i) => {
      let composing = false;
      // 用 textarea：長名字會自動換行、整個名字都看得到（按 Enter 不會換行，而是跳到下一格）
      const input = h('textarea', {
        class: 'name-input',
        rows: '1',
        value: name,
        autocomplete: 'off',
        autocapitalize: 'off',
        spellcheck: 'false',
        enterkeyhint: i === s.count - 1 ? 'done' : 'next',
        'aria-label': `第 ${i + 1} 位的名字`,
      });
      const limit = () => {
        const flat = input.value.replace(/[\r\n]+/g, '');
        const chars = Array.from(flat);
        const v = chars.length > NAME_MAX ? chars.slice(0, NAME_MAX).join('') : flat;
        if (v !== input.value) input.value = v;
        fitNameInput(input);
      };
      input.addEventListener('compositionstart', () => { composing = true; });
      input.addEventListener('compositionend', () => { composing = false; limit(); s.names[i] = input.value; refresh(); });
      input.addEventListener('input', () => {
        if (!composing) limit(); else fitNameInput(input);
        s.names[i] = input.value;
        refresh();
      });
      input.addEventListener('change', () => commitName(i, input));
      input.addEventListener('blur', () => commitName(i, input));
      input.addEventListener('focus', () => input.select());
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || composing || e.isComposing) return;
        e.preventDefault();
        const next = namesList.querySelectorAll('.name-input')[i + 1];
        if (next) next.focus(); else input.blur();
      });
      const handle = h('span', {
        class: 'drag-handle',
        role: 'button',
        tabindex: '-1',
        'aria-label': `拖曳調整第 ${i + 1} 位的座位`,
      }, h('i'), h('i'), h('i'));
      handle.addEventListener('pointerdown', (e) => startDrag(e, row));
      const row = h('li', { class: 'name-row', dataset: { index: String(i) } },
        h('span', { class: 'seat-no', 'aria-hidden': 'true' }, String(i + 1)),
        input,
        handle);
      namesList.append(row);
    });
    fitAllNames();
  }

  const fitAllNames = () => namesList.querySelectorAll('.name-input').forEach(fitNameInput);
  window.addEventListener('resize', fitAllNames);

  // 拖曳排序：按住右邊的把手上下拖，放開後依新的順序存起來
  function startDrag(e, row) {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const handle = e.currentTarget;
    try { handle.setPointerCapture(e.pointerId); } catch { /* 略過 */ }
    const rows = () => Array.from(namesList.children);
    const slot0 = rows()[0].offsetTop;
    const stride = rows().length > 1 ? rows()[1].offsetTop - slot0 : row.offsetHeight;
    const grab = e.clientY - row.getBoundingClientRect().top;
    let lastY = e.clientY;
    let raf = 0;
    row.classList.add('dragging');

    const place = () => {
      const listTop = namesList.getBoundingClientRect().top;
      const want = lastY - listTop - grab; // 這一列希望的 top（相對清單）
      const n = rows().length;
      const target = Math.max(0, Math.min(n - 1, Math.round((want - slot0) / stride)));
      const cur = rows().indexOf(row);
      if (target !== cur) {
        const ref = rows().filter((r) => r !== row)[target] || null;
        namesList.insertBefore(row, ref);
      }
      row.style.transform = `translateY(${want - row.offsetTop}px)`;
    };
    const scrollLoop = () => {
      const edge = 72;
      const vh = window.innerHeight;
      let dy = 0;
      if (lastY < edge) dy = -Math.ceil((edge - lastY) / 6);
      else if (lastY > vh - edge - 120) dy = Math.ceil((lastY - (vh - edge - 120)) / 6);
      if (dy) { window.scrollBy(0, dy); place(); }
      raf = requestAnimationFrame(scrollLoop);
    };
    const onMove = (ev) => { lastY = ev.clientY; place(); };
    const onEnd = () => {
      cancelAnimationFrame(raf);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onEnd);
      handle.removeEventListener('pointercancel', onEnd);
      row.classList.remove('dragging');
      row.style.transform = '';
      const order = rows().map((r) => Number(r.dataset.index));
      const vis = visibleNames();
      const reordered = order.map((idx) => vis[idx]);
      s.names = [...reordered, ...s.names.slice(s.count)];
      save();
      renderNames();
      refresh();
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onEnd);
    handle.addEventListener('pointercancel', onEnd);
    raf = requestAnimationFrame(scrollLoop);
  }

  // ---------- 角色 ----------
  const ucStepper = stepper({
    label: '臥底人數',
    value: s.undercover,
    min: 1,
    max: Math.max(1, s.count - 2),
    onChange: (v) => { s.undercover = v; s.rolesManual = true; save(); refresh(); },
  });
  const blankStepper = stepper({
    label: '白板人數',
    value: s.blank,
    min: 0,
    max: Math.max(0, s.count - 3),
    onChange: (v) => { s.blank = v; s.rolesManual = true; save(); refresh(); },
  });
  const roleSummary = h('p', { class: 'role-summary', 'aria-live': 'polite' });
  const suggestBtn = h('button', {
    type: 'button',
    class: 'link-btn',
    onClick: () => {
      const sug = suggestRoles(s.count);
      s.undercover = sug.undercover;
      s.blank = sug.blank;
      s.rolesManual = false;
      save();
      refresh();
    },
  });

  // ---------- 規則 ----------
  const rules = h('div', { class: 'rules' },
    toggleRow({
      title: '出局時公開身分',
      desc: '關：只說「○○○ 出局」。開：會說「○○○ 出局，他是平民／臥底／白板」。',
      value: s.rules.reveal,
      onChange: (v) => { s.rules.reveal = v; save(); },
    }),
    toggleRow({
      title: '白板出局可以猜詞',
      desc: '白板出局時可以猜平民的詞，猜對就自己贏。',
      value: s.rules.blankGuess,
      onChange: (v) => { s.rules.blankGuess = v; save(); },
    }),
    h('div', { class: 'rule-block' },
      h('div', { class: 'toggle-text' },
        h('span', { class: 'toggle-title' }, '描述計時'),
        h('span', { class: 'toggle-desc' }, '時間到會響一聲提醒，但不會自動換人。')),
      segmented({
        label: '描述計時',
        options: [{ label: '關', value: 0 }, { label: '每人 20 秒', value: 20 }, { label: '每人 30 秒', value: 30 }],
        value: s.rules.timer,
        onChange: (v) => { s.rules.timer = v; save(); },
      })),
    toggleRow({
      title: '名字轉向每個人',
      desc: '平板平放在桌子中間時，名字會轉向坐在那一邊的人，不用轉平板。',
      value: s.rules.faceOut !== false,
      onChange: (v) => { s.rules.faceOut = v; save(); paintSeats(); },
    }),
    toggleRow({
      title: '提示音',
      desc: '計時到、出局、結算時發出短短一聲。',
      value: s.rules.sound,
      onChange: (v) => { s.rules.sound = v; save(); },
    }));

  // ---------- 詞庫 ----------
  const chipNote = h('p', { class: 'field-note', 'aria-live': 'polite' });
  let chipNoteTimer = 0;
  const chips = CATEGORIES.map((c) => h('button', {
    type: 'button',
    class: 'chip',
    'aria-pressed': String(s.categories.includes(c)),
    onClick: () => {
      if (s.categories.includes(c)) {
        if (s.categories.length === 1) {
          chipNote.textContent = '至少要選一個分類';
          clearTimeout(chipNoteTimer);
          chipNoteTimer = setTimeout(() => { chipNote.textContent = ''; }, 2400);
          return;
        }
        s.categories = s.categories.filter((x) => x !== c);
      } else {
        s.categories = CATEGORIES.filter((x) => x === c || s.categories.includes(x));
      }
      save();
      paintChips();
      refresh();
    },
  }, c));
  const allBtn = h('button', {
    type: 'button',
    class: 'link-btn',
    onClick: () => { s.categories = CATEGORIES.slice(); save(); paintChips(); refresh(); },
  }, '全選');
  function paintChips() {
    chips.forEach((b, i) => b.setAttribute('aria-pressed', String(s.categories.includes(CATEGORIES[i]))));
    allBtn.hidden = s.categories.length === CATEGORIES.length;
  }

  const customCount = h('span', { class: 'summary-count' });
  const customList = h('ul', { class: 'custom-list' });
  const w1 = h('input', { class: 'word-input', type: 'text', placeholder: '詞 1', 'aria-label': '詞 1', autocomplete: 'off' });
  const w2 = h('input', { class: 'word-input', type: 'text', placeholder: '詞 2', 'aria-label': '詞 2', autocomplete: 'off' });
  const customNote = h('p', { class: 'field-note', 'aria-live': 'polite' });
  const addBtn = button('新增', () => addCustom(), 'btn btn-small');
  for (const inp of [w1, w2]) {
    inp.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      if (inp === w1) w2.focus(); else addCustom();
    });
  }

  function addCustom() {
    const a = cleanWord(w1.value);
    const b = cleanWord(w2.value);
    if (!a || !b) { customNote.textContent = '兩個詞都要填'; return; }
    if (normalizeGuess(a) === normalizeGuess(b)) { customNote.textContent = '兩個詞不能一樣'; return; }
    const key = [normalizeGuess(a), normalizeGuess(b)].sort().join('|');
    if (custom.some((p) => [normalizeGuess(p.a), normalizeGuess(p.b)].sort().join('|') === key)) {
      customNote.textContent = '這組已經有了';
      return;
    }
    const rand = Array.from(globalThis.crypto.getRandomValues(new Uint32Array(2)), (x) => x.toString(36)).join('');
    custom = [...custom, { id: `custom-${rand}`, a, b, category: '自訂' }];
    ctx.saveCustom(custom);
    w1.value = '';
    w2.value = '';
    customNote.textContent = `已新增「${a} / ${b}」`;
    renderCustom();
    refresh();
    w1.focus();
  }

  function renderCustom() {
    customCount.textContent = custom.length ? `${custom.length} 組` : '';
    customList.replaceChildren(...custom.map((p) => h('li', { class: 'custom-item' },
      h('span', { class: 'custom-words' }, `${p.a} / ${p.b}`),
      button('刪除', () => {
        custom = custom.filter((x) => x.id !== p.id);
        ctx.saveCustom(custom);
        customNote.textContent = '';
        renderCustom();
        refresh();
      }, 'btn btn-small btn-quiet'))));
    if (custom.length === 0) customList.append(h('li', { class: 'custom-empty' }, '還沒有自訂詞組'));
  }

  const modeSeg = segmented({
    label: '詞組來源',
    options: [{ label: '自訂與內建混合', value: 'mix' }, { label: '只用自訂詞組', value: 'custom' }],
    value: s.wordMode,
    onChange: (v) => { s.wordMode = v; save(); refresh(); },
  });

  const customBox = h('details', { class: 'fold' },
    h('summary', { class: 'fold-summary' }, h('span', null, '自訂詞組'), customCount),
    h('div', { class: 'fold-body' },
      h('div', { class: 'custom-form' }, w1, h('span', { class: 'slash', 'aria-hidden': 'true' }, '/'), w2, addBtn),
      h('p', { class: 'field-hint' }, `每個詞最多 ${CUSTOM_WORD_MAX} 個字。兩個詞要很像、但有一個明確的差別。`),
      customNote,
      customList));

  const howto = h('details', { class: 'fold' },
    h('summary', { class: 'fold-summary' }, h('span', null, '怎麼玩')),
    h('div', { class: 'fold-body' },
      h('ol', { class: 'howto' }, HOWTO.map((t) => h('li', null, t)))));

  // ---------- 開始 ----------
  const reason = h('p', { class: 'start-reason', 'aria-live': 'polite' });
  let starting = false;
  const startBtn = h('button', {
    type: 'button',
    class: 'btn btn-primary btn-block',
    onClick: () => {
      // iPad 上點按鈕不一定會讓輸入框失焦，這裡統一整理一次名字
      const vis = visibleNames();
      vis.forEach((n, i) => {
        const c = cleanName(n);
        s.names[i] = c || fillEmptyName(s.names.slice(0, s.count), i);
      });
      save();
      if (!check().ok) { refresh(); return; }
      if (starting) return;
      starting = true;
      initAudio(); // iOS 要在點擊當下初始化聲音
      // 先落下全黑舞台，再進第一個交接畫面
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const minWait = new Promise((r) => setTimeout(r, reduced ? 0 : CURTAIN_MS));
      if (!reduced) {
        document.body.append(h('div', { class: 'curtain', 'aria-hidden': 'true' }));
        document.documentElement.dataset.stage = 'dark';
      }
      Promise.all([minWait, ctx.texturesReady()]).then(() => {
        document.querySelectorAll('.curtain').forEach((c) => c.remove());
        ctx.start();
        if (ctx.store.get().screen === 'SETUP') {
          starting = false;
          delete document.documentElement.dataset.stage;
        }
      });
    },
  }, '開始');

  function check() {
    const v = validateRoles(s.count, s.undercover, s.blank);
    if (!v.ok) return v;
    const vis = visibleNames().map((n, i) => cleanName(n) || fillEmptyName(s.names.slice(0, s.count), i));
    const nv = validateNames(vis);
    if (!nv.ok) return nv;
    if (!ctx.wordsReady() && s.wordMode !== 'custom') return { ok: false, reason: '詞庫載入中…' };
    const p = poolProblem({ builtin: ctx.getBuiltin(), custom, categories: s.categories, mode: s.wordMode });
    if (p) return { ok: false, reason: p };
    return { ok: true, reason: '' };
  }

  function refresh() {
    const civ = s.count - s.undercover - s.blank;
    ucStepper.set(s.undercover, 1, Math.max(1, s.count - 2));
    blankStepper.set(s.blank, 0, Math.max(0, s.count - 3));
    roleSummary.textContent = `平民 ${Math.max(civ, 0)} 人 · 臥底 ${s.undercover} 人 · 白板 ${s.blank} 人`;
    const sug = suggestRoles(s.count);
    const differs = sug.undercover !== s.undercover || sug.blank !== s.blank;
    suggestBtn.hidden = !(s.rolesManual && differs);
    suggestBtn.textContent = `建議：${sug.undercover} 臥底 ${sug.blank} 白板`;
    // 重複的名字加框提示
    const vis = visibleNames().map(cleanName);
    namesList.querySelectorAll('.name-input').forEach((inp, i) => {
      const dup = vis[i] && vis.indexOf(vis[i]) !== i;
      const dupEarlier = vis[i] && vis.lastIndexOf(vis[i]) !== i;
      inp.classList.toggle('is-dup', !!(dup || dupEarlier));
    });
    paintSeats();
    const c = check();
    startBtn.disabled = !c.ok;
    reason.textContent = c.ok ? '' : c.reason;
  }

  root.append(
    h('div', { class: 'setup' },
      h('h1', { class: 'setup-title' }, '誰是臥底'),
      h('section', { class: 'section', 'aria-labelledby': 'sec-players' },
        h('h2', { class: 'section-title', id: 'sec-players' }, '玩家'),
        countStepper.el,
        h('p', { class: 'field-hint' }, '照實際坐的位置，順時針排好。按住右邊的把手可以拖曳調整。'),
        namesList),
      h('section', { class: 'section', 'aria-labelledby': 'sec-seats' },
        h('h2', { class: 'section-title', id: 'sec-seats' }, '座位'),
        h('p', { class: 'field-hint' }, '把平板平放在桌子中間，拖動名字到每個人實際坐的位置。拖過別人，順序會跟著改。'),
        seatBox),
      h('section', { class: 'section', 'aria-labelledby': 'sec-roles' },
        h('h2', { class: 'section-title', id: 'sec-roles' }, '角色'),
        h('div', { class: 'role-steppers' },
          h('div', { class: 'role-field' }, h('span', { class: 'role-label' }, '臥底'), ucStepper.el),
          h('div', { class: 'role-field' }, h('span', { class: 'role-label' }, '白板'), blankStepper.el)),
        h('div', { class: 'role-line' }, roleSummary, suggestBtn)),
      h('section', { class: 'section', 'aria-labelledby': 'sec-rules' },
        h('h2', { class: 'section-title', id: 'sec-rules' }, '規則'),
        rules),
      h('section', { class: 'section', 'aria-labelledby': 'sec-words' },
        h('h2', { class: 'section-title', id: 'sec-words' }, '詞庫'),
        h('div', { class: 'chip-head' }, h('span', { class: 'field-hint' }, '從勾選的分類抽詞'), allBtn),
        h('div', { class: 'chips' }, chips),
        chipNote,
        modeSeg,
        customBox),
      h('section', { class: 'section section-last' }, howto),
      credit()),
    h('footer', { class: 'start-bar' }, reason, startBtn));

  renderNames();
  renderCustom();
  paintChips();
  refresh();

  return {
    destroy: () => {
      seatMap.destroy();
      window.removeEventListener('resize', fitAllNames);
    },
    update: () => refresh(),
    wordsLoaded: () => refresh(),
  };
}

/** 名字欄位的高度跟著內容長：名字長就多一行，不會被截掉。 */
function fitNameInput(el) {
  if (!el.isConnected) return;
  el.style.height = 'auto';
  const border = el.offsetHeight - el.clientHeight;
  el.style.height = `${el.scrollHeight + border}px`;
}
