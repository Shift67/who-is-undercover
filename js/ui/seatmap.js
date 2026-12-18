// 座位圖：平板平放在桌子中間，每個玩家是桌邊的一個節點（小紙片），放在他實際坐的方向。
// - 可以拖動節點，調整每個人坐的準確位置；拖過別人，順序就跟著改。
// - 「名字轉向每個人」開啟時，每張紙片轉向坐在那一邊的人，平板不用轉來轉去。
// - 角度：0° 是螢幕上方，順時針增加；180° 是螢幕下方。
// 只用 transform 擺位置；拖動時沒有過渡，放開後輪到誰的放大才用 250ms 過渡。

import { h } from './dom.js';
import { spreadAngles, normAngle } from '../game.js';

const CURRENT_SCALE = 1.3;
const PULL_IN = 0.1;
const TAP_SLOP = 8;

/** 角度（0° 在上方、順時針）→ 相對中心的座標。 */
function polar(angle, r) {
  const t = (angle * Math.PI) / 180;
  return [r * Math.sin(t), -r * Math.cos(t)];
}

/** 從中心看某一點的角度。 */
function angleOf(dx, dy) {
  return normAngle((Math.atan2(dx, -dy) * 180) / Math.PI);
}

/**
 * editable：可以拖動節點。onMove(id, angle)：拖完放開時呼叫。
 * center：放在桌子中間的元素（輪到誰、平板示意圖等）。
 */
