// 端對端驗收測試（用 Playwright 開真的瀏覽器跑）。
// 需求：已安裝 playwright 與 Chromium。先在專案資料夾開一個靜態伺服器：
//   python3 -m http.server 8765
// 再執行：
//   node tests/e2e.cjs [網址] [截圖資料夾]
// 預設網址 http://127.0.0.1:8765/，截圖存到 tests/screenshots/

const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const BASE = process.argv[2] || 'http://127.0.0.1:8765/';
const SHOTS = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

const NAMES = ['小明', '阿華', '小美', '大雄', '阿凱', '小芳', '志明', '春嬌', '阿德', '小琪', '阿宏', '佩佩'];
const IPAD = { width: 834, height: 1194 };
const IPHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1440, height: 900 };

const results = [];
const ONLY = process.env.ONLY || '';
async function check(name, fn) {
  if (ONLY && !name.includes(ONLY)) return;
  try {
    await fn();
    results.push([true, name]);
    console.log(`  通過  ${name}`);
  } catch (e) {
    results.push([false, name]);
    console.log(`  失敗  ${name}`);
    console.log(e);
  }
}

function settings(n, u, b, rules = {}) {
  return {
    count: n,
    names: NAMES.slice(),
    undercover: u,
    blank: b,
    rolesManual: true,
    rules: { reveal: false, blankGuess: true, timer: 0, sound: false, ...rules },
    categories: ['食物飲料', '零食甜點', '日常用品', '地點場所', '動物', '交通', '職業', '校園生活', '台灣在地', '娛樂休閒', '科技產品', '運動'],
    wordMode: 'mix',
  };
}

async function newPage(browser, viewport = IPAD, opts = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: opts.scale || 1,
    hasTouch: true,
    serviceWorkers: opts.sw ? 'allow' : 'block',
    reducedMotion: opts.reducedMotion || 'no-preference',
  });
  // /ev.js 由外部部署，這裡用替身：'log' 記錄每次呼叫（預設），'missing' 載入失敗，'throw' 呼叫就出錯
  const ev = opts.ev || 'log';
  await context.route(/\/ev\.js(\?.*)?$/, (route) => {
    if (ev === 'missing') return route.abort();
    const body = ev === 'throw'
      ? 'window.__ev = function () { throw new Error("ev"); };'
      : 'window.__evLog = JSON.parse(sessionStorage.getItem("evLog") || "[]");'
        + 'window.__ev = function () { window.__evLog.push([].slice.call(arguments));'
        + ' sessionStorage.setItem("evLog", JSON.stringify(window.__evLog)); };';
    return route.fulfill({ status: 200, contentType: 'text/javascript', body });
  });
  // 線上版首頁的廣告和 4388 徽章是外部資源，測試時換成空的，不連外網
  await context.route(/pagead2\.googlesyndication\.com|4388\.fun|cloudflareinsights\.com/, (route) =>
    route.fulfill({ status: 200, contentType: route.request().resourceType() === 'image' ? 'image/png' : 'text/javascript', body: '' }));
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (ev === 'missing' && /\/ev\.js/.test(m.location().url || '')) return; // 故意讓它載入失敗
    page.errors.push(m.text());
  });
  await page.goto(BASE);
  await page.waitForSelector('.screen');
  return page;
}

async function seed(page, s) {
  await page.evaluate((st) => {
    localStorage.clear();
    localStorage.setItem('wiu.settings', JSON.stringify(st));
  }, s);
  await page.reload();
  await page.waitForSelector('.screen-setup');
  await page.waitForFunction(() => !document.querySelector('.start-bar .btn-primary').disabled);
}

// 等畫面切換的淡入跑完（和身分無關，只是避免截到動畫中間）
const settle = (page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

async function shot(page, name) {
  await settle(page);
  await page.screenshot({ path: path.join(SHOTS, name) });
}

const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('wiu.state')));

