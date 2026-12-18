// 遊戲純邏輯：分配身分、發言順序、勝負判定、平票、猜詞比對。
// 這個檔案不碰 DOM，也不碰 localStorage，方便用 node 跑單元測試。

export const CIVILIAN = 'civilian';
export const UNDERCOVER = 'undercover';
export const BLANK = 'blank';

export const ROLE_LABEL = {
  [CIVILIAN]: '平民',
  [UNDERCOVER]: '臥底',
  [BLANK]: '白板',
};

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 12;
export const NAME_MAX = 8;

// 3 到 12 人的建議角色數：[臥底, 白板]
const SUGGESTED = {
  3: [1, 0], 4: [1, 0], 5: [1, 1], 6: [1, 1], 7: [2, 1], 8: [2, 1],
  9: [2, 1], 10: [3, 1], 11: [3, 1], 12: [3, 2],
};

export function clampPlayers(n) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return MIN_PLAYERS;
  return Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, v));
}

export function suggestRoles(n) {
  const [undercover, blank] = SUGGESTED[clampPlayers(n)];
  return { undercover, blank };
}

/**
 * 角色設定是否合法。
 * 規則：臥底至少 1、白板至少 0、平民至少 2，而且平民 > 臥底 + 白板。
 */
export function validateRoles(n, undercover, blank) {
  const civilian = n - undercover - blank;
  if (!(undercover >= 1)) return { ok: false, civilian, reason: '至少要有 1 個臥底' };
  if (!(blank >= 0)) return { ok: false, civilian, reason: '白板人數不能小於 0' };
  if (civilian <= undercover + blank) {
    return {
      ok: false,
      civilian,
      reason: `平民要比臥底加白板多，現在是 ${Math.max(civilian, 0)} 比 ${undercover + blank}`,
    };
  }
  if (civilian < 2) return { ok: false, civilian, reason: `平民至少要 2 人，現在只有 ${civilian} 人` };
  return { ok: true, civilian, reason: '' };
}

// ---------- 隨機 ----------

/** 用 crypto.getRandomValues 產生 0 ~ max-1 的整數（拒絕取樣，避免取餘數偏差）。 */
export function cryptoRandomInt(max) {
  if (!(max >= 1)) throw new Error('max 必須至少是 1');
  if (max === 1) return 0;
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

/** Fisher–Yates 洗牌，回傳新陣列。randInt(n) 要回傳 0 ~ n-1。 */
export function shuffle(list, randInt = cryptoRandomInt) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

/** 依座位順序建立玩家，身分隨機分配。 */
export function assignRoles(names, { undercover, blank }, randInt = cryptoRandomInt) {
  const n = names.length;
  const civilian = n - undercover - blank;
  const roles = [
    ...Array(undercover).fill(UNDERCOVER),
    ...Array(blank).fill(BLANK),
    ...Array(civilian).fill(CIVILIAN),
  ];
  const shuffled = shuffle(roles, randInt);
  return names.map((name, i) => ({ id: i, name, role: shuffled[i], alive: true, outRound: null }));
}

// ---------- 名字 ----------

export function defaultName(i) {
  return `玩家 ${i + 1}`;
}

/** 去頭尾空白、合併連續空白、最多 8 個字。 */
export function cleanName(raw) {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, NAME_MAX).join('');
}

/** 空白名字補成還沒被用掉的「玩家 k」。 */
export function fillEmptyName(names, index) {
  const used = new Set(names.filter((x, i) => i !== index).map(cleanName));
  const own = defaultName(index);
  if (!used.has(own)) return own;
  for (let k = 0; k < MAX_PLAYERS + names.length; k++) {
    const candidate = defaultName(k);
    if (!used.has(candidate)) return candidate;
  }
  return own;
}

/** 名字是否可以開始：不可空白、不可重複。 */
export function validateNames(names) {
  const seen = new Map();
  for (let i = 0; i < names.length; i++) {
    const n = cleanName(names[i]);
    if (!n) return { ok: false, reason: `第 ${i + 1} 位還沒有名字` };
    if (seen.has(n)) return { ok: false, reason: `「${n}」重複了，名字不能一樣` };
    seen.set(n, i);
  }
  return { ok: true, reason: '' };
}

// ---------- 發言順序 ----------

export function alivePlayers(players) {
  return players.filter((p) => p.alive);
}

/** 從 fromId 的下一個座位開始（順時針）找第一個存活者；找不到就回傳 null。 */
export function nextAliveAfter(players, fromId) {
  const n = players.length;
  for (let step = 1; step <= n; step++) {
    const p = players[(fromId + step) % n];
    if (p.alive) return p.id;
  }
  return null;
}

