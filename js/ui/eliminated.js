// ELIMINATED 公布出局：全站唯一的大動畫。名字放大置中，接著紙條翻開，約 1.2 秒後出現「繼續」。
// 關閉「公開身分」時，三種身分的畫面與動畫完全一樣。

import { h, topbar } from './dom.js';
import { ROLE_LABEL } from '../game.js';
import { playSound } from '../audio.js';
import { vibrate } from '../device.js';

const REVEAL_AT = 450;

export function mount(root, ctx) {
  const g = ctx.store.get().game;
  const p = g.players[g.lastOut.id];
  const line = g.rules.reveal ? `出局，他是${ROLE_LABEL[p.role]}` : '出局';
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const btn = h('button', {
    type: 'button',
    class: 'btn btn-primary btn-block',
    onClick: () => ctx.actions.afterElimination(),
  }, '繼續');

  root.append(
    topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.lastOut.round} 輪`)),
    h('div', { class: 'stage out-stage', role: 'status', 'aria-label': `${p.name} ${line}` },
      h('p', { class: 'out-name' }, p.name),
      h('div', { class: 'out-note' }, h('p', { class: 'out-line' }, line))),
    h('div', { class: 'actions out-actions' }, btn));

  const nameEl = root.querySelector('.out-name');
  const len = Math.max(1, Array.from(p.name).length);
  nameEl.style.fontSize = `clamp(48px, calc((min(100vw, 720px) - 48px) / ${len}), 120px)`;

  const t = setTimeout(() => {
    if (ctx.soundOn()) playSound('reveal');
    vibrate(60);
  }, reduced ? 0 : REVEAL_AT);

  return {
    destroy() { clearTimeout(t); },
  };
}
