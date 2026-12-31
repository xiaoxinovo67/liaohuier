#!/usr/bin/env node
/**
 * 昕屿 v3.6.1 海风跨年季 · 手机视口 E2E 验收
 * 自包含：自动选空闲端口、在 .testdata/e2e-newyear 建临时库，跑完停服并删除临时测试库。
 * 绝不读写生产 DATA_DIR。运行：node scripts/e2e-newyear.cjs
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const EVD = path.join(ROOT, 'dist/v3.9.27-test-evidence');
const DATA_DIR = path.join(ROOT, '.testdata/e2e-newyear');
const CHROME = process.env.XY_CHROME || '/opt/vm/preinstall/ms-playwright/chromium-1169/chrome-linux/chrome';
const PASS = 'Test123456';
fs.mkdirSync(EVD, { recursive: true });

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' · ' + String(detail).slice(0, 300) : ''));
}
function freePort() {
  return new Promise((res, rej) => { const s = net.createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
}
function nyHash(text) {
  let h = 2166136261;
  for (const ch of String(text)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36).toUpperCase().padStart(7, '0').slice(-7);
}
// 仅用于本地验收：让页面里的 Date.now()/new Date() 整体平移，定时器仍按真实时间流动。
function fakeTimeScript({ offset }) {
  window.__xyTimeOffset = offset;
  const RealDate = Date;
  const fakeNow = () => RealDate.now() + (window.__xyTimeOffset || 0);
  class FakeDate extends RealDate {
    constructor(...args) { if (args.length === 0) super(fakeNow()); else super(...args); }
    static now() { return fakeNow(); }
  }
  window.Date = FakeDate;
}

(async () => {
  const port = await freePort();
  const BASE = 'http://127.0.0.1:' + port;
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });

  const logFile = path.join(EVD, 'newyear-test-server.log');
  const fd = fs.openSync(logFile, 'a');
  let srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR, LH_TEST_UNLIMITED: '1' },
    stdio: ['ignore', fd, fd],
  });
  fs.closeSync(fd);
  async function waitHealth(timeoutMs = 12000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      try { const r = await fetch(BASE + '/api/health'); if (r.ok) return true; } catch {}
      await new Promise((r) => setTimeout(r, 120));
    }
    return false;
  }
  if (!(await waitHealth())) throw new Error('isolated server failed to start');

  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--no-sandbox'] });
  let exitCode = 0;
  const suffix = Date.now().toString(36).slice(-5);

  async function registerFresh(p, username, nick) {
    await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#authView:not([hidden])', { timeout: 15000 });
    await p.click('[data-auth-tab="register"]');
    await p.fill('#regNickname', nick);
    await p.fill('#regUsername', username);
    await p.fill('#regPassword', PASS);
    await p.fill('#regPassword2', PASS);
    await p.click('#btnRegister');
    await p.waitForFunction(() => window.xyApp && xyApp.state.booted && !!xyApp.state.me, { timeout: 20000 });
    await p.waitForFunction(() => !!xyApp.state.currentRoomId, { timeout: 15000 });
  }
  async function waitNyReady(p) {
    await p.waitForFunction(() => window.xyNewYear && xyNewYear.getDiagnostics().ready, { timeout: 15000 });
    await p.waitForFunction(() => xyNewYear.getDiagnostics().enabled === true, { timeout: 15000 });
    await p.waitForFunction(() => !!document.querySelector('#xyNewYearRoot'), { timeout: 15000 });
  }
  async function readNyData(p) {
    return p.evaluate(() => {
      const keys = Object.keys(localStorage).filter((k) => k.startsWith('xy_ny_v1_ny-2027_'));
      const out = {};
      for (const k of keys) { try { out[k] = JSON.parse(localStorage.getItem(k)); } catch {} }
      return out;
    });
  }
  async function goHome(p) {
    const atHome = await p.evaluate(() => document.querySelector('#xyNewYearRoot').dataset.page === 'home');
    if (!atHome) {
      await p.click('#xyNewYearRoot .ny-head [data-action="home"]');
      await p.waitForFunction(() => document.querySelector('#xyNewYearRoot').dataset.page === 'home', { timeout: 5000 });
    }
  }
  async function closeZeroIfAuto(p) {
    const shown = await p.waitForFunction(() => { const z = document.querySelector('#nyZero'); return z && !z.hidden; }, null, { timeout: 5000 }).then(() => true).catch(() => false);
    if (shown) {
      await p.evaluate(() => { const b = document.querySelector('#nyZero [data-zero="min"]'); if (b) b.click(); });
      await p.waitForFunction(() => { const z = document.querySelector('#nyZero'); return !z || z.hidden; }, null, { timeout: 2500 }).catch(() => {});
    }
    return shown;
  }
  async function openFromInvite(p) {
    await p.waitForFunction(() => {
      const r = document.querySelector('#xyNewYearRoot'); const i = document.querySelector('#nyInvite');
      return r && !r.hidden && i && !i.hidden;
    }, { timeout: 15000 });
    await p.click('#nyInvite [data-invite="open"]');
    await p.waitForFunction(() => document.querySelector('#xyNewYearRoot').dataset.page === 'home', { timeout: 5000 });
    const guide = await p.$('.ny-guide .ny-text');
    if (guide) await guide.click();
  }

  try {
    // ===== 0) 本地 update.json 开关 =====
    const upd = await (await fetch(BASE + '/update.json')).json();
    check('update.json 已打开 newYearEnabled 且版本与 package.json 一致', upd.version === require('../package.json').version && upd.newYearEnabled === true, JSON.stringify({ v: upd.version, ny: upd.newYearEnabled }));

    // ===== 1) 活动开始前（模拟 12-29 20:00）：不显示入口 =====
    const ctx1 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx1.addInitScript(fakeTimeScript, { offset: Date.parse('2026-12-29T20:00:00+08:00') - Date.now() });
    const p1 = await ctx1.newPage(); const errs1 = []; p1.on('pageerror', (e) => errs1.push(String(e)));
    await registerFresh(p1, 'nya' + suffix, '跨年未开始A');
    await waitNyReady(p1);
    await p1.waitForTimeout(500);
    const d1 = await p1.evaluate(() => {
      const d = xyNewYear.getDiagnostics();
      const head = document.querySelector('.ny-head-entry');
      return { ...d, rootHidden: !!document.querySelector('#xyNewYearRoot').hidden, head: head ? { hidden: head.hidden } : null };
    });
    check('12月29日（活动未开始）不显示跨年入口、不打扰聊天', d1.active === false && d1.rootOpen === false && d1.rootHidden === true && (!d1.head || d1.head.hidden), JSON.stringify(d1));
    check('活动未开始页无 pageerror', errs1.length === 0, errs1.join(' | ').slice(0, 200));
    await ctx1.close();

    // ===== 1b) v3.8.6 提前开场：12-30 22:00 进入就是已开场（入口显示 + 第一时间自动弹邀请） =====
    const ctx1b = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx1b.addInitScript(fakeTimeScript, { offset: Date.parse('2026-12-30T22:00:00+08:00') - Date.now() });
    const p1b = await ctx1b.newPage(); const errs1b = []; p1b.on('pageerror', (e) => errs1b.push(String(e)));
    await registerFresh(p1b, 'nyp' + suffix, '提前开场P');
    await waitNyReady(p1b);
    const early = await p1b.waitForFunction(() => {
      const d = xyNewYear.getDiagnostics();
      if (d.active !== true) return false;
      const r = document.querySelector('#xyNewYearRoot'); const i = document.querySelector('#nyInvite');
      const head = document.querySelector('.ny-head-entry'); const side = document.querySelector('.ny-side-entry');
      return { phase: d.phase, inviteOpen: !!(r && !r.hidden && i && !i.hidden), page: r ? r.dataset.page : '', title: (document.querySelector('#nyInviteTitle') || {}).textContent || '', inviteText: (document.querySelector('#nyInviteText') || {}).textContent || '', headShown: !!(head && !head.hidden), sideShown: !!(side && !side.hidden) };
    }, { timeout: 15000 }).then((h) => h.jsonValue()).catch(() => null);
    check('12月30日已提前开场：显示跨年入口 + 第一时间自动弹邀请', !!early && early.phase === 'festival' && early.inviteOpen === true && early.page === 'invite' && early.headShown === true && early.sideShown === true && early.title === '海风跨年季提前开场' && /活动已经提前开场啦/.test(early.inviteText), JSON.stringify(early));
    check('提前开场页无 pageerror', errs1b.length === 0, errs1b.join(' | ').slice(0, 200));
    await ctx1b.close();

    // ===== 2) 12-31 20:00 手机 390x844：邀请、首页、14 个玩法全走一遍 =====
    const FEST = '2026-12-31T20:00:00+08:00';
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx2.addInitScript(fakeTimeScript, { offset: Date.parse(FEST) - Date.now() });
    const p2 = await ctx2.newPage(); const errs2 = []; p2.on('pageerror', (e) => errs2.push(String(e)));
    await registerFresh(p2, 'nyb' + suffix, '跨年B');
    await waitNyReady(p2);
    const invite = await p2.waitForFunction(() => {
      const r = document.querySelector('#xyNewYearRoot'); const i = document.querySelector('#nyInvite');
      if (!r || r.hidden || !i || i.hidden) return false;
      return { text: (document.querySelector('#nyInviteTitle') || {}).textContent || '', page: r.dataset.page };
    }, { timeout: 15000 }).then((h) => h.jsonValue()).catch(() => null);
    check('12月31日进入软件第一时间自动弹跨年邀请', !!invite && invite.page === 'invite', JSON.stringify(invite));
    if (!invite) await p2.evaluate(() => xyNewYear.open()); else await openFromInvite(p2);
    if (invite) {
      const guide = await p2.$('.ny-guide .ny-text');
      if (guide) await guide.click();
    }
    await p2.waitForFunction(() => document.querySelectorAll('#nyPage .ny-tile').length === 15, { timeout: 8000 });
    const home = await p2.evaluate(() => {
      const tileEls = [...document.querySelectorAll('#nyPage .ny-tile')].map((b) => b.dataset.action);
      const text = document.querySelector('#nyPage').innerText;
      const t = document.querySelector('#nyHomeTime');
      return {
        tiles: tileEls, text: text.slice(0, 120), time: t ? t.textContent : '',
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        shard: (document.querySelector('#nyShardCount') || {}).textContent || '',
      };
    });
    check('390x844 跨年首页有 15 个玩法入口且无横向溢出', home.tiles.length === 15 && home.overflow <= 1 && /正式版 1\.0 纪念版/.test(home.text), JSON.stringify({ n: home.tiles.length, overflow: home.overflow, shard: home.shard, time: home.time }));
    await p2.screenshot({ path: path.join(EVD, 'newyear-home-390.png') });

    const tileIssues = [];
    for (const act of home.tiles) {
      try {
        await p2.click('#nyPage .ny-tile[data-action="' + act + '"]');
        await p2.waitForFunction((a) => document.querySelector('#xyNewYearRoot').dataset.page === a, act, { timeout: 5000 });
        if (act === 'firework') {
          await p2.waitForSelector('#nyFwCanvas', { timeout: 5000 });
          const fc = await p2.$('#nyFwCanvas');
          await fc.click({ position: { x: 120, y: 150 } });
          await p2.waitForFunction(() => { const i = xyNewYear.fireworkInfo(); return !!(i && i.running && i.bursts >= 1); }, { timeout: 6000 });
          const fi = await p2.evaluate(() => xyNewYear.fireworkInfo());
          await p2.waitForTimeout(180);
          if (!fi || fi.bursts < 1 || !fi.running) tileIssues.push('firework:no burst ' + JSON.stringify(fi));
        } else if (act === 'catch') {
          await p2.click('[data-action="catch-start"]');
          await p2.waitForTimeout(450);
          const g = await p2.evaluate(() => ({ g: xyNewYear.getDiagnostics().gameRunning, info: (document.querySelector('#nyCatchInfo') || {}).textContent || '' }));
          if (!g.g) tileIssues.push('catch:game not running');
        } else if (act === 'bubbles') {
          const popped = await p2.$$eval('.ny-pop-bubble', (els) => { els.forEach((e) => e.click()); return els.filter((e) => e.classList.contains('is-popped')).length; });
          if (popped !== 12) tileIssues.push('bubbles:popped=' + popped);
          await p2.waitForTimeout(150);
        } else if (act === 'blindbox') {
          await p2.click('.ny-box-card');
          await p2.waitForTimeout(450);
          const r = await p2.evaluate(() => ({ r: (document.querySelector('.ny-box-result') || {}).innerText || '', card: (document.querySelector('.ny-box-card') || {}).textContent || '?' }));
          if (!r.r.trim() || r.card === '?') tileIssues.push('blindbox:not revealed');
        } else if (act === 'quiz') {
          await p2.click('[data-action="quiz-start"]');
          for (let i = 0; i < 5; i++) {
            await p2.waitForSelector('.ny-quiz-option', { timeout: 5000 });
            await p2.click('.ny-quiz-option');
            await p2.waitForTimeout(120);
            await p2.locator('#nyPage .ny-section button.ny-primary').last().click();
            await p2.waitForTimeout(150);
          }
          const txt = await p2.evaluate(() => document.querySelector('#nyPage').innerText);
          if (!/本次答对/.test(txt)) tileIssues.push('quiz:no result');
        } else if (act === 'rhythm') {
          await p2.click('[data-action="rhythm-start"]');
          await p2.waitForTimeout(350);
          await p2.click('#nyLighthouse');
          await p2.waitForTimeout(200);
        } else if (act === 'match') {
          await p2.click('[data-action="match-start"]');
          for (let i = 0; i < 3; i++) {
            await p2.waitForSelector('.ny-quiz-option', { timeout: 5000 });
            await p2.click('.ny-quiz-option');
            await p2.waitForTimeout(420);
          }
          const hand = await p2.evaluate(() => document.querySelector('#nyPage').innerText);
          if (!/交给 B/.test(hand)) tileIssues.push('match:no handover');
          await p2.locator('#nyPage button', { hasText: 'B 开始作答' }).click();
          for (let i = 0; i < 3; i++) {
            await p2.waitForSelector('.ny-quiz-option', { timeout: 5000 });
            await p2.click('.ny-quiz-option');
            await p2.waitForTimeout(420);
          }
          const res = await p2.evaluate(() => document.querySelector('#nyPage').innerText);
          if (!/默契度/.test(res)) tileIssues.push('match:no result');
        } else if (act === 'party') {
          await p2.locator('#nyPage button', { hasText: '开始派对' }).click();
          await p2.waitForTimeout(380);
          for (let i = 0; i < 6; i++) {
            await p2.waitForSelector('#nyPage .ny-btn.ny-primary', { timeout: 5000 });
            await p2.locator('#nyPage .ny-btn.ny-primary').click();
            await p2.waitForTimeout(380);
            const pi = await p2.evaluate(() => xyNewYear.partyInfo());
            if (pi && pi.stage === 'card' && pi.type === 'vote') {
              await p2.locator('#nyPage .ny-party-vote').first().click();
              await p2.waitForTimeout(380);
              await p2.locator('#nyPage .ny-btn.ny-primary').click();
              await p2.waitForTimeout(380);
            } else if (pi && pi.stage === 'card') {
              await p2.locator('#nyPage .ny-btn.ny-primary').click();
              await p2.waitForTimeout(380);
            }
          }
          const pst = await p2.evaluate(() => ({ info: xyNewYear.partyInfo(), txt: document.querySelector('#nyPage').innerText }));
          if (!pst.info || pst.info.stage !== 'done' || !/跨年派对战绩/.test(pst.txt)) tileIssues.push('party:no result ' + JSON.stringify(pst.info));
        } else if (act === 'wish') {
          await p2.locator('#nyPage button', { hasText: '开始写愿望' }).click();
          const ro = await p2.evaluate(() => document.querySelector('#nyWishInput').readOnly);
          if (ro) tileIssues.push('wish:still readonly');
          await p2.fill('#nyWishInput', '写给自己的跨年愿望');
          await p2.locator('#nyPage button', { hasText: '封存 30 天' }).click();
          await p2.waitForTimeout(500);
        } else if (act === 'sign') {
          const before = await p2.evaluate(() => document.querySelector('.ny-sign-card h2').textContent);
          await p2.locator('#nyPage button', { hasText: '再抽一缕海风' }).click();
          await p2.waitForTimeout(500);
          const after = await p2.evaluate(() => document.querySelector('.ny-sign-card h2').textContent);
          if (!after) tileIssues.push('sign:empty');
          void before;
        } else if (act === 'poster') {
          await p2.click('#nyGeneratePoster');
          await p2.waitForFunction(() => { const img = document.querySelector('#nyPosterPreview img'); return img && /^blob:/.test(img.src) && img.complete; }, { timeout: 10000 });
          const pinfo = await p2.evaluate(() => ({ src: document.querySelector('#nyPosterPreview img').src.slice(0, 5), txt: document.querySelector('#nyPosterPreview').innerText }));
          if (!/KB/.test(pinfo.txt)) tileIssues.push('poster:no size text');
        } else if (act === 'report') {
          await p2.waitForFunction(() => /本机样本|暂时整理失败/.test(document.querySelector('#nyReportWrap').innerText), { timeout: 10000 });
        } else if (act === 'badges') {
          const n = await p2.$$eval('.ny-badge', (els) => els.length);
          if (n !== 15) tileIssues.push('badges:n=' + n);
        } else if (act === 'invite') {
          const t = await p2.evaluate(() => document.querySelector('#nyPage').innerText);
          if (!/房间邀请卡/.test(t)) tileIssues.push('invite:missing');
        } else if (act === 'countdown') {
          /* 20:00 没有倒数入口，单独在 ctx3 测试 */
        }
        await goHome(p2);
      } catch (e) {
        tileIssues.push(act + ':' + String(e.message || e).slice(0, 90));
        try { await p2.evaluate(() => { try { xyNewYear.open(); } catch {} }); } catch {}
      }
    }
    check('15 个跨年玩法全部可进入并完成核心交互', tileIssues.length === 0, tileIssues.join(' | ').slice(0, 400));

    const nyData = await readNyData(p2);
    const dataB = Object.values(nyData)[0] || {};
    check('本机玩法进度落盘（碎片/纪念章/愿望胶囊）', Array.isArray(dataB.badges) && ['bubble', 'wish', 'poster', 'sync', 'firework'].every((b) => dataB.badges.includes(b)) && dataB.capsule && dataB.capsule.text === '写给自己的跨年愿望', JSON.stringify({ badges: dataB.badges, shards: dataB.shards, capsule: (dataB.capsule || {}).text }));

    // 安卓返回键：子页 → 首页 → 关闭
    await p2.click('#nyPage .ny-tile[data-action="badges"]');
    await p2.waitForFunction(() => document.querySelector('#xyNewYearRoot').dataset.page === 'badges');
    const back1 = await p2.evaluate(() => ({ ret: window.xyHandleBack(), page: document.querySelector('#xyNewYearRoot').dataset.page }));
    await p2.waitForFunction(() => document.querySelector('#xyNewYearRoot').dataset.page === 'home');
    const back2 = await p2.evaluate(() => ({ ret: window.xyHandleBack(), hidden: document.querySelector('#xyNewYearRoot').hidden }));
    check('安卓返回键先回跨年首页再关闭活动', back1.ret === true && back1.page === 'home' && back2.ret === true && back2.hidden === true, JSON.stringify({ back1, back2 }));

    // 深色模式
    await p2.evaluate(() => document.querySelector('[data-color-mode="dark"]').click());
    await p2.waitForTimeout(200);
    await p2.evaluate(() => xyNewYear.open());
    await p2.waitForFunction(() => document.querySelectorAll('#nyPage .ny-tile').length === 15, { timeout: 5000 });
    const darkInfo = await p2.evaluate(() => ({ dark: document.documentElement.classList.contains('xy-dark'), mode: document.documentElement.dataset.colorMode, tiles: document.querySelectorAll('#nyPage .ny-tile').length }));
    check('深色模式下跨年首页正常渲染', darkInfo.dark && darkInfo.mode === 'dark' && darkInfo.tiles === 15, JSON.stringify(darkInfo));
    await p2.evaluate(() => document.querySelector('[data-color-mode="light"]').click());
    await p2.evaluate(() => xyNewYear.close());

    // 账号隔离：退出 B → 注册 C，各自本机数据互不影响
    const ownerB = await p2.evaluate(() => xyApp.state.me.id);
    const keyB = 'xy_ny_v1_ny-2027_' + nyHash(ownerB);
    const bKeyExists = await p2.evaluate((k) => !!localStorage.getItem(k), keyB);
    await p2.evaluate(() => document.querySelector('[data-mtab="me"]').click());
    await p2.waitForSelector('#modalProfile:not([hidden])', { timeout: 8000 });
    await p2.evaluate(() => document.querySelector('#btnLogout').click());
    await p2.waitForSelector('#modalConfirm:not([hidden])', { timeout: 5000 });
    await p2.evaluate(() => document.querySelector('#confirmOk').click());
    await p2.waitForSelector('#authView:not([hidden])', { timeout: 10000 });
    await p2.click('[data-auth-tab="register"]');
    await p2.fill('#regNickname', '跨年C'); await p2.fill('#regUsername', 'nyc' + suffix);
    await p2.fill('#regPassword', PASS); await p2.fill('#regPassword2', PASS);
    await p2.click('#btnRegister');
    await p2.waitForFunction(() => window.xyApp && xyApp.state.booted && !!xyApp.state.me, { timeout: 20000 });
    await waitNyReady(p2);
    await openFromInvite(p2);
    await p2.waitForFunction(() => Object.keys(localStorage).filter((k) => k.startsWith('xy_ny_v1_ny-2027_')).length >= 2, null, { timeout: 8000 });
    const iso = await readNyData(p2);
    const keyC = Object.keys(iso).find((k) => k !== keyB);
    const cFresh = keyC ? iso[keyC] : null;
    check('同一设备换账号后跨年数据按账号隔离', bKeyExists && !!keyC && iso[keyB].capsule.text === '写给自己的跨年愿望' && cFresh && (!cFresh.capsule) && (!cFresh.badges || !cFresh.badges.includes('wish')), JSON.stringify({ keys: Object.keys(iso), bCapsule: iso[keyB] && iso[keyB].capsule && iso[keyB].capsule.text, cHasCapsule: !!(cFresh && cFresh.capsule), cBadges: cFresh && cFresh.badges }));
    check('跨年活动全程无 pageerror', errs2.length === 0, errs2.join(' | ').slice(0, 300));
    await ctx2.close();

    // ===== 3) 23:59:45 → 00:00 跨零点：零业务请求、零数据库写入 =====
    const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx3.addInitScript(fakeTimeScript, { offset: Date.parse('2026-12-31T23:59:45+08:00') - Date.now() });
    const p3 = await ctx3.newPage(); const errs3 = []; p3.on('pageerror', (e) => errs3.push(String(e)));
    const reqLog = []; p3.on('request', (r) => reqLog.push({ url: r.url(), at: Date.now(), method: r.method() }));
    await registerFresh(p3, 'nyd' + suffix, '跨年D');
    await waitNyReady(p3);
    const zeroAuto3 = await closeZeroIfAuto(p3);
    check('23:59:45 打开软件自动弹出全屏倒数（v3.9.4），可点「去聊天」收起', zeroAuto3 === true, String(zeroAuto3));
    await openFromInvite(p3);
    await p3.waitForFunction(() => !!document.querySelector('#nyPage [data-action="countdown"]'), { timeout: 8000 });
    await p3.click('#nyPage [data-action="countdown"]');
    await p3.waitForFunction(() => document.querySelector('#xyNewYearRoot').dataset.page === 'countdown', { timeout: 5000 });
    const firstNum = await p3.evaluate(() => (document.querySelector('#nyCountNumber') || {}).textContent || '');
    // v3.8.7：等登录后首屏后台补齐（loadDefaultData / SSE onopen 的 scheduleResync）跑完，再开始计「跨零点业务请求」，
    // 否则启动 resync 的尾巴恰好落进窗口会被误判（第 4 段只验证跨零点这一刻活动模块不发请求、不写 db）
    await p3.waitForTimeout(1800);
    const dbFile = path.join(DATA_DIR, 'db.json');
    const statBefore = fs.statSync(dbFile);
    const markT = Date.now();
    await p3.waitForTimeout(1200);
    const beforeNum = await p3.evaluate(() => (document.querySelector('#nyCountNumber') || {}).textContent || '');
    await p3.evaluate(() => { window.__xyTimeOffset += 16000; });
    await p3.waitForFunction(() => /2027/.test((document.querySelector('#nyCountNumber') || {}).textContent || ''), null, { timeout: 8000 });
    await p3.waitForTimeout(1800);
    const after = await p3.evaluate(() => {
      const d = xyNewYear.getDiagnostics();
      const c = document.querySelector('#nyFxCanvas');
      return {
        num: document.querySelector('#nyCountNumber').textContent,
        phase: d.phase, quiet: xyNewYear.isZeroQuiet(), fx: d.fxRunning,
        zero: xyNewYear.zeroInfo(),
        canvasHidden: c ? c.hidden : null,
        data: Object.values(JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('xy_ny_v1_ny-2027_'))) || '{}')),
      };
    }).catch(async () => await p3.evaluate(() => ({ num: document.querySelector('#nyCountNumber').textContent, phase: xyNewYear.getDiagnostics().phase, quiet: xyNewYear.isZeroQuiet(), fx: xyNewYear.getDiagnostics().fxRunning })));
    const statAfter = fs.statSync(dbFile);
    const apiReqs = reqLog.filter((r) => r.at >= markT && r.url.startsWith(BASE) && /^\/api\//.test(new URL(r.url).pathname));
    const midnightBadge = await p3.evaluate(() => {
      const k = Object.keys(localStorage).find((x) => x.startsWith('xy_ny_v1_ny-2027_'));
      try { return JSON.parse(localStorage.getItem(k)).badges || []; } catch { return []; }
    });
    check('23:59 倒数显示秒数，跨零点后显示 2027 并触发本机烟花', /^\d+$/.test(String(beforeNum).trim()) && /2027/.test(after.num) && after.phase === 'newyear', JSON.stringify({ firstNum, beforeNum, num: after.num, phase: after.phase, fx: after.fx, canvasHidden: after.canvasHidden }));
    const z3 = after.zero || {};
    check('跨零点弹出全屏「零点跨年时刻」：2027 大字 + 零点烟花引擎运行 + 祝福刷屏', z3.open === true && z3.mode === 'newyear' && z3.newyear === true && z3.num === '2027' && z3.fxState === 'running' && z3.fx === 1, JSON.stringify({ open: z3.open, mode: z3.mode, num: z3.num, st: z3.fxState, fx: z3.fx, b: z3.blessings }));
    check('跨零点属于静默窗口且获得「倒数见证人」纪念章', after.quiet === true && midnightBadge.includes('midnight'), JSON.stringify({ quiet: after.quiet, badges: midnightBadge }));
    check('跨零点 0 业务请求、db.json 未被写入', apiReqs.length === 0 && statAfter.mtimeMs === statBefore.mtimeMs && statAfter.size === statBefore.size, JSON.stringify({ apiReqs: apiReqs.map((r) => r.url), mtimeSame: statAfter.mtimeMs === statBefore.mtimeMs, sizeSame: statAfter.size === statBefore.size }));
    await p3.screenshot({ path: path.join(EVD, 'newyear-midnight-390.png') });
    check('跨零点页无 pageerror', errs3.length === 0, errs3.join(' | ').slice(0, 200));
    await ctx3.close();

    // ===== 4) 360x740 小屏 =====
    const ctx4 = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx4.addInitScript(fakeTimeScript, { offset: Date.parse('2026-12-31T12:00:00+08:00') - Date.now() });
    const p4 = await ctx4.newPage(); const errs4 = []; p4.on('pageerror', (e) => errs4.push(String(e)));
    await registerFresh(p4, 'nye' + suffix, '跨年E');
    await waitNyReady(p4);
    await openFromInvite(p4);
    await p4.waitForFunction(() => document.querySelectorAll('#nyPage .ny-tile').length === 15, { timeout: 8000 });
    const small = await p4.evaluate(() => ({ overflow: document.documentElement.scrollWidth - window.innerWidth, tiles: document.querySelectorAll('#nyPage .ny-tile').length, minTap: Math.min(...[...document.querySelectorAll('#nyPage .ny-tile')].map((b) => Math.round(b.getBoundingClientRect().height))) }));
    check('360x740 小屏首页无横向溢出、15 个入口完整', small.overflow <= 1 && small.tiles === 15, JSON.stringify(small));
    await p4.screenshot({ path: path.join(EVD, 'newyear-home-360.png') });
    check('360 小屏页无 pageerror', errs4.length === 0, errs4.join(' | ').slice(0, 200));
    await ctx4.close();

    // ===== 5) 断网后仍可本地游玩与倒数（offline） =====
    const ctx5 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    // v3.9.22（测试时序修正，产品未改）：这段要「离线注册 → 开邀请 → 点进倒数」全程在 23:59:50 之后 10 秒内跑完，机器稍慢就会撞上 00:00 自动弹零点层挡住点击；
    // 把起点提前到 23:59:35 留足余量，后面的跳表改成「跳到 00:00:03」的绝对值（语义不变：断网从倒数跨过零点）
    await ctx5.addInitScript(fakeTimeScript, { offset: Date.parse('2026-12-31T23:59:35+08:00') - Date.now() });
    const p5 = await ctx5.newPage(); const errs5 = []; p5.on('pageerror', (e) => errs5.push(String(e)));
    await registerFresh(p5, 'nyf' + suffix, '跨年F');
    await waitNyReady(p5);
    const zeroAuto5 = await closeZeroIfAuto(p5);
    await openFromInvite(p5);
    await ctx5.setOffline(true);
    await p5.waitForFunction(() => !!document.querySelector('#nyPage [data-action="countdown"]'), { timeout: 5000 });
    await p5.click('#nyPage [data-action="countdown"]');
    await p5.waitForFunction(() => document.querySelector('#xyNewYearRoot').dataset.page === 'countdown', { timeout: 5000 });
    await p5.evaluate(() => { window.__xyTimeOffset += Date.parse('2027-01-01T00:00:03+08:00') - Date.now(); });
    const offlineOk = await p5.waitForFunction(() => /2027/.test((document.querySelector('#nyCountNumber') || {}).textContent || ''), null, { timeout: 8000 }).then(() => true).catch(() => false);
    await p5.waitForFunction(() => { const z = xyNewYear.zeroInfo(); return z.open === true && z.mode === 'newyear' && z.fxState === 'running'; }, null, { timeout: 3000 }).catch(() => {});
    const z5 = await p5.evaluate(() => xyNewYear.zeroInfo());
    check('断网时仍能进入倒数并完成零点烟花（含全屏零点时刻）', offlineOk && z5.open === true && z5.mode === 'newyear' && z5.newyear === true && z5.fxState === 'running' && errs5.length === 0, JSON.stringify({ offlineOk, auto5: zeroAuto5, z5: { open: z5.open, mode: z5.mode, st: z5.fxState, num: z5.num }, errs: errs5.slice(0, 2) }));
    await ctx5.close();
  } catch (e) {
    console.error('E2E fatal:', e);
    check('E2E 未中断完成', false, String(e && e.stack || e).slice(0, 500));
    exitCode = 1;
  } finally {
    await browser.close();
    try { srv.kill('SIGTERM'); } catch {}
    await new Promise((r) => setTimeout(r, 800));
    try { srv.kill('SIGKILL'); } catch {}
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
    const passed = results.filter((r) => r.ok).length;
    fs.writeFileSync(path.join(EVD, 'newyear-test.json'), JSON.stringify({ at: new Date().toISOString(), passed, total: results.length, results }, null, 2));
    console.log('\n=== newyear e2e: ' + passed + '/' + results.length + ' passed ===');
    if (passed !== results.length) exitCode = 1;
    process.exit(exitCode);
  }
})();