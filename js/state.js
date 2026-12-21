// 遊戲狀態與狀態機。
// 整局狀態放在一個物件裡，每次改變都寫進 localStorage；重新整理可以接著玩。
//
// SETUP → DEALING → DESCRIBING → VOTING
//   VOTING →（平票）TIEBREAK → VOTING
//   VOTING →（第二次平票、這輪沒有人出局）DESCRIBING
//   VOTING：每個存活的人輪流點一個名字投一票，投完自動開票：
//     最高票只有一人 → ELIMINATED；平票 → TIEBREAK（加賽後又平票可以選「這輪沒有人出局」→ DESCRIBING）
//   VOTING → ELIMINATED →（白板出局且規則開啟）BLANK_GUESS
//   ELIMINATED / BLANK_GUESS → 有人贏 RESULT ／ 還沒結束 DESCRIBING
//   RESULT → DEALING（再來一局）／ SETUP
// 選單：任何遊戲中狀態 → RESULT（結束這局）、SETUP（回設定）、VOTING（復原上一次出局）

import * as G from './game.js';
import { load, save } from './storage.js';

export const SCREENS = [
  'SETUP', 'DEALING', 'DESCRIBING', 'VOTING', 'TIEBREAK', 'ELIMINATED', 'BLANK_GUESS', 'RESULT',
];

export const IN_GAME = new Set(['DEALING', 'DESCRIBING', 'VOTING', 'TIEBREAK', 'ELIMINATED', 'BLANK_GUESS']);

const FLOW = {
  SETUP: ['DEALING'],
  DEALING: ['DESCRIBING'],
  DESCRIBING: ['VOTING'],
  VOTING: ['TIEBREAK', 'ELIMINATED', 'DESCRIBING'],
  TIEBREAK: ['VOTING', 'DESCRIBING'],
  ELIMINATED: ['BLANK_GUESS', 'RESULT', 'DESCRIBING'],
  BLANK_GUESS: ['RESULT', 'DESCRIBING'],
  RESULT: ['DEALING', 'SETUP'],
};

const MENU_TARGETS = new Set(['RESULT', 'SETUP', 'VOTING']);

export function canTransition(from, to, via = 'flow') {
  if (via === 'menu') return IN_GAME.has(from) && MENU_TARGETS.has(to);
  return (FLOW[from] || []).includes(to);
}

export function initialState(meta = { lastFirst: null }) {
  return { v: 1, screen: 'SETUP', game: null, meta: { lastFirst: meta.lastFirst ?? null } };
}

const clone = (x) => JSON.parse(JSON.stringify(x));

/** 讀回來的狀態要先檢查過，壞掉就回到設定畫面，不讓 app 卡住。 */
export function sanitizeState(raw) {
  try {
    if (!raw || typeof raw !== 'object' || raw.v !== 1) return initialState();
    const meta = { lastFirst: typeof raw.meta?.lastFirst === 'string' ? raw.meta.lastFirst : null };
    if (!SCREENS.includes(raw.screen) || raw.screen === 'SETUP') return initialState(meta);
    const g = raw.game;
    const ok = g && Array.isArray(g.players) && g.players.length >= G.MIN_PLAYERS
      && g.players.length <= G.MAX_PLAYERS
      && g.players.every((p, i) => p && p.id === i && typeof p.name === 'string'
        && [G.CIVILIAN, G.UNDERCOVER, G.BLANK].includes(p.role) && typeof p.alive === 'boolean')
      && g.words && typeof g.words.civilian === 'string' && typeof g.words.undercover === 'string'
      && g.dealing && Array.isArray(g.dealing.seen) && g.dealing.seen.length === g.players.length
      && Number.isInteger(g.dealing.index)
      && g.rules && g.speak && Array.isArray(g.speak.order) && g.vote;
    if (!ok) return initialState(meta);
    return { v: 1, screen: raw.screen, game: g, meta };
  } catch {
    return initialState();
  }
}

/**
 * 建立 store。
 * persist：是否讀寫 localStorage（單元測試時關掉）。
 * randInt：亂數來源，預設 crypto。
 */
