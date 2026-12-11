// DESCRIBING 描述輪：所有人依座位排成一圈，輪到的人用重點色標出。
// 出局的人留在原位、灰掉加刪除線（保留座位感）。

import { h, topbar } from './dom.js';
import { playSound } from '../audio.js';
import { vibrate } from '../device.js';

export function mount(root, ctx) {
  let timerId = 0;
  let timerKey = '';
  let remaining = 0;
  let ro = null;

  function render() {
    const g = ctx.store.get().game;
    const { order, pos } = g.speak;
    const currentId = order[pos];
    const current = g.players[currentId];
    const isLast = pos >= order.length - 1;

    const seats = g.players.map((p) => h('li', {
      class: `seat${p.id === currentId ? ' is-current' : ''}${p.alive ? '' : ' is-out'}`,
      'aria-current': p.id === currentId ? 'true' : null,
    }, h('span', { class: 'seat-name' }, p.name), p.alive ? null : h('span', { class: 'sr-only' }, '（已出局）')));

    const timerEl = h('p', { class: 'speak-timer', 'aria-live': 'off' });
    const centerName = h('p', { class: 'speak-name' }, current.name);
    const center = h('div', { class: 'ring-center' },
      h('p', { class: 'speak-lead' }, '輪到'),
      centerName,
      g.rules.timer ? timerEl : null,
      h('p', { class: 'speak-count' }, `第 ${pos + 1} 位，共 ${order.length} 位`));

    const ringLine = h('div', { class: 'ring-line', 'aria-hidden': 'true' });
    const seatList = h('ol', { class: 'ring-seats', 'aria-label': '座位' }, seats);
    const ring = h('div', { class: 'ring' }, ringLine, seatList, center);

    const btn = h('button', {
      type: 'button',
      class: 'btn btn-primary btn-block',
      onClick: () => {
        if (isLast) ctx.actions.startVoting();
        else ctx.actions.nextSpeaker();
      },
    }, isLast ? '開始投票' : '下一位');

    root.replaceChildren(
      topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.round} 輪`)),
      h('div', { class: 'stage describe' }, ring),
      h('div', { class: 'actions' }, btn));

    layoutRing(ring, ringLine, Array.from(seatList.children), center, centerName, current.name);
    if (ro) ro.disconnect();
    if ('ResizeObserver' in window) {
      ro = new ResizeObserver(() => layoutRing(ring, ringLine, Array.from(seatList.children), center, centerName, current.name));
      ro.observe(ring);
    }

    // 計時：每換一個人重新開始；時間到只響聲，不會自動換人
    const key = `${g.round}-${pos}`;
    if (g.rules.timer) {
      if (key !== timerKey) {
        timerKey = key;
        remaining = g.rules.timer;
        clearInterval(timerId);
        timerId = setInterval(() => {
          remaining -= 1;
          paintTimer(timerEl);
          if (remaining === 0) {
            clearInterval(timerId);
            if (ctx.soundOn()) playSound('timeup');
            vibrate([120, 80, 120]);
          }
        }, 1000);
      }
      paintTimer(timerEl);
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
 * 依容器大小把座位排成橢圓（從正上方開始順時針）。
 * 平板直放時接近圓形；手機變成直立的橢圓，名字才不會擠在一起。
 */
function layoutRing(ring, line, seats, center, centerName, name) {
  const w = ring.clientWidth;
  const hgt = ring.clientHeight;
  if (!w || !hgt) return;
  const n = seats.length;
  const wide = w >= 600;
  const seatW = wide ? 132 : 86;
  const seatH = wide ? 64 : 48;
  const rx = Math.max(60, w / 2 - seatW / 2 - 4);
  const ry = Math.max(60, hgt / 2 - seatH / 2 - 4);
  ring.style.setProperty('--seat-w', `${seatW}px`);
  line.style.width = `${rx * 2}px`;
  line.style.height = `${ry * 2}px`;
  seats.forEach((el, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    el.style.left = `${w / 2 + rx * Math.cos(a)}px`;
    el.style.top = `${hgt / 2 + ry * Math.sin(a)}px`;
  });
  // 中間的名字：在圈內放得下的最大字級（平板至少 48px）
  const innerW = Math.max(120, (rx - seatW / 2) * 2 * 0.86);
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
  center.style.width = `${innerW}px`;
  centerName.style.fontSize = `${size}px`;
  centerName.classList.toggle('two-lines', lines > 1);
}
