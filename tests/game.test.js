// 單元測試：node tests/game.test.js
// 測試 game.js 純邏輯、words.js 抽詞、state.js 狀態機（整局模擬）。

import assert from 'node:assert/strict';
import * as G from '../js/game.js';
import { pickPair, buildPool, poolProblem, RECENT_MAX } from '../js/words.js';
import { createStore, canTransition, sanitizeState, firstUnseen } from '../js/state.js';

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  通過  ${name}`);
  } catch (e) {
    failed++;
    console.log(`  失敗  ${name}`);
    console.log(e);
  }
}

// 可重現的亂數（測試用）
function seeded(seed = 1) {
  let s = seed >>> 0;
  return (max) => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s % max;
  };
}

const names = (n) => Array.from({ length: n }, (_, i) => `P${i + 1}`);
const words = { civilian: '滷肉飯', undercover: '雞肉飯', pairId: 'food-001', category: '食物飲料' };
const rules = (o = {}) => ({ reveal: false, blankGuess: true, timer: 0, sound: false, ...o });

console.log('game.js');

test('建議角色數符合規格表', () => {
  const table = { 3: [1, 0], 4: [1, 0], 5: [1, 1], 6: [1, 1], 7: [2, 1], 8: [2, 1], 9: [2, 1], 10: [3, 1], 11: [3, 1], 12: [3, 2] };
  for (const [n, [u, b]] of Object.entries(table)) {
    assert.deepEqual(G.suggestRoles(Number(n)), { undercover: u, blank: b });
    assert.equal(G.validateRoles(Number(n), u, b).ok, true, `${n} 人的建議值要合法`);
  }
});

test('不合法的角色設定會說明原因', () => {
  const r = G.validateRoles(4, 1, 1);
  assert.equal(r.ok, false);
  assert.equal(r.reason, '平民要比臥底加白板多，現在是 2 比 2');
  assert.equal(G.validateRoles(3, 1, 1).ok, false);
  assert.equal(G.validateRoles(5, 0, 1).ok, false);
  assert.equal(G.validateRoles(5, 0, 1).reason, '至少要有 1 個臥底');
  assert.equal(G.validateRoles(3, 1, 0).ok, true);
  assert.equal(G.validateRoles(12, 3, 2).ok, true);
  assert.equal(G.validateRoles(12, 4, 2).ok, false);
});

test('cryptoRandomInt 範圍正確、分布大致均勻', () => {
  const counts = [0, 0, 0, 0, 0];
  for (let i = 0; i < 20000; i++) {
    const v = G.cryptoRandomInt(5);
    assert.ok(v >= 0 && v < 5);
    counts[v]++;
  }
  for (const c of counts) assert.ok(c > 3500 && c < 4500, `分布不均：${counts}`);
});

test('Fisher–Yates 洗牌不遺失元素，且每個位置都可能出現', () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const s = G.shuffle([1, 2, 3, 4]);
    assert.deepEqual(s.slice().sort(), [1, 2, 3, 4]);
    seen.add(s.join(''));
  }
  assert.equal(seen.size, 24, '4 個元素的 24 種排列都要出現');
});

test('assignRoles 角色數正確、依座位編號', () => {
  for (let k = 0; k < 200; k++) {
    const ps = G.assignRoles(names(12), { undercover: 3, blank: 2 });
    assert.equal(ps.filter((p) => p.role === G.UNDERCOVER).length, 3);
    assert.equal(ps.filter((p) => p.role === G.BLANK).length, 2);
    assert.equal(ps.filter((p) => p.role === G.CIVILIAN).length, 7);
    ps.forEach((p, i) => { assert.equal(p.id, i); assert.equal(p.name, `P${i + 1}`); assert.equal(p.alive, true); });
  }
});

test('白板永遠不會是第 1 輪第一個發言的人（10000 次）', () => {
  for (let k = 0; k < 10000; k++) {
    const ps = G.assignRoles(names(5), { undercover: 1, blank: 1 });
    const id = G.pickFirstSpeaker(ps);
    assert.notEqual(ps[id].role, G.BLANK);
  }
  for (let k = 0; k < 3000; k++) {
    const ps = G.assignRoles(names(12), { undercover: 3, blank: 2 });
    assert.notEqual(ps[G.pickFirstSpeaker(ps)].role, G.BLANK);
  }
});

test('上一局第一個發言的人，這局不會又是第一個', () => {
  for (let k = 0; k < 2000; k++) {
    const ps = G.assignRoles(names(4), { undercover: 1, blank: 0 });
    const id = G.pickFirstSpeaker(ps, 'P2');
    assert.notEqual(ps[id].name, 'P2');
  }
});

test('發言順序：依座位順時針、跳過出局者、下一輪從下一位存活者開始', () => {
  let ps = G.assignRoles(names(6), { undercover: 1, blank: 1 }, seeded(3));
  assert.deepEqual(G.speakingOrder(ps, 4), [4, 5, 0, 1, 2, 3]);
  ps = G.eliminate(ps, 5, 1);
  ps = G.eliminate(ps, 0, 2);
  assert.deepEqual(G.speakingOrder(ps, 4), [4, 1, 2, 3]);
  assert.equal(G.nextRoundStarter(ps, 4), 1);
  assert.equal(G.nextRoundStarter(ps, 3), 4);
  assert.deepEqual(G.tieOrder(ps, [1, 3, 4], 4), [4, 1, 3]);
});

test('勝負判定依規格順序', () => {
  const mk = (roles, dead = []) => roles.map((role, i) => ({ id: i, name: `P${i}`, role, alive: !dead.includes(i), outRound: null }));
  const C = G.CIVILIAN, U = G.UNDERCOVER, B = G.BLANK;
  assert.deepEqual(G.checkWinner(mk([C, C, U, B, C]), { blankGuessedBy: 3 }), { winner: B, blankId: 3 });
  assert.equal(G.checkWinner(mk([C, C, U], [2])).winner, C);
  assert.equal(G.checkWinner(mk([C, C, U], [0])).winner, U);
  assert.equal(G.checkWinner(mk([C, C, U, B, C], [3])), null);
  assert.equal(G.checkWinner(mk([C, C, U, B, C], [2, 3])).winner, C);
  assert.equal(G.checkWinner(mk([C, C, U, B, C], [0, 1])).winner, U, '2 比 1 → 臥底方追上');
  assert.equal(G.checkWinner(mk([C, C, U, B, C, C], [0])), null, '3 平民對 2 → 繼續');
});

test('猜詞比對：去掉空白與標點、全形半形一樣', () => {
  assert.equal(G.isExactGuess(' 滷肉飯！', '滷肉飯'), true);
  assert.equal(G.isExactGuess('滷 肉 飯', '滷肉飯'), true);
  assert.equal(G.isExactGuess('１０１', '101'), true);
  assert.equal(G.isExactGuess('85 大樓', '85大樓'), true);
  assert.equal(G.isExactGuess('魯肉飯', '滷肉飯'), false);
  assert.equal(G.isExactGuess('', '滷肉飯'), false);
  assert.equal(G.isExactGuess('。。', '。'), false);
});

test('名字：清理、補預設名、檢查重複', () => {
  assert.equal(G.cleanName('  小  明 '), '小 明');
  assert.equal(G.cleanName('一二三四五六七八九十一二三四五六七八九十多出來'), '一二三四五六七八九十一二三四五六七八九十');
  assert.equal(G.fillEmptyName(['玩家 2', '', '玩家 3'], 1), '玩家 1');
  assert.equal(G.fillEmptyName(['玩家 1', ''], 1), '玩家 2');
  assert.equal(G.validateNames(['a', 'b', 'a']).ok, false);
  assert.equal(G.validateNames(['a', 'b', 'c']).ok, true);
  assert.equal(G.validateNames(['a', ' ', 'c']).ok, false);
});

console.log('words.js');

const pool = Array.from({ length: 80 }, (_, i) => ({ id: `t-${i}`, category: '動物', a: `甲${i}`, b: `乙${i}` }));

test('最近 60 組不會重複抽到', () => {
  let recent = [];
  const got = [];
  for (let i = 0; i < 60; i++) {
    const r = pickPair(pool, recent);
    assert.ok(!recent.includes(r.pairId));
    recent = r.recent;
    got.push(r.pairId);
  }
  assert.equal(new Set(got).size, 60);
  assert.equal(recent.length, RECENT_MAX);
});

test('可用詞組不夠時，清掉最舊的紀錄', () => {
  const small = pool.slice(0, 3);
  let recent = ['t-0', 't-1', 't-2'];
  const r = pickPair(small, recent);
  assert.equal(r.pairId, 't-0', '最舊的 t-0 先被放回來');
  assert.deepEqual(r.recent, ['t-1', 't-2', 't-0']);
});

test('每局隨機決定哪個詞給平民', () => {
  const sides = new Set();
  for (let i = 0; i < 200; i++) {
    const r = pickPair(pool.slice(0, 1), []);
    sides.add(r.civilian);
  }
  assert.deepEqual([...sides].sort(), ['乙0', '甲0']);
});

test('抽詞池：只從勾選的分類、自訂詞組也會加進來', () => {
  const builtin = [
    { id: 'a', category: '動物', a: '貓', b: '老虎' },
    { id: 'b', category: '運動', a: '籃球', b: '排球' },
  ];
  const custom = [{ id: 'custom-1', category: '自訂', a: '甲', b: '乙' }];
  assert.deepEqual(buildPool({ builtin, custom, categories: ['動物'], mode: 'mix' }).map((p) => p.id), ['a', 'custom-1']);
  assert.deepEqual(buildPool({ builtin, custom, categories: ['動物'], mode: 'custom' }).map((p) => p.id), ['custom-1']);
  assert.ok(poolProblem({ builtin, custom: [], categories: ['動物'], mode: 'custom' }));
  assert.equal(poolProblem({ builtin, custom: [], categories: ['動物'], mode: 'mix' }), '');
});

console.log('state.js（整局模擬）');

function newStore(seed) {
  return createStore({ persist: false, randInt: seed ? seeded(seed) : undefined });
}

function dealAll(store) {
  const n = store.get().game.players.length;
  for (let i = 0; i < n; i++) {
    store.actions.markSeen();
    store.actions.passToNext();
  }
  store.actions.startDescribing();
}

function speakAll(store) {
  const g = store.get().game;
  for (let i = 0; i < g.speak.order.length - 1; i++) store.actions.nextSpeaker();
  store.actions.startVoting();
}

function idsOf(store, role) {
  return store.get().game.players.filter((p) => p.role === role && p.alive).map((p) => p.id);
}

test('狀態機只允許規格裡的切換', () => {
  assert.equal(canTransition('SETUP', 'DEALING'), true);
  assert.equal(canTransition('SETUP', 'VOTING'), false);
  assert.equal(canTransition('DEALING', 'VOTING'), false);
  assert.equal(canTransition('VOTING', 'TIEBREAK'), true);
  assert.equal(canTransition('TIEBREAK', 'VOTING'), true);
  assert.equal(canTransition('ELIMINATED', 'BLANK_GUESS'), true);
  assert.equal(canTransition('RESULT', 'DEALING'), true);
  assert.equal(canTransition('RESULT', 'VOTING', 'menu'), false);
  assert.equal(canTransition('DESCRIBING', 'RESULT', 'menu'), true);
  assert.equal(canTransition('DEALING', 'SETUP', 'menu'), true);
});

test('沒看過詞不能傳給下一位', () => {
  const s = newStore(1);
  s.actions.startGame({ names: names(3), counts: { undercover: 1, blank: 0 }, rules: rules(), words });
  assert.throws(() => s.actions.passToNext());
  s.actions.markSeen();
  s.actions.passToNext();
  assert.equal(s.get().game.dealing.index, 1);
  assert.throws(() => s.actions.startDescribing(), '還有人沒看過不能開始');
});

test('3 人局：平民勝', () => {
  const s = newStore(7);
  s.actions.startGame({ names: names(3), counts: { undercover: 1, blank: 0 }, rules: rules(), words });
  dealAll(s);
  assert.equal(s.get().screen, 'DESCRIBING');
  speakAll(s);
  s.actions.confirmOut(idsOf(s, G.UNDERCOVER)[0]);
  assert.equal(s.get().screen, 'ELIMINATED');
  s.actions.afterElimination();
  assert.equal(s.get().screen, 'RESULT');
  assert.equal(s.get().game.result.winner, G.CIVILIAN);
});

test('3 人局：臥底勝', () => {
  const s = newStore(8);
  s.actions.startGame({ names: names(3), counts: { undercover: 1, blank: 0 }, rules: rules(), words });
  dealAll(s);
  speakAll(s);
  s.actions.confirmOut(idsOf(s, G.CIVILIAN)[0]);
  s.actions.afterElimination();
  assert.equal(s.get().screen, 'RESULT');
  assert.equal(s.get().game.result.winner, G.UNDERCOVER);
});

test('5 人局：白板出局猜對（完全相同）→ 白板勝', () => {
  const s = newStore(11);
  s.actions.startGame({ names: names(5), counts: { undercover: 1, blank: 1 }, rules: rules(), words });
  dealAll(s);
  speakAll(s);
  const blank = idsOf(s, G.BLANK)[0];
  s.actions.confirmOut(blank);
  s.actions.afterElimination();
  assert.equal(s.get().screen, 'BLANK_GUESS');
  s.actions.guessBegin();
  assert.equal(s.actions.guessSubmit('滷肉飯 '), true);
  assert.equal(s.get().screen, 'RESULT');
  assert.deepEqual(s.get().game.result, { winner: G.BLANK, blankId: blank });
});

test('5 人局：白板猜錯 → 大家判「不算」→ 遊戲繼續', () => {
  const s = newStore(12);
  s.actions.startGame({ names: names(5), counts: { undercover: 1, blank: 1 }, rules: rules(), words });
  dealAll(s);
  speakAll(s);
  s.actions.confirmOut(idsOf(s, G.BLANK)[0]);
  s.actions.afterElimination();
  s.actions.guessBegin();
  assert.equal(s.actions.guessSubmit('雞肉飯'), false);
  assert.equal(s.get().game.guess.phase, 'judge');
  s.actions.guessJudge(false);
  assert.equal(s.get().screen, 'DESCRIBING');
  assert.equal(s.get().game.round, 2);
});

test('5 人局：白板答案不完全一樣，大家按「算對」→ 白板勝', () => {
  const s = newStore(13);
  s.actions.startGame({ names: names(5), counts: { undercover: 1, blank: 1 }, rules: rules(), words });
  dealAll(s);
  speakAll(s);
  const blank = idsOf(s, G.BLANK)[0];
  s.actions.confirmOut(blank);
  s.actions.afterElimination();
  s.actions.guessBegin();
  s.actions.guessSubmit('魯肉飯');
  s.actions.guessJudge(true);
  assert.equal(s.get().game.result.winner, G.BLANK);
  assert.equal(s.get().game.result.blankId, blank);
});

test('白板猜詞規則關閉時，白板出局直接判定', () => {
  const s = newStore(14);
  s.actions.startGame({ names: names(5), counts: { undercover: 1, blank: 1 }, rules: rules({ blankGuess: false }), words });
  dealAll(s);
  speakAll(s);
  s.actions.confirmOut(idsOf(s, G.BLANK)[0]);
  s.actions.afterElimination();
  assert.equal(s.get().screen, 'DESCRIBING');
});

test('12 人局（3 臥底 2 白板）完整跑完', () => {
  for (const seed of [21, 22, 23, 24, 25]) {
    const s = newStore(seed);
    s.actions.startGame({ names: names(12), counts: { undercover: 3, blank: 2 }, rules: rules({ blankGuess: false }), words });
    dealAll(s);
    let rounds = 0;
    const starters = [];
    while (s.get().screen !== 'RESULT') {
      rounds++;
      assert.ok(rounds < 20);
      const g = s.get().game;
      starters.push(g.starter);
      if (rounds === 1) assert.notEqual(g.players[g.starter].role, G.BLANK);
      speakAll(s);
      // 每輪投出一個臥底方的人（平民勝路線）
      const bad = [...idsOf(s, G.UNDERCOVER), ...idsOf(s, G.BLANK)];
      s.actions.confirmOut(bad[0]);
      s.actions.afterElimination();
    }
    assert.equal(s.get().game.result.winner, G.CIVILIAN);
    assert.equal(rounds, 5);
    const outs = s.get().game.players.filter((p) => !p.alive).map((p) => p.outRound).sort();
    assert.deepEqual(outs, [1, 2, 3, 4, 5]);
  }
});

test('平票：一次平票 → 加賽 → 只能選平票的人', () => {
  const s = newStore(31);
  s.actions.startGame({ names: names(6), counts: { undercover: 1, blank: 1 }, rules: rules(), words });
  dealAll(s);
  speakAll(s);
  s.actions.declareTie();
  assert.equal(s.get().screen, 'TIEBREAK');
  s.actions.tieToggle(0);
  assert.throws(() => s.actions.tieConfirm(), '只選 1 人不行');
  s.actions.tieToggle(3);
  s.actions.tieConfirm();
  const order = s.get().game.tie.order;
  assert.deepEqual(order.slice().sort(), [0, 3]);
  s.actions.tieNext();
  s.actions.tieDone();
  assert.equal(s.get().screen, 'VOTING');
  assert.deepEqual(s.get().game.vote.restrict.slice().sort(), [0, 3]);
  assert.throws(() => s.actions.confirmOut(1), '不能選平票以外的人');
  s.actions.confirmOut(3);
  assert.equal(s.get().screen, 'ELIMINATED');
});

test('平票：兩次平票選「這輪沒有人出局」→ 下一輪、沒有人出局', () => {
  const s = newStore(32);
  s.actions.startGame({ names: names(6), counts: { undercover: 1, blank: 1 }, rules: rules(), words });
  dealAll(s);
  speakAll(s);
  assert.throws(() => s.actions.skipRound(), '第一次平票不能直接跳過');
  s.actions.declareTie();
  s.actions.tieToggle(1);
  s.actions.tieToggle(4);
  s.actions.tieConfirm();
  s.actions.tieNext();
  s.actions.tieDone();
  // 第二次又平票
  s.actions.skipRound();
  const g = s.get().game;
  assert.equal(s.get().screen, 'DESCRIBING');
  assert.equal(g.round, 2);
  assert.equal(g.players.every((p) => p.alive), true);
  assert.equal(g.vote.restrict, null);
});

test('平票：第二次平票選「再加賽一次」', () => {
  const s = newStore(33);
  s.actions.startGame({ names: names(6), counts: { undercover: 1, blank: 1 }, rules: rules(), words });
  dealAll(s);
  speakAll(s);
  s.actions.declareTie();
  s.actions.tieToggle(1); s.actions.tieToggle(2); s.actions.tieToggle(4);
  s.actions.tieConfirm(); s.actions.tieNext(); s.actions.tieNext(); s.actions.tieDone();
  s.actions.declareTie();
  const t = s.get().game.tie;
  assert.deepEqual(t.pool.slice().sort(), [1, 2, 4], '加賽只能從上次平票的人裡選');
  s.actions.tieToggle(1); // 取消 1 → 剩 2、4
  s.actions.tieConfirm(); s.actions.tieNext(); s.actions.tieDone();
  assert.equal(s.get().game.vote.ties, 2);
  assert.deepEqual(s.get().game.vote.restrict.slice().sort(), [2, 4]);
});

test('平票按錯可以取消，回到投票', () => {
  const s = newStore(34);
  s.actions.startGame({ names: names(5), counts: { undercover: 1, blank: 1 }, rules: rules(), words });
  dealAll(s);
  speakAll(s);
  s.actions.declareTie();
  s.actions.tieCancel();
  assert.equal(s.get().screen, 'VOTING');
  assert.equal(s.get().game.vote.restrict, null);
});

test('復原上一次出局能正確恢復', () => {
  const s = newStore(41);
  s.actions.startGame({ names: names(6), counts: { undercover: 1, blank: 1 }, rules: rules(), words });
  dealAll(s);
  speakAll(s);
  const before = JSON.stringify(s.get().game.players);
  const civ = idsOf(s, G.CIVILIAN)[0];
  s.actions.confirmOut(civ);
  s.actions.afterElimination();
  assert.equal(s.get().screen, 'DESCRIBING');
  assert.equal(s.get().game.round, 2);
  assert.equal(s.actions.canUndo(), true);
  s.actions.undoLast();
  assert.equal(s.get().screen, 'VOTING');
  assert.equal(s.get().game.round, 1);
  assert.equal(JSON.stringify(s.get().game.players), before);
  assert.equal(s.actions.canUndo(), false, '只能復原一次');
  // 改投另一個人
  s.actions.confirmOut(idsOf(s, G.UNDERCOVER)[0]);
  assert.equal(s.get().game.players.filter((p) => !p.alive).length, 1);
});

test('沒有人出局過時不能復原', () => {
  const s = newStore(42);
  s.actions.startGame({ names: names(4), counts: { undercover: 1, blank: 0 }, rules: rules(), words });
  assert.equal(s.actions.canUndo(), false);
  assert.throws(() => s.actions.undoLast());
});

test('結束這局 → 結算；回設定 → 清掉這局', () => {
  const s = newStore(51);
  s.actions.startGame({ names: names(4), counts: { undercover: 1, blank: 0 }, rules: rules(), words });
  s.actions.endGame();
  assert.equal(s.get().screen, 'RESULT');
  assert.equal(s.get().game.result.winner, 'ended');
  const s2 = newStore(52);
  s2.actions.startGame({ names: names(4), counts: { undercover: 1, blank: 0 }, rules: rules(), words });
  dealAll(s2);
  s2.actions.quitToSetup();
  assert.equal(s2.get().screen, 'SETUP');
  assert.equal(s2.get().game, null);
});

test('再來一局：沿用名字與規則、重新分配身分、直接進發詞', () => {
  const s = newStore(61);
  s.actions.startGame({ names: names(5), counts: { undercover: 1, blank: 1 }, rules: rules({ reveal: true }), words });
  s.actions.endGame();
  const w2 = { civilian: '貓', undercover: '老虎', pairId: 'animal-001', category: '動物' };
  s.actions.replay(w2);
  const g = s.get().game;
  assert.equal(s.get().screen, 'DEALING');
  assert.deepEqual(g.players.map((p) => p.name), names(5));
  assert.equal(g.rules.reveal, true);
  assert.equal(g.words.civilian, '貓');
  assert.equal(g.dealing.index, 0);
  assert.equal(g.players.every((p) => p.alive), true);
});

test('連續兩局第一個發言的人不會一樣', () => {
  const s = newStore();
  let last = null;
  for (let k = 0; k < 200; k++) {
    if (k === 0) s.actions.startGame({ names: names(4), counts: { undercover: 1, blank: 0 }, rules: rules(), words });
    else s.actions.replay(words);
    dealAll(s);
    const g = s.get().game;
    const first = g.players[g.starter].name;
    assert.notEqual(first, last);
    last = first;
    s.actions.endGame();
  }
});

test('發詞中重新整理：已經看過詞的人不能再看', () => {
  const s = newStore(71);
  s.actions.startGame({ names: names(5), counts: { undercover: 1, blank: 1 }, rules: rules(), words });
  s.actions.markSeen(); s.actions.passToNext();
  s.actions.markSeen(); // 第 2 位看過了，但還沒按「看好了」就重新整理
  const saved = JSON.parse(JSON.stringify(s.get()));
  const restored = sanitizeState(saved);
  assert.equal(restored.screen, 'DEALING');
  assert.equal(firstUnseen(restored.game, restored.game.dealing.index), 2);
});

// ---------- 輪流點名字投票 ----------

/** 讓 target 得最多票：其他人都投他，他自己投座位上下一個能投的人。 */
function voteOut(s, target) {
  for (;;) {
    const g = s.get().game;
    const v = g.vote;
    if (s.get().screen !== 'VOTING') return;
    const voter = v.order[v.ballots.length];
    const choices = G.voteChoices(g.players, voter, v.restrict);
    s.actions.castVote(voter === target ? choices.find((c) => c !== target) : target);
  }
}

/** 照給定的對象依序投票（每個元素是這一票投給誰）。 */
function castAll(s, targets) {
  for (const t of targets) s.actions.castVote(t);
}

test('開票：最高票只有一人、平票、零票的人也列出來', () => {
  const a = G.tallyVotes([{ voter: 0, target: 2 }, { voter: 1, target: 2 }, { voter: 2, target: 0 }], [0, 1, 2]);
  assert.deepEqual(a.top, [2]);
  assert.equal(a.max, 2);
  assert.deepEqual(a.counts, [{ id: 0, votes: 1 }, { id: 1, votes: 0 }, { id: 2, votes: 2 }]);
  const b = G.tallyVotes([{ voter: 0, target: 1 }, { voter: 1, target: 0 }, { voter: 2, target: 3 }, { voter: 3, target: 2 }], [0, 1, 2, 3]);
  assert.deepEqual(b.top, [0, 1, 2, 3], '每人一票就是全部平票');
});

test('投票：每個存活的人輪流投一次、可以投自己、不能投出局的人', () => {
  const s = newStore(51);
  s.actions.startGame({ names: names(5), counts: { undercover: 1, blank: 0 }, rules: rules(), words });
  dealAll(s);
  speakAll(s);
  const g = s.get().game;
  assert.equal(g.vote.order.length, 5);
  assert.equal(g.vote.order[0], g.starter, '從本輪起始者開始投');
  const first = g.vote.order[0];
  assert.ok(G.voteChoices(g.players, first).includes(first), '可以投自己');
  s.actions.castVote(first);
  assert.deepEqual(s.get().game.vote.ballots[0].target, first);
  s.actions.undoVote();
  assert.throws(() => s.actions.castVote(99));
  const other = G.voteChoices(g.players, first)[0];
  assert.equal(s.actions.castVote(other), null, '還沒投完不開票');
  assert.equal(s.get().game.vote.ballots.length, 1);
  s.actions.undoVote();
  assert.equal(s.get().game.vote.ballots.length, 0, '上一票投錯可以收回');
  voteOut(s, other);
  assert.equal(s.get().screen, 'ELIMINATED', '投完自動開票，最高票的人出局');
  assert.equal(s.get().game.lastOut.id, other);
  assert.equal(s.get().game.lastOut.votes, 4);
  // 下一輪：出局的人不能投、也不能被投
  s.actions.afterElimination();
  if (s.get().screen === 'DESCRIBING') {
    speakAll(s);
    const g2 = s.get().game;
    assert.equal(g2.vote.order.length, 4);
    assert.ok(!g2.vote.order.includes(other));
    assert.throws(() => s.actions.castVote(other));
  }
});

test('投票顏色：每一票都有顏色、連續兩票不同色，指定的顏色會被採用', () => {
  const s = newStore(55);
  s.actions.startGame({ names: names(12), counts: { undercover: 3, blank: 2 }, rules: rules(), words });
  dealAll(s);
  speakAll(s);
  const order = s.get().game.vote.order;
  s.actions.castVote(order[1], [0.5, 0.5], '#FF2E88');
  assert.equal(s.get().game.vote.ballots[0].color, '#FF2E88');
  // 跟上一票同色的要求會被換掉
  s.actions.castVote(order[2], null, '#FF2E88');
  assert.notEqual(s.get().game.vote.ballots[1].color, '#FF2E88');
  for (let i = 2; i < order.length - 1; i++) s.actions.castVote(order[(i + 3) % order.length]);
  const cs = s.get().game.vote.ballots.map((b) => b.color);
  assert.ok(cs.every((c) => G.VOTE_COLORS.includes(c)));
  for (let i = 1; i < cs.length; i++) assert.notEqual(cs[i], cs[i - 1], `第 ${i + 1} 票和上一票同色`);
  for (let i = 0; i < 300; i++) { const a = G.pickVoteColor('#2F4BFF'); assert.notEqual(a, '#2F4BFF'); }
});

test('投票：最後一票投錯，用「復原上一次出局」回到最後一票之前', () => {
  const s = newStore(52);
  s.actions.startGame({ names: names(4), counts: { undercover: 1, blank: 0 }, rules: rules(), words });
  dealAll(s);
  speakAll(s);
  const civ = idsOf(s, G.CIVILIAN)[0];
  voteOut(s, civ);
  assert.equal(s.get().screen, 'ELIMINATED');
  s.actions.undoLast();
  assert.equal(s.get().screen, 'VOTING');
  const v = s.get().game.vote;
  assert.equal(v.ballots.length, v.order.length - 1, '只收回最後一票');
  assert.ok(s.get().game.players[civ].alive);
});

test('投票平票 → 自動進加賽（平票的人自動選好）→ 加賽只能投他們 → 出局', () => {
  const s = newStore(53);
  s.actions.startGame({ names: names(4), counts: { undercover: 1, blank: 0 }, rules: rules(), words });
  dealAll(s);
  speakAll(s);
  const order = s.get().game.vote.order;
  // 兩人互投、另外兩人也互投 → 四人各一票，全部平票；改成 2:2
  const [a, b, c, d] = order;
  castAll(s, [b, a, a, b]);
  assert.equal(s.get().screen, 'TIEBREAK');
  const t = s.get().game.tie;
  assert.equal(t.phase, 'speak', '第一次平票直接進加賽');
  assert.deepEqual(t.order.slice().sort(), [a, b].sort());
  assert.equal(t.max, 2);
  // 按錯可以回去改最後一票
  s.actions.tieCancel();
  assert.equal(s.get().screen, 'VOTING');
  assert.equal(s.get().game.vote.ballots.length, 3);
  s.actions.castVote(b);
  assert.equal(s.get().screen, 'TIEBREAK');
  s.actions.tieNext();
  s.actions.tieDone();
  const v = s.get().game.vote;
  assert.equal(s.get().screen, 'VOTING');
  assert.deepEqual(v.restrict.slice().sort(), [a, b].sort());
  assert.equal(v.ballots.length, 0);
  assert.equal(v.order.length, 4, '加賽時所有存活的人都重投');
  assert.throws(() => s.actions.castVote(c), '加賽只能投平票的人');
  voteOut(s, a);
  assert.equal(s.get().screen, 'ELIMINATED');
  assert.equal(s.get().game.lastOut.id, a);
  void d;
});

test('投票：加賽後又平票 → 選「這輪沒有人出局」或「再加賽一次」', () => {
  const s = newStore(54);
  s.actions.startGame({ names: names(4), counts: { undercover: 1, blank: 0 }, rules: rules(), words });
  dealAll(s);
  speakAll(s);
  const [a, b] = s.get().game.vote.order;
  castAll(s, [b, a, a, b]);
  s.actions.tieNext(); s.actions.tieDone();
  // 加賽：a 只能投 b、b 只能投 a，另外兩人各投一人 → 又平票
  castAll(s, [b, a, a, b]);
  assert.equal(s.get().screen, 'TIEBREAK');
  assert.equal(s.get().game.tie.phase, 'decide');
  s.actions.tieAgain();
  assert.equal(s.get().game.tie.phase, 'speak');
  s.actions.tieNext(); s.actions.tieDone();
  castAll(s, [b, a, a, b]);
  assert.equal(s.get().game.tie.phase, 'decide');
  const round = s.get().game.round;
  s.actions.tieSkip();
  assert.equal(s.get().screen, 'DESCRIBING');
  assert.equal(s.get().game.round, round + 1);
  assert.equal(s.get().game.players.filter((p) => !p.alive).length, 0, '這輪沒有人出局');
});

test('座位：平均一圈從下方開始、依角度排順序、太近的會推開', () => {
  assert.deepEqual(G.evenAngles(4), [180, 270, 0, 90]);
  assert.deepEqual(G.ringOrder([180, 300, 30, 90]), [0, 1, 2, 3]);
  assert.deepEqual(G.ringOrder([180, 90, 270]), [0, 2, 1], '順時針：下方 → 左邊 → 上方 → 右邊');
  // 一圈上相鄰兩人的間隔（順時針，依原本的順序）
  const gaps = (angles, order) => order.map((id, i) => G.normAngle(angles[order[(i + 1) % order.length]] - angles[id]));
  const spread = G.spreadAngles([180, 182, 184, 0], 30);
  assert.ok(gaps(spread, [0, 1, 2, 3]).every((g) => g >= 29.9), `間隔至少 30°：${spread}`);
  assert.ok(gaps(spread, [0, 1, 2, 3]).reduce((a, b) => a + b, 0) < 360.1, '推開後一圈的順序不變');
  const raw = Array(12).fill(180).map((a, i) => a + i);
  const tooMany = G.spreadAngles(raw, 40);
  assert.ok(gaps(tooMany, G.ringOrder(raw)).every((g) => g >= 29.9), '放不下時平均分配');
  // 座位順序決定發言順序
  const players = [0, 1, 2, 3].map((id) => ({ id, name: `p${id}`, alive: true }));
  assert.deepEqual(G.speakingOrder(players, 1, [0, 2, 1, 3]), [1, 3, 0, 2]);
  assert.equal(G.nextAliveAfter(players, 2, [0, 2, 1, 3]), 1);
});

test('座位：玩的時候移動座位，目前輪到的人不變，後面的人照新座位', () => {
  const s = newStore(61);
  s.actions.startGame({ names: names(6), counts: { undercover: 1, blank: 1 }, rules: rules(), words, angles: G.evenAngles(6) });
  dealAll(s);
  const g = s.get().game;
  assert.equal(g.angles.length, 6);
  const [cur, , , , , last] = g.speak.order;
  s.actions.moveSeat(last, g.angles[cur] + 20);
  const g2 = s.get().game;
  assert.equal(g2.speak.order[0], cur);
  assert.equal(g2.speak.order[1], last);
  assert.equal(new Set(g2.speak.order).size, 6);
  speakAll(s);
  assert.equal(s.get().game.vote.order[1], last, '投票順序也照新座位');
});

test('壞掉的存檔會回到設定畫面', () => {
  assert.equal(sanitizeState(null).screen, 'SETUP');
  assert.equal(sanitizeState({ v: 1, screen: 'VOTING', game: { players: 'x' } }).screen, 'SETUP');
  assert.equal(sanitizeState({ v: 1, screen: 'NOPE' }).screen, 'SETUP');
  assert.equal(sanitizeState('壞掉').screen, 'SETUP');
});

console.log(`\n${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
