// 看詞卡片（摺起來的紙條）：發詞和「忘記自己的詞」共用同一張卡片。
//
// 防偷看的硬性規定（不要隨便改）：
// - 平民、臥底、白板的卡片在打開前完全一樣：同一個 DOM 結構、同樣的尺寸、文字、紙紋、動畫時間。
// - 卡片尺寸由 CSS 固定，不隨字數改變；詞的字級只影響卡片背面的文字。
// - 沒有 3D 翻轉：正面、背面是疊在同一位置的兩層，用 visibility 切換，背面用 clip-path 從摺痕展開。
// - 手指放開、移出卡片、pointercancel、切到背景、視窗失焦 → 立刻蓋回（0ms）。

import { h } from './dom.js';
import { BLANK } from '../game.js';
import { playSound } from '../audio.js';

/**
 * 做一張看詞卡片。onOpen 在每次打開時呼叫（只要第一次的話，由呼叫的人自己判斷）。
 * 回傳 { card, start, close, destroy }：card 放進畫面後呼叫 start() 開始量字級。
 */
export function createNote(ctx, g, player, onOpen = () => {}) {
  const isBlank = player.role === BLANK;
  const word = isBlank ? '你是白板' : g.words[player.role];

  const wordEl = h('p', { class: 'note-word' }, word);
  const back = h('div', { class: `note-face note-back paper-grain${isBlank ? ' is-blank' : ''}`, 'aria-hidden': 'true' },
    h('span', { class: 'note-crease', 'aria-hidden': 'true' }),
    h('div', { class: 'note-content' },
      wordEl,
      isBlank ? h('p', { class: 'note-sub' }, '你沒有詞，聽別人怎麼說，混進去') : null));
  const front = h('div', { class: 'note-face note-front' },
    h('span', { class: 'note-crease', 'aria-hidden': 'true' }),
    h('p', { class: 'note-hint' }, '按住看詞'));
  const seal = h('div', { class: 'note-seal', 'aria-hidden': 'true' }, '祕');
  const card = h('div', {
    class: 'note',
    role: 'button',
    tabindex: '0',
    'aria-label': '按住看詞',
  }, h('div', { class: 'note-paper paper-grain', 'aria-hidden': 'true' }), front, back, seal);

  let active = null; // 目前按住卡片的 pointerId
  let keyHeld = false;

  const open = () => {
    if (card.classList.contains('open')) return;
    card.classList.add('open');
    if (ctx.soundOn()) playSound('unfold');
    back.removeAttribute('aria-hidden');
    onOpen();
  };
  const close = () => {
    active = null;
    keyHeld = false;
    card.classList.remove('open');
    back.setAttribute('aria-hidden', 'true');
  };

  const onDown = (e) => {
    if (e.button != null && e.button > 0) return;
    e.preventDefault();
    if (active !== null) return;
    active = e.pointerId;
    // 觸控會自動 capture，放掉才收得到 pointerleave
    try { if (card.hasPointerCapture(e.pointerId)) card.releasePointerCapture(e.pointerId); } catch { /* 略過 */ }
    open();
  };
  const onEnd = (e) => { if (active !== null && e.pointerId === active) close(); };
  const onMove = (e) => {
    if (active === null || e.pointerId !== active) return;
    const r = card.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
  };
  const onKeyDown = (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); keyHeld = true; open(); }
  };
  const onKeyUp = (e) => { if (keyHeld && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); close(); } };
  const onHide = () => close();
  const onVis = () => { if (document.visibilityState !== 'visible') close(); };
  const stop = (e) => e.preventDefault();

  card.addEventListener('pointerdown', onDown);
  card.addEventListener('pointerup', onEnd);
  card.addEventListener('pointercancel', onEnd);
  card.addEventListener('pointerleave', onEnd);
  card.addEventListener('pointermove', onMove);
  card.addEventListener('contextmenu', stop);
  card.addEventListener('touchstart', stop, { passive: false });
  card.addEventListener('keydown', onKeyDown);
  card.addEventListener('keyup', onKeyUp);
  card.addEventListener('blur', onHide);
  window.addEventListener('pointerup', onEnd, true);
  window.addEventListener('pointercancel', onEnd, true);
  window.addEventListener('blur', onHide);
  window.addEventListener('pagehide', onHide);
  document.addEventListener('visibilitychange', onVis);

  const fit = () => fitWord(wordEl, card, isBlank ? 0.6 : 1);
  function start() {
    fit();
    if (document.fonts && document.fonts.load) {
      document.fonts.load(`700 100px "LXGW WenKai TC"`, word).then(fit, () => {});
    }
    window.addEventListener('resize', fit);
  }
  function destroy() {
    close();
    window.removeEventListener('pointerup', onEnd, true);
    window.removeEventListener('pointercancel', onEnd, true);
    window.removeEventListener('blur', onHide);
    window.removeEventListener('pagehide', onHide);
    window.removeEventListener('resize', fit);
    document.removeEventListener('visibilitychange', onVis);
  }
  return { card, start, close, destroy };
}

/** 卡片尺寸固定；詞的字級依卡片內寬自動縮到一行放得下。 */
export function fitWord(wordEl, card, scale = 1) {
  const content = wordEl.parentElement;
  const avail = content.clientWidth;
  if (!avail) return;
  const probe = document.createElement('span');
  probe.className = 'note-word-probe';
  probe.textContent = wordEl.textContent;
  document.body.append(probe);
  const w = probe.getBoundingClientRect().width;
  probe.remove();
  const max = Math.round(card.clientWidth * 0.22 * scale);
  const size = w > 0 ? Math.min(max, Math.floor((100 * avail) / w)) : max;
  wordEl.style.fontSize = `${size}px`;
}
