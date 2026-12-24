// TIEBREAK 平票加賽。投票開出來是平票時自動進來，平票的人已經選好：
// 依座位順序每人再說一句，說完回去重投（只能投平票的人）。
// 加賽後又平票：先問「再加賽一次」或「這輪沒有人出局」。
// （舊的手動勾選平票畫面保留給舊存檔用。）

import { h, topbar, nameStyle } from './dom.js';

export function mount(root, ctx) {
  function render() {
    const g = ctx.store.get().game;
    const t = g.tie;
    if (t.phase === 'select') renderSelect(g, t);
    else if (t.phase === 'decide') renderDecide(g, t);
    else renderSpeak(g, t);
  }

  function renderSelect(g, t) {
    const grid = h('div', { class: `vote-grid${t.pool.length <= 4 ? ' few' : ''}` }, t.pool.map((id) => {
      const p = g.players[id];
      const on = t.selected.includes(id);
      return h('button', {
        type: 'button',
        class: 'vote-btn is-toggle',
        'aria-pressed': String(on),
        onClick: () => ctx.actions.tieToggle(id),
      }, h('span', { class: 'vote-name' }, p.name));
    }));
    const n = t.selected.length;
    root.replaceChildren(
      topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.round} 輪 · 平票`)),
      h('div', { class: 'stage vote' },
        h('h1', { class: 'screen-title' }, '哪幾個人平票？'),
        h('p', { class: 'screen-sub' }, n < 2 ? '點選平票的人，至少 2 個' : `已選 ${n} 人`),
        grid),
      h('div', { class: 'actions actions-row' },
        h('button', { type: 'button', class: 'btn', onClick: () => ctx.actions.tieCancel() }, '取消'),
        h('button', {
          type: 'button',
          class: 'btn btn-primary',
          disabled: n < 2,
          onClick: () => ctx.actions.tieConfirm(),
        }, '選好了')));
  }

  // 開票結果：平票的人和各自票數
  function tally(g, t) {
    if (!t.counts) return null;
    const tied = t.counts.filter((c) => t.pool.includes(c.id));
    return h('p', { class: 'tie-tally' },
      `${tied.map((c) => g.players[c.id].name).join('、')} 都是 ${t.max} 票`);
  }

  function backBtn(t) {
    if (!t.back) return null;
    return h('button', {
      type: 'button',
      class: 'btn btn-quiet',
      onClick: () => ctx.actions.tieCancel(),
    }, '最後一票投錯了');
  }

  function renderDecide(g, t) {
    root.replaceChildren(
      topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.round} 輪 · 平票`)),
      h('div', { class: 'stage tie-speak' },
        h('h1', { class: 'screen-title' }, '又平票了'),
        tally(g, t),
        h('p', { class: 'screen-sub' }, '可以讓平票的人再說一次，或是這輪就不投出任何人。')),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn btn-primary btn-block', onClick: () => ctx.actions.tieAgain() }, '再加賽一次'),
        h('button', { type: 'button', class: 'btn btn-block', onClick: () => ctx.actions.tieSkip() }, '這輪沒有人出局'),
        backBtn(t)));
  }

  function renderSpeak(g, t) {
    const currentId = t.order[t.pos];
    const isLast = t.pos >= t.order.length - 1;
    root.replaceChildren(
      topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.round} 輪 · 平票`)),
      h('div', { class: 'stage tie-speak' },
        tally(g, t),
        h('h1', { class: 'screen-title' }, '平票的人每人再說一句'),
        h('p', { class: 'speak-lead' }, '輪到'),
        h('p', { class: 'speak-name tie-current', style: nameStyle(g.players[currentId].name, 80, 36, '(min(100vw, 760px) - 48px)') }, g.players[currentId].name),
        h('ol', { class: 'tie-order' }, t.order.map((id, i) => h('li', {
          class: `tie-item${i === t.pos ? ' is-current' : ''}${i < t.pos ? ' is-done' : ''}`,
        }, g.players[id].name)))),
      h('div', { class: 'actions' },
        h('button', {
          type: 'button',
          class: 'btn btn-primary btn-block',
          onClick: () => (isLast ? ctx.actions.tieDone() : ctx.actions.tieNext()),
        }, isLast ? '重新投票' : '下一位'),
        t.pos === 0 ? backBtn(t) : null));
  }

  render();
  return { update: render };
}