export function createStore({ persist = true, randInt = G.cryptoRandomInt, key = 'state' } = {}) {
  let state = persist ? sanitizeState(load(key, null)) : initialState();
  const listeners = new Set();

  function commit(next, notify = true) {
    state = next;
    if (persist) save(key, state);
    if (notify) for (const fn of listeners) fn(state);
  }

  function go(to, mutate, via = 'flow') {
    if (!canTransition(state.screen, to, via)) {
      throw new Error(`不能從 ${state.screen} 切到 ${to}`);
    }
    const next = clone(state);
    if (mutate) mutate(next);
    next.screen = to;
    commit(next);
  }

  function edit(mutate, notify = true) {
    const next = clone(state);
    mutate(next);
    commit(next, notify);
  }

  function need(screen) {
    if (state.screen !== screen) throw new Error(`現在是 ${state.screen}，不是 ${screen}`);
    return state.game;
  }

  // ---- 共用的狀態變化 ----

  function setupRound(game, round, starter) {
    game.round = round;
    game.starter = starter;
    game.speak = { order: G.speakingOrder(game.players, starter, ringOf(game)), pos: 0 };
    game.vote = newVote(game, null, 0);
    game.tie = null;
  }

  function newVote(game, restrict, ties) {
    return { restrict, ties, order: G.voterOrder(game.players, game.starter, ringOf(game)), ballots: [] };
  }

  /** 舊存檔沒有投票紀錄時補上。 */
  function ensureVote(game) {
    if (!Array.isArray(game.vote.order) || !Array.isArray(game.vote.ballots)) {
      game.vote = newVote(game, game.vote.restrict || null, game.vote.ties || 0);
    }
    return game.vote;
  }

  function toNextRound(next) {
    const g = next.game;
    setupRound(g, g.round + 1, G.nextRoundStarter(g.players, g.starter, ringOf(g)));
  }

  /** 出局（或白板猜錯）之後：判定勝負，有人贏就結算，沒有就下一輪。 */
  function resolveAfterOut(next) {
    const result = G.checkWinner(next.game.players);
    if (result) {
      next.game.result = { ...result };
      return 'RESULT';
    }
    toNextRound(next);
    return 'DESCRIBING';
  }

  /** 座位順序（依角度順時針）。 */
  function ringOf(game) {
    return Array.isArray(game.angles) && game.angles.length === game.players.length
      ? G.ringOrder(game.angles) : null;
  }

  function newGame({ names, counts, rules, words, angles }) {
    const players = G.assignRoles(names, counts, randInt);
    const okAngles = Array.isArray(angles) && angles.length === players.length
      && angles.every((a) => Number.isFinite(a));
    return {
      id: Date.now(),
      players,
      angles: okAngles ? angles.map(G.normAngle) : G.evenAngles(players.length),
      words: { ...words },
      rules: { ...rules },
      counts: { undercover: counts.undercover, blank: counts.blank },
      dealing: { index: 0, seen: players.map(() => false) },
      round: 1,
      starter: null,
      speak: { order: [], pos: 0 },
      vote: { restrict: null, ties: 0 },
      tie: null,
      lastOut: null,
      guess: null,
      result: null,
      undo: null,
    };
  }

  const actions = {
    // ---- 設定 → 發詞 ----
    startGame(opts) {
      const v = G.validateRoles(opts.names.length, opts.counts.undercover, opts.counts.blank);
      if (!v.ok) throw new Error(v.reason);
      go('DEALING', (next) => { next.game = newGame(opts); });
    },

    /** 結算後「同一批人再來一局」：名字、人數、角色數、規則都沿用，重新抽詞、重新分配身分。 */
    replay(words) {
      const g = need('RESULT');
      const opts = {
        names: g.players.map((p) => p.name),
        counts: g.counts,
        rules: g.rules,
        words,
        angles: g.angles,
      };
      go('DEALING', (next) => { next.game = newGame(opts); });
    },

    // ---- 發詞 ----
    /** 這位玩家第一次按住看詞：記下來（重新整理後就不能再看）。 */
    markSeen() {
      const g = need('DEALING');
      const i = g.dealing.index;
      if (i >= g.players.length || g.dealing.seen[i]) return;
      edit((next) => { next.game.dealing.seen[i] = true; }, false);
    },

    /** 看好了，傳給下一位。notify 為 false 時由畫面自己處理遮蔽轉場。 */
    passToNext(notify = true) {
      const g = need('DEALING');
      const i = g.dealing.index;
      if (!g.dealing.seen[i]) throw new Error('還沒看過詞，不能傳給下一位');
      edit((next) => { next.game.dealing.index = firstUnseen(next.game, i + 1); }, notify);
    },

    startDescribing() {
      const g = need('DEALING');
      if (g.dealing.seen.some((s) => !s)) throw new Error('還有人沒看過詞');
      go('DESCRIBING', (next) => {
        const ng = next.game;
        const starter = G.pickFirstSpeaker(ng.players, next.meta.lastFirst, randInt);
        setupRound(ng, 1, starter);
        next.meta.lastFirst = ng.players[starter].name;
      });
    },

    // ---- 描述 ----
    nextSpeaker() {
      const g = need('DESCRIBING');
      if (g.speak.pos >= g.speak.order.length - 1) return;
      edit((next) => { next.game.speak.pos += 1; });
    },

    /** 輪到的人「忘記自己的詞」：把平板交給他，讓他再看一次自己的詞。 */
    peekWord() {
      const g = need('DESCRIBING');
      if (g.speak.peek != null) return;
      edit((next) => { next.game.speak.peek = next.game.speak.order[next.game.speak.pos]; });
    },

    /** 看完（或取消）：回到圓桌。 */
    peekDone() {
      const g = need('DESCRIBING');
      if (g.speak.peek == null) return;
      edit((next) => { delete next.game.speak.peek; });
    },

    startVoting() {
      need('DESCRIBING');
      go('VOTING', (next) => { next.game.vote = newVote(next.game, null, 0); next.game.tie = null; });
    },

    // ---- 座位 ----
    /**
     * 玩的時候在圓桌上拖動某個人，調整他實際坐的位置。
     * 順序變了：這一輪還沒說的人照新順序，目前輪到的人不變。
     */
    moveSeat(id, angle) {
      const g = need('DESCRIBING');
      if (!g.players[id] || !Number.isFinite(angle)) return;
      edit((next) => {
        const ng = next.game;
        if (!Array.isArray(ng.angles) || ng.angles.length !== ng.players.length) ng.angles = G.evenAngles(ng.players.length);
        ng.angles[id] = G.normAngle(angle);
        const ring = ringOf(ng);
        const done = ng.speak.order.slice(0, ng.speak.pos);
        const current = ng.speak.order[ng.speak.pos];
        // 已經說過的人保持原樣，後面的人照新座位、從目前這位往後排
        const rest = G.speakingOrder(ng.players, current, ring).filter((pid) => !done.includes(pid));
        ng.speak.order = [...done, ...rest];
        // 下一輪從誰開始：依新座位，起始者不變
      });
    },

    // ---- 投票 ----
    /** 輪到的人點一個名字：算一票。最後一個人投完就自動開票。 */
    castVote(target, at = null, color = null) {
      const g = need('VOTING');
      const before = clone(g);
      const v = ensureVote(before);
      if (v.ballots.length >= v.order.length) throw new Error('大家都投完了');
      const voter = v.order[v.ballots.length];
      if (!G.voteChoices(g.players, voter, v.restrict).includes(target)) throw new Error('不能投這個人');
      // at：點在名條上的位置（0～1 的比例），用來把圈選章蓋在同一個地方
      const pos = Array.isArray(at) && at.length === 2 && at.every((n) => Number.isFinite(n))
        ? at.map((n) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000)
        : null;
      // color：這一票的顏色（爆炸和圈選章用同一個），連續兩票不會同色
      const prevColor = v.ballots.length ? v.ballots[v.ballots.length - 1].color : null;
      const c = typeof color === 'string' && G.VOTE_COLORS.includes(color) && color !== prevColor
        ? color : G.pickVoteColor(prevColor, randInt);
      const ballot = { voter, target, color: c };
      if (pos) ballot.at = pos;
      const ballots = [...v.ballots, ballot];
      if (ballots.length < v.order.length) {
        edit((next) => { next.game.vote = { ...v, ballots }; });
        return null;
      }
      // 開票
      const candidates = v.restrict ? v.restrict.slice()
        : G.alivePlayers(g.players).map((p) => p.id);
      const t = G.tallyVotes(ballots, candidates);
      before.undo = null; // 復原時回到「最後一票投下之前」
      if (t.top.length === 1) {
        const id = t.top[0];
        go('ELIMINATED', (next) => {
          const ng = next.game;
          ng.vote = { ...v, ballots };
          ng.undo = { screen: 'VOTING', game: before, name: ng.players[id].name };
          ng.players = G.eliminate(ng.players, id, ng.round);
          ng.lastOut = { id, round: ng.round, votes: t.max, counts: t.counts };
          ng.tie = null;
        });
      } else {
        go('TIEBREAK', (next) => {
          const ng = next.game;
          ng.vote = { ...v, ballots };
          ng.tie = {
            pool: t.top,
            selected: t.top.slice(),
            // 第一次平票直接進加賽；加賽後又平票，先問要再加賽還是這輪沒有人出局
            phase: v.ties >= 1 ? 'decide' : 'speak',
            order: G.tieOrder(ng.players, t.top, ng.starter, ringOf(ng)),
            pos: 0,
            counts: t.counts,
            max: t.max,
            back: before.vote,
          };
        });
      }
      return t;
    },

    /** 上一票投錯了：收回最後一票，換那個人重投。 */
    undoVote() {
      const g = need('VOTING');
      const v = ensureVote(clone(g));
      if (!v.ballots.length) return;
      edit((next) => { next.game.vote = { ...v, ballots: v.ballots.slice(0, -1) }; });
    },

    confirmOut(id) {
      const g = need('VOTING');
      const p = g.players[id];
      if (!p || !p.alive) throw new Error('這位玩家已經出局');
      if (g.vote.restrict && !g.vote.restrict.includes(id)) throw new Error('這次只能選平票的人');
      go('ELIMINATED', (next) => {
        const ng = next.game;
        const snapshot = clone(ng);
        snapshot.undo = null;
        ng.undo = { screen: 'VOTING', game: snapshot, name: p.name };
        ng.players = G.eliminate(ng.players, id, ng.round);
        ng.lastOut = { id, round: ng.round };
        ng.tie = null;
      });
    },

    /** 宣告平票 → 進入平票加賽，先勾選哪幾個人平票。 */
    declareTie() {
      const g = need('VOTING');
      const pool = g.vote.restrict ? g.vote.restrict.slice() : G.alivePlayers(g.players).map((p) => p.id);
      go('TIEBREAK', (next) => {
        next.game.tie = {
          pool,
          selected: g.vote.restrict ? g.vote.restrict.slice() : [],
          phase: 'select',
          order: [],
          pos: 0,
        };
      });
    },

    /** 第二次以上平票，選「這輪沒有人出局」。 */
    skipRound() {
      const g = need('VOTING');
      if (!(g.vote.ties >= 1)) throw new Error('只有加賽後又平票才能跳過這輪');
      go('DESCRIBING', (next) => toNextRound(next));
    },

    // ---- 平票加賽 ----
    tieToggle(id) {
      const g = need('TIEBREAK');
      if (g.tie.phase !== 'select' || !g.tie.pool.includes(id)) return;
      edit((next) => {
        const t = next.game.tie;
        t.selected = t.selected.includes(id) ? t.selected.filter((x) => x !== id) : [...t.selected, id];
      });
    },

    tieConfirm() {
      const g = need('TIEBREAK');
      if (g.tie.selected.length < 2) throw new Error('平票至少要 2 個人');
      edit((next) => {
        const t = next.game.tie;
        t.phase = 'speak';
        t.order = G.tieOrder(next.game.players, t.selected, next.game.starter, ringOf(next.game));
        t.pos = 0;
      });
    },

    tieNext() {
      const g = need('TIEBREAK');
      if (g.tie.phase !== 'speak' || g.tie.pos >= g.tie.order.length - 1) return;
      edit((next) => { next.game.tie.pos += 1; });
    },

    /** 平票的人都說完了 → 回投票，這次只能選他們。 */
    tieDone() {
      const g = need('TIEBREAK');
      if (g.tie.phase !== 'speak') throw new Error('還沒選好平票的人');
      go('VOTING', (next) => {
        const ng = next.game;
        ng.vote = newVote(ng, ng.tie.order.slice(), (ng.vote.ties || 0) + 1);
        ng.tie = null;
      });
    },

    /** 加賽後又平票：再加賽一次（平票的人再各說一句）。 */
    tieAgain() {
      const g = need('TIEBREAK');
      if (g.tie.phase !== 'decide') return;
      edit((next) => { next.game.tie.phase = 'speak'; next.game.tie.pos = 0; });
    },

    /** 加賽後又平票：這輪沒有人出局，直接下一輪。 */
    tieSkip() {
      const g = need('TIEBREAK');
      if (!(g.vote.ties >= 1)) throw new Error('只有加賽後又平票才能跳過這輪');
      go('DESCRIBING', (next) => toNextRound(next));
    },

    /** 按錯平票：回投票，什麼都不變。 */
    tieCancel() {
      const g = need('TIEBREAK');
      go('VOTING', (next) => {
        // 開票結果是平票：回去改最後一票
        if (g.tie && g.tie.back) next.game.vote = g.tie.back;
        next.game.tie = null;
      });
    },

    // ---- 出局 ----
    afterElimination() {
      const g = need('ELIMINATED');
      const out = g.players[g.lastOut.id];
      if (out.role === G.BLANK && g.rules.blankGuess) {
        go('BLANK_GUESS', (next) => {
          next.game.guess = { id: out.id, phase: 'handoff', text: '' };
        });
        return;
      }
      const next = clone(state);
      const to = resolveAfterOut(next);
      go(to, (n) => { Object.assign(n, next); });
    },

    // ---- 白板猜詞 ----
    guessBegin() {
      const g = need('BLANK_GUESS');
      if (g.guess.phase !== 'handoff') return;
      edit((next) => { next.game.guess.phase = 'input'; });
    },

    /** 送出猜測。去掉空白與標點後完全相同就直接算對。回傳是否直接判對。 */
    guessSubmit(text) {
      const g = need('BLANK_GUESS');
      const clean = String(text ?? '').trim();
      if (!clean) return false;
      if (G.isExactGuess(clean, g.words.civilian)) {
        go('RESULT', (next) => {
          next.game.guess = { ...next.game.guess, text: clean, phase: 'done', correct: true, auto: true };
          next.game.result = { winner: G.BLANK, blankId: g.guess.id };
        });
        return true;
      }
      edit((next) => { next.game.guess = { ...next.game.guess, text: clean, phase: 'judge' }; });
      return false;
    },

    /** 不完全一樣時由大家判斷：算對 → 白板勝；不算 → 照一般規則判定。 */
    guessJudge(correct) {
      const g = need('BLANK_GUESS');
      if (g.guess.phase !== 'judge' && correct) return;
      if (correct) {
        go('RESULT', (next) => {
          next.game.guess = { ...next.game.guess, phase: 'done', correct: true, auto: false };
          next.game.result = { winner: G.BLANK, blankId: g.guess.id };
        });
        return;
      }
      const next = clone(state);
      next.game.guess = { ...next.game.guess, phase: 'done', correct: false };
      const to = resolveAfterOut(next);
      go(to, (n) => { Object.assign(n, next); });
    },

    // ---- 選單 ----
    canUndo() {
      return IN_GAME.has(state.screen) && !!state.game?.undo;
    },

    undoLast() {
      if (!actions.canUndo()) throw new Error('沒有可以復原的出局');
      const u = state.game.undo;
      go('VOTING', (next) => { next.game = clone(u.game); next.game.undo = null; }, 'menu');
    },

    endGame() {
      go('RESULT', (next) => { next.game.result = { winner: 'ended', blankId: null }; }, 'menu');
    },

    quitToSetup() {
      if (state.screen === 'RESULT') {
        go('SETUP', (next) => { next.game = null; });
        return;
      }
      go('SETUP', (next) => { next.game = null; }, 'menu');
    },

    // ---- 重新整理後接著玩 ----
    hasUnfinished() {
      return IN_GAME.has(state.screen) && !!state.game;
    },

    /** 繼續上一局：發詞中的話，已經看過詞的人跳過，從下一個沒看過的人繼續。 */
    resume() {
      if (state.screen !== 'DEALING') { commit(clone(state)); return; }
      edit((next) => {
        const g = next.game;
        g.dealing.index = firstUnseen(g, g.dealing.index);
      });
    },

    abandon() {
      commit(initialState(state.meta));
    },
  };

  return {
    get: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    actions,
  };
}

/** 從 start 開始找第一個還沒看過詞的人；都看過了就回傳人數（代表發詞結束）。 */
export function firstUnseen(game, start) {
  const n = game.players.length;
  for (let i = Math.max(0, start); i < n; i++) if (!game.dealing.seen[i]) return i;
  return n;
}
