#!/usr/bin/env node
/**
 * 昕屿手机端流畅度测量脚本（优化前后对比用）
 * 自包含：空闲端口 + .testdata/perf-mobile 临时库 + 240 条 lobby 消息。
 * 用 CDP 把 CPU 降速 4 倍（模拟中低端手机），测：
 *   - 启动到主页可用的时间（bootMs）与启动期长任务
 *   - 聊天列表滚动 1.6 秒的帧间隔（平均帧率 / p95 / 卡顿帧占比）
 *   - 底部导航「我的」切换耗时
 *   - 发一条消息到气泡出现耗时
 *   - 全程强制同步布局 / 重算样式的次数与耗时（CDP Performance metrics）
 *   - DOM 节点数
 * 用法：node scripts/perf-mobile.cjs --label=baseline
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const EVD = path.join(ROOT, 'dist/v3.9.20-test-evidence');
const DATA_DIR = path.join(ROOT, '.testdata/perf-mobile');
const CHROME = process.env.XY_CHROME || '/opt/vm/preinstall/ms-playwright/chromium-1169/chrome-linux/chrome';
fs.mkdirSync(EVD, { recursive: true });
const labelArg = process.argv.find((a) => a.startsWith('--label='));
const LABEL = labelArg ? labelArg.split('=')[1] : 'run';
const THROTTLE = 4;

function freePort() {
  return new Promise((res, rej) => { const s = net.createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
}

(async () => {
  const port = await freePort();
  const BASE = 'http://127.0.0.1:' + port;
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const logFile = path.join(EVD, 'perf-server.log');
  let srv = null;
  function startServer() {
    const fd = fs.openSync(logFile, 'a');
    srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR, LH_TEST_UNLIMITED: '1' },
      stdio: ['ignore', fd, fd],
    });
    fs.closeSync(fd);
  }
  async function waitHealth(timeoutMs = 15000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      try { const r = await fetch(BASE + '/api/health'); if (r.ok) return true; } catch {}
      await new Promise((r) => setTimeout(r, 120));
    }
    return false;
  }
  async function stopServer() {
    if (!srv) return;
    try { srv.kill('SIGTERM'); } catch {}
    const t0 = Date.now();
    while (Date.now() - t0 < 4000) {
      if (srv.exitCode !== null || srv.signalCode !== null) break;
      await new Promise((r) => setTimeout(r, 80));
    }
    try { srv.kill('SIGKILL'); } catch {}
  }
  async function httpPost(p, body, token) {
    const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'liaohuier-web' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const r = await fetch(BASE + p, { method: 'POST', headers, body: JSON.stringify(body || {}) });
    return r.json();
  }

  startServer();
  if (!(await waitHealth())) throw new Error('server failed to start');

  // 1) 先占位管理员，再注册普通测试用户
  const seedAdmin = await httpPost('/api/auth/register', { nickname: '占位管理员', username: 'seedboss', password: 'Harbor2026x' });
  if (!seedAdmin.ok) throw new Error('seed admin failed: ' + JSON.stringify(seedAdmin).slice(0, 200));
  const suffix = Date.now().toString(36).slice(-5);
  const username = 'perf' + suffix, pass = 'Test123456';
  const reg = await httpPost('/api/auth/register', { nickname: '流畅度测试', username, password: pass });
  if (!reg.ok) throw new Error('register failed: ' + JSON.stringify(reg).slice(0, 200));
  const userId = reg.user ? reg.user.id : (reg.me ? reg.me.id : '');
  const token = reg.token;

  // 2) 往 lobby 塞 240 条消息，让聊天列表接近满屏渲染上限（模拟真实聊天）
  await stopServer();
  const dbFile = path.join(DATA_DIR, 'db.json');
  const db = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  const maxSeq = Math.max(0, ...db.messages.map((m) => Number(m.seq) || 0));
  const baseTs = Date.now() - 240 * 60000;
  for (let i = 0; i < 240; i++) {
    db.messages.push({
      id: 'perfm' + String(i).padStart(3, '0'), roomId: 'lobby', seq: maxSeq + 1 + i,
      userId, username, name: '流畅度测试', text: '这是流畅度测试的第 ' + i + ' 条消息，用来模拟热闹聊天室的真实长度。',
      ts: baseTs + i * 60000, replyTo: null, kind: 'text', media: null, images: [], mentions: [],
    });
  }
  fs.writeFileSync(dbFile + '.tmp', JSON.stringify(db));
  fs.renameSync(dbFile + '.tmp', dbFile);
  startServer();
  if (!(await waitHealth())) throw new Error('server restart failed');

  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--no-sandbox'] });
  const out = { label: LABEL, at: new Date().toISOString(), throttle: THROTTLE, appVersion: '', results: {} };
  let exitCode = 0;
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.addInitScript(() => {
      window.__xyPerf = { longtasks: [] };
      const dockIv = setInterval(() => {
        if (document.documentElement.classList.contains('liquid-dock-ready')) { window.__xyPerf.dockReadyMs = Math.round(performance.now()); clearInterval(dockIv); }
      }, 30);
      try {
        new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__xyPerf.longtasks.push(Math.round(e.duration)); }).observe({ entryTypes: ['longtask'] });
      } catch {}
      const iv = setInterval(() => {
        if (window.xyApp && xyApp.state.booted && xyApp.state.me && !window.__xyPerf.bootMs) {
          window.__xyPerf.bootMs = Math.round(performance.now());
          window.__xyPerf.ltAtBoot = window.__xyPerf.longtasks.slice();
          clearInterval(iv);
          // 记录“进主页后的第一帧”什么时候才能画出来（主线程被长时间占住的话这个值会很大）
          requestAnimationFrame(() => { window.__xyPerf.firstRafAfterBoot = Math.round(performance.now()); });
        }
      }, 10);
    });
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    const client = await ctx.newCDPSession(page);
    await client.send('Performance.enable');
    await client.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
    const metricsMap = async () => {
      const { metrics } = await client.send('Performance.getMetrics');
      const m = {}; for (const x of metrics) m[x.name] = x.value; return m;
    };

    // 先登录一次，拿到本地令牌
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#authView:not([hidden])', { timeout: 20000 });
    await page.click('[data-auth-tab="login"]');
    await page.fill('#loginUsername', username);
    await page.fill('#loginPassword', pass);
    await page.click('#btnLogin');
    await page.waitForFunction(() => window.xyApp && xyApp.state.booted && !!xyApp.state.me, undefined, { timeout: 30000 });
    // v3.8.6：跨年活动提前开场后，首次登录会自动弹邀请卡；测试里点「稍后再看」关掉，避免挡住后续点击
    for (let _nyI = 0; _nyI < 40; _nyI++) { const _nyS = await page.evaluate(() => { const inv = document.querySelector('#nyInvite'); if (inv && !inv.hidden) { const b = inv.querySelector('[data-invite="later"]'); if (b) { b.click(); return 'closed'; } } const d = window.xyNewYear && xyNewYear.getDiagnostics ? xyNewYear.getDiagnostics() : null; if (d && d.mounted && !document.documentElement.hasAttribute('data-ny-active')) return 'inactive'; return ''; }); if (_nyS) break; await page.waitForTimeout(120); }
    await page.waitForFunction(() => !!xyApp.state.currentRoomId, undefined, { timeout: 20000 });
    await page.evaluate(() => xyApp.selectRoom('lobby'));
    await page.waitForFunction(() => document.querySelectorAll('#msgList .msg').length >= 30, undefined, { timeout: 20000 });
    await page.waitForTimeout(300);

    // ---- 1) 冷启动（刷新页面，带令牌直接进主页）----
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__xyPerf && window.__xyPerf.bootMs, undefined, { timeout: 30000 });
    await page.waitForFunction(() => !!xyApp.state.currentRoomId, undefined, { timeout: 20000 });
    await page.evaluate(() => xyApp.selectRoom('lobby'));
    await page.waitForFunction(() => document.querySelectorAll('#msgList .msg').length >= 30, undefined, { timeout: 20000 });
    await page.waitForTimeout(500);
    const boot = await page.evaluate(() => ({
      bootMs: window.__xyPerf.bootMs,
      firstRafAfterBoot: window.__xyPerf.firstRafAfterBoot || 0,
      dockReadyMs: window.__xyPerf.dockReadyMs || 0,
      ltAtBoot: window.__xyPerf.ltAtBoot || [],
      longtasks: window.__xyPerf.longtasks.slice(),
      domNodes: document.querySelectorAll('*').length,
      msgNodes: document.querySelectorAll('#msgList .msg').length,
      appVersion: window.xyApp && xyApp.APP_VERSION,
    }));
    out.appVersion = boot.appVersion;
    out.results.bootMs = boot.bootMs;
    out.results.firstRafAfterBootMs = boot.firstRafAfterBoot;
    out.results.dockReadyMs = boot.dockReadyMs;
    out.results.longTasksAtBoot = { count: boot.ltAtBoot.length, max: Math.max(0, ...boot.ltAtBoot), total: boot.ltAtBoot.reduce((a, b) => a + b, 0) };
    out.results.bootLongTasks = { count: boot.longtasks.length, max: Math.max(0, ...boot.longtasks), total: boot.longtasks.reduce((a, b) => a + b, 0) };
    out.results.bootDomNodes = boot.domNodes;
    out.results.bootMsgNodes = boot.msgNodes;

    // 把历史消息往上翻，做成接近真实的热闹聊天室（最多 300 条 DOM）
    const tOlder0 = Date.now();
    await page.evaluate(async () => {
      let guard = 0;
      while (xyApp.state.hasMoreOlder && guard++ < 20) { await xyApp.loadOlderMessages(); await new Promise((r) => setTimeout(r, 30)); }
    });
    await page.waitForFunction(() => document.querySelectorAll('#msgList .msg').length >= 150, undefined, { timeout: 20000 });
    out.results.loadOlderMs = Date.now() - tOlder0;
    out.results.msgNodes = await page.evaluate(() => document.querySelectorAll('#msgList .msg').length);
    out.results.domNodes = await page.evaluate(() => document.querySelectorAll('*').length);

    const m0 = await metricsMap();

    // ---- 2) 聊天列表滚动 1.6 秒 ----
    const scroll = await page.evaluate(() => new Promise((resolve) => {
      const el = document.querySelector('#messages');
      el.scrollTop = el.scrollHeight;
      const dt = []; let last = performance.now(); const end = last + 1600;
      function step(t) {
        dt.push(t - last); last = t;
        el.scrollTop -= 36;
        if (t < end) requestAnimationFrame(step);
        else {
          const sorted = dt.slice().sort((a, b) => a - b);
          const avg = dt.reduce((a, b) => a + b, 0) / dt.length;
          resolve({
            frames: dt.length, avgFrameMs: +avg.toFixed(2), fps: +(1000 / avg).toFixed(1),
            p95: +sorted[Math.floor(sorted.length * 0.95)].toFixed(2),
            jankPct: +(100 * dt.filter((x) => x > 33).length / dt.length).toFixed(1),
          });
        }
      }
      requestAnimationFrame(step);
    }));
    out.results.scroll = scroll;
    const m1 = await metricsMap();
    out.results.scrollMetrics = {
      layoutCount: m1.LayoutCount - m0.LayoutCount,
      recalcStyleCount: m1.RecalcStyleCount - m0.RecalcStyleCount,
      layoutMs: +((m1.LayoutDuration - m0.LayoutDuration) * 1000).toFixed(1),
      recalcStyleMs: +((m1.RecalcStyleDuration - m0.RecalcStyleDuration) * 1000).toFixed(1),
      scriptMs: +((m1.ScriptDuration - m0.ScriptDuration) * 1000).toFixed(1),
      taskMs: +((m1.TaskDuration - m0.TaskDuration) * 1000).toFixed(1),
    };

    // ---- 3) 底部导航「我的」切换耗时 ----
    const tTab0 = Date.now();
    await page.evaluate(() => document.querySelector('[data-mtab="me"]').click());
    await page.waitForFunction(() => !document.querySelector('#modalProfile').hidden, undefined, { timeout: 8000 }).catch(() => {});
    out.results.tabMeMs = Date.now() - tTab0;
    await page.evaluate(() => { const b = document.querySelector('#modalProfile .modal-close'); if (b) b.click(); else document.querySelector('#modalProfile').hidden = true; });
    await page.waitForTimeout(200);
    await page.evaluate(() => document.querySelector('[data-mtab="chat"]').click());
    await page.waitForTimeout(200);

    // ---- 4) 发一条消息 → 气泡出现 ----
    const sendMs = await page.evaluate(() => new Promise((resolve) => {
      const inp = document.querySelector('#input');
      inp.value = 'perf-ping-' + Date.now();
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      const text = inp.value;
      const t0 = performance.now();
      document.querySelector('#btnSend').click();
      const iv = setInterval(() => {
        if ([...document.querySelectorAll('#msgList .msg')].some((n) => n.textContent.includes(text))) {
          clearInterval(iv); resolve(Math.round(performance.now() - t0));
        }
      }, 16);
      setTimeout(() => { clearInterval(iv); resolve(-1); }, 6000);
    }));
    out.results.sendMs = sendMs;

    // ---- 4.9) （可选 --trace-resume）回前台 500ms 的 timeline ----
    if (process.argv.includes('--trace-resume')) {
      const events = [];
      const h = (ev) => { for (const x of (ev.value || [])) events.push(x); };
      client.on('Tracing.dataCollected', h);
      await client.send('Tracing.start', { categories: 'devtools.timeline,v8.execute,blink.user_timing', transferMode: 'ReportEvents' });
      const done = new Promise((res) => client.once('Tracing.tracingComplete', res));
      await page.evaluate(async () => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
        await new Promise((r) => setTimeout(r, 200));
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
        document.dispatchEvent(new Event('visibilitychange'));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        await new Promise((r) => setTimeout(r, 300));
      });
      await client.send('Tracing.end'); await done;
      client.off('Tracing.dataCollected', h);
      const agg = new Map(); const longest = [];
      for (const e of events) if (e.ph === 'X' && e.dur) {
        agg.set(e.name, (agg.get(e.name) || 0) + e.dur);
        if (e.dur > 8000) longest.push({ name: e.name, ms: +(e.dur / 1000).toFixed(1), args: e.args && e.args.data ? String(e.args.data.functionName || e.args.data.url || e.args.data.type || '').slice(0, 90) : '' });
      }
      out.traceResumeTop = [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => ({ name: k, ms: +(v / 1000).toFixed(1) }));
      out.traceResumeLongest = longest.sort((a, b) => b.ms - a.ms).slice(0, 25);
    }

    // ---- 5) 切后台再回来（visibilitychange）----
    const bg = await page.evaluate(async () => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 260));
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      const t0 = performance.now();
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return Math.round(performance.now() - t0);
    });
    out.results.foregroundFirstFrameMs = bg;

    // ---- 5.6) （可选 --trace-scroll）滚动 1.6s 的 timeline ----
    if (process.argv.includes('--trace-scroll')) {
      const events = [];
      const h = (ev) => { for (const x of (ev.value || [])) events.push(x); };
      client.on('Tracing.dataCollected', h);
      await client.send('Tracing.start', { categories: 'devtools.timeline,v8.execute,blink.user_timing', transferMode: 'ReportEvents' });
      const done = new Promise((res) => client.once('Tracing.tracingComplete', res));
      await page.evaluate(() => new Promise((resolve) => {
        const el = document.querySelector('#messages'); el.scrollTop = el.scrollHeight;
        let last = performance.now(); const end = last + 1600;
        function step(t) { el.scrollTop -= 36; if (t < end) requestAnimationFrame(step); else resolve(); }
        requestAnimationFrame(step);
      }));
      await client.send('Tracing.end'); await done;
      client.off('Tracing.dataCollected', h);
      const agg = new Map(); const longest = [];
      for (const e of events) if (e.ph === 'X' && e.dur) {
        agg.set(e.name, (agg.get(e.name) || 0) + e.dur);
        if (e.dur > 12000) longest.push({ name: e.name, ms: +(e.dur / 1000).toFixed(1), args: e.args && e.args.data ? String(e.args.data.functionName || e.args.data.url || e.args.data.type || '').slice(0, 90) : '' });
      }
      out.traceScrollTop = [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => ({ name: k, ms: +(v / 1000).toFixed(1) }));
      out.traceScrollLongest = longest.sort((a, b) => b.ms - a.ms).slice(0, 25);
    }

    // ---- 5.5) （可选 --trace）抓冷启动 timeline，看每个阶段耗时 ----
    if (process.argv.includes('--trace')) {
      const events = [];
      client.on('Tracing.dataCollected', (ev) => { for (const x of (ev.value || [])) events.push(x); });
      await client.send('Tracing.start', { categories: 'devtools.timeline,v8.execute,blink.user_timing', transferMode: 'ReportEvents' });
      const done = new Promise((res) => client.once('Tracing.tracingComplete', res));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__xyPerf && window.__xyPerf.bootMs, undefined, { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(900);
      await client.send('Tracing.end');
      await done;
      const agg = new Map(); const longest = [];
      for (const e of events) {
        if (e.ph === 'X' && e.dur) {
          agg.set(e.name, (agg.get(e.name) || 0) + e.dur);
          if (e.dur > 30000) longest.push({ name: e.name, ms: +(e.dur / 1000).toFixed(1), args: e.args && e.args.data ? String(e.args.data.functionName || e.args.data.url || e.args.data.type || '').slice(0, 80) : '' });
        }
      }
      out.traceTop = [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => ({ name: k, ms: +(v / 1000).toFixed(1) }));
      out.traceLongest = longest.sort((a, b) => b.ms - a.ms).slice(0, 30);
    }

    // ---- 6) （可选 --profile）抓一次冷启动的 CPU 采样，看是谁在占主线程 ----
    if (process.argv.includes('--profile')) {
      await client.send('Profiler.enable');
      await client.send('Profiler.setSamplingInterval', { interval: 200 });
      await client.send('Profiler.start');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__xyPerf && window.__xyPerf.bootMs, undefined, { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(1800);
      const { profile } = await client.send('Profiler.stop');
      const byId = new Map(profile.nodes.map((n) => [n.id, n]));
      const agg = new Map();
      for (let i = 0; i < profile.samples.length; i++) {
        const n = byId.get(profile.samples[i]); if (!n) continue;
        const f = n.callFrame || {};
        const key = (f.functionName || '(anonymous)') + ' @ ' + String(f.url || '').split('/').pop() + ':' + ((f.lineNumber || 0) + 1);
        agg.set(key, (agg.get(key) || 0) + (profile.timeDeltas[i] || 0));
      }
      out.profileTop = [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => ({ fn: k, ms: +(v / 1000).toFixed(1) }));
    }

    // ---- 5.9) 空闲 2.5 秒的主线程开销（看有没有动画/定时器一直空转）----
    const mIdle0 = await metricsMap();
    const ltIdle0 = await page.evaluate(() => window.__xyPerf.longtasks.length);
    await page.waitForTimeout(2500);
    const mIdle1 = await metricsMap();
    const ltIdle1 = await page.evaluate(() => window.__xyPerf.longtasks.length);
    out.results.idle = {
      scriptMs: +((mIdle1.ScriptDuration - mIdle0.ScriptDuration) * 1000).toFixed(1),
      layoutCount: mIdle1.LayoutCount - mIdle0.LayoutCount,
      recalcStyleCount: mIdle1.RecalcStyleCount - mIdle0.RecalcStyleCount,
      longTasks: ltIdle1 - ltIdle0,
    };

    const m2 = await metricsMap();
    out.results.totalMetrics = {
      layoutCount: m2.LayoutCount, recalcStyleCount: m2.RecalcStyleCount,
      layoutMs: +(m2.LayoutDuration * 1000).toFixed(1), recalcStyleMs: +(m2.RecalcStyleDuration * 1000).toFixed(1),
      scriptMs: +(m2.ScriptDuration * 1000).toFixed(1), taskMs: +(m2.TaskDuration * 1000).toFixed(1),
      jsHeapMB: +(m2.JSHeapUsedSize / 1048576).toFixed(1), nodes: m2.Nodes,
    };
    out.results.pageErrors = pageErrors.slice(0, 5);
  } catch (e) {
    console.error('perf error:', e && e.stack || e);
    out.error = String(e && e.message || e);
    exitCode = 1;
  } finally {
    try { await browser.close(); } catch {}
    await stopServer();
    try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch {}
  }
  const outFile = path.join(EVD, 'perf-' + LABEL + '.json');
  fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  process.exit(exitCode);
})();