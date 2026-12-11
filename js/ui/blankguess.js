// BLANK_GUESS 白板猜詞：交給白板 → 輸入 → 自動比對；不完全一樣就讓大家判斷。

import { h, topbar, confirm } from './dom.js';

export function mount(root, ctx) {
  let input = null;

  function render() {
    const g = ctx.store.get().game;
    const guess = g.guess;
    const p = g.players[guess.id];
    const bar = topbar(ctx, h('span', { class: 'round-label' }, '白板猜詞'));

    if (guess.phase === 'handoff') {
      root.replaceChildren(
        bar,
        h('div', { class: 'stage handoff' },
          h('p', { class: 'guess-lead' }, `${p.name} 是白板，他可以猜平民的詞`),
          h('p', { class: 'handoff-lead' }, '把平板交給'),
          h('p', { class: 'handoff-name' }, p.name)),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'btn btn-primary btn-block', onClick: () => ctx.actions.guessBegin() },
            `我是 ${p.name}`)));
      return;
    }

    if (guess.phase === 'input') {
      input = h('input', {
        class: 'guess-input',
        type: 'text',
        autocomplete: 'off',
        autocapitalize: 'off',
        spellcheck: 'false',
        enterkeyhint: 'send',
        placeholder: '平民的詞',
        maxlength: '20',
        'aria-label': '你猜平民的詞是',
      });
      const submit = h('button', {
        type: 'button',
        class: 'btn btn-primary btn-block',
        disabled: true,
        onClick: () => send(),
      }, '送出');
      const send = () => {
        const v = input.value.trim();
        if (!v) return;
        ctx.actions.guessSubmit(v);
      };
      input.addEventListener('input', () => { submit.disabled = !input.value.trim(); });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send(); }
      });
      root.replaceChildren(
        bar,
        h('div', { class: 'stage guess' },
          h('h1', { class: 'screen-title' }, '你覺得平民的詞是什麼？'),
          h('p', { class: 'screen-sub' }, '猜一次就好，送出後大家一起看。'),
          input),
        h('div', { class: 'actions' },
          submit,
          h('button', {
            type: 'button',
            class: 'btn btn-quiet btn-block',
            onClick: async () => {
              const ok = await confirm({ title: '不猜了？', body: '會直接當作猜錯。', ok: '不猜了', cancel: '回去猜' });
              if (ok && ctx.store.get().screen === 'BLANK_GUESS') ctx.actions.guessJudge(false);
            },
          }, '不猜了')));
      setTimeout(() => input?.focus(), 60);
      return;
    }

    // judge：答案不完全一樣，並排給大家判斷
    const fit = (w) => ({
      fontSize: `clamp(22px, calc(min(40vw, 280px) / ${Math.max(2, Array.from(w).length)}), 44px)`,
    });
    root.replaceChildren(
      bar,
      h('div', { class: 'stage judge' },
        h('h1', { class: 'screen-title' }, '不完全一樣，大家判斷一下'),
        h('p', { class: 'screen-sub' }, '意思一樣、只是錯字或說法不同，可以算對。'),
        h('div', { class: 'compare' },
          h('div', { class: 'compare-item' },
            h('p', { class: 'compare-label' }, `${p.name} 的答案`),
            h('p', { class: 'compare-word', style: fit(guess.text) }, guess.text)),
          h('div', { class: 'compare-item' },
            h('p', { class: 'compare-label' }, '平民的詞'),
            h('p', { class: 'compare-word', style: fit(g.words.civilian) }, g.words.civilian)))),
      h('div', { class: 'actions actions-row' },
        h('button', { type: 'button', class: 'btn', onClick: () => ctx.actions.guessJudge(false) }, '不算'),
        h('button', { type: 'button', class: 'btn', onClick: () => ctx.actions.guessJudge(true) }, '算對')));
  }

  render();
  return { update: render };
}
