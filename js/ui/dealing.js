// DEALING 發詞：每位玩家依座位順序經歷「交接 → 看詞 → 遮蔽轉場」。
//
// 防偷看的硬性規定（不要隨便改）：
// - 平民、臥底、白板的看詞畫面，在卡片翻開前完全一樣：同一個 DOM 結構、同樣的尺寸、文字、動畫時間。
// - 卡片尺寸由 CSS 固定，不隨字數改變；詞的字級只影響卡片背面的文字。
// - 手指放開、移出卡片、pointercancel、切到背景、視窗失焦 → 立刻蓋回（0ms）。
// - 沒有按住看過，「看好了，傳給下一位」不會出現；按下後不能返回。
// - 傳給下一位之前，先全黑 0.6 秒，避免下一個人看到殘影。

import { h, topbar, nameStyle } from './dom.js';
import { BLANK } from '../game.js';

const BLACKOUT_MS = 600;

export function mount(root, ctx) {
  let mode = 'handoff'; // 'handoff' | 'look' | 'black'
  let blackTimer = 0;
  let cleanupLook = null;

  function game() {
    return ctx.store.get().game;
  }

  function progress(g) {
    const n = g.players.length;
    const seen = g.dealing.seen.filter(Boolean).length;
    return h('div', { class: 'deal-progress', 'aria-label': `已看 ${seen} 人，共 ${n} 人` },
      h('span', { class: 'deal-progress-bar' }, h('span', { style: { width: `${(seen / n) * 100}%` } })),
      h('span', { class: 'deal-progress-text' }, `${seen} / ${n}`));
  }

  function render() {
    if (cleanupLook) { cleanupLook(); cleanupLook = null; }
    root.replaceChildren();
    if (mode === 'black') {
      root.append(h('div', { class: 'blackout', 'aria-hidden': 'true' }));
      return;
    }
    const g = game();
    const i = g.dealing.index;
    if (i >= g.players.length) {
      renderDone(g);
      return;
    }
    if (mode === 'handoff') renderHandoff(g, i);
    else renderLook(g, i);
  }

  // (a) 交接畫面
  function renderHandoff(g, i) {
    const name = g.players[i].name;
    root.append(
      topbar(ctx, progress(g)),
      h('div', { class: 'stage handoff' },
        h('p', { class: 'handoff-lead' }, '把平板交給'),
        h('p', { class: 'handoff-name', style: nameStyle(name, 88, 40, '(min(100vw, 720px) - 48px)') }, name)),
      h('div', { class: 'actions' },
        h('button', {
          type: 'button',
          class: 'btn btn-primary btn-block',
          onClick: () => { mode = 'look'; render(); },
        }, `我是 ${name}`)));
  }

  // (b) 看詞畫面
  function renderLook(g, i) {
    const player = g.players[i];
    const isBlank = player.role === BLANK;
    const word = isBlank ? '你是白板' : g.words[player.role];

    const wordEl = h('p', { class: 'note-word' }, word);
    const back = h('div', { class: 'note-face note-back', 'aria-hidden': 'true' },
      h('div', { class: 'note-content' },
        wordEl,
        isBlank ? h('p', { class: 'note-sub' }, '你沒有詞，聽別人怎麼說，混進去') : null));
    const front = h('div', { class: 'note-face note-front' },
      h('div', { class: 'note-content' }, h('p', { class: 'note-hint' }, '按住看詞')));
    const card = h('div', {
      class: 'note',
      role: 'button',
      tabindex: '0',
      'aria-label': '按住看詞',
    }, h('div', { class: 'note-inner' }, front, back));

    const passBtn = h('button', {
      type: 'button',
      class: 'btn btn-primary btn-block',
    }, '看好了，傳給下一位');
    const passWrap = h('div', { class: 'actions pass-wrap' }, passBtn);
    let canPass = g.dealing.seen[i] === true;
    passWrap.classList.toggle('is-hidden', !canPass);
    passBtn.disabled = !canPass;

    let active = null; // 目前按住卡片的 pointerId
    let keyHeld = false;

    const open = () => {
      card.classList.add('open');
      back.removeAttribute('aria-hidden');
      if (!canPass) {
        canPass = true;
        ctx.actions.markSeen();
        passWrap.classList.remove('is-hidden');
        passBtn.disabled = false;
      }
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

    passBtn.addEventListener('click', () => {
      if (!canPass || mode !== 'look') return;
      close();
      ctx.actions.passToNext(false);
      mode = 'black';
      render();
      clearTimeout(blackTimer);
      blackTimer = setTimeout(() => { mode = 'handoff'; render(); }, BLACKOUT_MS);
    });

    root.append(
      topbar(ctx, progress(g)),
      h('div', { class: 'stage look' }, card),
      passWrap);

    const fit = () => fitWord(wordEl, card);
    fit();
    if (document.fonts && document.fonts.load) {
      document.fonts.load(`700 100px "LXGW WenKai TC"`, word).then(fit, () => {});
    }
    window.addEventListener('resize', fit);

    cleanupLook = () => {
      close();
      window.removeEventListener('pointerup', onEnd, true);
      window.removeEventListener('pointercancel', onEnd, true);
      window.removeEventListener('blur', onHide);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('resize', fit);
      document.removeEventListener('visibilitychange', onVis);
    };
  }

  function renderDone(g) {
    root.append(
      topbar(ctx, progress(g)),
      h('div', { class: 'stage handoff' },
        h('p', { class: 'done-title' }, '所有人都看過了'),
        h('p', { class: 'done-sub' }, '把平板放到大家中間')),
      h('div', { class: 'actions' },
        h('button', {
          type: 'button',
          class: 'btn btn-primary btn-block',
          onClick: () => ctx.actions.startDescribing(),
        }, '開始')));
  }

  render();

  return {
    update() {
      if (mode === 'black') return;
      render();
    },
    destroy() {
      clearTimeout(blackTimer);
      if (cleanupLook) cleanupLook();
    },
  };
}

/** 卡片尺寸固定；詞的字級依卡片內寬自動縮到一行放得下。 */
export function fitWord(wordEl, card) {
  const content = wordEl.parentElement;
  const avail = content.clientWidth;
  if (!avail) return;
  const probe = document.createElement('span');
  probe.className = 'note-word-probe';
  probe.textContent = wordEl.textContent;
  document.body.append(probe);
  const w = probe.getBoundingClientRect().width;
  probe.remove();
  const max = Math.round(card.clientWidth * 0.22);
  const size = w > 0 ? Math.min(max, Math.floor((100 * avail) / w)) : max;
  wordEl.style.fontSize = `${size}px`;
}
