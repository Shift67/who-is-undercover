// 裝置相關：螢幕不自動變暗（Wake Lock）、震動、iPad Safari 防縮放與防長按選單。
// 不支援的功能一律靜默略過，不能報錯。

let wakeSentinel = null;
let wantAwake = false;
let requesting = false;

async function acquireWakeLock() {
  try {
    if (!wantAwake || wakeSentinel || requesting) return;
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    requesting = true;
    const s = await navigator.wakeLock.request('screen');
    requesting = false;
    if (!wantAwake) { s.release().catch(() => {}); return; }
    wakeSentinel = s;
    s.addEventListener('release', () => { if (wakeSentinel === s) wakeSentinel = null; });
  } catch {
    requesting = false;
    wakeSentinel = null;
  }
}

export function keepAwake(on) {
  wantAwake = !!on;
  if (wantAwake) {
    acquireWakeLock();
  } else if (wakeSentinel) {
    const s = wakeSentinel;
    wakeSentinel = null;
    s.release().catch(() => {});
  }
}

export function vibrate(ms) {
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate(ms);
  } catch {
    // iOS 沒有 vibrate，略過
  }
}

export function installGuards() {
  // 長按不跳系統選單（輸入框例外，讓大家可以貼上名字）
  document.addEventListener('contextmenu', (e) => {
    const t = e.target;
    if (t instanceof Element && t.closest('input, textarea')) return;
    e.preventDefault();
  });
  // iOS Safari 雙指縮放
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  }
  document.addEventListener('touchmove', (e) => {
    if (e.touches && e.touches.length > 1) e.preventDefault();
  }, { passive: false });
  // 雙擊不縮放、不選字
  document.addEventListener('dblclick', (e) => {
    const t = e.target;
    if (t instanceof Element && t.closest('input, textarea')) return;
    e.preventDefault();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') acquireWakeLock();
  });
}
