// DESCRIBING 描述輪：圓桌。每個人是一張小紙片，依座位順時針排在桌邊。
// 輪到的人：紙片放大 1.3 倍、變鈷藍底白字、往桌子中心移一點，換人時 250ms 平滑過渡。
// 出局的人留在原位：紙片變灰、加刪除線、蓋一個小的「出局」印章（保留座位感）。

import { h, topbar } from './dom.js';
import { playSound } from '../audio.js';
import { vibrate } from '../device.js';

const CURRENT_SCALE = 1.3;
const PULL_IN = 0.12; // 輪到的人往桌子中心移動的比例

export function mount(root, ctx) {
  let timerId = 0;
  let timerKey = '';
  let remaining = 0;
  let ro = null;
  let built = null; // 這一輪的固定 DOM：換人時只改 class，才有過渡動畫

  function build(g) {
    const seats = g.players.map((p) => h('li', {
      class: `seat${p.alive ? '' : ' is-out'}`,
      dataset: { id: String(p.id) },
    },
    h('span', { class: 'seat-name seat-name-ink' }, p.name),
    h('span', { class: 'seat-name-on', 'aria-hidden': 'true' }, p.name),
    p.alive ? null : h('span', { class: 'stamp stamp-mini seat-stamp', 'aria-hidden': 'true' }, '出局'),
    p.alive ? null : h('span', { class: 'sr-only' }, '（已出局）')));

    const table = h('div', { class: 'table-top', 'aria-hidden': 'true' });
    const mark = h('div', { class: 'table-mark', 'aria-hidden': 'true' },
      h('span', { class: 'table-mark-unit' }, '第'),
      h('span', { class: 'table-mark-num' }, String(g.round)),
      h('span', { class: 'table-mark-unit' }, '輪'));
    const seatList = h('ol', { class: 'ring-seats', 'aria-label': '座位' }, seats);
    const timerEl = h('p', { class: 'speak-timer', 'aria-live': 'off' });
    const centerName = h('p', { class: 'speak-name' });
    const count = h('p', { class: 'speak-count' });
    const center = h('div', { class: 'ring-center' },
      h('p', { class: 'speak-lead' }, '輪到'),
      centerName,
      g.rules.timer ? timerEl : null,
      count);
    const ring = h('div', { class: 'ring' }, table, mark, seatList, center);

    const btn = h('button', {
      type: 'button',
      class: 'btn btn-primary btn-block',
      onClick: () => {
        const s = ctx.store.get().game.speak;
        if (s.pos >= s.order.length - 1) ctx.actions.startVoting();
        else ctx.actions.nextSpeaker();
      },
    });

    root.replaceChildren(
      topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.round} 輪`)),
      h('div', { class: 'stage describe' }, ring),
      h('div', { class: 'actions' }, btn));

    built = { key: `${g.id}-${g.round}`, ring, table, mark, seats, center, centerName, timerEl, count, btn, geo: null };
    if (ro) ro.disconnect();
    if ('ResizeObserver' in window) {
      ro = new ResizeObserver(() => { layout(); paintCurrent(); });
      ro.observe(ring);
    }
  }

  function layout() {
    const g = ctx.store.get().game;
    const b = built;
    const name = g.players[g.speak.order[g.speak.pos]].name;
    b.geo = layoutTable(b.ring, b.table, b.mark, b.seats, b.center, b.centerName, name);
  }

  // 目前發言者：放大、變色、往中心移；其他人回原位
  function paintCurrent() {
    const g = ctx.store.get().game;
    const b = built;
    const currentId = g.speak.order[g.speak.pos];
    b.seats.forEach((el) => {
      const isCur = Number(el.dataset.id) === currentId;
      el.classList.toggle('is-current', isCur);
      if (isCur) el.setAttribute('aria-current', 'true');
      else el.removeAttribute('aria-current');
      const pull = isCur && b.geo ? pullFor(b, Number(el.dataset.id)) : null;
      el.style.setProperty('--dx', `${pull ? pull[0] : 0}px`);
      el.style.setProperty('--dy', `${pull ? pull[1] : 0}px`);
    });
  }

  function render() {
    const g = ctx.store.get().game;
    if (!built || built.key !== `${g.id}-${g.round}`) {
      build(g);
      layout();
    }
    const { order, pos } = g.speak;
    const current = g.players[order[pos]];
    const isLast = pos >= order.length - 1;
    const b = built;
    b.centerName.textContent = current.name;
    b.count.textContent = `第 ${pos + 1} 位，共 ${order.length} 位`;
    b.btn.textContent = isLast ? '開始投票' : '下一位';
    fitCenterName(b, current.name);
    paintCurrent();

    // 計時：每換一個人重新開始；時間到只響聲，不會自動換人
    const key = `${g.round}-${pos}`;
    if (g.rules.timer) {
      if (key !== timerKey) {
        timerKey = key;
        remaining = g.rules.timer;
        clearInterval(timerId);
        timerId = setInterval(() => {
          remaining -= 1;
          paintTimer(b.timerEl);
          if (remaining === 0) {
            clearInterval(timerId);
            if (ctx.soundOn()) playSound('timeup');
            vibrate([120, 80, 120]);
          }
        }, 1000);
      }
      paintTimer(b.timerEl);
    }
  }

  function paintTimer(el) {
    if (!el) return;
    if (remaining <= 0) {
      el.textContent = '時間到';
      el.classList.add('is-up');
    } else {
      el.textContent = `${remaining} 秒`;
      el.classList.remove('is-up');
    }
  }

  render();

  return {
    update: render,
    destroy() {
      clearInterval(timerId);
      if (ro) ro.disconnect();
    },
  };
}

/**
 * 輪到的人往桌子中心移一點；但放大後不能碰到中間的「輪到 ○○○」。
 * 碰到就少移一點，最多退回原位。
 */
function pullFor(b, id) {
  const { pull, k, seatW, seatH } = b.geo;
  const [x, y] = pull[id];
  const cw = b.center.offsetWidth / 2 + 4;
  const ch = b.center.offsetHeight / 2 + 4;
  const hw = (seatW * CURRENT_SCALE) / 2;
  const hh = (seatH * CURRENT_SCALE) / 2;
  for (let f = k; f > 0; f -= 0.01) {
    const px = x * (1 - f);
    const py = y * (1 - f);
    if (Math.abs(px) >= cw + hw || Math.abs(py) >= ch + hh) return [Math.round(-x * f), Math.round(-y * f)];
  }
  return [0, 0];
}

/** 依目前的桌子大小，把中間的名字縮到放得下（平板至少 48px）。 */
function fitCenterName(b, name) {
  if (!b.geo) return;
  const { innerW, wide } = b.geo;
  const len = Math.max(1, Array.from(name).length);
  const maxPx = wide ? 104 : 56;
  const minPx = wide ? 48 : 40;
  let size = Math.floor(innerW / len);
  let lines = 1;
  if (size < minPx) {
    size = minPx;
    lines = 2;
  }
  size = Math.min(maxPx, size);
  b.center.style.maxWidth = `${innerW}px`; // 寬度跟著字走，才知道真正佔多大
  b.centerName.style.fontSize = `${size}px`;
  b.centerName.classList.toggle('two-lines', lines > 1);
}

/** 沿著橢圓（rx = ry 時就是正圓）等弧長取 n 個點，從正上方開始順時針。 */
function pointsOnOval(n, rx, ry) {
  const steps = 720;
  const pts = [];
  const cum = [0];
  let prev = [0, -ry];
  pts.push(prev);
  for (let i = 1; i <= steps; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / steps;
    const p = [rx * Math.cos(a), ry * Math.sin(a)];
    cum.push(cum[i - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1]));
    pts.push(p);
    prev = p;
  }
  const total = cum[steps];
  const out = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const target = (k * total) / n;
    while (j < steps && cum[j + 1] < target) j++;
    out.push(pts[j]);
  }
  return out;
}

function overlaps(pts, w, hgt) {
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      if (Math.abs(pts[i][0] - pts[j][0]) < w && Math.abs(pts[i][1] - pts[j][1]) < hgt) return true;
    }
  }
  return false;
}

/**
 * 畫桌子、排紙片。桌子盡量是正圓；手機直放、人又多時名字會擠在一起，
 * 這時才把桌子往上下拉長成橢圓，直到紙片不重疊為止。
 */
function layoutTable(ring, table, mark, seats, center, centerName, name) {
  const w = ring.clientWidth;
  const hgt = ring.clientHeight;
  if (!w || !hgt) return null;
  const n = seats.length;
  const wide = w >= 600;
  const seatW = wide ? 132 : 84;
  ring.style.setProperty('--seat-w', `${seatW}px`);
  const seatH = Math.max(...seats.map((el) => el.offsetHeight), wide ? 44 : 36);
  // 放大 1.3 倍的那一張也要在範圍內
  const growW = (seatW * (CURRENT_SCALE - 1)) / 2;
  const growH = (seatH * (CURRENT_SCALE - 1)) / 2;
  const maxRx = w / 2 - seatW / 2 - growW - 2;
  const maxRy = hgt / 2 - seatH / 2 - growH - 2;
  // 桌子盡量大：人少時兩側不一定有人，可以比「半寬」再大一點，只要每張紙片都在範圍內
  const fits = (rr) => pointsOnOval(n, rr, rr).every(([x, y]) =>
    Math.abs(x) <= w / 2 - seatW / 2 - growW - 2 && Math.abs(y) <= hgt / 2 - seatH / 2 - growH - 2);
  let r = Math.max(60, Math.min(maxRx, maxRy));
  while (fits(r + 4) && r < Math.min(w, hgt)) r += 4;
  const rx = r;
  // 手機直放：橫向太窄，正圓會很小、擠到中間的名字，所以拉成直立的橢圓桌
  let ry = wide || n < 7 ? r : Math.max(r, Math.min(maxRy, r * 1.5));
  let pts = pointsOnOval(n, rx, ry);
  const gapW = seatW * 1.15 + 6;
  const gapH = seatH * 1.15 + 6;
  while (overlaps(pts, gapW, gapH) && ry < maxRy) {
    ry = Math.min(maxRy, ry + 6);
    pts = pointsOnOval(n, rx, ry);
  }
  table.style.width = `${rx * 2}px`;
  table.style.height = `${ry * 2}px`;
  const pull = [];
  seats.forEach((el, i) => {
    const [x, y] = pts[i];
    el.style.left = `${w / 2 + x}px`;
    el.style.top = `${hgt / 2 + y}px`;
    pull[Number(el.dataset.id)] = [x, y];
  });
  // 浮水印輪數：至少 160px
  const markSize = Math.max(160, Math.min(320, rx * 0.9));
  mark.style.setProperty('--mark-size', `${markSize}px`);
  const k = wide ? PULL_IN : PULL_IN / 2;
  let innerW = Math.max(120, (rx * (1 - k) - (seatW * CURRENT_SCALE) / 2) * 2 - 12);
  // 中間的字不能伸到旁邊紙片底下
  const bandH = wide ? 110 : 80;
  pts.forEach(([x, y]) => {
    if (Math.abs(y) - (seatH * CURRENT_SCALE) / 2 < bandH) {
      innerW = Math.min(innerW, (Math.abs(x) - (seatW * CURRENT_SCALE) / 2 - 6) * 2);
    }
  });
  innerW = Math.max(110, innerW);
  const geo = { innerW, wide, pull, k, seatW, seatH };
  fitCenterName({ geo, center, centerName }, name);
  return geo;
}
