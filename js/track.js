// 遊玩事件：只送事件名稱（start / replay / complete），不帶玩家名字、詞、答案或任何個人資料。
// /ev.js 由外部部署；沒載入或出錯時直接略過，遊戲照常能玩。

import { load, save } from './storage.js';

function send(name) {
  try {
    if (typeof window !== 'undefined' && typeof window.__ev === 'function') window.__ev(name);
  } catch {
    // 事件送不出去不影響遊戲
  }
}

// 「這次造訪」= 同一個分頁：重新整理不算新的造訪，關掉分頁再開才算。存不了 sessionStorage 時只記在記憶體。
const DEALT_KEY = 'wiu.evDealt';
let dealtInMemory = false;

function dealtBefore() {
  try {
    if (globalThis.sessionStorage?.getItem(DEALT_KEY) === '1') return true;
  } catch { /* 略過 */ }
  return dealtInMemory;
}

function markDealt() {
  dealtInMemory = true;
  try { globalThis.sessionStorage?.setItem(DEALT_KEY, '1'); } catch { /* 略過 */ }
}

/** 進入發詞畫面（開始或再來一局）：這次造訪第一次送 start，之後送 replay。 */
export function trackDeal() {
  send(dealtBefore() ? 'replay' : 'start');
  markDealt();
}

const sentComplete = new Set();

/** 結算顯示勝方：同一局只送一次（重新整理回到結算也不重送）。 */
export function trackComplete(gameId) {
  if (sentComplete.has(gameId) || load('evComplete', null) === gameId) return;
  sentComplete.add(gameId);
  save('evComplete', gameId);
  send('complete');
}
