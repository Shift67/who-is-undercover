// VOTING 投票：每個存活的人輪流，對著螢幕上的名條點一下 = 投一票。
// 點在哪裡，就在那裡蓋一個圈選章（圓圈裡一個「卜」），同時爆開一下：
// 這個人第 1 票是橘色的小爆炸，第 2 票是粉紅色、更大更強，之後每多一票再更強。
// 最後一個人投完自動開票：最高票只有一人 → 出局；平票 → 平票加賽。
// 點錯可以按「上一票投錯了」收回；最後一票投錯，可以從選單「復原上一次出局」回來重投。

import { h, topbar } from './dom.js';
import { voteChoices } from '../game.js';
import { vibrate } from '../device.js';
import { playSound } from '../audio.js';

const LOCK_MS = 380; // 投完一票後短暫鎖住，避免同一個人連點兩下算成下一個人的票
const LAST_VOTE_HOLD = 900; // 最後一票：先讓大家看到章和爆炸，再開票

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** 圈選章：圓圈裡一個「卜」。 */
function voteStamp(i, at, fresh) {
  const [fx, fy] = at || [0.5, 0.5];
  // 每個章的角度由位置決定（不是亂數），重新整理後長得一樣
  const tilt = Math.round(((fx * 97 + fy * 61) % 1) * 30 - 15);
  return h('span', {
    class: `vote-stamp${fresh ? ' is-new' : ''}`,
    dataset: { i: String(i) },
    style: { left: `${fx * 100}%`, top: `${fy * 100}%`, '--tilt': `${tilt}deg` },
    'aria-hidden': 'true',
  }, '卜');
}

/** 在畫面上 (x, y) 爆開。level：這個人目前第幾票。 */
function burst(x, y, level) {
  if (reduced()) return;
  const k = Math.min(level, 5);
  const color = level <= 1 ? '#FF8A1F' : '#FF4FA3';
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
  let lockUntil = 0;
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
      const btn = h('button', {
        type: 'button',
        class: 'vote-btn',
        onClick: (e) => onVote(e, p.id),
      }, marks, h('span', { class: 'vote-name' }, p.name), selfTag);
      buttons.set(p.id, { btn, marks, selfTag, name: p.name });
      return btn;
    }));
    const voterEl = h('p', { class: 'vote-voter' });
    const hint = h('p', { class: 'vote-hint' },
      v.restrict ? '只能投平票的人，點一下就算一票' : '點你要投的人，點一下就算一票');
    const voters = h('ol', { class: 'tie-order vote-voters', 'aria-label': '投票順序' });
    const undoBtn = h('button', {
      type: 'button',
      class: 'btn btn-block btn-quiet',
      onClick: () => {
        if (pending) return;
        lockUntil = 0;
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
    if (pending || Date.now() < lockUntil || v.ballots.length >= v.order.length) return;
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

    lockUntil = Date.now() + LOCK_MS;
    burst(cx, cy, level);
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
      built.buttons.get(target).marks.append(voteStamp(v.ballots.length, at, true));
      built.voterEl.textContent = '開票';
      pending = setTimeout(() => {
        pending = 0;
        if (ctx.store.get().screen === 'VOTING') ctx.actions.castVote(target, at);
      }, reduced() ? 0 : LAST_VOTE_HOLD);
      return;
    }
    built.freshIndex = v.ballots.length;
    ctx.actions.castVote(target, at);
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
      built.voterEl.textContent = g.players[voterId].name;
      built.voterEl.classList.remove('fade-in');
      void built.voterEl.offsetWidth;
      built.voterEl.classList.add('fade-in');
    }

    for (const [id, b] of built.buttons) {
      const self = id === voterId;
      b.btn.disabled = !choices.has(id);
      b.btn.classList.toggle('is-self', self);
      b.selfTag.hidden = !self;
      b.btn.setAttribute('aria-label', self ? `${b.name}（自己，不能投）` : `投給 ${b.name}`);
      // 章：照投票紀錄補上新的、拿掉收回的
      const want = v.ballots.map((bl, i) => [bl, i]).filter(([bl]) => bl.target === id);
      const have = new Map([...b.marks.children].map((m) => [Number(m.dataset.i), m]));
      for (const [i, m] of have) if (!want.some(([, wi]) => wi === i)) m.remove();
      for (const [bl, i] of want) {
        if (!have.has(i)) b.marks.append(voteStamp(i, bl.at, i === built.freshIndex));
      }
    }
    built.freshIndex = -1;

    built.voters.replaceChildren(...v.order.map((id, i) => h('li', {
      class: `tie-item${i === pos ? ' is-current' : ''}${i < v.ballots.length ? ' is-done' : ''}`,
    }, g.players[id].name)));

    const n = v.ballots.length;
    built.undoBtn.disabled = n === 0;
    built.undoBtn.textContent = n ? `上一票投錯了（${g.players[v.order[n - 1]].name}重投）` : '上一票投錯了';
  }

  render();
  return {
    update: render,
    destroy() { clearTimeout(pending); pending = 0; },
  };
}
