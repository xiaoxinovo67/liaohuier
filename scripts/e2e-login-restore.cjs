#!/usr/bin/env node
/**
 * 昕屿 v3.6.1 登录态原生备份 E2E
 * 模拟安卓 App 的 XinyuNativeAuth 原生桥：
 *  1) 登录后，令牌同时写进「原生存储」（用 sessionStorage 模拟 SharedPreferences）；
 *  2) 模拟装完新版后 WebView 的 localStorage 被系统清空 → 刷新页面 → 应自动从原生备份恢复登录；
 *  3) 原生备份是失效令牌 → 刷新后应回到登录页并自动清掉坏备份；
 *  4) 退出登录 → 原生备份也要一起清掉。
 * 自包含：自选空闲端口、临时数据目录 .testdata/e2e-login-restore，跑完清理。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const EVD = path.join(ROOT, 'dist/v3.9.28-test-evidence');
const DATA_DIR = path.join(ROOT, '.testdata/e2e-login-restore');
const CHROME = process.env.XY_CHROME || '/opt/vm/preinstall/ms-playwright/chromium-1169/chrome-linux/chrome';
fs.mkdirSync(EVD, { recursive: true });

const NATIVE_KEY = '__xy_native_auth_token__';
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' · ' + detail : ''));
}
function freePort() {
  return new Promise((res, rej) => { const s = net.createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
}

(async () => {
  const port = await freePort();
  const BASE = 'http://127.0.0.1:' + port;
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const logFile = path.join(EVD, 'login-restore-server.log');
  const fd = fs.openSync(logFile, 'a');
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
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
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    // 模拟安卓原生桥：令牌存在 sessionStorage 里，相当于原生 SharedPreferences（清 localStorage 不会动它）
    await ctx.addInitScript((k) => {
      window.XinyuNativeAuth = {
        saveToken(t) { try { sessionStorage.setItem(k, String(t)); } catch {} },
        getToken() { try { return sessionStorage.getItem(k) || ''; } catch { return ''; } },
        clearToken() { try { sessionStorage.removeItem(k); } catch {} },
      };
    }, NATIVE_KEY);

    // 先占一个「首位管理员」名额，避免测试用户变成管理员（管理员登录要先绑两步验证）
    {
      const r0 = await fetch(BASE + '/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'liaohuier-web' },
        body: JSON.stringify({ nickname: '占位管理员', username: 'seedboss', password: 'Harbor2026x' }),
      });
      if (!r0.ok) throw new Error('seed admin failed: ' + r0.status);
    }

    const page = await ctx.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));

    const pass = 'Test123456';
    const suffix = Date.now().toString(36).slice(-5);
    const username = 'loginr' + suffix;

    // 1) 注册并进入 App
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#authView:not([hidden])', { timeout: 15000 });
    await page.click('[data-auth-tab="register"]');
    await page.fill('#regNickname', '登录恢复测试');
    await page.fill('#regUsername', username);
    await page.fill('#regPassword', pass);
    await page.fill('#regPassword2', pass);
    await page.click('#btnRegister');
    await page.waitForFunction(() => window.xyApp && xyApp.state.booted && !!xyApp.state.me, { timeout: 20000 });
    // v3.8.6：跨年活动提前开场后，首次登录会自动弹邀请卡；测试里点「稍后再看」关掉，避免挡住后续点击
    for (let _nyI = 0; _nyI < 40; _nyI++) { const _nyS = await page.evaluate(() => { const inv = document.querySelector('#nyInvite'); if (inv && !inv.hidden) { const b = inv.querySelector('[data-invite="later"]'); if (b) { b.click(); return 'closed'; } } const d = window.xyNewYear && xyNewYear.getDiagnostics ? xyNewYear.getDiagnostics() : null; if (d && d.mounted && !document.documentElement.hasAttribute('data-ny-active')) return 'inactive'; return ''; }); if (_nyS) break; await page.waitForTimeout(120); }
    await page.waitForFunction(() => !!xyApp.state.currentRoomId, { timeout: 15000 });
    const afterLogin = await page.evaluate((k) => ({
      local: localStorage.getItem('lh_token') || '',
      native: sessionStorage.getItem(k) || '',
      state: xyApp.state.token || '',
    }), NATIVE_KEY);
    check('登录后令牌同时写入本地与原生备份', !!afterLogin.local && afterLogin.local === afterLogin.native && afterLogin.local === afterLogin.state, 'len=' + afterLogin.local.length);

    // 2) 模拟「装完新版 WebView 本地存储被清」：只清 localStorage（App 里不走 Cookie，一并清掉），不动原生备份，然后刷新
    await ctx.clearCookies();
    await page.evaluate(() => { try { localStorage.clear(); } catch {} });
    await page.reload({ waitUntil: 'domcontentloaded' });
    let restored = false;
    try {
      await page.waitForFunction(() => window.xyApp && xyApp.state.booted && !!xyApp.state.me, { timeout: 15000 });
      // v3.8.6：跨年活动提前开场后，首次登录会自动弹邀请卡；测试里点「稍后再看」关掉，避免挡住后续点击
      for (let _nyI = 0; _nyI < 40; _nyI++) { const _nyS = await page.evaluate(() => { const inv = document.querySelector('#nyInvite'); if (inv && !inv.hidden) { const b = inv.querySelector('[data-invite="later"]'); if (b) { b.click(); return 'closed'; } } const d = window.xyNewYear && xyNewYear.getDiagnostics ? xyNewYear.getDiagnostics() : null; if (d && d.mounted && !document.documentElement.hasAttribute('data-ny-active')) return 'inactive'; return ''; }); if (_nyS) break; await page.waitForTimeout(120); }
      restored = true;
    } catch {}
    const afterRestore = await page.evaluate((k) => ({
      booted: !!(window.xyApp && xyApp.state.booted && xyApp.state.me),
      authHidden: document.querySelector('#authView').hidden,
      appVisible: !document.querySelector('#app').hidden,
      local: localStorage.getItem('lh_token') || '',
      native: sessionStorage.getItem(k) || '',
    }), NATIVE_KEY);
    check('本地存储被清后刷新：自动从原生备份恢复登录，无需重新输密码', restored && afterRestore.authHidden && afterRestore.appVisible && afterRestore.local === afterRestore.native && !!afterRestore.local, JSON.stringify({ booted: afterRestore.booted, local: afterRestore.local.length }));

    // 3) 原生备份是失效令牌 → 回到登录页，并且坏备份被清掉
    await ctx.clearCookies();
    await page.evaluate((k) => { sessionStorage.setItem(k, 'bogus_token_for_test'); try { localStorage.removeItem('lh_token'); } catch {} }, NATIVE_KEY);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#authView:not([hidden])', { timeout: 15000 });
    const afterBogus = await page.evaluate((k) => ({ native: sessionStorage.getItem(k), local: localStorage.getItem('lh_token') || '', state: (window.xyApp && xyApp.state.token) || '' }), NATIVE_KEY);
    check('失效的原生备份不会把人卡在错误页，且自动清除', afterBogus.native === null && afterBogus.local === '' && afterBogus.state === '', JSON.stringify(afterBogus));

    // 4) 重新登录 → 退出登录 → 原生备份同步清掉
    await page.click('[data-auth-tab="login"]');
    await page.fill('#loginUsername', username);
    await page.fill('#loginPassword', pass);
    await page.click('#btnLogin');
    await page.waitForFunction(() => window.xyApp && xyApp.state.booted && !!xyApp.state.me, { timeout: 20000 });
    // v3.8.6：跨年活动提前开场后，首次登录会自动弹邀请卡；测试里点「稍后再看」关掉，避免挡住后续点击
    for (let _nyI = 0; _nyI < 40; _nyI++) { const _nyS = await page.evaluate(() => { const inv = document.querySelector('#nyInvite'); if (inv && !inv.hidden) { const b = inv.querySelector('[data-invite="later"]'); if (b) { b.click(); return 'closed'; } } const d = window.xyNewYear && xyNewYear.getDiagnostics ? xyNewYear.getDiagnostics() : null; if (d && d.mounted && !document.documentElement.hasAttribute('data-ny-active')) return 'inactive'; return ''; }); if (_nyS) break; await page.waitForTimeout(120); }
    await page.waitForFunction(() => !!xyApp.state.currentRoomId, { timeout: 15000 });
    const beforeLogout = await page.evaluate((k) => sessionStorage.getItem(k) || '', NATIVE_KEY);
    await page.evaluate(() => { const b = document.querySelector('[data-mtab="me"]'); if (b) b.click(); });
    await page.waitForTimeout(350);
    await page.evaluate(() => { const b = document.querySelector('#btnLogout'); if (b) b.click(); });
    await page.waitForTimeout(300);
    await page.waitForSelector('#confirmOk:not([hidden])', { timeout: 5000 }).catch(() => {});
    await page.evaluate(() => { const b = document.querySelector('#confirmOk'); if (b) b.click(); });
    await page.waitForTimeout(400);
    await page.waitForSelector('#authView:not([hidden])', { timeout: 10000 });
    const afterLogout = await page.evaluate((k) => ({ native: sessionStorage.getItem(k), local: localStorage.getItem('lh_token') || '' }), NATIVE_KEY);
    check('退出登录后原生备份一起清掉（不会下次自动登回去）', !!beforeLogout && afterLogout.native === null && afterLogout.local === '', JSON.stringify({ had: !!beforeLogout }));

    check('全程 0 个页面脚本报错', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
  } catch (e) {
    console.error('E2E error:', e && e.stack || e);
    exitCode = 1;
  } finally {
    try { await browser.close(); } catch {}
    try { srv.kill('SIGTERM'); } catch {}
    await new Promise((r) => setTimeout(r, 400));
    try { srv.kill('SIGKILL'); } catch {}
    try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch {}
  }
  const failed = results.filter((x) => !x.ok);
  fs.writeFileSync(path.join(EVD, 'login-restore-test.json'), JSON.stringify({ at: new Date().toISOString(), total: results.length, failed: failed.length, results }, null, 2));
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' login-restore checks passed');
  if (failed.length || exitCode) process.exit(1);
})();