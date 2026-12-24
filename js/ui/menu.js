// 右上角「選單」：暫停、復原上一次出局、結束這局、回設定。後兩者要二次確認。最下方是署名和版本號。

import { h, confirm } from './dom.js';
import { credit } from './credit.js';

let menuOpen = false;

export function showPause() {
  const el = h('div', {
    class: 'pause',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': '已暫停',
    tabindex: '-1',
  }, h('p', { class: 'pause-text' }, '已暫停，點一下繼續'));
  const close = () => {
    el.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e) => { e.preventDefault(); close(); };
  el.addEventListener('click', close);
  document.addEventListener('keydown', onKey, true);
  document.body.append(el);
  el.focus({ preventScroll: true });
}

export function openMenu(ctx) {
  if (menuOpen) return;
  menuOpen = true;
  const { store, actions } = ctx;
  const g = store.get().game;
  const canUndo = actions.canUndo();

  const close = () => {
    menuOpen = false;
    wrap.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };

  const item = (label, sub, onClick, disabled = false) => h('button', {
    type: 'button',
    class: 'menu-item',
    disabled,
    onClick,
  }, h('span', { class: 'menu-item-label' }, label), sub ? h('span', { class: 'menu-item-sub' }, sub) : null);

  const panel = h('div', { class: 'menu-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': '選單' },
    item('暫停', '畫面全部遮起來', () => { close(); showPause(); }),
    item('復原上一次出局',
      canUndo ? `把 ${g.undo.name} 救回來，回到那一輪投票` : '還沒有可以復原的出局',
      async () => {
        close();
        const ok = await confirm({
          title: `復原 ${g.undo.name} 的出局？`,
          body: '會回到那一輪的投票，之後的進度會清掉。',
          ok: '復原',
        });
        if (ok && actions.canUndo()) actions.undoLast();
      },
      !canUndo),
    item('結束這局', '直接公布所有人的身分和詞', async () => {
      close();
      const ok = await confirm({ title: '結束這局？', body: '會直接公布所有人的身分和詞。', ok: '結束這局' });
      if (ok) actions.endGame();
    }),
    item('回設定', '這局不算，回去改設定', async () => {
      close();
      const ok = await confirm({ title: '回設定？', body: '這局會直接結束，不會公布答案。', ok: '回設定' });
      if (ok) actions.quitToSetup();
    }),
    item('關閉選單', null, close),
    credit(close));

  const wrap = h('div', {
    class: 'overlay overlay-menu',
    onClick: (e) => { if (e.target === wrap) close(); },
  }, panel);
  document.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
  panel.querySelector('button')?.focus({ preventScroll: true });
}
