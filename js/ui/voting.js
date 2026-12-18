// VOTING 投票：每個存活的人輪流，對著螢幕上的名條點一下 = 投一票。
// 投票過程不顯示票數（避免後面的人跟風），最後一個人投完自動開票：
// 最高票只有一人 → 出局；平票 → 平票加賽。
// 點錯可以按「上一票投錯了」收回；最後一票投錯，可以從選單「復原上一次出局」回來重投。

import { h, topbar } from './dom.js';
import { voteChoices } from '../game.js';
import { vibrate } from '../device.js';

const LOCK_MS = 350; // 投完一票後短暫鎖住，避免同一個人連點兩下算成下一個人的票

export function mount(root, ctx) {
  let lockUntil = 0;
  let lockTimer = 0;

  function render() {
    const g = ctx.store.get().game;
    const v = g.vote;
    if (!Array.isArray(v.order) || !Array.isArray(v.ballots)) return; // 舊存檔，等狀態補好
    const restrict = v.restrict;
    const pos = Math.min(v.ballots.length, v.order.length - 1);
    const voterId = v.order[pos];
    const voter = g.players[voterId];
    const choices = new Set(voteChoices(g.players, voterId, restrict));
    const list = g.players.filter((p) => p.alive && (!restrict || restrict.includes(p.id)));
    const locked = () => Date.now() < lockUntil;

    const grid = h('div', { class: `vote-grid${list.length <= 4 ? ' few' : ''}` }, list.map((p) => {
      const self = p.id === voterId;
      return h('button', {
        type: 'button',
        class: `vote-btn${self ? ' is-self' : ''}`,
        disabled: !choices.has(p.id),
        'aria-label': self ? `${p.name}（自己，不能投）` : `投給 ${p.name}`,
        onClick: (e) => {
          if (locked() || !choices.has(p.id)) return;
          e.currentTarget.classList.add('is-pressed');
          lockUntil = Date.now() + LOCK_MS;
          clearTimeout(lockTimer);
          lockTimer = setTimeout(() => { if (ctx.store.get().screen === 'VOTING') render(); }, LOCK_MS);
          vibrate(15);
          ctx.actions.castVote(p.id);
        },
      },
      h('span', { class: 'vote-name' }, p.name),
      self ? h('span', { class: 'vote-self' }, '自己') : null);
    }));

    const voters = h('ol', { class: 'tie-order vote-voters', 'aria-label': '投票順序' },
      v.order.map((id, i) => h('li', {
        class: `tie-item${i === pos ? ' is-current' : ''}${i < v.ballots.length ? ' is-done' : ''}`,
      }, g.players[id].name)));

    const undoBtn = h('button', {
      type: 'button',
      class: 'btn btn-block btn-quiet',
      disabled: v.ballots.length === 0,
      onClick: () => {
        lockUntil = 0;
        ctx.actions.undoVote();
      },
    }, v.ballots.length ? `上一票投錯了（${g.players[v.order[v.ballots.length - 1]].name}重投）` : '上一票投錯了');

    root.replaceChildren(
      topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.round} 輪 · ${restrict ? '加賽投票' : '投票'}`)),
      h('div', { class: 'stage vote' },
        h('p', { class: 'vote-lead' }, '輪到'),
        h('p', { class: 'vote-voter' }, voter.name),
        h('p', { class: 'vote-hint' },
          restrict ? '只能投平票的人，點一下就算一票' : '點你要投的人，點一下就算一票'),
        grid,
        voters),
      h('div', { class: 'actions' }, undoBtn));
  }

  render();
  return {
    update: render,
    destroy() { clearTimeout(lockTimer); },
  };
}
