#!/usr/bin/env node
/* ============================================================
   聊会儿 · 服务端（零依赖 Node，Node 18+）
   ------------------------------------------------------------
   · 静态文件：public/  →  /  、  /love 都打开聊天室页面
   · REST API：/api/bootstrap /api/rooms /api/messages ...
   · 实时推送：GET /api/events（SSE，Server-Sent Events）
   · 数据存储：data/db.json（每次写入先写临时文件再改名，防写坏）
   · 环境变量：PORT（默认 3000）、DATA_DIR（默认 ./data）
   ============================================================ */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const MAX_BODY = 64 * 1024;          // 单次请求最大 64KB
const MAX_TEXT = 2000;               // 单条消息最多 2000 字
const MAX_NAME = 16;                 // 昵称最多 16 字
const MAX_ROOM_NAME = 20;            // 房间名最多 20 字
const MAX_TOPIC = 40;                // 话题最多 40 字
const MAX_MSGS_PER_ROOM = 5000;      // 每个房间最多留 5000 条

/* ---------------- 数据 ---------------- */
const SEED_ROOMS = [
  { id: 'lobby', name: '大厅', topic: '随便聊聊，打个招呼' },
  { id: 'tech', name: '技术', topic: '代码、工具、折腾' },
  { id: 'share', name: '分享', topic: '歌、图、值得一看的东西' },
  { id: 'chill', name: '摸鱼', topic: '上班 / 上课摸鱼专用' },
];

function loadDb() {
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const db = JSON.parse(raw);
    if (!Array.isArray(db.rooms) || !Array.isArray(db.messages)) throw new Error('bad shape');
    return db;
  } catch (e) {
    if (e && e.code !== 'ENOENT') console.warn('[db] 读取失败，使用初始数据：', e.message);
    const now = Date.now();
    return {
      rooms: SEED_ROOMS.map((r, i) => ({ ...r, createdAt: now + i })),
      messages: [],
      nextSeq: 1,
    };
  }
}

const db = loadDb();

let saveTimer = 0;
function saveDb() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = DB_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(db));
      fs.renameSync(tmp, DB_FILE);
    } catch (e) {
      console.error('[db] 保存失败：', e.message);
    }
  }, 80);
}
function saveDbNow() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DB_FILE);
  } catch (e) {
    console.error('[db] 保存失败：', e.message);
  }
}

/* ---------------- 小工具 ---------------- */
const rid = (prefix) => prefix + '_' + crypto.randomBytes(5).toString('hex');
const clean = (s, max) => String(s == null ? '' : s).replace(/\r\n/g, '\n').trim().slice(0, max);
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();

function sendJson(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('请求体太大'), { code: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('JSON 格式不对'), { code: 400 })); }
    });
    req.on('error', reject);
  });
}

const roomById = (id) => db.rooms.find((r) => r.id === id) || null;

function roomLastMessage(roomId) {
  for (let i = db.messages.length - 1; i >= 0; i--) {
    if (db.messages[i].roomId === roomId) return db.messages[i];
  }
  return null;
}

function roomPublic(room) {
  const last = roomLastMessage(room.id);
  return {
    id: room.id, name: room.name, topic: room.topic, createdAt: room.createdAt,
    last: last ? { name: last.name, text: last.text.slice(0, 80), ts: last.ts } : null,
  };
}

/* ---------------- 在线状态 / SSE ---------------- */
/** clientId -> { name, conns:Set<res>, typingRoom, typingTimer } */
const clients = new Map();

function getClient(clientId, name) {
  let c = clients.get(clientId);
  if (!c) { c = { name: '', conns: new Set(), typingRoom: null, typingTimer: 0 }; clients.set(clientId, c); }
  if (name && !c.name) c.name = name;
  return c;
}

function onlineList() {
  const out = [];
  for (const [clientId, c] of clients) {
    if (!c.name || c.conns.size === 0) continue;
    out.push({ clientId, name: c.name });
  }
  return out;
}

function broadcast(event, data) {
  const frame = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
  for (const c of clients.values()) {
    for (const res of c.conns) {
      try { res.write(frame); } catch {}
    }
  }
}

function broadcastPresence() {
  broadcast('presence', { online: onlineList() });
}

// 心跳：每 20 秒发一行注释，防代理把空闲连接掐掉
const keepAlive = setInterval(() => {
  for (const c of clients.values()) {
    for (const res of c.conns) {
      try { res.write(': ping\n\n'); } catch {}
    }
  }
}, 20000);
if (keepAlive.unref) keepAlive.unref();

/* ---------------- 限流（防手滑刷屏，不是正经防攻击） ---------------- */
const buckets = new Map(); // clientId -> [ts,...]
function hitLimit(clientId) {
  const now = Date.now();
  const arr = (buckets.get(clientId) || []).filter((t) => now - t < 5000);
  arr.push(now);
  buckets.set(clientId, arr);
  return arr.length > 10; // 5 秒内最多 10 条
}
setInterval(() => {
  const now = Date.now();
  for (const [k, arr] of buckets) {
    const keep = arr.filter((t) => now - t < 10000);
    if (keep.length) buckets.set(k, keep); else buckets.delete(k);
  }
}, 30000).unref?.();

