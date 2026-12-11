// VOTING 投票：點出票數最多的人 → 確認 → 出局。也可以宣告平票。

import { h, topbar, confirm, choose } from './dom.js';

export function mount(root, ctx) {
  function render() {
    const g = ctx.store.get().game;
    const restrict = g.vote.restrict;
    const list = g.players.filter((p) => p.alive && (!restrict || restrict.includes(p.id)));

    const grid = h('div', { class: `vote-grid${list.length <= 4 ? ' few' : ''}` }, list.map((p) => h('button', {
      type: 'button',
      class: 'vote-btn',
      onClick: async (e) => {
        const btn = e.currentTarget;
        btn.classList.add('is-pressed'); // 紙片壓下去，確認視窗從下方滑上來
        const ok = await confirm({ title: `確定是 ${p.name} 出局？`, ok: '確定', cancel: '重選' });
        btn.classList.remove('is-pressed');
        if (ok && ctx.store.get().screen === 'VOTING') ctx.actions.confirmOut(p.id);
      },
    }, h('span', { class: 'vote-name' }, p.name))));

    const tieBtn = h('button', {
      type: 'button',
      class: 'btn btn-block',
      onClick: async () => {
        if (!restrict) { ctx.actions.declareTie(); return; }
        const v = await choose({
          title: '又平票了',
          body: '可以讓平票的人再說一次，或是這輪就不投出任何人。',
          choices: [
            { label: '再加賽一次', value: 'again', primary: true },
            { label: '這輪沒有人出局', value: 'skip' },
            { label: '取消', value: null },
          ],
        });
        if (ctx.store.get().screen !== 'VOTING') return;
        if (v === 'again') ctx.actions.declareTie();
        else if (v === 'skip') ctx.actions.skipRound();
      },
    }, '平票');

    root.replaceChildren(
      topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.round} 輪 · 投票`)),
      h('div', { class: 'stage vote' },
        h('h1', { class: 'screen-title' }, '大家討論後，點出票數最多的人'),
        restrict ? h('p', { class: 'screen-sub' }, '平票加賽：只能選平票的人') : null,
        grid),
      h('div', { class: 'actions' }, tieBtn));
  }

  render();
  return { update: render };
}
