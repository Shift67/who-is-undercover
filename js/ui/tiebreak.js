// TIEBREAK 平票加賽：先勾選平票的人（至少 2 人），再依座位順序每人說一句，說完回投票。

import { h, topbar } from './dom.js';

export function mount(root, ctx) {
  function render() {
    const g = ctx.store.get().game;
    const t = g.tie;
    if (t.phase === 'select') renderSelect(g, t);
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

  function renderSpeak(g, t) {
    const currentId = t.order[t.pos];
    const isLast = t.pos >= t.order.length - 1;
    root.replaceChildren(
      topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.round} 輪 · 平票`)),
      h('div', { class: 'stage tie-speak' },
        h('h1', { class: 'screen-title' }, '平票的人每人再說一句'),
        h('p', { class: 'speak-lead' }, '輪到'),
        h('p', { class: 'speak-name tie-current' }, g.players[currentId].name),
        h('ol', { class: 'tie-order' }, t.order.map((id, i) => h('li', {
          class: `tie-item${i === t.pos ? ' is-current' : ''}${i < t.pos ? ' is-done' : ''}`,
        }, g.players[id].name)))),
      h('div', { class: 'actions' },
        h('button', {
          type: 'button',
          class: 'btn btn-primary btn-block',
          onClick: () => (isLast ? ctx.actions.tieDone() : ctx.actions.tieNext()),
        }, isLast ? '回去投票' : '下一位')));
  }

  render();
  return { update: render };
}