/* ---------------- 静态文件 ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function sendFile(req, res, filePath) {
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) return sendJson(res, 404, { ok: false, msg: 'not found' });
    const ext = path.extname(filePath).toLowerCase();
    const isHtml = ext === '.html';
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=0, must-revalidate',
      'Last-Modified': st.mtime.toUTCString(),
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'no-referrer',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}

function serveStatic(req, res, pathname) {
  // / 和 /love （以及 /love/）都打开聊天室
  if (pathname === '/' || pathname === '/love' || pathname === '/love/') {
    return sendFile(req, res, path.join(PUBLIC_DIR, 'index.html'));
  }
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return sendJson(res, 400, { ok: false, msg: 'bad path' }); }
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) return sendJson(res, 403, { ok: false, msg: 'forbidden' });
  sendFile(req, res, filePath);
}

/* ---------------- API ---------------- */
async function handleApi(req, res, url) {
  const p = url.pathname;
  const m = req.method;

  if (m === 'GET' && p === '/api/health') {
    return sendJson(res, 200, { ok: true, rooms: db.rooms.length, messages: db.messages.length, online: onlineList().length, at: Date.now() });
  }

  // 启动数据：房间列表 + 在线成员
  if (m === 'GET' && p === '/api/bootstrap') {
    return sendJson(res, 200, {
      ok: true,
      rooms: db.rooms.map(roomPublic),
      online: onlineList(),
      serverTime: Date.now(),
    });
  }

  // 改昵称 / 进入时登记名字
  if (m === 'POST' && p === '/api/me') {
    const b = await readBody(req);
    const clientId = clean(b.clientId, 64);
    const name = clean(b.name, MAX_NAME);
    if (!clientId) return sendJson(res, 400, { ok: false, msg: '缺少 clientId' });
    if (!name) return sendJson(res, 400, { ok: false, msg: '昵称不能为空' });
    const c = getClient(clientId);
    c.name = name; // 昵称只存在内存在线表里（重启后由客户端 localStorage 自动重新登记）
    broadcastPresence();
    return sendJson(res, 200, { ok: true, name });
  }

  // SSE 实时事件流
  if (m === 'GET' && p === '/api/events') {
    const clientId = clean(url.searchParams.get('clientId'), 64);
    const name = clean(url.searchParams.get('name'), MAX_NAME);
    if (!clientId) return sendJson(res, 400, { ok: false, msg: '缺少 clientId' });

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // 告诉 Nginx 别缓冲 SSE
    });
    res.write('retry: 2000\n\n');

    const c = getClient(clientId, name);
    c.conns.add(res);
    broadcastPresence();

    const cleanup = () => {
      c.conns.delete(res);
      if (c.conns.size === 0) {
        if (c.typingRoom) {
          const roomId = c.typingRoom;
          c.typingRoom = null;
          if (c.typingTimer) { clearTimeout(c.typingTimer); c.typingTimer = 0; }
          broadcast('typing', { roomId, clientId, name: c.name, typing: false });
        }
        clients.delete(clientId);
      }
      broadcastPresence();
    };
    req.on('close', cleanup);
    return;
  }

  // 房间列表（bootstrap 之外的刷新入口）
  if (m === 'GET' && p === '/api/rooms') {
    return sendJson(res, 200, { ok: true, rooms: db.rooms.map(roomPublic) });
  }

  // 新建房间
  if (m === 'POST' && p === '/api/rooms') {
    const b = await readBody(req);
    const clientId = clean(b.clientId, 64);
    const name = clean(b.roomName, MAX_ROOM_NAME);
    const topic = clean(b.topic, MAX_TOPIC);
    if (!name) return sendJson(res, 400, { ok: false, msg: '请输入房间名称' });
    if (db.rooms.some((r) => r.name === name)) return sendJson(res, 409, { ok: false, msg: '已经有同名房间了，换一个吧' });
    if (db.rooms.length >= 60) return sendJson(res, 400, { ok: false, msg: '房间太多了，先删几个吧' });
    const room = { id: rid('r'), name, topic, createdAt: Date.now() };
    db.rooms.push(room);
    saveDb();
    const pub = roomPublic(room);
    broadcast('room', { room: pub });
    void clientId;
    return sendJson(res, 200, { ok: true, room: pub });
  }

  // /api/rooms/:id/messages
  let mm = p.match(/^\/api\/rooms\/([A-Za-z0-9_\-]+)\/messages$/);
  if (mm) {
    const room = roomById(mm[1]);
    if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });

    if (m === 'GET') {
      const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get('limit') || '300', 10) || 300));
      const all = db.messages.filter((x) => x.roomId === room.id);
      const list = all.slice(-limit);
      return sendJson(res, 200, { ok: true, room: roomPublic(room), messages: list, total: all.length });
    }

    if (m === 'POST') {
      const b = await readBody(req);
      const clientId = clean(b.clientId, 64);
      const name = clean(b.name, MAX_NAME);
      const text = clean(b.text, MAX_TEXT + 1);
      if (!clientId) return sendJson(res, 400, { ok: false, msg: '缺少 clientId' });
      if (!name) return sendJson(res, 400, { ok: false, msg: '请先起个名字' });
      if (!text) return sendJson(res, 400, { ok: false, msg: '消息不能为空' });
      if (text.length > MAX_TEXT) return sendJson(res, 400, { ok: false, msg: `消息太长啦（最多 ${MAX_TEXT} 字）` });
      if (hitLimit(clientId)) return sendJson(res, 429, { ok: false, msg: '发得太快啦，歇两秒再发' });

      let replyTo = null;
      if (b.replyToId) {
        const src = db.messages.find((x) => x.id === b.replyToId && x.roomId === room.id);
        if (src) replyTo = { id: src.id, name: src.name, text: src.text.slice(0, 80) };
      }

      const msg = {
        id: rid('m'),
        roomId: room.id,
        seq: db.nextSeq++,
        clientId,
        name,
        text,
        ts: Date.now(),
        replyTo,
      };
      db.messages.push(msg);

      // 超量裁剪：只裁剪本房间最旧的
      const roomMsgs = db.messages.filter((x) => x.roomId === room.id);
      if (roomMsgs.length > MAX_MSGS_PER_ROOM) {
        const drop = new Set(roomMsgs.slice(0, roomMsgs.length - MAX_MSGS_PER_ROOM).map((x) => x.id));
        db.messages = db.messages.filter((x) => !drop.has(x.id));
      }
      saveDb();

      // 发消息 = 停止输入
      const c = clients.get(clientId);
      if (c && c.typingRoom) {
        c.typingRoom = null;
        if (c.typingTimer) { clearTimeout(c.typingTimer); c.typingTimer = 0; }
        broadcast('typing', { roomId: room.id, clientId, name, typing: false });
      }

      broadcast('message', { roomId: room.id, message: msg });
      return sendJson(res, 200, { ok: true, message: msg });
    }
  }

  // 删除消息（只能删自己的）
  let md = p.match(/^\/api\/messages\/([A-Za-z0-9_\-]+)$/);
  if (md && m === 'DELETE') {
    const clientId = clean(url.searchParams.get('clientId'), 64);
    const idx = db.messages.findIndex((x) => x.id === md[1]);
    if (idx < 0) return sendJson(res, 404, { ok: false, msg: '消息不存在' });
    const msg = db.messages[idx];
    if (!clientId || msg.clientId !== clientId) return sendJson(res, 403, { ok: false, msg: '只能删除自己的消息' });
    db.messages.splice(idx, 1);
    saveDb();
    broadcast('message:delete', { roomId: msg.roomId, id: msg.id });
    return sendJson(res, 200, { ok: true });
  }

  // 正在输入
  if (m === 'POST' && p === '/api/typing') {
    const b = await readBody(req);
    const clientId = clean(b.clientId, 64);
    const roomId = clean(b.roomId, 64);
    if (!clientId) return sendJson(res, 400, { ok: false, msg: '缺少 clientId' });
    const c = getClient(clientId);
    if (b.name) c.name = clean(b.name, MAX_NAME);
    if (c.typingTimer) { clearTimeout(c.typingTimer); c.typingTimer = 0; }
    if (b.typing && roomId && roomById(roomId)) {
      c.typingRoom = roomId;
      broadcast('typing', { roomId, clientId, name: c.name, typing: true });
      c.typingTimer = setTimeout(() => {
        c.typingTimer = 0;
        if (c.typingRoom === roomId) {
          c.typingRoom = null;
          broadcast('typing', { roomId, clientId, name: c.name, typing: false });
        }
      }, 6000);
    } else {
      const prev = c.typingRoom;
      c.typingRoom = null;
      if (prev) broadcast('typing', { roomId: prev, clientId, name: c.name, typing: false });
    }
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { ok: false, msg: 'not found' });
}

/* ---------------- HTTP 服务器 ---------------- */
const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return sendJson(res, 400, { ok: false, msg: 'bad url' }); }

  if (url.pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, url);
    } catch (e) {
      const code = e && e.code === 413 ? 413 : e && e.code === 400 ? 400 : 500;
      if (code === 500) console.error('[api] 出错：', e);
      if (!res.headersSent) sendJson(res, code, { ok: false, msg: e.message || '服务器开小差了' });
      else try { res.end(); } catch {}
    }
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false, msg: 'method not allowed' });
  serveStatic(req, res, url.pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`聊会儿已启动： http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}  （同时支持 /love 路径）`);
  console.log(`数据文件：${DB_FILE}`);
});

function shutdown() {
  try { saveDbNow(); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
