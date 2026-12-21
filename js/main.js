// 進入點：載入設定與詞庫、畫面切換、重新整理後接著玩、PWA。

import { createStore, IN_GAME } from './state.js';
import {
  loadSettings, saveSettings, loadCustomPairs, saveCustomPairs,
} from './settings.js';
import { loadWords, buildPool, pickPair, loadRecent, saveRecent } from './words.js';
import { cleanName } from './game.js';
import { initAudio, playSound } from './audio.js';
import { trackDeal } from './track.js';
import { installGuards, keepAwake } from './device.js';
import { h } from './ui/dom.js';
import { openMenu } from './ui/menu.js';
import * as setupUI from './ui/setup.js';
import * as dealingUI from './ui/dealing.js';
import * as describingUI from './ui/describing.js';
import * as votingUI from './ui/voting.js';
import * as tiebreakUI from './ui/tiebreak.js';
import * as eliminatedUI from './ui/eliminated.js';
import * as blankGuessUI from './ui/blankguess.js';
import * as resultUI from './ui/result.js';

const VIEWS = {
  SETUP: setupUI,
  DEALING: dealingUI,
  DESCRIBING: describingUI,
  VOTING: votingUI,
  TIEBREAK: tiebreakUI,
  ELIMINATED: eliminatedUI,
  BLANK_GUESS: blankGuessUI,
  RESULT: resultUI,
};

const root = document.getElementById('app');
const store = createStore();

let settings = loadSettings();
let custom = loadCustomPairs();
let builtin = [];
let wordsReady = false;
let current = null; // { screen, view }
let gate = false; // 正在問「要繼續上一局嗎」

// 所有動作都包一層：萬一有例外，畫面重畫一次，不讓 app 卡死。
const actions = new Proxy(store.actions, {
  get(target, prop) {
    const fn = target[prop];
    if (typeof fn !== 'function') return fn;
    return (...args) => {
      try {
        return fn(...args);
      } catch (err) {
        console.warn(err);
        render(true);
        return undefined;
      }
    };
  },
});

function pickWords() {
  const pool = buildPool({ builtin, custom, categories: settings.categories, mode: settings.wordMode });
  const r = pickPair(pool, loadRecent());
  if (!r) return null;
  saveRecent(r.recent);
  return { civilian: r.civilian, undercover: r.undercover, pairId: r.pairId, category: r.category };
}

// 紙紋和印章遮罩：發詞前一定要先載好，否則第一個人的卡片可能少了紙紋，和後面的人看起來不一樣
const TEXTURES = ['img/paper-noise.png', 'img/stamp-mask.png'];
const texturesReady = Promise.all(TEXTURES.map((src) => {
  try {
    const img = new Image();
    img.src = src;
    return (img.decode ? img.decode() : Promise.resolve()).catch(() => {});
  } catch {
    return Promise.resolve();
  }
}));

const ctx = {
  store,
  /** 等紙紋載好（最多等 2 秒，離線或載不到就照常開始）。 */
  texturesReady: () => Promise.race([texturesReady, new Promise((r) => setTimeout(r, 2000))]),
  actions,
  getSettings: () => settings,
  saveSettings: (s) => { settings = s; saveSettings(s); },
  getCustom: () => custom.slice(),
  saveCustom: (list) => { custom = list; saveCustomPairs(list); },
  getBuiltin: () => builtin,
  wordsReady: () => wordsReady,
  soundOn: () => !!store.get().game?.rules?.sound,
  openMenu: () => openMenu(ctx),

  /** 設定頁按「開始」。 */
  start() {
    initAudio();
    const words = pickWords();
    if (!words) { render(true); return; }
    const names = settings.names.slice(0, settings.count).map(cleanName);
    actions.startGame({
      names,
      counts: { undercover: settings.undercover, blank: settings.blank },
      rules: { ...settings.rules },
      words,
      angles: settings.angles.slice(0, settings.count),
    });
    if (store.get().screen === 'DEALING') trackDeal();
  },

  /** 結算頁「同一批人再來一局」：重新抽詞、重新分配身分，直接進發詞。 */
  replay() {
    initAudio();
    const words = pickWords();
    if (!words) { actions.quitToSetup(); return; }
    actions.replay(words);
    if (store.get().screen === 'DEALING') trackDeal();
  },
};

let lastScreen = null;

function render(force = false) {
  if (gate) return;
  const s = store.get();
  const View = VIEWS[s.screen] || setupUI;
  keepAwake(s.screen !== 'SETUP');

  if (!force && current && current.screen === s.screen && current.view?.update) {
    current.view.update(s);
    return;
  }
  current?.view?.destroy?.();
  // 發詞畫面自己有進場（全黑舞台），不再整頁淡入，免得白底閃一下
  const fade = s.screen === 'DEALING' ? '' : ' fade-in';
  const el = h('main', { class: `screen screen-${s.screen.toLowerCase()}${fade}` });
  root.replaceChildren(el);
  window.scrollTo(0, 0);
  const view = View.mount(el, ctx, s) || {};
  current = { screen: s.screen, view };

  if (s.screen === 'RESULT' && lastScreen && IN_GAME.has(lastScreen) && ctx.soundOn()) {
    playSound('result');
  }
  lastScreen = s.screen;
}

store.subscribe(() => render());

function showResumeGate() {
  gate = true;
  const el = h('main', { class: 'screen screen-resume fade-in' },
    h('div', { class: 'stage handoff' },
      h('p', { class: 'done-title' }, '有一局還沒玩完'),
      h('p', { class: 'done-sub' }, '要繼續嗎？')),
    h('div', { class: 'actions actions-row' },
      h('button', {
        type: 'button',
        class: 'btn',
        onClick: () => { gate = false; actions.abandon(); render(true); },
      }, '放棄'),
      h('button', {
        type: 'button',
        class: 'btn btn-primary',
        onClick: () => { initAudio(); gate = false; actions.resume(); render(true); },
      }, '繼續')));
  root.replaceChildren(el);
}

function registerServiceWorker() {
  try {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  } catch {
    // 不支援就算了，線上一樣能玩
  }
}

function preloadFonts() {
  try {
    if (!document.fonts?.load) return;
    document.fonts.load('700 100px "LXGW WenKai TC"', '你是白板').catch(() => {});
    document.fonts.load('400 16px "Noto Sans TC"', '誰是臥底').catch(() => {});
  } catch {
    // 略過
  }
}

function boot() {
  installGuards();
  registerServiceWorker();
  preloadFonts();

  loadWords().then((list) => {
    builtin = list;
    wordsReady = true;
    if (current?.screen === 'SETUP') current.view?.wordsLoaded?.();
  });

  if (store.actions.hasUnfinished()) showResumeGate();
  else render(true);
}

boot();