/**
 * 第 1 輪的起始發言者：隨機，但不能是白板。
 * avoidName：上一局第一個發言的人，盡量不要連續兩局都是同一個人。
 */
export function pickFirstSpeaker(players, avoidName = null, randInt = cryptoRandomInt) {
  let pool = players.filter((p) => p.alive && p.role !== BLANK);
  if (avoidName != null && pool.length > 1) {
    const filtered = pool.filter((p) => p.name !== avoidName);
    if (filtered.length > 0) pool = filtered;
  }
  if (pool.length === 0) return null;
  return pool[randInt(pool.length)].id;
}

/** 之後每輪：從上一輪起始者的下一位存活者開始。 */
export function nextRoundStarter(players, prevStarterId) {
  return nextAliveAfter(players, prevStarterId);
}

/** 從 starterId 開始，依座位順時針排出存活者。starter 自己若已出局，就從他後面的存活者開始。 */
export function speakingOrder(players, starterId) {
  const n = players.length;
  const order = [];
  for (let step = 0; step < n; step++) {
    const p = players[(starterId + step) % n];
    if (p.alive) order.push(p.id);
  }
  return order;
}

/** 平票加賽的說話順序：從本輪起始者開始，依座位順序只排平票的人。 */
export function tieOrder(players, candidateIds, starterId) {
  const set = new Set(candidateIds);
  const n = players.length;
  const order = [];
  for (let step = 0; step < n; step++) {
    const id = (starterId + step) % n;
    if (set.has(id)) order.push(id);
  }
  return order;
}

// ---------- 投票 ----------

/** 這一輪誰要投票：所有存活的人，從本輪起始者開始依座位順時針。 */
export function voterOrder(players, starterId) {
  return speakingOrder(players, starterId);
}

/** 這位投票者可以投誰：存活、不是自己；加賽時只能投平票的人。 */
export function voteChoices(players, voterId, restrict = null) {
  return players
    .filter((p) => p.alive && p.id !== voterId && (!restrict || restrict.includes(p.id)))
    .map((p) => p.id);
}

/**
 * 開票。ballots：[{ voter, target }]；candidates：可以被投的人（依座位順序）。
 * 回傳 { counts: [{ id, votes }]（依座位順序，只列候選人）, max, top: 最高票的人 }。
 * top 只有一個人就是他出局；兩個人以上就是平票。
 */
export function tallyVotes(ballots, candidates) {
  const counts = candidates.map((id) => ({ id, votes: ballots.filter((b) => b.target === id).length }));
  const max = counts.reduce((m, c) => Math.max(m, c.votes), 0);
  const top = counts.filter((c) => c.votes === max).map((c) => c.id);
  return { counts, max, top };
}

// ---------- 出局與勝負 ----------

export function eliminate(players, id, round) {
  return players.map((p) => (p.id === id ? { ...p, alive: false, outRound: round } : p));
}

export function aliveCounts(players) {
  const c = { [CIVILIAN]: 0, [UNDERCOVER]: 0, [BLANK]: 0 };
  for (const p of players) if (p.alive) c[p.role]++;
  return c;
}

/**
 * 勝負判定，依序檢查：
 * 1. 白板猜對 → 白板勝（只有那位白板贏）
 * 2. 存活的臥底和白板都是 0 → 平民勝
 * 3. 存活的（臥底 + 白板）≥ 存活的平民 → 臥底方勝
 * 4. 都不是 → 遊戲繼續（回傳 null）
 */
export function checkWinner(players, { blankGuessedBy = null } = {}) {
  if (blankGuessedBy != null) return { winner: BLANK, blankId: blankGuessedBy };
  const c = aliveCounts(players);
  const bad = c[UNDERCOVER] + c[BLANK];
  if (bad === 0) return { winner: CIVILIAN, blankId: null };
  if (bad >= c[CIVILIAN]) return { winner: UNDERCOVER, blankId: null };
  return null;
}

/** 某位玩家在這個結果裡是不是贏家。 */
export function isWinner(player, result) {
  if (!result) return false;
  if (result.winner === BLANK) return player.id === result.blankId;
  if (result.winner === CIVILIAN) return player.role === CIVILIAN;
  if (result.winner === UNDERCOVER) return player.role === UNDERCOVER || player.role === BLANK;
  return false;
}

// ---------- 白板猜詞 ----------

/** 比對用：全形轉半形、英文轉小寫、去掉所有空白與標點符號。 */
export function normalizeGuess(s) {
  return String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '');
}

export function isExactGuess(guess, answer) {
  const g = normalizeGuess(guess);
  return g.length > 0 && g === normalizeGuess(answer);
}
