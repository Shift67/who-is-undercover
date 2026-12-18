// DESCRIBING 描述輪：圓桌。每個人是桌邊的一張小紙片，放在他實際坐的方向。
// 輪到的人：紙片放大 1.3 倍、變鈷藍底白字、往桌子中心移一點，換人時 250ms 平滑過渡。
// 「名字轉向每個人」開啟時，中間的「輪到 ○○○」會轉向那個人，平板放桌上不用轉。
// 玩的時候也可以拖動紙片，調整每個人坐的位置（順序跟著改）。
// 出局的人留在原位：紙片變灰、加刪除線、蓋一個小的「出局」印章（保留座位感）。

import { h, topbar } from './dom.js';
import { playSound } from '../audio.js';
import { vibrate } from '../device.js';
import { createSeatMap } from './seatmap.js';

export function mount(root, ctx) {
  let timerId = 0;
  let timerKey = '';
  let remaining = 0;
  let built = null;
  let centerRot = 0; // 中間文字目前的角度（累加，換人時走最短的方向轉）

  function build(g) {
    const mark = h('div', { class: 'table-mark', 'aria-hidden': 'true' },
      h('span', { class: 'table-mark-unit' }, '第'),
      h('span', { class: 'table-mark-num' }, String(g.round)),
      h('span', { class: 'table-mark-unit' }, '輪'));
    const timerEl = h('p', { class: 'speak-timer', 'aria-live': 'off' });
    const centerName = h('p', { class: 'speak-name' });
    const count = h('p', { class: 'speak-count' });
    const center = h('div', { class: 'ring-center' },
      h('p', { class: 'speak-lead' }, '輪到'),
      centerName,
      g.rules.timer ? timerEl : null,
      count);
    const map = createSeatMap({
      editable: true,
      label: '座位（可以拖動調整）',
      center: h('div', { class: 'ring-middle' }, mark, center),
      onMove: (id, angle) => ctx.actions.moveSeat(id, angle),
    });
    const ring = h('div', { class: 'ring' }, map.el);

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
      h('div', { class: 'stage describe' }, ring, h('p', { class: 'ring-hint' }, '拖動名字可以調整座位')),
      h('div', { class: 'actions' }, btn));

    built = { key: `${g.id}-${g.round}`, map, mark, center, centerName, timerEl, count, btn };
  }

  function render() {
    const g = ctx.store.get().game;
    if (!built || built.key !== `${g.id}-${g.round}`) build(g);
    const { order, pos } = g.speak;
    const currentId = order[pos];
    const current = g.players[currentId];
    const isLast = pos >= order.length - 1;
    const b = built;
    const faceOut = g.rules.faceOut !== false;
    const angles = Array.isArray(g.angles) && g.angles.length === g.players.length
      ? g.angles : g.players.map((p, i) => 180 + (i * 360) / g.players.length);

    const geo = b.map.set({
      names: g.players.map((p) => p.name),
      angles,
      current: currentId,
      out: g.players.filter((p) => !p.alive).map((p) => p.id),
      faceOut,
    });
    b.centerName.textContent = current.name;
    b.count.textContent = `第 ${pos + 1} 位，共 ${order.length} 位`;
    b.btn.textContent = isLast ? '開始投票' : '下一位';
    fitCenter(b, current.name, geo);

    // 中間的字轉向輪到的人（走最短的方向）
    const target = faceOut ? angles[currentId] + 180 : 0;
    const delta = ((((target - centerRot) % 360) + 540) % 360) - 180;
    centerRot += delta;
    b.center.style.setProperty('--rot', `${centerRot}deg`);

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
      built?.map.destroy();
    },
  };
}

/**
 * 中間的「輪到 ○○○」要放進桌子中間的圓裡（不管轉到哪個角度都放得下）。
 * 平板上名字至少 48px，太長就換行。
 */
function fitCenter(b, name, geo) {
  if (!geo) return;
  const R = geo.inner;
  const len = Math.max(1, Array.from(name).length);
  const maxPx = geo.wide ? 104 : 56;
  const minPx = geo.wide ? 48 : 36;
  b.mark.style.setProperty('--mark-size', `${Math.max(160, Math.min(300, R * 1.1))}px`);
  let size = maxPx;
  for (let i = 0; i < 3; i++) {
    b.centerName.style.fontSize = `${size}px`;
    b.center.style.width = 'auto';
    const hc = b.center.offsetHeight;
    const half = Math.sqrt(Math.max(0, R * R - (hc / 2) * (hc / 2)));
    const w = Math.max(100, half * 2 - 8);
    b.center.style.width = `${w}px`;
    size = Math.max(minPx, Math.min(maxPx, Math.floor(w / len)));
  }
  b.centerName.style.fontSize = `${size}px`;
  b.centerName.classList.toggle('two-lines', size * len > parseFloat(b.center.style.width));
  // 桌子太小（手機、人很多）放不下時，整塊一起縮小，不能壓到桌邊的人
  const halfDiag = Math.hypot(b.center.offsetWidth, b.center.offsetHeight) / 2;
  const scale = halfDiag > R ? R / halfDiag : 1;
  b.center.style.setProperty('--cs', String(Math.round(scale * 1000) / 1000));
}
