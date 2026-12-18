// ELIMINATED 公布出局：蓋印章。
// 背景變暗 → 名字紙條出現 → 印章紅的「出局」從上方砸下來，回彈一下、畫面震一下。
// 規則「公開身分」開啟時，印章落下 300ms 後，紙條下方逐字打出「他是○○」。
// 關閉「公開身分」時，三種身分的畫面與動畫完全一樣；開啟時三種身分的字數一樣，時間也一樣。

import { h, topbar } from './dom.js';
import { ROLE_LABEL } from '../game.js';
import { playSound } from '../audio.js';
import { vibrate } from '../device.js';

const STAMP_AT = 480; // 印章開始落下
const STAMP_MS = 220;
const IMPACT_AT = STAMP_AT + Math.round(STAMP_MS * 0.7); // 印章碰到紙的瞬間
const TYPE_AT = STAMP_AT + STAMP_MS + 300; // 打字機開始
const TYPE_STEP = 110; // 每個字的間隔

export function mount(root, ctx) {
  const g = ctx.store.get().game;
  const p = g.players[g.lastOut.id];
  const reveal = g.rules.reveal;
  const roleLine = reveal ? `他是${ROLE_LABEL[p.role]}` : '';
  const chars = Array.from(roleLine);
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const btnAt = reveal
    ? TYPE_AT + chars.length * TYPE_STEP + 200
    : STAMP_AT + STAMP_MS + 200;

  const btn = h('button', {
    type: 'button',
    class: 'btn btn-primary btn-block',
    onClick: () => ctx.actions.afterElimination(),
  }, '繼續');

  const len = Math.max(1, Array.from(p.name).length);
  const nameEl = h('p', {
    class: 'out-name',
    style: { fontSize: `clamp(44px, calc((min(100vw, 640px) - 144px) / ${len}), 112px)` },
  }, p.name);

  const shake = h('div', { class: 'out-shake', style: { '--impact': `${IMPACT_AT}ms` } },
    h('div', { class: 'out-slip paper-grain' },
      g.lastOut.votes ? h('p', { class: 'out-votes' }, `${g.lastOut.votes} 票`) : null,
      nameEl,
      h('div', { class: 'stamp out-stamp', style: { '--drop-at': `${STAMP_AT}ms` }, 'aria-hidden': 'true' },
        h('span', null, '出'), h('span', null, '局'))));

  const roleEl = h('p', { class: 'out-role', 'aria-hidden': 'true' },
    chars.map((c, k) => h('span', { class: 'ch', style: { animationDelay: `${TYPE_AT + k * TYPE_STEP}ms` } }, c)));

  root.append(
    topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.lastOut.round} 輪`)),
    h('div', {
      class: 'stage out-stage',
      role: 'status',
      'aria-label': reveal ? `${p.name} 出局，${roleLine}` : `${p.name} 出局`,
    }, shake, roleEl),
    h('div', { class: 'actions out-actions', style: { '--btn-at': `${btnAt}ms` } }, btn));

  // 蓋下的瞬間才震動，避免一開始就晃
  shake.classList.add('is-shaking');

  const t = setTimeout(() => {
    if (ctx.soundOn()) playSound('stamp');
    vibrate(40);
  }, reduced ? 0 : IMPACT_AT);

  return {
    destroy() { clearTimeout(t); },
  };
}
