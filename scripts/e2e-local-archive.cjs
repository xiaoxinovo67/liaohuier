#!/usr/bin/env node
/**
 * 昕屿 v3.6.1 本机长期聊天记录 + 云端 48h 清理隔离专项 E2E
 * 自包含：自动选空闲端口、在 .testdata/e2e-local-archive 建独立测试库、跑完自动停服并删除临时测试库。
 * 绝不读取或写入生产 DATA_DIR。运行：node scripts/e2e-local-archive.cjs
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const net = require('net');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const EVD = path.join(ROOT, 'dist/v3.9.24-test-evidence');
const DATA_DIR = path.join(ROOT, '.testdata/e2e-local-archive');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const CHROME = process.env.XY_CHROME || '/opt/vm/preinstall/ms-playwright/chromium-1169/chrome-linux/chrome';
fs.mkdirSync(EVD, { recursive: true });

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' · ' + detail : ''));
}
function makePng(file, w, h, rgb) {
  const crcTable = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); crcTable[n] = c >>> 0; }
  const crc32 = (buf) => { let c = 0xFFFFFFFF; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { const row = y * (w * 3 + 1); raw[row] = 0; for (let x = 0; x < w; x++) { const o = row + 1 + x * 3; raw[o] = rgb[0]; raw[o + 1] = rgb[1]; raw[o + 2] = rgb[2]; } }
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
function b32Decode(s) {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = String(s || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0; const out = [];
  for (const ch of clean) { value = (value << 5) | alpha.indexOf(ch); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function totpAt(secret, nowMs) {
  const step = Math.floor(nowMs / 30000);
  const buf = Buffer.alloc(8); buf.writeUInt32BE(Math.floor(step / 0x100000000), 0); buf.writeUInt32BE(step >>> 0, 4);
  const h = crypto.createHmac('sha1', b32Decode(secret)).update(buf).digest();
  const off = h[h.length - 1] & 0xf;
  const num = ((h[off] & 0x7f) << 24) | ((h[off + 1] & 255) << 16) | ((h[off + 2] & 255) << 8) | (h[off + 3] & 255);
  return String(num % 1000000).padStart(6, '0');
}
async function nextTotp(secret) {
  const now = Date.now();
  const wait = (Math.floor(now / 30000) + 1) * 30000 - now + 250;
  await new Promise((r) => setTimeout(r, wait));
  return totpAt(secret, Date.now());
}
function freePort() {
  return new Promise((res, rej) => { const s = net.createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
}

(async () => {
  let BASE = '';
  const port = await freePort();
  BASE = 'http://127.0.0.1:' + port;
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });

  let srvChild = null;
  const logFile = path.join(EVD, 'local-test-server.log');
  function startServer() {
    const fd = fs.openSync(logFile, 'a');
    const c = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR, LH_TEST_UNLIMITED: '1' },
      stdio: ['ignore', fd, fd],
    });
    fs.closeSync(fd);
    srvChild = c;
    return c;
  }
  async function waitHealth(timeoutMs = 12000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      try { const r = await fetch(BASE + '/api/health'); if (r.ok) return true; } catch {}
      await new Promise((r) => setTimeout(r, 120));
    }
    return false;
  }
  async function stopServer(c) {
    if (!c) return;
    try { c.kill('SIGTERM'); } catch {}
    const t0 = Date.now();
    while (Date.now() - t0 < 4500) {
      if (c.exitCode !== null || c.signalCode !== null) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    try { c.kill('SIGKILL'); } catch {}
  }
  async function httpPost(p, body, token) {
    const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'liaohuier-web', Origin: BASE };
    if (token) headers.Authorization = 'Bearer ' + token;
    const r = await fetch(BASE + p, { method: 'POST', headers, body: JSON.stringify(body || {}) });
    return r.json();
  }

  startServer();
  if (!(await waitHealth())) throw new Error('isolated server failed to start');

  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--no-sandbox'] });
  let exitCode = 0;
  try {
    const pageErrors1 = [];
    const ctx1 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true });
    const page = await ctx1.newPage();
    page.on('pageerror', (e) => pageErrors1.push(String(e)));

    const suffix = Date.now().toString(36).slice(-5);
    const userA = 'archA' + suffix, userB = 'archB' + suffix, pass = 'Test123456';
    let currentTotpSecret = '';

    async function dismissNy(p) { await p.evaluate(() => { try { if (window.xyHandleBack) window.xyHandleBack(); } catch {} }); }
    async function toCleanAuth(p, ctx) {
      await ctx.clearCookies();
      await p.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch {} }).catch(() => {});
      await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
      await p.waitForSelector('#authView:not([hidden])', { timeout: 15000 });
    }
    async function registerUI(p, ctx, username, nick) {
      await toCleanAuth(p, ctx);
      await p.click('[data-auth-tab="register"]');
      await p.fill('#regNickname', nick); await p.fill('#regUsername', username);
      await p.fill('#regPassword', pass); await p.fill('#regPassword2', pass);
      await p.click('#btnRegister');
      await p.waitForFunction(() => window.xyApp && xyApp.state.booted && !!xyApp.state.me, { timeout: 20000 });
      // v3.8.6：跨年活动提前开场后，首次登录会自动弹邀请卡；测试里点「稍后再看」关掉，避免挡住后续点击
      for (let _nyI = 0; _nyI < 40; _nyI++) { const _nyS = await p.evaluate(() => { const inv = document.querySelector('#nyInvite'); if (inv && !inv.hidden) { const b = inv.querySelector('[data-invite="later"]'); if (b) { b.click(); return 'closed'; } } const d = window.xyNewYear && xyNewYear.getDiagnostics ? xyNewYear.getDiagnostics() : null; if (d && d.mounted && !document.documentElement.hasAttribute('data-ny-active')) return 'inactive'; return ''; }); if (_nyS) break; await p.waitForTimeout(120); }
      await p.waitForFunction(() => !!xyApp.state.currentRoomId, { timeout: 15000 });
      await dismissNy(p);
    }
    async function loginUI(p, ctx, username) {
      for (let attempt = 0; attempt < 3; attempt++) {
        await toCleanAuth(p, ctx);
        await p.click('[data-auth-tab="login"]');
        await p.fill('#loginUsername', username); await p.fill('#loginPassword', pass);
        await p.click('#btnLogin');
        const handle = await p.waitForFunction(() => (window.xyApp && xyApp.state.booted && xyApp.state.me) ? 'booted' : (document.querySelector('#loginTotpField') && !document.querySelector('#loginTotpField').hidden ? 'totp' : false), { timeout: 15000 });
        const mode = await handle.jsonValue();
        if (mode === 'booted') {
          await p.waitForFunction(() => !!xyApp.state.currentRoomId, { timeout: 15000 });
          await dismissNy(p);
          return;
        }
        if (mode === 'totp' && currentTotpSecret) {
          const code = attempt === 0 ? totpAt(currentTotpSecret, Date.now()) : await nextTotp(currentTotpSecret);
          await p.fill('#loginTotp', code);
          await p.click('#btnLogin');
          try {
            await p.waitForFunction(() => window.xyApp && xyApp.state.booted && xyApp.state.me, { timeout: 12000 });
            await p.waitForFunction(() => !!xyApp.state.currentRoomId, { timeout: 15000 });
            await dismissNy(p);
            return;
          } catch {}
        }
      }
      throw new Error('loginUI failed for ' + username);
    }

    // 1) 注册 A，验证液态玻璃与“我的”不退出登录
    await registerUI(page, ctx1, userA, '归档测试A');
    const ownerA = await page.evaluate(() => xyApp.state.me.id);
    await page.evaluate(() => document.querySelector('[data-mtab="me"]').click());
    await page.waitForTimeout(350);
    const meOk = await page.evaluate(() => ({ open: !document.querySelector('#modalProfile').hidden, me: !!xyApp.state.me, token: !!xyApp.state.token, glass: document.documentElement.classList.contains('liquid-dock-ready') }));
    check('液态玻璃保留且底部「我的」不退出登录', meOk.open && meOk.me && meOk.token && meOk.glass, JSON.stringify(meOk));
    await page.evaluate(() => { const b = document.querySelector('#modalProfile .modal-close'); if (b) b.click(); else document.querySelector('#modalProfile').hidden = true; });
    await dismissNy(page);

    // 2) 注入 720 条 10 天前的本机记录（模拟云端早已在 48h 时删除、只存在手机本地的历史）
    const baseTs = Date.now() - 10 * 86400000;
    await page.evaluate(async ({ ownerId, baseTs }) => {
      const db = await new Promise((res, rej) => { const r = indexedDB.open('xinyu_archive_v1', 2); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      for (let start = 0; start < 720; start += 180) {
        await new Promise((res, rej) => {
          const tx = db.transaction('user_messages', 'readwrite');
          const st = tx.objectStore('user_messages');
          for (let i = start; i < start + 180; i++) {
            st.put({ key: ownerId + '|local_old_' + String(i).padStart(3, '0'), ownerId, id: 'local_old_' + String(i).padStart(3, '0'), roomId: 'lobby', seq: 10000 + i, ts: baseTs + i * 60000, userId: ownerId, name: '本机旧友', text: '十天前本机历史第' + i + '条', kind: 'text', images: [], recalled: false });
          }
          tx.oncomplete = res; tx.onerror = () => rej(tx.error);
        });
      }
      db.close();
    }, { ownerId: ownerA, baseTs });

    await page.evaluate(() => xyApp.selectRoom('lobby'));
    await page.waitForTimeout(500);
    const initPage = await page.evaluate(() => ({ count: xyApp.state.messages.length, more: xyApp.state.hasMoreOlder, barHidden: document.querySelector('#loadMoreBar').hidden, barText: document.querySelector('#loadMoreBar').textContent }));
    check('本机旧记录存在时首屏 300 条且提示可继续翻本机记录', initPage.count === 300 && initPage.more && !initPage.barHidden, JSON.stringify(initPage));

    const oldServerCount = await page.evaluate(async () => (await xyApp.api('/api/rooms/lobby/messages?limit=40')).messages.length);
    await page.evaluate(async () => {
      while (xyApp.state.hasMoreOlder) {
        document.querySelector('#messages').scrollTop = 0;
        await xyApp.loadOlderMessages();
        await new Promise((r) => setTimeout(r, 30));
      }
    });
    const afterPage = await page.evaluate(() => {
      const m = xyApp.state.messages;
      let sorted = true;
      for (let i = 1; i < m.length; i++) if ((m[i - 1].ts || 0) > (m[i].ts || 0)) sorted = false;
      return { msgs: m.length, arch: xyApp.state.localRoomMsgs.length, hasOld0: !!xyApp.state.msgEls.get('local_old_000'), sorted, more: xyApp.state.hasMoreOlder, barHidden: document.querySelector('#loadMoreBar').hidden, domMsgs: document.querySelectorAll('#msgList .msg').length };
    });
    check('本地 720 条超 48h 记录 + 云端消息全部可上翻到底且不截断', afterPage.msgs === 720 + oldServerCount && afterPage.arch === afterPage.msgs && afterPage.hasOld0 && afterPage.sorted && !afterPage.more && afterPage.domMsgs === afterPage.msgs, JSON.stringify(afterPage));

    // 4) 真实服务端删库 + 真 SSE 广播
    await stopServer(srvChild);
    const dbFile = path.join(DATA_DIR, 'db.json');
    const dbJson = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
    dbJson.messages = dbJson.messages.filter((m) => !String(m.id).startsWith('srv_old_'));
    const maxSeq = Math.max(0, ...dbJson.messages.map((m) => Number(m.seq) || 0));
    const oldBaseTs = Date.now() - 30 * 3600 * 1000;
    for (let i = 0; i < 10; i++) {
      dbJson.messages.push({ id: 'srv_old_' + String(i).padStart(2, '0'), roomId: 'lobby', seq: maxSeq + 1 + i, userId: 'u_cloudold', username: 'cloudold', name: '云端旧友', text: '三十小时前服务器消息 第' + i + '条', ts: oldBaseTs + i * 60000, replyTo: null, kind: 'text', media: null, images: [], mentions: [] });
    }
    fs.writeFileSync(dbFile + '.tmp', JSON.stringify(dbJson));
    fs.renameSync(dbFile + '.tmp', dbFile);
    startServer();
    if (!(await waitHealth())) throw new Error('restart failed');

    const l1 = await httpPost('/api/auth/login', { username: userA, password: pass });
    check('管理员未完成 MFA 时服务端强制进入两步验证绑定/验证', l1.mfa === 'totp_setup' || l1.mfa === 'totp_required', 'mfa=' + l1.mfa);
    if (l1.mfa === 'totp_setup') {
      const sRes = await httpPost('/api/auth/totp/setup', { setupToken: l1.setupToken, code: totpAt(l1.secret, Date.now()) });
      if (!sRes.ok) throw new Error('TOTP setup failed: ' + JSON.stringify(sRes));
      currentTotpSecret = l1.secret;
    }
    await loginUI(page, ctx1, userA);
    await page.evaluate(() => xyApp.selectRoom('lobby'));
    await page.waitForFunction(() => xyApp.state.messages.filter((m) => String(m.id).startsWith('srv_old_')).length === 10, { timeout: 15000 });
    const survive48Rule = await page.evaluate(async () => (await xyApp.api('/api/rooms/lobby/messages?limit=40')).messages.filter((m) => String(m.id).startsWith('srv_old_')).length);
    check('服务端 48 小时自动清理不会误删 30 小时前的消息', survive48Rule === 10, 'survived=' + survive48Rule);
    await page.waitForFunction(() => xyApp.state.connected && !!xyApp.state.es, { timeout: 15000 });
    await page.evaluate(() => {
      window.__bulkEvents = [];
      xyApp.state.es.addEventListener('messages:bulk-delete', (e) => { try { window.__bulkEvents.push(JSON.parse(e.data)); } catch {} });
    });
    const cleanRes = await page.evaluate(async (pw) => {
      await xyApp.api('/api/auth/verify-password', { method: 'POST', body: { password: pw } });
      const cr = await xyApp.api('/api/admin/messages/cleanup', { method: 'POST', body: { days: 1, roomId: 'lobby' } });
      return { cr };
    }, pass);
    await page.waitForFunction(() => (window.__bulkEvents || []).some((ev) => Array.isArray(ev.ids) && ev.ids.some((id) => String(id).startsWith('srv_old_'))), { timeout: 10000 });
    const afterRealPurge = await page.evaluate(async () => {
      const ev = (window.__bulkEvents || []).filter((e) => e.ids && e.ids.some((id) => String(id).startsWith('srv_old_')))[0];
      const srvNow = await xyApp.api('/api/rooms/lobby/messages?limit=40');
      const arch = await xyApp.archiveGetRoom('lobby');
      return {
        eventIds: ev.ids.filter((id) => String(id).startsWith('srv_old_')).length,
        cloudOnlyFlag: ev.cloudOnly === true,
        screenHas: xyApp.state.messages.filter((m) => String(m.id).startsWith('srv_old_')).length,
        localHas: arch.filter((m) => String(m.id).startsWith('srv_old_')).length,
        serverHas: srvNow.messages.filter((m) => String(m.id).startsWith('srv_old_')).length,
      };
    });
    check('真实清理广播到达后：云端已删 10 条，本机归档与当前屏幕仍保留全部 10 条', cleanRes.cr.removed >= 10 && afterRealPurge.eventIds === 10 && afterRealPurge.cloudOnlyFlag && afterRealPurge.screenHas === 10 && afterRealPurge.localHas === 10 && afterRealPurge.serverHas === 0, JSON.stringify({ removed: cleanRes.cr.removed, afterRealPurge }));
    await page.evaluate(() => xyApp.selectRoom('lobby'));
    await page.waitForFunction(() => xyApp.state.messages.filter((m) => String(m.id).startsWith('srv_old_')).length === 10, { timeout: 10000 });
    const reSelectLocalFlag = await page.evaluate(() => xyApp.state.messages.filter((m) => String(m.id).startsWith('srv_old_')).every((m) => m._local === true));
    check('重进房间后被云端删掉的记录仍从本机显示并带「本机记录」标记', reSelectLocalFlag === true);

    // 5) 切后台期间收到【别人】发的新消息：回来后本地记录保留、阅读位置不动、新消息补进来
    const posterName = 'poster' + suffix;
    const regPoster = await httpPost('/api/auth/register', { username: posterName, nickname: '路人小丁', password: pass });
    if (!regPoster.token) throw new Error('poster register failed');
    await page.evaluate(() => { document.querySelector('#messages').scrollTop = 1200; });
    await page.waitForTimeout(200);
    const beforeHide = await page.evaluate(() => ({ top: document.querySelector('#messages').scrollTop, count: xyApp.state.messages.length, firstId: xyApp.state.messages[0] && xyApp.state.messages[0].id, near: xyApp.state.nearBottom }));
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(200);
    await httpPost('/api/rooms/lobby/messages', { text: '后台期间别人发来的新消息-resume-check' }, regPoster.token);
    await page.waitForTimeout(250);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => xyApp.state.messages.some((x) => (x.text || '').includes('resume-check')), { timeout: 8000 });
    await page.waitForTimeout(1800);
    const afterShow = await page.evaluate(() => {
      const m = document.querySelector('#messages');
      return { top: m.scrollTop, count: xyApp.state.messages.length, firstId: xyApp.state.messages[0] && xyApp.state.messages[0].id, hasNew: !!xyApp.state.messages.find((x) => (x.text || '').includes('resume-check')) };
    });
    check('切后台收到别人新消息后：本地记录保留、新消息补齐且阅读位置不被拽走', afterShow.firstId === beforeHide.firstId && afterShow.hasNew && afterShow.count >= beforeHide.count && Math.abs(afterShow.top - beforeHide.top) <= 4, JSON.stringify({ beforeHide, afterShow }));

    // 6) 真实双图消息上传（一次选 2 张生成 images 数组）+ 两张都缓存进本机 IndexedDB
    await page.evaluate(() => xyApp.selectRoom('lobby'));
    await page.waitForTimeout(300);
    await page.setInputFiles('#inputImage', [
      { name: 'blue.png', mimeType: 'image/png', buffer: makePngBuf(160, 110, [42, 128, 226]) },
      { name: 'coral.png', mimeType: 'image/png', buffer: makePngBuf(180, 120, [230, 110, 90]) },
    ]);
    await page.waitForFunction(() => xyApp.state.messages.some((m) => Array.isArray(m.images) && m.images.length === 2 && !m._pending && String((m.images[0] || {}).url || '').startsWith('/media/')), { timeout: 25000 });
    await page.evaluate(() => {
      const m = xyApp.state.messages.find((x) => Array.isArray(x.images) && x.images.length === 2);
      const node = m && xyApp.state.msgEls.get(m.id);
      if (node) node.scrollIntoView({ block: 'center' });
    });
    await page.waitForTimeout(2500);
    const blobCheck = await page.evaluate(async () => {
      const m = xyApp.state.messages.find((x) => Array.isArray(x.images) && x.images.length === 2 && String((x.images[0] || {}).url || '').startsWith('/media/'));
      if (!m) return { targetCount: 0, keys: 0, cachedBlobs: 0 };
      const db = await new Promise((res, rej) => { const r = indexedDB.open('xinyu_archive_v1', 2); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const owner = xyApp.state.me.id;
      const urls = m.images.map((it) => it && it.url).filter(Boolean);
      const found = await Promise.all(urls.map((u) => new Promise((res) => { const q = db.transaction('user_media', 'readonly').objectStore('user_media').get(owner + '|' + u); q.onsuccess = () => res(q.result && q.result.blob && q.result.blob.size > 0 ? 1 : 0); q.onerror = () => res(0); })));
      db.close();
      return { mid: m.id, targetCount: 1, keys: urls.length, cachedBlobs: found.reduce((a, b) => a + b, 0) };
    });
    check('多图消息两张图片都已缓存进本机 IndexedDB（不依赖云端）', blobCheck.targetCount === 1 && blobCheck.keys === 2 && blobCheck.cachedBlobs === 2, JSON.stringify(blobCheck));

    // 7) 导出 ZIP 并用 Python zipfile 独立交叉校验
    await page.evaluate(() => document.querySelector('[data-mtab="me"]').click());
    await page.waitForSelector('#modalProfile:not([hidden])', { timeout: 8000 });
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 45000 }),
      page.evaluate(() => document.querySelector('#btnExportLocal').click()),
    ]);
    const zipPath = path.join(EVD, 'xinyu-local-backup-test.zip');
    await dl.saveAs(zipPath);
    await page.evaluate(() => { const b = document.querySelector('#modalProfile .modal-close'); if (b) b.click(); });
    const zipInfo = JSON.parse(execFileSync('python3', ['-c', 'import sys,zipfile,json\nz=zipfile.ZipFile(sys.argv[1])\nbad=z.testzip()\nm=json.loads(z.read("manifest.json"))\nmsgs=json.loads(z.read("messages.json"))\nraw=b"".join(z.read(n) for n in z.namelist() if not n.startswith("media/"))\nprint(json.dumps({"bad":bad,"format":m.get("format"),"count":len(msgs),"len":m.get("messageCount"),"mediaCount":m.get("mediaCount"),"hasMultiImages":any(len(x.get("images") or [])>=2 for x in msgs),"rawStr":raw.decode("utf-8","ignore")}))', zipPath], { maxBuffer: 20 * 1024 * 1024 }).toString());
    const noTokenInZip = !zipInfo.rawStr.includes(pass) && !zipInfo.rawStr.includes('lh_token');
    check('导出的是标准合法 ZIP 且包含完整记录/多图，且不含密码或令牌', zipInfo.bad === null && zipInfo.format === 'xinyu-local-archive' && zipInfo.count === zipInfo.len && zipInfo.mediaCount >= 2 && zipInfo.hasMultiImages && noTokenInZip, JSON.stringify({ ...zipInfo, rawStr: undefined, size: fs.statSync(zipPath).size }));

    // 8) 同设备 B 账号隔离 + 清空不影响 A
    await registerUI(page, ctx1, userB, '同机账号B');
    await page.evaluate(() => xyApp.selectRoom('lobby'));
    await page.waitForTimeout(600);
    const bView = await page.evaluate(async () => { const a = await xyApp.archiveGetRoom('lobby'); return { oldCount: a.filter((m) => String(m.id).startsWith('local_old_')).length, total: a.length }; });
    check('同设备第二个账号看不到第一个账号的本机旧记录', bView.oldCount === 0, JSON.stringify(bView));
    await page.evaluate(() => document.querySelector('[data-mtab="me"]').click());
    await page.waitForSelector('#modalProfile:not([hidden])', { timeout: 8000 });
    await page.evaluate(() => document.querySelector('#btnClearLocal').click());
    await page.waitForSelector('#modalConfirm:not([hidden])', { timeout: 5000 });
    await page.evaluate(() => document.querySelector('#confirmOk').click());
    await page.waitForTimeout(600);
    const bAfterClear = await page.evaluate(async () => ({ count: (await xyApp.archiveGetRoom('lobby')).length, me: !!xyApp.state.me }));
    check('B 清空本机记录走应用内弹窗且正常完成、未退出登录', bAfterClear.count === 0 && bAfterClear.me, JSON.stringify(bAfterClear));
    await loginUI(page, ctx1, userA);
    await page.evaluate(() => xyApp.selectRoom('lobby'));
    await page.waitForTimeout(400);
    const aStill = await page.evaluate(async () => (await xyApp.archiveGetRoom('lobby')).filter((m) => String(m.id).startsWith('local_old_')).length);
    check('切回账号 A 后，A 的 720 条本地记录完好未被 B 清掉', aStill === 720, JSON.stringify({ oldCount: aStill }));

    // 9) 删云端媒体文件 + 断网：设备 1 仍能从本机 Blob 显示图片
    const removedMedia = [];
    const mediaUrlsOnServer = await page.evaluate(() => {
      const urls = [];
      for (const m of xyApp.state.messages) {
        if (m.media && m.media.url) urls.push(m.media.url);
        for (const it of (m.images || [])) if (it && it.url) urls.push(it.url);
      }
      return [...new Set(urls.filter((u) => u && String(u).startsWith('/media/')))];
    });
    for (const u of mediaUrlsOnServer) {
      const base = path.basename(u);
      const fp = path.join(UPLOAD_DIR, base);
      if (fs.existsSync(fp)) { fs.unlinkSync(fp); removedMedia.push(base); }
    }
    await ctx1.setOffline(true);
    await page.evaluate(async () => {
      await xyApp.selectRoom('lobby');
      const m = xyApp.state.messages.find((x) => Array.isArray(x.images) && x.images.length === 2 && (x.images[0] || {}).url);
      const node = m && xyApp.state.msgEls.get(m.id);
      if (node) node.scrollIntoView({ block: 'center' });
    });
    await page.waitForTimeout(1200);
    const offlineImgs = await page.evaluate(async () => {
      const m = xyApp.state.messages.find((x) => Array.isArray(x.images) && x.images.length === 2 && (x.images[0] || {}).url);
      const node = m && xyApp.state.msgEls.get(m.id);
      const imgs = node ? [...node.querySelectorAll('img')] : [];
      return { count: imgs.length, allBlob: imgs.length === 2 && imgs.every((i) => String(i.src).startsWith('blob:')), allOk: imgs.length === 2 && imgs.every((i) => i.complete && i.naturalWidth > 0) };
    });
    check('云端图片文件已删且手机断网时，设备 1 仍从本机显示多图', offlineImgs.count >= 2 && offlineImgs.allBlob && offlineImgs.allOk, JSON.stringify(offlineImgs));
    await page.evaluate(() => { const s = document.querySelector('#messages'); s.scrollTop = s.scrollHeight - 600; });
    await page.screenshot({ path: path.join(EVD, 'local-images-offline-device1.png') });
    await ctx1.setOffline(false);

    // 10) 第二台设备（全新浏览器 context）导入 ZIP、幂等、断网上翻
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page2 = await ctx2.newPage();
    const pageErrors2 = [];
    page2.on('pageerror', (e) => pageErrors2.push(String(e)));
    await registerUI(page2, ctx2, 'archC' + suffix, '第二台设备C');
    const preImport = await page2.evaluate(async () => (await xyApp.archiveGetRoom('lobby')).filter((m) => String(m.id).startsWith('local_old_')).length);
    check('第二台设备未导入前没有那些超 48 小时的旧记录', preImport === 0, 'count=' + preImport);
    await page2.evaluate(() => document.querySelector('[data-mtab="me"]').click());
    await page2.waitForSelector('#modalProfile:not([hidden])', { timeout: 8000 });
    await page2.setInputFiles('#inputArchiveFile', zipPath);
    await page2.waitForFunction(() => (document.querySelector('#localTransferStatus').textContent || '').includes('导入完成'), { timeout: 45000 });
    const st1 = await page2.evaluate(() => document.querySelector('#localTransferStatus').textContent);
    const impCheck = await page2.evaluate(async () => { const a = await xyApp.archiveGetRoom('lobby'); return { oldCount: a.filter((m) => String(m.id).startsWith('local_old_')).length, total: a.length, multiOk: a.some((m) => (m.images || []).length >= 2) }; });
    check('第二台设备导入备份后获得全部 720 条本地记录和多图字段', impCheck.oldCount === 720 && impCheck.multiOk, st1 + ' | ' + JSON.stringify(impCheck));
    await page2.setInputFiles('#inputArchiveFile', zipPath);
    await page2.waitForFunction(() => (document.querySelector('#localTransferStatus').textContent || '').includes('已自动跳过'), { timeout: 45000 });
    const st2 = await page2.evaluate(() => document.querySelector('#localTransferStatus').textContent);
    const afterDup = await page2.evaluate(async () => (await xyApp.archiveGetRoom('lobby')).length);
    check('重复导入同一备份不会重复写记录（幂等）', afterDup === impCheck.total, 'before=' + impCheck.total + ' after=' + afterDup + ' msg=' + st2);

    await page2.evaluate(() => { const b = document.querySelector('#modalProfile .modal-close'); if (b) b.click(); });
    await ctx2.setOffline(true);
    await page2.evaluate(async () => { await xyApp.selectRoom('lobby'); });
    await page2.evaluate(async () => { while (xyApp.state.hasMoreOlder) { await xyApp.loadOlderMessages(); await new Promise((r) => setTimeout(r, 30)); } });
    await page2.evaluate(async () => {
      const m = xyApp.state.messages.find((x) => Array.isArray(x.images) && x.images.length === 2);
      const node = m && xyApp.state.msgEls.get(m.id);
      if (node) node.scrollIntoView({ block: 'center' });
    });
    await page2.waitForTimeout(1200);
    const dev2Offline = await page2.evaluate(() => {
      const m = xyApp.state.messages.find((x) => Array.isArray(x.images) && x.images.length === 2);
      const node = m && xyApp.state.msgEls.get(m.id);
      const imgs = node ? [...node.querySelectorAll('img')] : [];
      return { hasOld0: !!xyApp.state.msgEls.get('local_old_000'), count: xyApp.state.messages.length, imgsBlob: imgs.length === 2 && imgs.every((i) => String(i.src).startsWith('blob:') && i.complete && i.naturalWidth > 0), glass: document.documentElement.classList.contains('liquid-dock-ready') };
    });
    check('第二台设备断网也能上翻看到全部旧记录和导入的多图，液态玻璃保留', dev2Offline.hasOld0 && dev2Offline.count >= 720 && dev2Offline.imgsBlob && dev2Offline.glass, JSON.stringify(dev2Offline));
    await page2.screenshot({ path: path.join(EVD, 'local-history-imported-offline-device2.png') });
    await ctx2.setOffline(false);

    check('全程无未捕获 JS 运行时异常', pageErrors1.length === 0 && pageErrors2.length === 0, JSON.stringify({ p1: pageErrors1, p2: pageErrors2 }));
  } catch (err) {
    exitCode = 1;
    console.error('FATAL', err && err.stack || err);
  } finally {
    await browser.close().catch(() => {});
    await stopServer(srvChild);
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
    const passed = results.filter((r) => r.ok).length;
    fs.writeFileSync(path.join(EVD, 'local-archive-test.json'), JSON.stringify({ at: new Date().toISOString(), passed, total: results.length, results }, null, 2));
    console.log(passed + '/' + results.length + ' local-archive E2E checks passed');
    process.exit(exitCode || (passed === results.length ? 0 : 1));
  }

  function makePngBuf(w, h, rgb) {
    const tmp = path.join(ROOT, '.testdata', 'e2e-png-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5) + '.png');
    makePng(tmp, w, h, rgb);
    const b = fs.readFileSync(tmp);
    fs.unlinkSync(tmp);
    return b;
  }
})().catch((e) => { console.error(e); process.exit(1); });