export function createSeatMap({ editable = false, onMove = null, center = null, label = '座位' } = {}) {
  const table = h('div', { class: 'seatmap-table', 'aria-hidden': 'true' });
  const centerSlot = h('div', { class: 'seatmap-center' }, center);
  const list = h('ol', { class: 'seatmap-seats', 'aria-label': label });
  const el = h('div', { class: `seatmap${editable ? ' is-editable' : ''}` }, table, centerSlot, list);

  let data = { names: [], angles: [], current: null, out: [], faceOut: true };
  let seats = [];
  let geo = null;
  let dragging = null;

  function build() {
    seats = data.names.map((name, id) => {
      const li = h('li', { class: 'seat', dataset: { id: String(id) } },
        h('span', { class: 'seat-name seat-name-ink' }, name),
        h('span', { class: 'seat-name-on', 'aria-hidden': 'true' }, name));
      if (editable) {
        li.setAttribute('role', 'button');
        li.setAttribute('tabindex', '0');
        li.setAttribute('aria-label', `${name}，拖動調整座位`);
        li.addEventListener('pointerdown', (e) => startDrag(e, id));
        li.addEventListener('keydown', (e) => {
          // 鍵盤：左右鍵逆時針／順時針移動 5°
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          onMove?.(id, normAngle(data.angles[id] + (e.key === 'ArrowRight' ? 5 : -5)));
        });
      }
      return li;
    });
    list.replaceChildren(...seats);
  }

  function paintSeat(li, id) {
    const isOut = data.out.includes(id);
    li.classList.toggle('is-out', isOut);
    li.classList.toggle('is-current', id === data.current);
    if (id === data.current) li.setAttribute('aria-current', 'true');
    else li.removeAttribute('aria-current');
    const stamp = li.querySelector('.seat-stamp');
    if (isOut && !stamp) {
      li.append(
        h('span', { class: 'stamp stamp-mini seat-stamp', 'aria-hidden': 'true' }, '出局'),
        h('span', { class: 'sr-only seat-out-note' }, '（已出局）'),
      );
    } else if (!isOut && stamp) {
      stamp.remove();
      li.querySelector('.seat-out-note')?.remove();
    }
  }

  function place(li, angle, { pull = false, faceOut = data.faceOut } = {}) {
    const r = geo.r * (pull ? 1 - PULL_IN : 1);
    const [dx, dy] = polar(angle, r);
    const rot = faceOut ? angle + 180 : 0;
    li.style.setProperty('--x', `${geo.cx + dx}px`);
    li.style.setProperty('--y', `${geo.cy + dy}px`);
    li.style.setProperty('--r', `${rot}deg`);
    li.dataset.angle = String(Math.round(angle * 10) / 10);
    li.dataset.rot = String(rot);
  }

  function layout() {
    const w = el.clientWidth;
    const hgt = el.clientHeight;
    if (!w || !hgt || !seats.length) return null;
    const wide = Math.min(w, hgt) >= 520;
    el.classList.toggle('is-wide', wide);
    const baseW = wide ? 124 : 78;
    const baseFont = wide ? 20 : 15;
    const GAP = 1.45; // 相鄰兩人至少隔 1.45 張紙片寬：輪到的人放大 1.3 倍、往內移，也不會碰到旁邊的人
    let seatW = baseW;
    let seatH = 0;
    let r = 0;
    // 人多、桌子小的時候，紙片和字一起縮小，讓一圈放得下
    for (let pass = 0; pass < 3; pass++) {
      el.style.setProperty('--seat-w', `${seatW}px`);
      el.style.setProperty('--seat-font', `${Math.max(11, Math.round((baseFont * seatW) / baseW))}px`);
      seatH = Math.max(...seats.map((s) => s.offsetHeight), Math.round((seatW / baseW) * (wide ? 44 : 34)));
      // 名字轉向每個人時，紙片沿著桌緣擺，上下左右都可能突出一整張紙片寬；不轉時左右讓寬度、上下讓高度
      const reachX = (data.faceOut ? Math.max(seatW, seatH) : seatW) * CURRENT_SCALE / 2;
      const reachY = (data.faceOut ? Math.max(seatW, seatH) : seatH) * CURRENT_SCALE / 2;
      r = Math.max(60, Math.min(w / 2 - reachX, hgt / 2 - reachY) - 4);
      const fitW = (2 * Math.PI * r) / seats.length / GAP;
      if (fitW >= seatW - 0.5 || seatW <= 40) break;
      seatW = Math.max(40, Math.floor(fitW));
    }
    const minGap = ((seatW * GAP) / r) * (180 / Math.PI);
    geo = { cx: w / 2, cy: hgt / 2, r, seatW, seatH, wide, minGap };
    table.style.width = `${r * 2}px`;
    table.style.height = `${r * 2}px`;
    const shown = spreadAngles(data.angles, minGap);
    seats.forEach((li, id) => {
      if (dragging && dragging.id === id) return;
      place(li, shown[id], { pull: id === data.current });
    });
    // 中間可以用的圓：扣掉紙片和輪到的人往內移的距離
    // 名字轉向時紙片往內突出的是高度；不轉時，左右兩邊的紙片往內突出的是寬度
    const reachIn = ((data.faceOut ? seatH : Math.max(seatW, seatH)) * CURRENT_SCALE) / 2;
    const inner = r * (1 - PULL_IN) - reachIn - 8;
    geo.inner = Math.max(50, inner);
    return geo;
  }

  // 畫面大小改變、第一次擺放：直接到位，不要滑過去（只有換人時才用過渡）
  function settle() {
    el.classList.add('is-settling');
    const g = layout();
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('is-settling')));
    return g;
  }

  function set(next) {
    const rebuild = !seats.length || next.names.length !== data.names.length
      || next.names.some((n, i) => n !== data.names[i]);
    data = { ...data, ...next, out: next.out || [] };
    el.classList.toggle('face-out', !!data.faceOut);
    if (rebuild) build();
    seats.forEach((li, id) => paintSeat(li, id));
    return rebuild || geo === null ? settle() : layout();
  }

  // ---------- 拖動 ----------
  function startDrag(e, id) {
    if (e.button != null && e.button > 0) return;
    e.preventDefault();
    const li = seats[id];
    const rect = el.getBoundingClientRect();
    const start = [e.clientX, e.clientY];
    let moved = false;
    let angle = data.angles[id];
    dragging = { id };
    try { li.setPointerCapture(e.pointerId); } catch { /* 略過 */ }
    const onMovePtr = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!moved && Math.hypot(ev.clientX - start[0], ev.clientY - start[1]) < TAP_SLOP) return;
      if (!moved) {
        moved = true;
        li.classList.add('is-dragging');
        el.classList.add('is-dragging');
      }
      angle = angleOf(ev.clientX - rect.left - geo.cx, ev.clientY - rect.top - geo.cy);
      place(li, angle);
    };
    const onEnd = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      li.removeEventListener('pointermove', onMovePtr);
      li.removeEventListener('pointerup', onEnd);
      li.removeEventListener('pointercancel', onEnd);
      dragging = null;
      if (moved && ev.type === 'pointerup') onMove?.(id, angle);
      else layout();
      // 先在沒有過渡的狀態下擺好，再拿掉拖動狀態，避免放開時整張紙片轉一圈
      requestAnimationFrame(() => {
        li.classList.remove('is-dragging');
        el.classList.remove('is-dragging');
      });
    };
    li.addEventListener('pointermove', onMovePtr);
    li.addEventListener('pointerup', onEnd);
    li.addEventListener('pointercancel', onEnd);
  }

  let ro = null;
  if ('ResizeObserver' in window) {
    ro = new ResizeObserver(() => settle());
    ro.observe(el);
  }

  return {
    el,
    center: centerSlot,
    set,
    layout,
    geo: () => geo,
    destroy() { ro?.disconnect(); },
  };
}

/** 交接畫面用的小座位圖：一圈點點，下一個要拿平板的人那一點亮起來。 */
export function seatDots(angles, target) {
  const dots = angles.map((a, id) => {
    const [x, y] = polar(a, 46);
    return h('i', {
      class: `seat-dot${id === target ? ' is-target' : ''}`,
      style: { '--x': `${x}px`, '--y': `${y}px` },
    });
  });
  return h('div', { class: 'seat-dots', 'aria-hidden': 'true' }, h('i', { class: 'seat-dots-table' }), dots);
}
