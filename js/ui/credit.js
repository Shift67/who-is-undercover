// 署名和版本號：設定畫面最下方、選單裡各一份。遊戲畫面上不顯示。
// 點版本號打開更新紀錄。

import { h } from './dom.js';
import { VERSION, CREDIT, CHANGELOG } from '../version.js';

/** onBeforeOpen：打開更新紀錄之前要先做的事（例如先關掉選單）。 */
export function credit(onBeforeOpen = null) {
  return h('p', { class: 'credit' },
    h('span', { class: 'credit-name' }, CREDIT),
    h('button', {
      type: 'button',
      class: 'credit-version',
      'aria-label': `版本 v${VERSION}，打開更新紀錄`,
      onClick: () => { onBeforeOpen?.(); openChangelog(); },
    }, `v${VERSION}`));
}

export function openChangelog() {
  const prevFocus = document.activeElement;
  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    wrap.remove();
    if (prevFocus && typeof prevFocus.focus === 'function' && prevFocus.isConnected) prevFocus.focus({ preventScroll: true });
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  const closeBtn = h('button', { type: 'button', class: 'btn btn-block', onClick: close }, '關閉');
  const panel = h('div', { class: 'dialog changelog', role: 'dialog', 'aria-modal': 'true', 'aria-label': '更新紀錄' },
    h('p', { class: 'dialog-title' }, '更新紀錄'),
    h('div', { class: 'changelog-list' },
      CHANGELOG.map((v) => h('section', { class: 'changelog-ver' },
        h('h3', { class: 'changelog-ver-title' }, `v${v.version}`),
        h('ul', null, v.items.map((t) => h('li', null, t)))))),
    h('div', { class: 'dialog-actions' }, closeBtn));
  const wrap = h('div', {
    class: 'overlay overlay-changelog',
    onClick: (e) => { if (e.target === wrap) close(); },
  }, panel);
  document.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
  closeBtn.focus({ preventScroll: true });
}
