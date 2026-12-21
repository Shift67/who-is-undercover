// RESULT 結算：勝方、兩張打開的紙條、所有人的身分與出局輪數（出局的人有小印章）。
// 沒有彩帶、煙火、星星。「同一批人再來一局」一次點擊就進發詞。

import { h } from './dom.js';
import { ROLE_LABEL, BLANK, CIVILIAN, UNDERCOVER, isWinner } from '../game.js';
import { trackComplete } from '../track.js';

const TITLE = {
  [CIVILIAN]: '平民勝',
  [UNDERCOVER]: '臥底勝',
  [BLANK]: '白板勝',
  ended: '這局提前結束',
};

export function mount(root, ctx) {
  const g = ctx.store.get().game;
  const r = g.result;
  let sub = '';
  if (r.winner === BLANK) sub = `${g.players[r.blankId].name} 猜中了平民的詞`;
  else if (r.winner === UNDERCOVER) sub = g.counts.blank > 0 ? '臥底和白板一起贏' : '';
  else if (r.winner === 'ended') sub = '沒有分出勝負，答案如下';
  // 有分出勝方才算完成一局；從選單「結束這局」提前結束的不算
  if (r.winner !== 'ended') trackComplete(g.id);

  // 進場：勝方字 → 兩張紙條依序展開 → 名單一行一行淡入（每行間隔 40ms）
  const ROWS_AT = 760;
  const rows = g.players.map((p, i) => {
    const win = isWinner(p, r);
    return h('tr', { class: win ? 'is-win' : '', style: { '--at': `${ROWS_AT + i * 40}ms` } },
      h('td', { class: 'res-name' }, h('span', { class: 'res-name-text' }, p.name),
        p.alive ? null : h('span', { class: 'stamp stamp-mini', 'aria-hidden': 'true' }, '出局')),
      h('td', { class: 'res-role' }, ROLE_LABEL[p.role]),
      h('td', { class: 'res-status' }, p.alive ? '存活' : `第 ${p.outRound} 輪出局`),
      h('td', { class: 'res-win' }, win ? '贏' : ''));
  });

  const guessNote = g.guess && g.guess.text
    ? h('p', { class: 'res-guess' },
      `白板 ${g.players[g.guess.id].name} 猜「${g.guess.text}」，${g.guess.correct ? '算對' : '不算'}`)
    : null;

  let busy = false;
  root.append(
    h('div', { class: 'result' },
      h('h1', { class: 'result-title' }, TITLE[r.winner] || '結算'),
      sub ? h('p', { class: 'result-sub' }, sub) : null,
      h('div', { class: 'result-words' },
        h('div', { class: 'result-word paper-grain', style: { '--at': '320ms' } },
          h('span', { class: 'note-crease', 'aria-hidden': 'true' }),
          h('p', { class: 'result-word-label' }, '平民'),
          h('p', { class: 'result-word-text' }, g.words.civilian)),
        h('div', { class: 'result-word paper-grain', style: { '--at': '520ms' } },
          h('span', { class: 'note-crease', 'aria-hidden': 'true' }),
          h('p', { class: 'result-word-label' }, '臥底'),
          h('p', { class: 'result-word-text' }, g.words.undercover))),
      guessNote,
      h('table', { class: 'result-table' },
        h('thead', null, h('tr', null,
          h('th', { scope: 'col' }, '玩家'),
          h('th', { scope: 'col' }, '身分'),
          h('th', { scope: 'col' }, '結果'),
          h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, '輸贏')))),
        h('tbody', null, rows))),
    h('footer', { class: 'result-actions' },
      h('button', {
        type: 'button',
        class: 'btn btn-primary btn-block',
        onClick: () => { if (busy) return; busy = true; ctx.replay(); },
      }, '同一批人再來一局'),
      h('button', {
        type: 'button',
        class: 'btn btn-block',
        onClick: () => { if (busy) return; busy = true; ctx.actions.quitToSetup(); },
      }, '回設定')));
}
