// VOTING 投票：每個存活的人輪流，對著螢幕上的名條點一下 = 投一票。
// 點在哪裡，就在那裡蓋一個圈選章（圓圈裡一個「卜」），同時爆開一下。自己也可以投自己。
// 每一票隨機一個鮮豔的顏色（連續兩票不同色），這一票的爆炸和章同一個顏色。
// 同一個人第 1 票是小爆炸，第 2 票更大更強，之後每多一票再更強。
// 身上有 2 票以上的人，名條外面圍一圈火焰框（一圈起伏擺動的火舌形狀，沒有火的圖、沒有漸層發光），
// 顏色跟他身上最後一個章一樣，票越多火舌越高、動得越快。
// 最後一個人投完自動開票：最高票只有一人 → 出局；平票 → 平票加賽。
// 點錯可以按「上一票投錯了」收回；最後一票投錯，可以從選單「復原上一次出局」回來重投。

import { h, topbar, nameStyle } from './dom.js';
import { voteChoices, pickVoteColor } from '../game.js';
import { vibrate } from '../device.js';
import { playSound } from '../audio.js';

const LAST_VOTE_HOLD = 900; // 最後一票：先讓大家看到章和爆炸，再開票

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** 圈選章：圓圈裡一個「卜」。 */
function voteStamp(i, at, fresh, color) {
  const [fx, fy] = at || [0.5, 0.5];
  // 每個章的角度由位置決定（不是亂數），重新整理後長得一樣
  const tilt = Math.round(((fx * 97 + fy * 61) % 1) * 30 - 15);
  return h('span', {
    class: `vote-stamp${fresh ? ' is-new' : ''}`,
    dataset: { i: String(i) },
    style: { left: `${fx * 100}%`, top: `${fy * 100}%`, '--tilt': `${tilt}deg`, '--vc': color || '#2F4BFF' },
    'aria-hidden': 'true',
  }, '卜');
}

/** 在畫面上 (x, y) 爆開。level：這個人目前第幾票。 */
function burst(x, y, level, color) {
  if (reduced()) return;
  const k = Math.min(level, 5);
  const sparks = 8 + (k - 1) * 5;
  const dist = 46 + (k - 1) * 26;
  const dur = 460 + (k - 1) * 90;
  const kids = [h('i', { class: 'boom-flash' }), h('i', { class: 'boom-ring' })];
  if (k >= 2) kids.push(h('i', { class: 'boom-ring boom-ring-2' }));
  if (k >= 3) kids.push(h('i', { class: 'boom-ring boom-ring-3' }));
  for (let j = 0; j < sparks; j++) {
    const a = (360 / sparks) * j + (j % 2 ? 360 / sparks / 2 : 0);
    const d = dist * (j % 3 === 0 ? 1 : j % 3 === 1 ? 0.72 : 0.86);
    kids.push(h('i', { class: 'boom-spark', style: { '--a': `${a}deg`, '--d': `${-d}px` } }));
  }
  const el = h('div', {
    class: `boom boom-l${k}`,
    style: { left: `${x}px`, top: `${y}px`, '--c': color, '--s': String(0.8 + k * 0.35), '--dur': `${dur}ms` },
    'aria-hidden': 'true',
  }, kids);
  document.body.append(el);
  setTimeout(() => el.remove(), dur + 80);
}

