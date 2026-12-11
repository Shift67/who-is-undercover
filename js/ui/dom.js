// 共用的小工具：建立元素、頂部列、確認視窗。

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') {
        for (const [sk, sv] of Object.entries(v)) {
          if (sk.startsWith('--')) el.style.setProperty(sk, sv);
          else el.style[sk] = sv;
        }
      }
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'value' || k === 'disabled' || k === 'checked') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  return el;
}

export function button(label, onClick, cls = 'btn') {
  return h('button', { type: 'button', class: cls, onClick }, label);
}

/** 遊戲中畫面的頂部列：左邊放進度或輪數，右邊固定是「選單」。 */
export function topbar(ctx, left) {
  return h('header', { class: 'topbar' },
    h('div', { class: 'topbar-left' }, left),
    h('button', {
      type: 'button',
      class: 'menu-btn',
      'aria-haspopup': 'dialog',
      onClick: () => ctx.openMenu(),
    }, h('span', { class: 'menu-icon', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), '選單'));
}

/** 名字字數決定字級，長名字自動縮小，不讓排版跑掉。 */
export function nameStyle(name, maxPx, minPx, widthExpr) {
  const len = Math.max(1, Array.from(name).length);
  return {
    fontSize: `clamp(${minPx}px, calc(${widthExpr} / ${len}), ${maxPx}px)`,
  };
}

let openDialogs = 0;
export function dialogOpen() {
  return openDialogs > 0;
}

/**
 * 視窗。choices：[{ label, value, primary }]，回傳被選的 value；點背景或按 Esc 回傳 null。
 */
export function choose({ title, body, choices, dismissable = true }) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    let done = false;
    const close = (v) => {
      if (done) return;
      done = true;
      openDialogs--;
      document.removeEventListener('keydown', onKey, true);
      wrap.remove();
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus({ preventScroll: true });
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape' && dismissable) { e.preventDefault(); close(null); }
    };
    const btns = choices.map((c) => h('button', {
      type: 'button',
      class: c.primary ? 'btn btn-primary' : 'btn',
      onClick: () => close(c.value),
    }, c.label));
    const panel = h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('p', { class: 'dialog-title' }, title),
      body ? h('p', { class: 'dialog-body' }, body) : null,
      h('div', { class: `dialog-actions${choices.length > 2 ? ' stacked' : ''}` }, btns));
    const wrap = h('div', {
      class: 'overlay',
      onClick: (e) => { if (e.target === wrap && dismissable) close(null); },
    }, panel);
    openDialogs++;
    document.addEventListener('keydown', onKey, true);
    document.body.append(wrap);
    const first = btns.find((b) => b.classList.contains('btn-primary')) || btns[0];
    first?.focus({ preventScroll: true });
  });
}

export async function confirm({ title, body, ok = '確定', cancel = '取消' }) {
  const v = await choose({
    title,
    body,
    choices: [
      { label: cancel, value: false },
      { label: ok, value: true, primary: true },
    ],
  });
  return v === true;
}