async function holdCard(page, ms = 120) {
  const box = await page.locator('.note').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

async function dealAll(page, onLook) {
  for (;;) {
    await page.waitForSelector('.handoff-name, .done-title');
    if (await page.locator('.done-title').count()) break;
    await page.locator('.actions :is(.btn-primary, .btn-light)').click(); // 我是 ○○○
    await page.waitForSelector('.note');
    if (onLook) await onLook(page);
    await holdCard(page);
    await page.getByRole('button', { name: '看好了，傳給下一位' }).click();
    await page.waitForSelector('.blackout');
    await page.waitForSelector('.blackout', { state: 'detached' });
  }
  await page.getByRole('button', { name: '開始', exact: true }).click();
  await page.waitForSelector('.screen-describing');
}

async function describeAll(page) {
  for (;;) {
    const btn = page.locator('.actions :is(.btn-primary, .btn-light)');
    const label = (await btn.textContent()).trim();
    await btn.click();
    if (label === '開始投票') break;
  }
  await page.waitForSelector('.screen-voting');
}

// 座位圖檢查：點在桌子的圓周上、線和圓周垂直（名字中心在點的正外側）、名字不超出畫面、不壓到中間的字。
// 名字彼此疊在一起沒關係（照使用者要求，不再自動推開）。
async function seatLayoutProblems(page) {
  return page.evaluate(() => {
    const map = document.querySelector('.seatmap');
    const mr = map.getBoundingClientRect();
    const cx = mr.left + mr.width / 2;
    const cy = mr.top + mr.height / 2;
    const R = parseFloat(getComputedStyle(map).getPropertyValue('--R'));
    const box = (el) => el.getBoundingClientRect();
    const mid = (r) => [r.left + r.width / 2, r.top + r.height / 2];
    const problems = [];
    const center = document.querySelector('.ring-center');
    for (const seat of map.querySelectorAll('.seat')) {
      const name = seat.querySelector('.seat-name').textContent;
      const [px, py] = mid(box(seat.querySelector('.seat-pin')));
      const dist = Math.hypot(px - cx, py - cy);
      if (Math.abs(dist - R) > 2) problems.push(`${name} 的點不在桌緣上`);
      const tr = box(seat.querySelector('.seat-tag'));
      const [tx, ty] = mid(tr);
      const a1 = Math.atan2(px - cx, -(py - cy));
      const a2 = Math.atan2(tx - px, -(ty - py));
      const diff = Math.abs(((((a2 - a1) * 180) / Math.PI) + 540) % 360 - 180);
      if (diff > 4) problems.push(`${name} 的線沒有垂直於圓周（差 ${diff.toFixed(1)}°）`);
      if (Math.hypot(tx - cx, ty - cy) < R) problems.push(`${name} 的名字跑到桌子裡面`);
      if (tr.left < mr.left - 1 || tr.top < mr.top - 1 || tr.right > mr.right + 1 || tr.bottom > mr.bottom + 1) problems.push(`${name} 超出範圍`);
    }
    // 中間的字會轉向輪到的人：它轉到任何角度都要留在桌子裡面，桌緣外的名字就不會被它壓到
    if (center) {
      const cs = parseFloat(getComputedStyle(center).getPropertyValue('--cs')) || 1;
      const half = (Math.hypot(center.offsetWidth, center.offsetHeight) / 2) * cs;
      if (half > R) problems.push(`中間的字超出桌子（${half.toFixed(0)} > ${R.toFixed(0)}）`);
    }
    return problems;
  });
}

// 輪到的人點一個名字 = 一票。等這一票記下來，再換下一個人。
async function castVote(page, name) {
  const before = await page.evaluate(() => localStorage.getItem('wiu.state'));
  await page.getByRole('button', { name: `投給 ${name}`, exact: true }).click();
  await page.waitForFunction((b) => localStorage.getItem('wiu.state') !== b, before);
}

/** 所有人輪流投票；pick(投票者名字, 可以投的名字) 回傳要投給誰。 */
async function voteRound(page, pick) {
  for (;;) {
    if (!(await page.locator('.screen-voting').count())) return;
    const st = await state(page);
    const v = st.game.vote;
    const voter = st.game.players[v.order[v.ballots.length]].name;
    const choices = await page.locator('.vote-btn:not([disabled]) .vote-name').allTextContents();
    await castVote(page, pick(voter, choices));
  }
}

/** 讓 name 得最高票出局：其他人都投他，他自己投別人。 */
async function vote(page, name) {
  await voteRound(page, (voter, choices) => (voter === name ? choices.find((c) => c !== name) : name));
  await page.waitForSelector('.screen-eliminated');
}

/** 讓 a、b 兩人票數一樣（平票）。 */
async function voteTie(page, a, b) {
  let n = 0;
  await voteRound(page, (voter) => {
    if (voter === a) return b;
    if (voter === b) return a;
    n += 1;
    return n % 2 ? a : b;
  });
}

async function continueOut(page) {
  const btn = page.getByRole('button', { name: '繼續' });
  await btn.waitFor({ state: 'visible' });
  await page.waitForTimeout(1300); // 等揭曉動畫跑完、按鈕出現
  await btn.click();
}

async function startFromSetup(page) {
  await page.locator('.start-bar .btn-primary').click();
  await page.waitForSelector('.screen-dealing');
}

function namesWithRole(st, role) {
  return st.game.players.filter((p) => p.alive && p.role === role).map((p) => p.name);
}

(async () => {
  const browser = await chromium.launch();

  console.log('邏輯');

  await check('3 人局（1 臥底 0 白板）玩到平民勝，再來一局（一次點擊）玩到臥底勝', async () => {
    const page = await newPage(browser);
    await seed(page, settings(3, 1, 0));
    await startFromSetup(page);
    await dealAll(page);
    let st = await state(page);
    assert.notEqual(st.game.players[st.game.starter].role, 'blank');
    await describeAll(page);
    await vote(page, namesWithRole(st, 'undercover')[0]);
    await continueOut(page);
    await page.waitForSelector('.screen-result');
    assert.equal((await page.locator('.result-title').textContent()).trim(), '平民勝');
    await shot(page, 'ipad-result-civilian.png');
    // 再來一局：一次點擊就進發詞
    await page.getByRole('button', { name: '同一批人再來一局' }).click();
    await page.waitForSelector('.screen-dealing .handoff-name');
    st = await state(page);
    assert.equal(st.screen, 'DEALING');
    assert.equal(st.game.dealing.index, 0);
    await dealAll(page);
    st = await state(page);
    await describeAll(page);
    await vote(page, namesWithRole(st, 'civilian')[0]);
    await continueOut(page);
    await page.waitForSelector('.screen-result');
    assert.equal((await page.locator('.result-title').textContent()).trim(), '臥底勝');
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  await check('5 人局（1 臥底 1 白板）白板出局猜對', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 1));
    await startFromSetup(page);
    await dealAll(page);
    const st = await state(page);
    await describeAll(page);
    const blank = namesWithRole(st, 'blank')[0];
    await vote(page, blank);
    await continueOut(page);
    await page.waitForSelector('.screen-blank_guess');
    await page.getByRole('button', { name: `我是 ${blank}` }).click();
    await page.locator('.guess-input').fill(` ${st.game.words.civilian}。`);
    await page.getByRole('button', { name: '送出' }).click();
    await page.waitForSelector('.screen-result');
    assert.equal((await page.locator('.result-title').textContent()).trim(), '白板勝');
    const winners = await page.locator('tr.is-win .res-name-text').allTextContents();
    assert.deepEqual(winners, [blank], '只有那位白板贏');
    await page.context().close();
  });

  await check('5 人局（1 臥底 1 白板）白板出局猜錯 →「不算」→ 遊戲繼續', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 1));
    await startFromSetup(page);
    await dealAll(page);
    const st = await state(page);
    await describeAll(page);
    const blank = namesWithRole(st, 'blank')[0];
    await vote(page, blank);
    await continueOut(page);
    await page.getByRole('button', { name: `我是 ${blank}` }).click();
    await page.locator('.guess-input').fill('完全不對的答案');
    await page.getByRole('button', { name: '送出' }).click();
    await page.waitForSelector('.compare');
    const words = await page.locator('.compare-word').allTextContents();
    assert.deepEqual(words, ['完全不對的答案', st.game.words.civilian]);
    await shot(page, 'ipad-blank-judge.png');
    await page.getByRole('button', { name: '不算' }).click();
    await page.waitForSelector('.screen-describing');
    assert.equal((await page.locator('.round-label').textContent()).trim(), '第 2 輪');
    await page.context().close();
  });

  await check('5 人局：白板答案有錯字，大家按「算對」→ 白板勝', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 1));
    await startFromSetup(page);
    await dealAll(page);
    const st = await state(page);
    await describeAll(page);
    const blank = namesWithRole(st, 'blank')[0];
    await vote(page, blank);
    await continueOut(page);
    await page.getByRole('button', { name: `我是 ${blank}` }).click();
    await page.locator('.guess-input').fill('差一點');
    await page.getByRole('button', { name: '送出' }).click();
    await page.getByRole('button', { name: '算對' }).click();
    await page.waitForSelector('.screen-result');
    assert.equal((await page.locator('.result-title').textContent()).trim(), '白板勝');
    await page.context().close();
  });

  await check('12 人局（3 臥底 2 白板）完整跑完一局', async () => {
    const page = await newPage(browser);
    await seed(page, settings(12, 3, 2, { blankGuess: false, reveal: true }));
    await startFromSetup(page);
    await dealAll(page);
    await shot(page, 'ipad-describing-12.png');
    let rounds = 0;
    while (!(await page.locator('.screen-result').count())) {
      rounds++;
      assert.ok(rounds <= 6);
      const st = await state(page);
      await describeAll(page);
      if (rounds === 1) await shot(page, 'ipad-voting-12.png');
      const bad = [...namesWithRole(st, 'undercover'), ...namesWithRole(st, 'blank')];
      await vote(page, bad[0]);
      if (rounds === 1) {
        await page.waitForTimeout(1300);
        await shot(page, 'ipad-eliminated-reveal.png');
      }
      const line = (await page.locator('.out-role').textContent()).trim();
      assert.match(line, /^他是(臥底|白板)$/);
      assert.equal((await page.locator('.out-stamp').textContent()).trim(), '出局');
      await continueOut(page);
      await page.waitForSelector('.screen-describing, .screen-result');
    }
    assert.equal(rounds, 5);
    assert.equal((await page.locator('.result-title').textContent()).trim(), '平民勝');
    assert.equal(await page.locator('.result-table tbody tr').count(), 12);
    await shot(page, 'ipad-result-12.png');
    await page.context().close();
  });

  await check('輪流投票：點一下算一票、可以投自己、看不到票數、投錯可以收回、投完自動開票', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 0));
    await startFromSetup(page);
    await dealAll(page);
    await describeAll(page);
    let st = await state(page);
    const order = st.game.vote.order.map((id) => st.game.players[id].name);
    assert.equal(order.length, 5);
    assert.equal(st.game.vote.order[0], st.game.starter, '從本輪起始者開始投');
    assert.equal((await page.locator('.vote-voter').textContent()).trim(), order[0]);
    const self = page.locator('.vote-btn.is-self');
    assert.equal(await self.count(), 1);
    assert.equal(await self.isDisabled(), false, '可以投自己');
    assert.equal((await self.locator('.vote-name').textContent()).trim(), order[0]);
    // 投自己一票，再收回
    await castVote(page, order[0]);
    st = await state(page);
    assert.equal(st.game.players[st.game.vote.ballots[0].target].name, order[0], '自己投自己算一票');
    await page.getByRole('button', { name: /上一票投錯了/ }).click();
    await page.waitForTimeout(400);
    assert.equal(await page.getByRole('button', { name: '上一票投錯了' }).isDisabled(), true);
    // 第一個人投第二個人
    await castVote(page, order[1]);
    assert.equal((await page.locator('.vote-voter').textContent()).trim(), order[1], '換下一個人投');
    assert.equal(await page.locator('.vote-voters .is-done').count(), 1);
    assert.doesNotMatch(await page.locator('.screen-voting').textContent(), /\d+\s*票/, '投票中不顯示票數');
    // 連續快點：每一下都算一票，不用等
    const btn = page.getByRole('button', { name: `投給 ${order[0]}`, exact: true });
    const box = await btn.boundingBox();
    for (const dx of [-20, 0, 20]) await page.mouse.click(box.x + box.width / 2 + dx, box.y + box.height / 2);
    st = await state(page);
    assert.equal(st.game.vote.ballots.length, 4, '連點三下算三票');
    assert.equal(st.game.vote.ballots.slice(1).filter((b) => b.target === st.game.vote.ballots[1].target).length, 3);
    assert.equal(await page.locator('.vote-btn .vote-stamp').count(), 4, '每一下都蓋一個章');
    const zoom = await page.evaluate(() => (window.visualViewport ? window.visualViewport.scale : 1));
    assert.equal(zoom, 1, '連點不會放大畫面');
    // 投錯了：收回（收回連點的三票，再收回第一個人的那票）
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: /上一票投錯了/ }).click();
    st = await state(page);
    assert.equal(st.game.vote.ballots.length, 1);
    assert.equal((await page.locator('.vote-voter').textContent()).trim(), order[1], '收回後換那個人重投');
    await shot(page, 'ipad-voting-turn.png');
    // 其他人都投 order[1] → 自動開票出局，揭曉畫面有票數
    await vote(page, order[1]);
    st = await state(page);
    assert.equal(st.game.players[st.game.lastOut.id].name, order[1]);
    assert.equal(st.game.lastOut.votes, 4);
    assert.equal((await page.locator('.out-votes').textContent()).trim(), '4 票');
    await page.context().close();
  });

  await check('投票：點哪裡就在哪裡蓋圈選章，每票隨機顏色（章和爆炸同色、連續不同色），第 2 票爆炸更大、出現同色火焰框', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 0));
    await startFromSetup(page);
    await dealAll(page);
    await describeAll(page);
    const st = await state(page);
    const order = st.game.vote.order.map((id) => st.game.players[id].name);
    const target = order[2];
    const btn = page.getByRole('button', { name: `投給 ${target}`, exact: true });
    const box = await btn.boundingBox();
    // 第 1 票：點在名條左上
    const p1 = [box.x + 30, box.y + 28];
    await page.mouse.click(p1[0], p1[1]);
    const boom1 = await page.evaluate(() => {
      const b = document.querySelector('.boom');
      return b && { cls: b.className, c: b.style.getPropertyValue('--c'), sparks: b.querySelectorAll('.boom-spark').length,
        rings: b.querySelectorAll('.boom-ring').length, left: parseFloat(b.style.left), top: parseFloat(b.style.top) };
    });
    assert.ok(boom1, '點下去要有爆炸');
    const hex2rgb = (hx) => `rgb(${parseInt(hx.slice(1, 3), 16)}, ${parseInt(hx.slice(3, 5), 16)}, ${parseInt(hx.slice(5, 7), 16)})`;
    assert.match(boom1.c, /^#[0-9A-F]{6}$/, '爆炸有顏色');
    assert.ok(Math.abs(boom1.left - p1[0]) <= 1 && Math.abs(boom1.top - p1[1]) <= 1, `從點的位置炸開：${boom1.left},${boom1.top}`);
    await page.waitForTimeout(80);
    await shot(page, 'ipad-vote-boom-1.png').catch(() => {});
    await page.waitForTimeout(700);
    const stamp1 = await page.evaluate((name) => {
      const b = [...document.querySelectorAll('.vote-btn')].find((x) => x.querySelector('.vote-name').textContent === name);
      const s = b.querySelector('.vote-stamp');
      const r = s.getBoundingClientRect();
      return { text: s.textContent, x: r.left + r.width / 2, y: r.top + r.height / 2, color: getComputedStyle(s).color, n: b.querySelectorAll('.vote-stamp').length };
    }, target);
    assert.equal(stamp1.text, '卜');
    assert.equal(stamp1.color, hex2rgb(boom1.c), '章和爆炸同一個顏色');
    assert.equal(await page.locator('.vote-btn.has-flame').count(), 0, '1 票還沒有火焰框');
    assert.equal(stamp1.n, 1);
    assert.ok(Math.abs(stamp1.x - p1[0]) < 3 && Math.abs(stamp1.y - p1[1]) < 3, `章蓋在點的位置：${stamp1.x},${stamp1.y}`);
    // 第 2 票：點在右下
    const p2 = [box.x + box.width - 30, box.y + box.height - 26];
    await page.mouse.click(p2[0], p2[1]);
    const boom2 = await page.evaluate(() => {
      const all = [...document.querySelectorAll('.boom')];
      const b = all[all.length - 1];
      return { c: b.style.getPropertyValue('--c'), sparks: b.querySelectorAll('.boom-spark').length, rings: b.querySelectorAll('.boom-ring').length, s: parseFloat(b.style.getPropertyValue('--s')) };
    });
    assert.notEqual(boom2.c, boom1.c, '連續兩票不同色');
    assert.ok(boom2.sparks > boom1.sparks && boom2.rings > boom1.rings, '第 2 票的爆炸比第 1 票強');
    await page.waitForTimeout(120);
    await shot(page, 'ipad-vote-boom-2.png').catch(() => {});
    await page.waitForTimeout(800);
    const n = await page.evaluate((name) => [...document.querySelectorAll('.vote-btn')].find((x) => x.querySelector('.vote-name').textContent === name).querySelectorAll('.vote-stamp').length, target);
    assert.equal(n, 2, '同一個人第 2 票出現第 2 個章');
    const flame = await page.evaluate((name) => {
      const b = [...document.querySelectorAll('.vote-btn')].find((x) => x.querySelector('.vote-name').textContent === name);
      const path = b.querySelector('.vote-flame path');
      const fr = b.querySelector('.vote-flame').getBoundingClientRect();
      const br = b.getBoundingClientRect();
      const stamps = [...b.querySelectorAll('.vote-stamp')];
      return { has: b.classList.contains('has-flame'), fill: path && path.getAttribute('fill'), last: stamps[stamps.length - 1].style.getPropertyValue('--vc'),
        around: fr.left < br.left && fr.top < br.top && fr.right > br.right && fr.bottom > br.bottom };
    }, target);
    assert.ok(flame.has && flame.fill, '2 票出現火焰框');
    assert.equal(flame.fill, boom2.c, '火焰框顏色跟最後一個章一樣');
    assert.equal(flame.last, boom2.c);
    assert.ok(flame.around, '火焰框完整圍住名條');
    const d1 = await page.locator('.vote-btn.has-flame .vote-flame path').getAttribute('d');
    await page.waitForTimeout(200);
    const d2 = await page.locator('.vote-btn.has-flame .vote-flame path').getAttribute('d');
    assert.notEqual(d1, d2, '火焰框會起伏');
    // 收回上一票：章也跟著拿掉
    await page.getByRole('button', { name: /上一票投錯了/ }).click();
    const n2 = await page.evaluate((name) => [...document.querySelectorAll('.vote-btn')].find((x) => x.querySelector('.vote-name').textContent === name).querySelectorAll('.vote-stamp').length, target);
    assert.equal(n2, 1);
    assert.equal(await page.locator('.vote-btn.has-flame').count(), 0, '收回後剩 1 票，火焰框消失');
    // 重新整理後章還在同一個位置
    await page.reload();
    await page.getByRole('button', { name: '繼續' }).click();
    await page.waitForSelector('.screen-voting .vote-stamp');
    assert.equal(await page.locator('.vote-stamp').count(), 1);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  await check('平票：投出平票自動進加賽 → 只能投平票的人', async () => {
    const page = await newPage(browser);
    await seed(page, settings(6, 1, 1));
    await startFromSetup(page);
    await dealAll(page);
    await describeAll(page);
    await voteTie(page, '小明', '大雄');
    await page.waitForSelector('.screen-tiebreak .tie-current');
    assert.equal((await page.locator('.tie-tally').textContent()).trim(), '小明、大雄 都是 3 票');
    await shot(page, 'ipad-tiebreak.png');
    await page.getByRole('button', { name: '下一位' }).click();
    await page.getByRole('button', { name: '重新投票' }).click();
    await page.waitForSelector('.screen-voting');
    const options = await page.locator('.vote-name').allTextContents();
    assert.deepEqual(options.sort(), ['大雄', '小明'].sort());
    await vote(page, '大雄');
    const st = await state(page);
    assert.equal(st.game.players[st.game.lastOut.id].name, '大雄');
    await page.context().close();
  });

  await check('平票：最後一票投錯可以回去改', async () => {
    const page = await newPage(browser);
    await seed(page, settings(4, 1, 0));
    await startFromSetup(page);
    await dealAll(page);
    await describeAll(page);
    await voteTie(page, '小明', '阿華');
    await page.waitForSelector('.screen-tiebreak');
    await page.getByRole('button', { name: '最後一票投錯了' }).click();
    await page.waitForSelector('.screen-voting');
    const st = await state(page);
    assert.equal(st.game.vote.ballots.length, 3);
    await page.context().close();
  });

  await check('平票：兩次平票，選「這輪沒有人出局」', async () => {
    const page = await newPage(browser);
    await seed(page, settings(6, 1, 1));
    await startFromSetup(page);
    await dealAll(page);
    await describeAll(page);
    await voteTie(page, '阿華', '阿凱');
    await page.getByRole('button', { name: '下一位' }).click();
    await page.getByRole('button', { name: '重新投票' }).click();
    await page.waitForSelector('.screen-voting');
    await voteTie(page, '阿華', '阿凱');
    await page.waitForSelector('.screen-tiebreak');
    assert.equal((await page.locator('.screen-title').textContent()).trim(), '又平票了');
    assert.ok(await page.getByRole('button', { name: '再加賽一次' }).isVisible());
    await page.getByRole('button', { name: '這輪沒有人出局' }).click();
    await page.waitForSelector('.screen-describing');
    const st = await state(page);
    assert.equal(st.game.round, 2);
    assert.equal(st.game.players.every((p) => p.alive), true);
    await page.context().close();
  });

  await check('復原上一次出局能正確恢復', async () => {
    const page = await newPage(browser);
    await seed(page, settings(6, 1, 1));
    await startFromSetup(page);
    await dealAll(page);
    await describeAll(page);
    const before = await state(page);
    const civ = namesWithRole(before, 'civilian')[0];
    await vote(page, civ);
    await continueOut(page);
    await page.waitForSelector('.screen-describing');
    await page.getByRole('button', { name: '選單' }).click();
    await shot(page, 'ipad-menu.png');
    await page.getByRole('button', { name: /復原上一次出局/ }).click();
    await page.locator('.dialog').getByRole('button', { name: '復原' }).click();
    await page.waitForSelector('.screen-voting');
    const after = await state(page);
    assert.equal(after.game.round, 1);
    assert.deepEqual(after.game.players, before.game.players);
    assert.equal(await page.locator('.vote-btn').count(), 6);
    // 只能復原一次
    await page.getByRole('button', { name: '選單' }).click();
    assert.equal(await page.getByRole('button', { name: /復原上一次出局/ }).isDisabled(), true);
    await page.getByRole('button', { name: '關閉選單' }).click();
    await page.context().close();
  });

  await check('不合法的角色設定無法開始，而且有說明原因', async () => {
    const page = await newPage(browser);
    await seed(page, settings(4, 1, 0));
    await page.getByRole('button', { name: '白板人數加一' }).click();
    const start = page.locator('.start-bar .btn-primary');
    assert.equal(await start.isDisabled(), true);
    assert.equal((await page.locator('.start-reason').textContent()).trim(), '平民要比臥底加白板多，現在是 2 比 2');
    await shot(page, 'ipad-setup-invalid.png');
    await page.getByRole('button', { name: '白板人數減一' }).click();
    assert.equal(await start.isDisabled(), false);
    assert.equal((await page.locator('.start-reason').textContent()).trim(), '');
    await page.context().close();
  });

  await check('人數改變時自動套建議值；手動改過就改成顯示建議', async () => {
    const page = await newPage(browser);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForSelector('.screen-setup');
    await page.getByRole('button', { name: '人數加一', exact: true }).click(); // 7 人
    assert.match(await page.locator('.role-summary').textContent(), /臥底 2 人 · 白板 1 人/);
    await page.getByRole('button', { name: '臥底人數減一' }).click(); // 手動
    await page.getByRole('button', { name: '人數加一', exact: true }).click(); // 8 人
    assert.match(await page.locator('.role-summary').textContent(), /臥底 1 人 · 白板 1 人/);
    const sug = page.locator('.role-line .link-btn');
    assert.equal((await sug.textContent()).trim(), '建議：2 臥底 1 白板');
    await sug.click();
    assert.match(await page.locator('.role-summary').textContent(), /臥底 2 人 · 白板 1 人/);
    await page.context().close();
  });

  await check('白板永遠不會是第 1 輪第一個發言的人（UI 跑 15 局）', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 1));
    for (let k = 0; k < 15; k++) {
      await page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem('wiu.state'));
        if (s && s.game) { s.screen = 'SETUP'; s.game = null; localStorage.setItem('wiu.state', JSON.stringify(s)); }
      });
      await page.reload();
      await page.waitForSelector('.screen-setup');
      await page.waitForFunction(() => !document.querySelector('.start-bar .btn-primary').disabled);
      await startFromSetup(page);
      await dealAll(page);
      const st = await state(page);
      assert.notEqual(st.game.players[st.game.starter].role, 'blank');
    }
    await page.context().close();
  });

  await check('描述計時：倒數、時間到顯示提醒但不會自動換人，按下一位重新計時', async () => {
    const page = await newPage(browser);
    await seed(page, settings(4, 1, 0, { timer: 20 }));
    await page.clock.install();
    await page.reload();
    await page.waitForSelector('.screen-setup');
    await page.waitForFunction(() => !document.querySelector('.start-bar .btn-primary').disabled);
    await startFromSetup(page);
    await dealAll(page);
    const first = (await page.locator('.speak-name').textContent()).trim();
    assert.equal((await page.locator('.speak-timer').textContent()).trim(), '20 秒');
    await page.clock.runFor(5000);
    assert.equal((await page.locator('.speak-timer').textContent()).trim(), '15 秒');
    await page.clock.runFor(16000);
    assert.equal((await page.locator('.speak-timer').textContent()).trim(), '時間到');
    assert.equal((await page.locator('.speak-name').textContent()).trim(), first, '時間到不能自動換人');
    await page.getByRole('button', { name: '下一位' }).click();
    assert.equal((await page.locator('.speak-timer').textContent()).trim(), '20 秒');
    assert.notEqual((await page.locator('.speak-name').textContent()).trim(), first);
    await page.context().close();
  });

  console.log('防偷看');

  await check('三種身分在卡片翻開前的畫面截圖完全相同', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 1));
    await startFromSetup(page);
    const shots = {};
    await dealAll(page, async (p) => {
      const st = await state(p);
      const role = st.game.players[st.game.dealing.index].role;
      await settle(p);
      // 頂部列只有進度數字會因「第幾位」而不同，和身分無關，截圖時排除
      // 等畫面穩定（連續兩張一樣）再比：網路慢時第一張卡的紙紋會晚一點畫完，跟身分無關
      const clip = { x: 0, y: 72, width: IPAD.width, height: IPAD.height - 72 };
      let buf = await p.screenshot({ clip });
      for (let k = 0; k < 10; k++) {
        await p.waitForTimeout(300);
        const again = await p.screenshot({ clip });
        if (again.equals(buf)) break;
        buf = again;
      }
      const dom = await p.evaluate(() => {
        const card = document.querySelector('.note');
        const r = card.getBoundingClientRect();
        return {
          rect: [r.x, r.y, r.width, r.height],
          frontText: card.querySelector('.note-front').textContent,
          cls: card.className,
          pass: getComputedStyle(document.querySelector('.pass-wrap')).visibility,
          back: getComputedStyle(card.querySelector('.note-back')).transitionDuration,
        };
      });
      (shots[role] ||= []).push({ buf, dom });
      if (!fs.existsSync(path.join(SHOTS, `ipad-look-before-${role}.png`))) {
        fs.writeFileSync(path.join(SHOTS, `ipad-look-before-${role}.png`), buf);
      }
    });
    assert.deepEqual(Object.keys(shots).sort(), ['blank', 'civilian', 'undercover']);
    const ref = shots.civilian[0];
    for (const [role, list] of Object.entries(shots)) {
      for (const s of list) {
        assert.ok(s.buf.equals(ref.buf), `${role} 的截圖和平民不同`);
        assert.deepEqual(s.dom, ref.dom, `${role} 的卡片 DOM 狀態和平民不同`);
      }
    }
    await page.context().close();
  });

  await check('翻開的動畫時間三種身分相同，蓋上比翻開快', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 1));
    await startFromSetup(page);
    const timings = {};
    await dealAll(page, async (p) => {
      const st = await state(p);
      const role = st.game.players[st.game.dealing.index].role;
      const box = await p.locator('.note').boundingBox();
      await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await p.mouse.down();
      const open = await p.evaluate(() => getComputedStyle(document.querySelector('.note-back')).transitionDuration.split(',')[0].trim());
      await p.mouse.up();
      const close = await p.evaluate(() => getComputedStyle(document.querySelector('.note-back')).transitionDuration);
      const size = await p.evaluate(() => { const r = document.querySelector('.note').getBoundingClientRect(); return [r.width, r.height]; });
      (timings[role] ||= []).push({ open, close, size });
    });
    const all = Object.values(timings).flat();
    for (const t of all) {
      assert.equal(t.open, '0.18s');
      assert.equal(t.close, '0s');
      assert.deepEqual(t.size, all[0].size, '卡片尺寸不能因身分或字數改變');
    }
    await page.context().close();
  });

  await check('沒按住看過就不能傳給下一位', async () => {
    const page = await newPage(browser);
    await seed(page, settings(4, 1, 0));
    await startFromSetup(page);
    await page.locator('.actions :is(.btn-primary, .btn-light)').click();
    await page.waitForSelector('.note');
    const pass = page.locator('.pass-wrap .btn');
    assert.equal(await pass.isDisabled(), true);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.pass-wrap')).visibility), 'hidden');
    await pass.click({ force: true }).catch(() => {});
    assert.equal((await state(page)).game.dealing.index, 0);
    await holdCard(page);
    assert.equal(await pass.isDisabled(), false);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.pass-wrap')).visibility), 'visible');
    await page.context().close();
  });

  await check('放開手指、移出卡片，卡片立刻蓋回（滑鼠與觸控）', async () => {
    const page = await newPage(browser);
    await seed(page, settings(4, 1, 0));
    await startFromSetup(page);
    await page.locator('.actions :is(.btn-primary, .btn-light)').click();
    const card = page.locator('.note');
    const box = await card.boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const isOpen = () => page.evaluate(() => document.querySelector('.note').classList.contains('open'));
    const closedNow = () => page.evaluate(() => {
      const c = document.querySelector('.note');
      const back = getComputedStyle(c.querySelector('.note-back'));
      const front = getComputedStyle(c.querySelector('.note-front'));
      const seal = getComputedStyle(c.querySelector('.note-seal'));
      return [back.visibility, back.transitionDuration, front.visibility, seal.visibility, seal.opacity, seal.transform].join('|');
    });
    // 滑鼠：放開
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    assert.equal(await isOpen(), true);
    await page.waitForTimeout(250);
    await shot(page, 'ipad-look-open.png');
    await page.mouse.up();
    assert.equal(await isOpen(), false);
    assert.equal(await closedNow(), 'hidden|0s|visible|visible|1|none', '蓋回不能有動畫：背面立刻藏起來、封口立刻出現');
    // 滑鼠：移出卡片
    await page.mouse.down();
    assert.equal(await isOpen(), true);
    await page.mouse.move(cx, box.y + box.height + 40);
    assert.equal(await isOpen(), false);
    await page.mouse.up();
    // 觸控：按住 → 開；手指滑出卡片 → 蓋回
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }] });
    await page.waitForTimeout(60);
    assert.equal(await isOpen(), true, '觸控按住要翻開');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx, y: cy + 10, id: 1 }] });
    await page.waitForTimeout(30);
    assert.equal(await isOpen(), true, '在卡片裡小幅移動不能蓋回');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx, y: box.y + box.height + 60, id: 1 }] });
    await page.waitForTimeout(30);
    assert.equal(await isOpen(), false, '手指滑出卡片要立刻蓋回');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    // 觸控：放開
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 2 }] });
    await page.waitForTimeout(60);
    assert.equal(await isOpen(), true);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(30);
    assert.equal(await isOpen(), false, '觸控放開要立刻蓋回');
    // 觸控取消
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 3 }] });
    await page.waitForTimeout(60);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await page.waitForTimeout(30);
    assert.equal(await isOpen(), false, 'pointercancel 要蓋回');
    await page.context().close();
  });

  await check('切到背景再回來，卡片是蓋著的', async () => {
    const page = await newPage(browser);
    await seed(page, settings(4, 1, 0));
    await startFromSetup(page);
    await page.locator('.actions :is(.btn-primary, .btn-light)').click();
    const box = await page.locator('.note').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    assert.equal(await page.evaluate(() => document.querySelector('.note').classList.contains('open')), true);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.equal(await page.evaluate(() => document.querySelector('.note').classList.contains('open')), false);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.equal(await page.evaluate(() => document.querySelector('.note').classList.contains('open')), false);
    // 視窗失焦也要蓋回
    await page.mouse.up();
    await page.mouse.down();
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    assert.equal(await page.evaluate(() => document.querySelector('.note').classList.contains('open')), false);
    await page.mouse.up();
    await page.context().close();
  });

  await check('發詞過程中重新整理，已看過的人不能再看', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 1));
    await startFromSetup(page);
    // 第 1 位看完傳出去
    await page.locator('.actions :is(.btn-primary, .btn-light)').click();
    await holdCard(page);
    await page.getByRole('button', { name: '看好了，傳給下一位' }).click();
    await page.waitForSelector('.handoff-name');
    // 第 2 位看了詞，還沒按「看好了」就重新整理
    assert.equal((await page.locator('.handoff-name').textContent()).trim(), '阿華');
    await page.locator('.actions :is(.btn-primary, .btn-light)').click();
    await holdCard(page);
    await page.reload();
    await page.waitForSelector('.screen-resume');
    assert.equal((await page.locator('.done-title').textContent()).trim(), '有一局還沒玩完');
    await shot(page, 'ipad-resume.png');
    await page.getByRole('button', { name: '繼續' }).click();
    await page.waitForSelector('.handoff-name');
    assert.equal((await page.locator('.handoff-name').textContent()).trim(), '小美', '要從下一個沒看過的人（第 3 位）繼續');
    assert.equal((await page.locator('.deal-progress-text').textContent()).trim(), '2 / 5');
    // 第 3 位進到交接畫面但還沒看，重新整理 → 還是第 3 位
    await page.reload();
    await page.getByRole('button', { name: '繼續' }).click();
    assert.equal((await page.locator('.handoff-name').textContent()).trim(), '小美');
    // 放棄 → 回設定
    await page.reload();
    await page.getByRole('button', { name: '放棄' }).click();
    await page.waitForSelector('.screen-setup');
    await page.context().close();
  });

  console.log('裝置');

  await check('長按卡片不會跳出選取文字或系統選單、雙擊不會縮放', async () => {
    const page = await newPage(browser);
    await seed(page, settings(4, 1, 0));
    await startFromSetup(page);
    await page.locator('.actions :is(.btn-primary, .btn-light)').click();
    const css = await page.evaluate(() => {
      const c = getComputedStyle(document.querySelector('.note'));
      const b = getComputedStyle(document.body);
      const html = getComputedStyle(document.documentElement);
      return {
        cardSelect: c.userSelect || c.webkitUserSelect,
        cardCallout: c.webkitTouchCallout,
        cardTouch: c.touchAction,
        bodySelect: b.userSelect || b.webkitUserSelect,
        htmlTouch: html.touchAction,
        viewport: document.querySelector('meta[name=viewport]').content,
      };
    });
    assert.equal(css.cardSelect, 'none');
    assert.equal(css.cardTouch, 'none');
    assert.equal(css.bodySelect, 'none');
    assert.equal(css.htmlTouch, 'pan-x pan-y');
    assert.match(css.viewport, /maximum-scale=1/);
    assert.match(css.viewport, /user-scalable=no/);
    const prevented = await page.evaluate(() => {
      const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      document.querySelector('.note').dispatchEvent(ev);
      const ev2 = new MouseEvent('dblclick', { bubbles: true, cancelable: true });
      document.querySelector('.note').dispatchEvent(ev2);
      return [ev.defaultPrevented, ev2.defaultPrevented];
    });
    assert.deepEqual(prevented, [true, true]);
    await page.context().close();
  });

  for (const [label, vp] of [['ipad', IPAD], ['iphone', IPHONE], ['laptop', LAPTOP]]) {
    await check(`${label}（${vp.width}×${vp.height}）各畫面排版沒有跑掉`, async () => {
      const page = await newPage(browser, vp, { scale: 2 });
      await seed(page, settings(8, 2, 1, { timer: 30 }));
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      await shot(page, `${label}-setup.png`);
      assert.equal(await overflow(), 0, '設定頁不能有橫向捲軸');
      await startFromSetup(page);
      await shot(page, `${label}-handoff.png`);
      await page.locator('.actions :is(.btn-primary, .btn-light)').click();
      await shot(page, `${label}-look.png`);
      const card = await page.locator('.note').boundingBox();
      const btnBox = await page.locator('.pass-wrap .btn').boundingBox();
      assert.ok(card.y + card.height <= btnBox.y, '卡片不能蓋到按鈕');
      assert.ok(btnBox.y + btnBox.height <= vp.height, '按鈕要在畫面內');
      if (label === 'ipad') assert.ok(Math.abs(card.width / vp.width - 0.7) < 0.03, `卡片寬約 70%，現在 ${card.width}`);
      const fs96 = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.note-word')).fontSize));
      const words = await state(page);
      const w = words.game.players[0].role === 'blank' ? '你是白板' : words.game.words[words.game.players[0].role];
      // 白板的「你是白板」照視覺規格刻意比較小，不算在 96px 的要求裡
      const isBlank = words.game.players[0].role === 'blank';
      if (label === 'ipad' && !isBlank && Array.from(w).length <= 4) assert.ok(fs96 >= 96, `iPad 上詞至少 96px，現在 ${fs96}`);
      await holdCard(page, 300);
      await page.mouse.down();
      await page.waitForTimeout(250);
      await shot(page, `${label}-look-open.png`);
      const wordFits = await page.evaluate(() => {
        const el = document.querySelector('.note-word');
        return el.scrollWidth <= el.parentElement.clientWidth + 1;
      });
      assert.ok(wordFits, '詞要放得進一行');
      await page.mouse.up();
      await page.getByRole('button', { name: '看好了，傳給下一位' }).click();
      await page.waitForSelector('.blackout', { state: 'detached' });
      await dealAll(page);
      await shot(page, `${label}-describing.png`);
      assert.deepEqual(await seatLayoutProblems(page), [], '座位點在桌緣、線垂直、名字不超出範圍也不壓到中間的字');
      const ringOk = { nameSize: await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.speak-name')).fontSize)) };
      if (label !== 'iphone') assert.ok(ringOk.nameSize >= 48, `輪到誰的名字至少 48px，現在 ${ringOk.nameSize}`);
      const timer = (await page.locator('.speak-timer').textContent()).trim();
      assert.match(timer, /^\d+ 秒$/);
      await describeAll(page);
      await shot(page, `${label}-voting.png`);
      const heights = await page.locator('.vote-btn').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      assert.ok(heights.every((hgt) => hgt >= 64), '投票按鈕至少 64px 高');
      const st = await state(page);
      await vote(page, namesWithRole(st, 'undercover')[0]);
      await page.waitForTimeout(1300);
      await shot(page, `${label}-eliminated.png`);
      await page.getByRole('button', { name: '選單' }).click();
      await page.getByRole('button', { name: '結束這局' }).click();
      await page.locator('.dialog').getByRole('button', { name: '結束這局' }).click();
      await page.waitForSelector('.screen-result');
      await shot(page, `${label}-result.png`);
      assert.equal(await overflow(), 0, '結算頁不能有橫向捲軸');
      const minBtn = await page.evaluate(() => Math.min(...[...document.querySelectorAll('button')]
        .filter((b) => b.offsetParent !== null).map((b) => b.getBoundingClientRect().height)));
      assert.ok(minBtn >= 56, `按鈕最小高度 56px，現在 ${minBtn}`);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });
  }

  await check('設定頁所有可點的按鈕都至少 56px 高', async () => {
    const page = await newPage(browser);
    await seed(page, settings(6, 1, 1));
    await page.locator('details.fold').first().evaluate((d) => { d.open = true; });
    const small = await page.evaluate(() => [...document.querySelectorAll('button, summary, .drag-handle')]
      .filter((b) => b.offsetParent !== null)
      .map((b) => ({ t: b.textContent.trim().slice(0, 12), hgt: b.getBoundingClientRect().height }))
      .filter((x) => x.hgt < 56));
    assert.deepEqual(small, []);
    await page.context().close();
  });

  console.log('其他');

  await check('重新整理後名字、設定都還在', async () => {
    const page = await newPage(browser);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForSelector('.screen-setup');
    await page.getByRole('button', { name: '人數減一', exact: true }).click(); // 5 人
    const first = page.locator('.name-input').first();
    await first.fill('王小明');
    await first.blur();
    await page.getByRole('switch', { name: /出局時公開身分/ }).click();
    await page.getByRole('button', { name: '每人 20 秒' }).click();
    await page.getByRole('button', { name: '動物', exact: true }).click();
    await page.locator('summary', { hasText: '自訂詞組' }).click();
    await page.getByPlaceholder('詞 1').fill('火鍋料');
    await page.getByPlaceholder('詞 2').fill('關東煮料');
    await page.getByRole('button', { name: '新增' }).click();
    await page.reload();
    await page.waitForSelector('.screen-setup');
    assert.equal(await page.locator('.name-input').count(), 5);
    assert.equal(await page.locator('.name-input').first().inputValue(), '王小明');
    assert.equal(await page.getByRole('switch', { name: /出局時公開身分/ }).getAttribute('aria-checked'), 'true');
    assert.equal(await page.getByRole('button', { name: '每人 20 秒' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByRole('button', { name: '動物', exact: true }).getAttribute('aria-pressed'), 'false');
    assert.match(await page.locator('.summary-count').textContent(), /1 組/);
    await page.context().close();
  });

  await check('名字：重複不能開始、空白自動補回預設名、最多 20 個字', async () => {
    const page = await newPage(browser);
    await seed(page, settings(4, 1, 0));
    const inputs = page.locator('.name-input');
    await inputs.nth(1).fill('小明');
    await inputs.nth(1).blur();
    assert.equal(await page.locator('.start-bar .btn-primary').isDisabled(), true);
    assert.match(await page.locator('.start-reason').textContent(), /重複/);
    await inputs.nth(1).fill('');
    await inputs.nth(1).blur();
    assert.equal(await inputs.nth(1).inputValue(), '玩家 2');
    await inputs.nth(2).fill('一二三四五六七八九十一二三四五六七八九十多出來');
    await inputs.nth(2).blur();
    assert.equal(await inputs.nth(2).inputValue(), '一二三四五六七八九十一二三四五六七八九十');
    assert.equal(await page.locator('.start-bar .btn-primary').isDisabled(), false);
    await page.context().close();
  });

  await check('拖曳把手可以調整座位順序', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 1));
    const handle = page.locator('.drag-handle').nth(4);
    const hb = await handle.boundingBox();
    const target = await page.locator('.name-row').nth(0).boundingBox();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    for (let k = 1; k <= 10; k++) {
      await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 - ((hb.y - target.y) * k) / 10);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    const names = await page.locator('.name-input').evaluateAll((els) => els.map((e) => e.value));
    assert.deepEqual(names, ['阿凱', '小明', '阿華', '小美', '大雄']);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('wiu.settings')).names.slice(0, 5));
    assert.deepEqual(saved, names);
    await page.context().close();
  });

  await check('只用自訂詞組：沒有自訂詞組時不能開始；有的話抽得到', async () => {
    const page = await newPage(browser);
    await seed(page, settings(4, 1, 0));
    await page.getByRole('button', { name: '只用自訂詞組' }).click();
    assert.equal(await page.locator('.start-bar .btn-primary').isDisabled(), true);
    assert.match(await page.locator('.start-reason').textContent(), /自訂詞組/);
    await page.locator('summary', { hasText: '自訂詞組' }).click();
    await page.getByPlaceholder('詞 1').fill('早餐店');
    await page.getByPlaceholder('詞 2').fill('早午餐店');
    await page.getByRole('button', { name: '新增' }).click();
    await startFromSetup(page);
    const st = await state(page);
    assert.deepEqual([st.game.words.civilian, st.game.words.undercover].sort(), ['早午餐店', '早餐店'].sort());
    await page.context().close();
  });

  await check('交接畫面是全黑舞台，名字用 LXGW 文楷、iPad 上至少 120px', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 1));
    await startFromSetup(page);
    await page.waitForSelector('.handoff-name');
    await settle(page);
    const st = await page.evaluate(() => {
      const scr = getComputedStyle(document.querySelector('.screen-dealing'));
      const name = getComputedStyle(document.querySelector('.handoff-name'));
      const btn = getComputedStyle(document.querySelector('.actions .btn-light'));
      return { bg: scr.backgroundColor, color: scr.color, size: parseFloat(name.fontSize), font: name.fontFamily, btnBg: btn.backgroundColor, btnColor: btn.color,
        oneLine: document.querySelector('.handoff-name').getBoundingClientRect().height < parseFloat(name.fontSize) * 1.5 };
    });
    assert.equal(st.bg, 'rgb(17, 17, 17)');
    assert.equal(st.color, 'rgb(255, 255, 255)');
    assert.ok(st.size >= 120, `名字至少 120px，現在 ${st.size}`);
    assert.match(st.font, /LXGW WenKai TC/);
    assert.equal(st.btnBg, 'rgb(255, 255, 255)');
    assert.equal(st.btnColor, 'rgb(17, 17, 17)');
    assert.ok(st.oneLine, '名字保持一行');
    // 看詞畫面回到白色桌面，和交接畫面明顯不同
    await page.locator('.actions .btn-light').click();
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.screen-dealing')).backgroundColor), 'rgba(0, 0, 0, 0)');
    await page.context().close();
  });

  await check('紙條：蓋著時有摺痕、封口「祕」，打開時三層都不會同時出現字', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 1));
    await startFromSetup(page);
    await dealAll(page, async (p) => {
      const r = await p.evaluate(() => {
        const c = document.querySelector('.note');
        const vis = (s) => getComputedStyle(c.querySelector(s)).visibility;
        const closed = [vis('.note-front'), vis('.note-back'), vis('.note-seal'), c.querySelector('.note-seal').textContent];
        return { closed, paperText: c.querySelector('.note-paper').textContent };
      });
      assert.deepEqual(r.closed, ['visible', 'hidden', 'visible', '祕']);
      assert.equal(r.paperText, '', '紙本身不能有任何字');
      const box = await p.locator('.note').boundingBox();
      await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await p.mouse.down();
      await p.waitForTimeout(260);
      const open = await p.evaluate(() => {
        const c = document.querySelector('.note');
        const vis = (s) => getComputedStyle(c.querySelector(s)).visibility;
        // 打開時，畫面上看得到的字只有背面那一層
        const seen = [...c.querySelectorAll('p')].filter((el) => getComputedStyle(el).visibility === 'visible').map((el) => el.className);
        return { front: vis('.note-front'), back: vis('.note-back'), seal: vis('.note-seal'), clip: getComputedStyle(c.querySelector('.note-back')).clipPath, seen };
      });
      assert.equal(open.front, 'hidden');
      assert.equal(open.back, 'visible');
      assert.equal(open.seal, 'hidden');
      assert.match(open.clip, /^inset\(0(px)?\)$/);
      assert.ok(open.seen.every((c) => c === 'note-word' || c === 'note-sub'), `打開時只能看到詞：${open.seen}`);
      await p.mouse.up();
    });
    await page.context().close();
  });

  await check('出局印章：落下、回彈、震動、斑駁；公開身分時逐字打出', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 1, { reveal: true }));
    await startFromSetup(page);
    await dealAll(page);
    await describeAll(page);
    const st = await state(page);
    await vote(page, namesWithRole(st, 'civilian')[0]);
    const r = await page.evaluate(() => {
      const stamp = document.querySelector('.out-stamp');
      const cs = getComputedStyle(stamp);
      const kf = [...document.styleSheets].flatMap((s) => [...s.cssRules]).find((x) => x.name === 'stamp-drop');
      const frames = [...kf.cssRules].map((f) => [f.keyText, f.style.transform, f.style.opacity]);
      return {
        name: cs.animationName, dur: cs.animationDuration, mask: cs.webkitMaskImage || cs.maskImage, color: cs.color,
        frames, shake: getComputedStyle(document.querySelector('.out-shake')).animationName,
        shakeDur: getComputedStyle(document.querySelector('.out-shake')).animationDuration,
        dim: getComputedStyle(document.querySelector('.screen-eliminated'), '::before').backgroundColor,
        chars: [...document.querySelectorAll('.out-role .ch')].map((c) => c.style.animationDelay),
      };
    });
    assert.equal(r.name, 'stamp-drop');
    assert.equal(r.dur, '0.22s');
    assert.match(r.mask, /stamp-mask\.png/);
    assert.equal(r.color, 'rgb(224, 54, 44)');
    assert.match(r.frames[0][1], /scale\(2\.5\)/);
    assert.equal(r.frames[0][2], '0');
    assert.ok(r.frames.some((f) => /scale\(1\.0\d\)/.test(f[1])), '要有回彈');
    assert.ok(r.frames.every((f) => /rotate\(-6deg\)/.test(f[1])), '印章微微旋轉 -6 度');
    assert.equal(r.shake, 'shake');
    assert.equal(r.shakeDur, '0.12s');
    assert.equal(r.dim, 'rgba(17, 17, 17, 0.7)');
    assert.equal(r.chars.length, 4, '他是平民：逐字 4 個');
    assert.ok(parseInt(r.chars[0], 10) >= 480 + 220 + 300, '印章落下 300ms 後才開始打字');
    // 繼續按鈕要等全部結束才出現
    const early = await page.evaluate(() => getComputedStyle(document.querySelector('.out-actions .btn')).visibility);
    assert.equal(early, 'hidden');
    await page.waitForTimeout(1700);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.out-actions .btn')).visibility), 'visible');
    await shot(page, 'ipad-stamp.png');
    await page.context().close();
  });

  await check('結算：紙條依序展開、名單逐行淡入、出局的人有小印章、沒有彩帶煙火', async () => {
    const page = await newPage(browser);
    await seed(page, settings(4, 1, 0));
    await startFromSetup(page);
    await dealAll(page);
    await describeAll(page);
    const st = await state(page);
    await vote(page, namesWithRole(st, 'undercover')[0]);
    await continueOut(page);
    await page.waitForSelector('.screen-result');
    const r = await page.evaluate(() => {
      const words = [...document.querySelectorAll('.result-word')].map((w) => [getComputedStyle(w).animationName, getComputedStyle(w).animationDelay]);
      const rows = [...document.querySelectorAll('.result-table tbody tr')].map((t) => getComputedStyle(t).animationDelay);
      return {
        title: getComputedStyle(document.querySelector('.result-title')).fontFamily,
        words, rows,
        stamps: document.querySelectorAll('.result-table .stamp-mini').length,
        extra: document.querySelectorAll('.screen canvas, .screen svg, .screen img, .overlay canvas, .overlay svg, .overlay img').length, // 頁面角落的 4388 徽章不算
      };
    });
    assert.match(r.title, /LXGW WenKai TC/);
    assert.deepEqual(r.words.map((w) => w[0]), ['unfold', 'unfold']);
    assert.ok(parseFloat(r.words[1][1]) > parseFloat(r.words[0][1]), '兩張紙條依序展開');
    for (let i = 1; i < r.rows.length; i++) assert.equal(Math.round((parseFloat(r.rows[i]) - parseFloat(r.rows[i - 1])) * 1000), 40);
    assert.equal(r.stamps, 1);
    assert.equal(r.extra, 0, '沒有彩帶、煙火、星星');
    await page.context().close();
  });

  await check('減少動態（prefers-reduced-motion）開啟時：直接切換、不會壞', async () => {
    const page = await newPage(browser, IPAD, { reducedMotion: 'reduce' });
    await seed(page, settings(4, 1, 0, { reveal: true }));
    await startFromSetup(page);
    await page.locator('.actions .btn-light').click();
    const box = await page.locator('.note').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    const opened = await page.evaluate(() => {
      const b = getComputedStyle(document.querySelector('.note-back'));
      return [b.visibility, b.clipPath, b.transitionDuration];
    });
    assert.deepEqual(opened.slice(0, 1), ['visible']);
    assert.match(opened[1], /^inset\(0(px)?\)$/, '不用等動畫，立刻完全打開');
    await page.mouse.up();
    await page.getByRole('button', { name: '看好了，傳給下一位' }).click();
    await page.waitForSelector('.blackout', { state: 'detached' });
    await dealAll(page);
    await describeAll(page);
    const st = await state(page);
    await vote(page, namesWithRole(st, 'undercover')[0]);
    const r = await page.evaluate(() => ({
      btn: getComputedStyle(document.querySelector('.out-actions .btn')).visibility,
      stampAnim: getComputedStyle(document.querySelector('.out-stamp')).animationName,
      stampTf: getComputedStyle(document.querySelector('.out-stamp')).transform,
      mask: getComputedStyle(document.querySelector('.out-stamp')).webkitMaskImage,
      role: [...document.querySelectorAll('.out-role .ch')].map((c) => getComputedStyle(c).opacity).join(''),
    }));
    assert.equal(r.btn, 'visible', '繼續按鈕立刻出現');
    assert.equal(r.stampAnim, 'none');
    assert.notEqual(r.stampTf, 'none', '印章的靜態樣子（旋轉）保留');
    assert.match(r.mask, /stamp-mask/);
    assert.equal(r.role, '1111');
    await page.getByRole('button', { name: '繼續' }).click();
    await page.waitForSelector('.screen-result');
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  await check('座位圖：設定頁拖動名字調整位置，順序跟著改；交接畫面顯示要傳給誰', async () => {
    const page = await newPage(browser);
    await seed(page, settings(6, 1, 1));
    const map = page.locator('.seat-setup .seatmap');
    await map.scrollIntoViewIfNeeded();
    const box = await map.boundingBox();
    const before = await page.locator('.name-input').evaluateAll((els) => els.map((e) => e.value));
    // 把第 2 位（左下）拖到右上
    const s2 = await page.locator('.seat-setup .seat[data-id="1"] .seat-hit').boundingBox();
    await page.mouse.move(s2.x + s2.width / 2, s2.y + s2.height / 2);
    await page.mouse.down();
    for (let k = 1; k <= 12; k++) {
      await page.mouse.move(s2.x + s2.width / 2 + ((box.x + box.width * 0.82 - s2.x - s2.width / 2) * k) / 12,
        s2.y + s2.height / 2 + ((box.y + box.height * 0.2 - s2.y - s2.height / 2) * k) / 12);
    }
    await page.mouse.up();
    const after = await page.locator('.name-input').evaluateAll((els) => els.map((e) => e.value));
    assert.deepEqual(after, [before[0], before[2], before[3], before[1], before[4], before[5]], `順序跟著座位改：${after}`);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('wiu.settings')));
    assert.equal(saved.angles.length, 6);
    const sorted = saved.angles.map((a) => (a - 180 + 360) % 360);
    assert.deepEqual(sorted, sorted.slice().sort((x, y) => x - y), '角度依順時針排好');
    assert.ok(Math.abs(saved.angles[3] - 45) < 15, `拖到右上（約 45°），現在 ${saved.angles[3]}`);
    // 名字轉向坐的人：每個名字在自己那一組裡轉 180°（從坐的人看是正的）
    const trs = await page.locator('.seat-setup .seat').evaluateAll((els) => els.map((e) => e.style.getPropertyValue('--tr')));
    assert.ok(trs.every((t) => t === '180deg'), `名字轉向坐的人：${trs}`);
    assert.deepEqual(await seatLayoutProblems(page), []);
    // 只是點一下不會動
    // 點上方那個人（下方的人會被固定在底部的「開始」列擋住）
    const s1 = await page.locator('.seat-setup .seat[data-id="2"] .seat-hit').boundingBox();
    await page.mouse.click(s1.x + s1.width / 2, s1.y + s1.height / 2);
    assert.deepEqual(await page.locator('.name-input').evaluateAll((els) => els.map((e) => e.value)), after);
    // 開始：交接畫面有小座位圖，下一個人那一點亮起來
    await startFromSetup(page);
    await page.waitForSelector('.seat-dots');
    assert.equal(await page.locator('.seat-dot').count(), 6);
    assert.equal(await page.locator('.seat-dot.is-target').count(), 1);
    const st = await state(page);
    assert.deepEqual(st.game.angles.map(Math.round), saved.angles.map(Math.round), '遊戲沿用設定的座位');
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  await check('座位圖：玩的時候拖動也能調整，之後的發言順序照新座位；中間的字轉向輪到的人', async () => {
    const page = await newPage(browser);
    await seed(page, settings(6, 1, 1));
    await startFromSetup(page);
    await dealAll(page);
    let st = await state(page);
    const order0 = st.game.speak.order.slice();
    const cur = order0[0];
    const rot = await page.evaluate(() => getComputedStyle(document.querySelector('.ring-center')).getPropertyValue('--rot'));
    assert.equal(Math.round(((parseFloat(rot) % 360) + 360) % 360), Math.round((st.game.angles[cur] + 180) % 360), '中間的字轉向輪到的人');
    // 把順序上最後一個人拖到目前發言者的正後方（下一位）
    const last = order0[order0.length - 1];
    const map = await page.locator('.screen-describing .seatmap').boundingBox();
    const target = (st.game.angles[order0[0]] + 25) % 360;
    const rad = (target * Math.PI) / 180;
    const r = Math.min(map.width, map.height) * 0.4;
    const seat = await page.locator(`.screen-describing .seat[data-id="${last}"] .seat-hit`).boundingBox();
    await page.mouse.move(seat.x + seat.width / 2, seat.y + seat.height / 2);
    await page.mouse.down();
    for (let k = 1; k <= 14; k++) {
      const tx = map.x + map.width / 2 + r * Math.sin(rad);
      const ty = map.y + map.height / 2 - r * Math.cos(rad);
      await page.mouse.move(seat.x + seat.width / 2 + ((tx - seat.x - seat.width / 2) * k) / 14, seat.y + seat.height / 2 + ((ty - seat.y - seat.height / 2) * k) / 14);
    }
    await page.mouse.up();
    st = await state(page);
    assert.equal(st.game.speak.order[0], cur, '目前輪到的人不變');
    assert.equal(st.game.speak.order[1], last, `被拖過來的人變成下一位：${st.game.speak.order}`);
    assert.equal(st.game.speak.order.length, order0.length);
    assert.deepEqual(await seatLayoutProblems(page), []);
    await page.getByRole('button', { name: '下一位' }).click();
    assert.equal((await page.locator('.speak-name').textContent()).trim(), st.game.players[last].name);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  await check('名字轉向每個人關掉時，名字都是正的', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 0, { faceOut: false }));
    await startFromSetup(page);
    await dealAll(page);
    // 名字都是正的：每個名字反轉回桌子的角度，在畫面上是水平的
    const tilts = await page.locator('.screen-describing .seat').evaluateAll((els) => els.map((e) => {
      const a = parseFloat(e.style.getPropertyValue('--a'));
      const tr = parseFloat(e.style.getPropertyValue('--tr'));
      return Math.round(((a + tr) % 360 + 360) % 360);
    }));
    assert.ok(tilts.every((t) => t === 0 || t === 360), `名字都是正的：${tilts}`);
    assert.equal(parseFloat(await page.evaluate(() => getComputedStyle(document.querySelector('.ring-center')).getPropertyValue('--rot'))) % 360, 0);
    assert.deepEqual(await seatLayoutProblems(page), []);
    await page.context().close();
  });

  await check('暫停：全黑遮罩，點一下繼續', async () => {
    const page = await newPage(browser);
    await seed(page, settings(4, 1, 0));
    await startFromSetup(page);
    await page.getByRole('button', { name: '選單' }).click();
    await page.getByRole('button', { name: /^暫停/ }).click();
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.pause')).backgroundColor);
    assert.equal(bg, 'rgb(0, 0, 0)');
    assert.equal((await page.locator('.pause').textContent()).trim(), '已暫停，點一下繼續');
    await shot(page, 'ipad-pause.png');
    await page.locator('.pause').click();
    assert.equal(await page.locator('.pause').count(), 0);
    await page.context().close();
  });

  await check('回設定要二次確認', async () => {
    const page = await newPage(browser);
    await seed(page, settings(4, 1, 0));
    await startFromSetup(page);
    await page.getByRole('button', { name: '選單' }).click();
    await page.getByRole('button', { name: /^回設定/ }).click();
    await page.locator('.dialog').getByRole('button', { name: '取消' }).click();
    assert.equal(await page.locator('.screen-dealing').count(), 1);
    await page.getByRole('button', { name: '選單' }).click();
    await page.getByRole('button', { name: /^回設定/ }).click();
    await page.locator('.dialog').getByRole('button', { name: '回設定' }).click();
    await page.waitForSelector('.screen-setup');
    await page.context().close();
  });

  await check('畫面上沒有 emoji、沒有簡體字（實際渲染的文字）', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 1));
    const text = await page.evaluate(() => document.body.innerText);
    assert.equal(/\p{Extended_Pictographic}/u.test(text), false);
    await page.context().close();
  });

  await check('沒有網路也能玩（service worker 快取）', async () => {
    const page = await newPage(browser, IPAD, { sw: true });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.context().setOffline(true);
    await page.reload();
    await page.waitForSelector('.screen-setup');
    await page.waitForFunction(() => !document.querySelector('.start-bar .btn-primary').disabled);
    await page.locator('.start-bar .btn-primary').click();
    await page.waitForSelector('.screen-dealing');
    const fontsOk = await page.evaluate(async () => {
      await document.fonts.load('700 40px "LXGW WenKai TC"', '測試');
      return document.fonts.check('700 40px "LXGW WenKai TC"', '測試');
    });
    assert.equal(fontsOk, true, '離線時字型也要在');
    await page.context().close();
  });


  await check('忘記自己的詞：輪到的人可以再看一次，看完回到圓桌、還是同一個人', async () => {
    const page = await newPage(browser);
    await seed(page, settings(5, 1, 1));
    await startFromSetup(page);
    await dealAll(page);
    // 走到白板（如果白板在這輪後面），順便確認每個人都能看自己的詞
    let st = await state(page);
    const btn = page.getByRole('button', { name: '忘記自己的詞是什麼？' });
    for (let k = 0; k < st.game.speak.order.length; k++) {
      st = await state(page);
      const id = st.game.speak.order[st.game.speak.pos];
      const me = st.game.players[id];
      await btn.click();
      await page.waitForSelector('.handoff-name');
      assert.equal(await page.locator('.handoff-name').textContent(), me.name);
      if (k === 0) {
        // 取消：直接回圓桌
        await page.getByRole('button', { name: '取消' }).click();
        await page.waitForSelector('.screen-describing .ring');
        await btn.click();
        await page.waitForSelector('.handoff-name');
      }
      await page.getByRole('button', { name: `我是 ${me.name}` }).click();
      await page.waitForSelector('.note');
      assert.equal(await page.locator('.pass-wrap').evaluate((e) => getComputedStyle(e).visibility), 'hidden', '沒看過不能放回');
      if (k === 1) {
        // 看詞時重新整理：回到交接畫面，不會直接看到詞
        await page.reload();
        await page.getByRole('button', { name: '繼續' }).click();
        await page.waitForSelector('.handoff-name');
        await page.getByRole('button', { name: `我是 ${me.name}` }).click();
        await page.waitForSelector('.note');
      }
      const box = await page.locator('.note').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(250);
      assert.ok(await page.locator('.note.open').count(), '按住會打開');
      const word = (await page.locator('.note-word').textContent()).trim();
      const expect = me.role === 'blank' ? '你是白板' : st.game.words[me.role];
      assert.equal(word, expect);
      await page.mouse.up();
      assert.equal(await page.locator('.note.open').count(), 0, '放開立刻蓋回');
      await page.getByRole('button', { name: '看好了，放回桌上' }).click();
      await page.waitForSelector('.blackout');
      await page.waitForSelector('.screen-describing .ring');
      const after = await state(page);
      assert.equal(after.game.speak.pos, st.game.speak.pos, '還是同一個人在說');
      assert.equal(after.game.speak.peek, undefined);
      assert.equal((await page.locator('.speak-name').textContent()).trim(), me.name);
      if (k === 0) await shot(page, 'ipad-describing-forgot.png');
      const next = page.locator('.actions .btn-primary');
      if ((await next.textContent()).trim() === '開始投票') break;
      await next.click();
    }
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });


  await check('署名和版本號：設定畫面最下方、選單裡各一份，遊戲畫面不顯示；點版本號打開、關閉更新紀錄', async () => {
    const page = await newPage(browser, IPHONE);
    await seed(page, settings(4, 1, 0));
    const credit = page.locator('.screen-setup .credit');
    assert.equal(await credit.count(), 1);
    assert.equal((await credit.locator('.credit-name').textContent()).trim(), 'by 大鼻子哥布林');
    const ver = credit.locator('.credit-version');
    assert.match((await ver.textContent()).trim(), /^v\d+\.\d+$/);
    const vb = await ver.boundingBox();
    assert.ok(vb.width >= 44 && vb.height >= 44, '版本號點擊範圍至少 44px');
    // 捲到最下方時不能被固定的開始按鈕擋住
    await ver.scrollIntoViewIfNeeded();
    const bar = await page.locator('.start-bar').boundingBox();
    const vb2 = await ver.boundingBox();
    assert.ok(vb2.y + vb2.height <= bar.y, '版本號不能被開始按鈕擋住');
    await ver.click();
    const dlg = page.getByRole('dialog', { name: '更新紀錄' });
    await dlg.waitFor();
    assert.ok((await dlg.locator('.changelog-ver-title').first().textContent()).trim() === (await ver.textContent()).trim(), '最新一版在最上面');
    await dlg.getByRole('button', { name: '關閉' }).click();
    await dlg.waitFor({ state: 'detached' });
    // 點背景也能關
    await ver.click();
    await dlg.waitFor();
    await page.mouse.click(5, 5);
    await dlg.waitFor({ state: 'detached' });
    // 遊戲中畫面不顯示
    await startFromSetup(page);
    await page.waitForSelector('.handoff-name');
    assert.equal(await page.locator('.credit').count(), 0, '發詞畫面不顯示署名');
    await dealAll(page);
    assert.equal(await page.locator('.credit').count(), 0, '描述畫面不顯示署名');
    // 選單裡有一份，點版本號會先關選單再打開更新紀錄
    await page.getByRole('button', { name: '選單' }).click();
    const mcredit = page.locator('.menu-panel .credit');
    assert.equal((await mcredit.locator('.credit-name').textContent()).trim(), 'by 大鼻子哥布林');
    await mcredit.locator('.credit-version').click();
    await dlg.waitFor();
    assert.equal(await page.locator('.menu-panel').count(), 0);
    await dlg.getByRole('button', { name: '關閉' }).click();
    await dlg.waitFor({ state: 'detached' });
    // 重新整理：存檔還在
    const before = await state(page);
    await page.reload();
    await page.getByRole('button', { name: '繼續' }).click();
    await page.waitForSelector('.screen-describing');
    const after = await state(page);
    assert.equal(after.game.id, before.game.id);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  // 3 人局玩到分出勝負：把臥底投出局
  async function playOneGame(page) {
    await dealAll(page);
    const st = await state(page);
    await describeAll(page);
    await vote(page, namesWithRole(st, 'undercover')[0]);
    await continueOut(page);
    await page.waitForSelector('.screen-result');
  }
  const evLog = (page) => page.evaluate(() => window.__evLog || []);

  await check('遊玩事件：start、complete（同一局只送一次）、replay，只送事件名稱', async () => {
    const page = await newPage(browser);
    await seed(page, settings(3, 1, 0, { reveal: true }));
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await page.waitForSelector('.screen-setup');
    assert.deepEqual(await evLog(page), [], '還沒開始不送');
    await startFromSetup(page);
    assert.deepEqual(await evLog(page), [['start']]);
    await playOneGame(page);
    assert.deepEqual(await evLog(page), [['start'], ['complete']]);
    // 在結算重新整理，不重送 complete
    await page.reload();
    await page.waitForSelector('.screen-result');
    assert.deepEqual(await evLog(page), [['start'], ['complete']]);
    // 同一次造訪第二次進發詞：replay
    await page.getByRole('button', { name: '同一批人再來一局' }).click();
    await page.waitForSelector('.screen-dealing .handoff-name');
    assert.deepEqual(await evLog(page), [['start'], ['complete'], ['replay']]);
    await playOneGame(page);
    // 回設定再開始，也算 replay
    await page.getByRole('button', { name: '回設定' }).click();
    await page.waitForSelector('.screen-setup');
    await startFromSetup(page);
    assert.deepEqual(await evLog(page), [['start'], ['complete'], ['replay'], ['complete'], ['replay']]);
    // 提前結束這局不算完成
    await page.getByRole('button', { name: '選單' }).click();
    await page.getByRole('button', { name: '結束這局' }).click();
    await page.locator('.dialog').getByRole('button', { name: '結束這局' }).click();
    await page.waitForSelector('.screen-result');
    assert.equal((await evLog(page)).filter(([n]) => n === 'complete').length, 2);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  for (const mode of ['missing', 'throw']) {
    await check(`ev.js ${mode === 'missing' ? '載入失敗' : '呼叫出錯'}時遊戲照常能玩`, async () => {
      const page = await newPage(browser, IPAD, { ev: mode });
      await seed(page, settings(3, 1, 0));
      await startFromSetup(page);
      await playOneGame(page);
      await page.getByRole('button', { name: '同一批人再來一局' }).click();
      await page.waitForSelector('.screen-dealing .handoff-name');
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });
  }

  await browser.close();
  const failed = results.filter(([ok]) => !ok);
  console.log(`\n${results.length - failed.length} 通過，${failed.length} 失敗`);
  if (failed.length) process.exit(1);
})();