export function mount(root, ctx) {
  let pending = 0; // 最後一票的開票計時
  let built = null;

  function game() {
    return ctx.store.get().game;
  }

  // 這一輪（或這次加賽）的名條固定不重建，蓋上去的章和爆炸才不會被洗掉
  function build(g) {
    const v = g.vote;
    const list = g.players.filter((p) => p.alive && (!v.restrict || v.restrict.includes(p.id)));
    const buttons = new Map();
    const grid = h('div', { class: `vote-grid${list.length <= 4 ? ' few' : ''}` }, list.map((p) => {
      const marks = h('span', { class: 'vote-marks', 'aria-hidden': 'true' });
      const selfTag = h('span', { class: 'vote-self' }, '自己');
      const flame = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      flame.setAttribute('class', 'vote-flame');
      flame.setAttribute('aria-hidden', 'true');
      const btn = h('button', {
        type: 'button',
        class: 'vote-btn',
        // 手指一碰到就算一票，不等 click：連續快點每一下都算，也不會被當成雙擊放大
        onPointerdown: (e) => {
          if (e.pointerType !== 'mouse' || e.button === 0) { e.preventDefault(); onVote(e, p.id); }
        },
        // 鍵盤（Enter、空白鍵）沒有 pointerdown，只有 click
        onClick: (e) => { if (e.detail === 0) onVote(e, p.id); },
      }, flame, marks, h('span', { class: 'vote-name' }, p.name), selfTag);
      buttons.set(p.id, { btn, marks, selfTag, flame, name: p.name, votes: 0, color: '' });
      return btn;
    }));
    // iPad Safari：快速連點時擋掉「雙擊放大」。票已經在 pointerdown 算過了，不需要後面的 click。
    grid.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    grid.addEventListener('dblclick', (e) => e.preventDefault());
    const voterEl = h('p', { class: 'vote-voter' });
    const hint = h('p', { class: 'vote-hint' },
      v.restrict ? '只能投平票的人，點一下就算一票' : '點你要投的人，點一下就算一票');
    const voters = h('ol', { class: 'tie-order vote-voters', 'aria-label': '投票順序' });
    const undoBtn = h('button', {
      type: 'button',
      class: 'btn btn-block btn-quiet',
      onClick: () => {
        if (pending) return;
        ctx.actions.undoVote();
      },
    });
    root.replaceChildren(
      topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.round} 輪 · ${v.restrict ? '加賽投票' : '投票'}`)),
      h('div', { class: 'stage vote' },
        h('p', { class: 'vote-lead' }, '輪到'),
        voterEl,
        hint,
        grid,
        voters),
      h('div', { class: 'actions' }, undoBtn));
    built = { key: voteKey(g), buttons, voterEl, voters, undoBtn, freshIndex: -1 };
  }

  function voteKey(g) {
    const v = g.vote;
    return `${g.id}-${g.round}-${v.ties}-${(v.restrict || []).join(',')}`;
  }

  function onVote(e, target) {
    const g = game();
    const v = g.vote;
    if (pending || v.ballots.length >= v.order.length) return;
    const voterId = v.order[v.ballots.length];
    if (!voteChoices(g.players, voterId, v.restrict).includes(target)) return;
    const btn = e.currentTarget;
    const r = btn.getBoundingClientRect();
    // 鍵盤按的（沒有座標）就蓋在中間
    const hasPoint = e.clientX || e.clientY;
    const cx = hasPoint ? e.clientX : r.left + r.width / 2;
    const cy = hasPoint ? e.clientY : r.top + r.height / 2;
    // 章不能超出名條
    const pad = 22;
    const fx = Math.min(1 - pad / r.width, Math.max(pad / r.width, (cx - r.left) / r.width));
    const fy = Math.min(1 - pad / r.height, Math.max(pad / r.height, (cy - r.top) / r.height));
    const at = [fx, fy];
    const level = v.ballots.filter((b) => b.target === target).length + 1;
    const prevColor = v.ballots.length ? v.ballots[v.ballots.length - 1].color : null;
    const color = pickVoteColor(prevColor);

    burst(cx, cy, level, color);
    if (ctx.soundOn()) playSound('vote', level);
    vibrate(level >= 2 ? [20, 30, 40] : 20);
    if (!reduced()) {
      btn.classList.remove(`is-hit-1`, `is-hit-2`, `is-hit-3`);
      void btn.offsetWidth;
      btn.classList.add(`is-hit-${Math.min(level, 3)}`);
    }

    const isLast = v.ballots.length === v.order.length - 1;
    if (isLast) {
      // 最後一票：先把章蓋上去讓大家看到，再開票
      const b = built.buttons.get(target);
      b.marks.append(voteStamp(v.ballots.length, at, true, color));
      b.votes = level;
      b.color = color;
      built.voterEl.textContent = '開票';
      pending = setTimeout(() => {
        pending = 0;
        if (ctx.store.get().screen === 'VOTING') ctx.actions.castVote(target, at, color);
      }, reduced() ? 0 : LAST_VOTE_HOLD);
      return;
    }
    built.freshIndex = v.ballots.length;
    ctx.actions.castVote(target, at, color);
  }

  function render() {
    const g = game();
    const v = g.vote;
    if (!Array.isArray(v.order) || !Array.isArray(v.ballots)) return; // 舊存檔，等狀態補好
    if (!built || built.key !== voteKey(g)) build(g);
    const pos = Math.min(v.ballots.length, v.order.length - 1);
    const voterId = v.order[pos];
    const choices = new Set(voteChoices(g.players, voterId, v.restrict));

    // 輪到誰：換人時淡入一下
    if (built.voterEl.textContent !== g.players[voterId].name) {
      const name = g.players[voterId].name;
      built.voterEl.textContent = name;
      Object.assign(built.voterEl.style, nameStyle(name, 80, 36, '(min(100vw, 760px) - 48px)'));
      built.voterEl.classList.remove('fade-in');
      void built.voterEl.offsetWidth;
      built.voterEl.classList.add('fade-in');
    }

    for (const [id, b] of built.buttons) {
      const self = id === voterId;
      b.btn.disabled = !choices.has(id);
      b.btn.classList.toggle('is-self', self);
      b.selfTag.hidden = !self;
      b.btn.setAttribute('aria-label', `投給 ${b.name}`);
      // 章：照投票紀錄補上新的、拿掉收回的
      const want = v.ballots.map((bl, i) => [bl, i]).filter(([bl]) => bl.target === id);
      const have = new Map([...b.marks.children].map((m) => [Number(m.dataset.i), m]));
      for (const [i, m] of have) if (!want.some(([, wi]) => wi === i)) m.remove();
      for (const [bl, i] of want) {
        if (!have.has(i)) b.marks.append(voteStamp(i, bl.at, i === built.freshIndex, bl.color));
      }
      // 火焰框：2 票以上才有，顏色跟最後一個章一樣
      b.votes = want.length;
      b.color = want.length ? want[want.length - 1][0].color || '#2F4BFF' : '';
      b.btn.classList.toggle('has-flame', b.votes >= 2);
      if (b.votes < 2) b.flame.replaceChildren();
    }
    built.freshIndex = -1;

    built.voters.replaceChildren(...v.order.map((id, i) => h('li', {
      class: `tie-item${i === pos ? ' is-current' : ''}${i < v.ballots.length ? ' is-done' : ''}`,
    }, g.players[id].name)));

    const n = v.ballots.length;
    built.undoBtn.disabled = n === 0;
    built.undoBtn.textContent = n ? `上一票投錯了（${g.players[v.order[n - 1]].name}重投）` : '上一票投錯了';
  }

  // 火焰框動畫：約 30fps 重畫有 2 票以上的名條；減少動態時停在固定的樣子
  let rafId = 0;
  let tickCount = 0;
  const tick = (now) => {
    rafId = requestAnimationFrame(tick);
    tickCount += 1;
    if (tickCount % 2) return;
    if (!built) return;
    const t = reduced() ? 0 : now / 1000;
    for (const b of built.buttons.values()) {
      if (b.votes >= 2) paintFlame(b, t);
      else if (b.flame.firstChild) b.flame.replaceChildren();
    }
  };

  render();
  rafId = requestAnimationFrame(tick);
  return {
    update: render,
    destroy() { clearTimeout(pending); pending = 0; cancelAnimationFrame(rafId); },
  };
}

/** 火焰框的形狀：沿著名條一圈，火舌尖和凹處交錯，用曲線畫成圓滑的火舌；上緣高、下緣矮。 */
function flamePath(w, h, amp, t, P) {
  const per = 2 * (w + h);
  const N = Math.max(20, Math.round(per / 14)) * 2;
  const pts = [];
  for (let i = 0; i < N; i++) {
    const d = (i / N) * per;
    let x; let y; let nx; let ny; let tx; let ty; let bias;
    if (d < w) { x = d; y = 0; nx = 0; ny = -1; tx = 1; ty = 0; bias = 1.35; }
    else if (d < w + h) { x = w; y = d - w; nx = 1; ny = 0; tx = 0; ty = 1; bias = 1; }
    else if (d < 2 * w + h) { x = w - (d - w - h); y = h; nx = 0; ny = 1; tx = -1; ty = 0; bias = 0.6; }
    else { x = 0; y = h - (d - 2 * w - h); nx = -1; ny = 0; tx = 0; ty = -1; bias = 1; }
    const near = 12;
    if (x < near && y < near) { nx = -0.7; ny = -0.7; }
    else if (x > w - near && y < near) { nx = 0.7; ny = -0.7; }
    else if (x > w - near && y > h - near) { nx = 0.7; ny = 0.7; }
    else if (x < near && y > h - near) { nx = -0.7; ny = 0.7; }
    let off;
    let sway = 0;
    if (i % 2 === 0) {
      off = amp * bias * (0.45 + 0.55 * Math.abs(Math.sin(i * 0.93 + t * 2.7) * 0.6 + Math.sin(i * 0.37 - t * 1.9) * 0.4));
      sway = Math.sin(i * 1.3 + t * 4.2) * amp * 0.25;
    } else {
      off = amp * 0.12;
    }
    pts.push([P + x + nx * (3 + off) + tx * sway, P + y + ny * (3 + off) + ty * sway]);
  }
  const f = (v) => v.toFixed(1);
  let d = `M${f(pts[1][0])} ${f(pts[1][1])}`;
  for (let i = 2; i <= N; i += 2) {
    const tip = pts[i % N];
    const next = pts[(i + 1) % N];
    d += `Q${f(tip[0])} ${f(tip[1])} ${f(next[0])} ${f(next[1])}`;
  }
  // 內圈貼著名條，用 evenodd 挖空，只剩一圈框
  d += `ZM${P - 1} ${P - 1}H${P + w + 1}V${P + h + 1}H${P - 1}Z`;
  return d;
}

function paintFlame(b, t) {
  const w = b.btn.offsetWidth;
  const h = b.btn.offsetHeight;
  if (!w || !h) return;
  const amp = Math.min(26, 11 + (b.votes - 2) * 5); // 票越多，火舌越高
  const P = Math.ceil(amp * 1.4) + 8;
  const speed = 1 + (b.votes - 2) * 0.35; // 票越多，動得越快
  const svg = b.flame;
  svg.setAttribute('width', String(w + 2 * P));
  svg.setAttribute('height', String(h + 2 * P));
  svg.style.left = `${-P}px`;
  svg.style.top = `${-P}px`;
  let path = svg.firstChild;
  if (!path) {
    path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('fill-rule', 'evenodd');
    svg.append(path);
  }
  path.setAttribute('fill', b.color);
  path.setAttribute('d', flamePath(w, h, amp, t * speed, P));
}
