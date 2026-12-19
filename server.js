#!/usr/bin/env node
/* ============================================================
   聊会儿 · 服务端 v2.1（零依赖 Node，Node 18+；含安全加固）
   ------------------------------------------------------------
   · 账号系统：注册 / 登录 / token 会话（scrypt 密码哈希）
   · 聊天室：房间、消息、在线状态、SSE 实时推送、输入中
   · 管理后台：/admin 页面 + /api/admin/* 接口
       - 用户：封号 / 解封 / 禁言 / 解禁 / 设管理员 / 踢下线 / 重置密码 / 删除
       - 内容：全站消息检索、删除任意消息、清空房间
       - 房间：新建 / 改名改话题 / 删除
       - 设置：公告、关闭注册、全站只读（维护模式）
       - 日志：管理员操作审计
   · 数据存储：data/db.json（临时文件 + rename，防写坏）
   · 环境变量：PORT（默认 3000）、HOST、DATA_DIR
   ============================================================ */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const VERSION = '2.1.0';
const MAX_BODY = 64 * 1024;
const MAX_TEXT = 2000;
const MAX_NAME = 16;
const MAX_ROOM_NAME = 20;
const MAX_TOPIC = 40;
const MAX_MSGS_PER_ROOM = 5000;
const MAX_ANNOUNCEMENT = 300;
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000; // 登录状态保持 30 天
const MAX_SESSIONS_PER_USER = 10;            // 每个账号最多同时保留 10 个登录态
const MAX_SSE_PER_USER = 5;                  // 每个账号最多 5 条实时连接
const USERNAME_RE = /^[A-Za-z0-9_\u4e00-\u9fa5]{2,20}$/;

/* ---- 限流 / 防爆破参数（OWASP：认证接口单独限流 + 账号失败锁定） ---- */
const TEST_UNLIMITED = process.env.LH_TEST_UNLIMITED === '1'; // 仅本地自动化测试使用，生产不要设置
const LOGIN_IP_WINDOW = 10 * 60 * 1000;   // 10 分钟
const LOGIN_IP_MAX = 30;                  // 每个 IP 每 10 分钟最多 30 次登录尝试
const LOGIN_FAIL_WINDOW = 15 * 60 * 1000; // 15 分钟
const LOGIN_FAIL_MAX = 8;                 // 同一用户名 15 分钟内输错 8 次
const LOGIN_LOCK_MS = 15 * 60 * 1000;     // 锁定 15 分钟
const REGISTER_WINDOW = 60 * 60 * 1000;   // 1 小时
const REGISTER_MAX = 5;                   // 每个 IP 每小时最多注册 5 个账号
const GENERAL_WINDOW = 60 * 1000;         // 1 分钟
const GENERAL_MAX = 600;                  // 每个 IP 每分钟最多 600 次 API 请求

/* ---------------- 数据 ---------------- */
const SEED_ROOMS = [
  { id: 'lobby', name: '大厅', topic: '随便聊聊，打个招呼' },
  { id: 'tech', name: '技术', topic: '代码、工具、折腾' },
  { id: 'share', name: '分享', topic: '歌、图、值得一看的东西' },
  { id: 'chill', name: '摸鱼', topic: '上班 / 上课摸鱼专用' },
];

const DEFAULT_SETTINGS = {
  announcement: '',
  allowRegister: true,
  readOnly: false,
};

function makeFreshDb() {
  const now = Date.now();
  return {
    version: 2,
    rooms: SEED_ROOMS.map((r, i) => ({ ...r, createdAt: now + i })),
    messages: [],
    nextSeq: 1,
    users: [],
    sessions: {},
    audit: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

function loadDb() {
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const d = JSON.parse(raw);
    if (!d || !Array.isArray(d.rooms) || !Array.isArray(d.messages)) throw new Error('bad shape');
    if (!Array.isArray(d.users)) d.users = [];
    if (!Array.isArray(d.rooms)) d.rooms = [];
    if (!Array.isArray(d.messages)) d.messages = [];
    if (!Array.isArray(d.audit)) d.audit = [];
    if (!d.sessions || typeof d.sessions !== 'object' || Array.isArray(d.sessions)) d.sessions = {};
    if (!d.settings || typeof d.settings !== 'object' || Array.isArray(d.settings)) d.settings = {};
    // 只保留已知设置项，避免数据文件里混入奇怪字段
    const rawSettings = d.settings;
    d.settings = {
      announcement: typeof rawSettings.announcement === 'string' ? rawSettings.announcement.slice(0, MAX_ANNOUNCEMENT) : '',
      allowRegister: rawSettings.allowRegister !== false,
      readOnly: !!rawSettings.readOnly,
    };
    if (!Number.isFinite(d.nextSeq) || d.nextSeq < 1) d.nextSeq = d.messages.reduce((m, x) => Math.max(m, Number(x.seq) || 0), 0) + 1;
    d.version = 2;
    return d;
  } catch (e) {
    if (e && e.code !== 'ENOENT') console.warn('[db] 读取失败，使用初始数据：', e.message);
    return makeFreshDb();
  }
}

const db = loadDb();

let saveTimer = 0;
function writeDbFile() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = DB_FILE + '.tmp';
  // 只允许运行用户读写：数据里有密码哈希和登录态
  fs.writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 });
  fs.renameSync(tmp, DB_FILE);
  try { fs.chmodSync(DB_FILE, 0o600); } catch {}
}
try { if (fs.existsSync(DB_FILE)) fs.chmodSync(DB_FILE, 0o600); } catch {}
function saveDb() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    try { writeDbFile(); } catch (e) { console.error('[db] 保存失败：', e.message); }
  }, 80);
}
function saveDbNow() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
  try { writeDbFile(); } catch (e) { console.error('[db] 保存失败：', e.message); }
}

/* ---------------- 小工具 ---------------- */
const rid = (prefix) => prefix + '_' + crypto.randomBytes(6).toString('hex');
function httpErr(code, msg) {
  return Object.assign(new Error(msg), { code });
}

/* 去掉控制字符、双向文本控制符等不可见字符，防止昵称/消息里藏东西 */
const DANGEROUS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;
const clean = (s, max) => String(s == null ? '' : s)
  .normalize('NFC')
  .replace(/\r\n?/g, '\n')
  .replace(DANGEROUS_RE, '')
  .trim()
  .slice(0, max);
const oneLine = (s) => String(s || '').replace(DANGEROUS_RE, '').replace(/\s+/g, ' ').trim();
const pad2 = (n) => String(n).padStart(2, '0');

function fmtCST(ts) {
  const d = new Date(ts + 8 * 3600 * 1000);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
}

/* ---------------- 安全响应头 / CORS 白名单 ---------------- */
const COMMON_SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Permissions-Policy': 'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()',
  'X-Permitted-Cross-Domain-Policies': 'none',
};
const HTML_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:";

const ALLOWED_ORIGINS = new Set();
(function initAllowedOrigins() {
  ALLOWED_ORIGINS.add('https://liaohuier-production.up.railway.app');
  const dom = String(process.env.RAILWAY_PUBLIC_DOMAIN || '').trim();
  if (dom) ALLOWED_ORIGINS.add('https://' + dom.replace(/^https?:\/\//, '').replace(/\/+$/, ''));
  for (const o of String(process.env.PUBLIC_ORIGINS || '').split(',')) {
    const v = o.trim().replace(/\/+$/, '');
    if (v) ALLOWED_ORIGINS.add(v);
  }
})();

// 允许：自家域名、安卓 WebView 的 file://（Origin 为 null 或 file://）、本机开发调试地址
function originAllowed(origin) {
  if (!origin) return false;
  if (origin === 'null' || origin === 'file://') return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  return false;
}

function corsHeadersFor(req) {
  const origin = String(req.headers.origin || '');
  if (!origin || !originAllowed(origin)) return { Vary: 'Origin' };
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function sendJson(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...COMMON_SEC_HEADERS,
    ...(res._cors || { Vary: 'Origin' }),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const ct = String(req.headers['content-type'] || '');
    const hasBody = Number(req.headers['content-length'] || 0) > 0 || !!req.headers['transfer-encoding'];
    // 只收 JSON：普通 HTML 表单没法伪造这种请求（顺带防 CSRF）
    if (hasBody && !/^application\/json\s*(;|$)/i.test(ct)) {
      req.resume();
      return reject(httpErr(415, '请求格式必须是 JSON'));
    }
    let size = 0;
    let done = false;
    const chunks = [];
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > MAX_BODY) {
        done = true;
        chunks.length = 0;
        req.resume(); // 丢弃后续数据，让 413 能正常返回
        reject(httpErr(413, '请求体太大'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      if (!chunks.length) return resolve({});
      try {
        const obj = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return reject(httpErr(400, 'JSON 格式不对'));
        resolve(obj);
      } catch { reject(httpErr(400, 'JSON 格式不对')); }
    });
    req.on('error', (e) => { if (!done) { done = true; reject(e); } });
  });
}

function normalizeIp(raw) {
  let ip = String(raw || '').trim();
  if (ip.startsWith('[') && ip.includes(']')) ip = ip.slice(1, ip.indexOf(']'));
  if (ip.toLowerCase().startsWith('::ffff:')) ip = ip.slice(7);
  return ip.slice(0, 64);
}

function isPrivateIp(ip) {
  const v = net.isIP(ip);
  if (v === 4) {
    const p = ip.split('.').map(Number);
    return p[0] === 10 || p[0] === 127 || p[0] === 0 ||
      (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && p[1] === 168) ||
      (p[0] === 169 && p[1] === 254) ||
      (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
  }
  if (v === 6) {
    const low = ip.toLowerCase();
    return low === '::1' || low === '::' || low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe80');
  }
  return false;
}

/**
 * 取真实客户端 IP：
 * 代理会在 X-Forwarded-For 右边追加它看到的地址，最左边可能是攻击者自己填的假 IP。
 * 所以从右往左找第一个公网地址，避免伪造 XFF 绕过限流。
 */
function clientIp(req) {
  const fwdRaw = req.headers['x-forwarded-for'];
  const chain = String(Array.isArray(fwdRaw) ? fwdRaw.join(',') : (fwdRaw || ''))
    .split(',').map((x) => normalizeIp(x)).filter((x) => net.isIP(x));
  let found = '';
  for (let i = chain.length - 1; i >= 0; i--) {
    if (!isPrivateIp(chain[i])) { found = chain[i]; break; }
  }
  if (!found && chain.length) found = chain[chain.length - 1];
  if (!found) found = normalizeIp((req.socket && req.socket.remoteAddress) || '');
  return found || 'unknown';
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
    last: last ? { userId: last.userId || '', name: last.name, text: last.text.slice(0, 80), ts: last.ts } : null,
  };
}

/* ---------------- 密码 / 会话 ---------------- */
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 48);
  return 's1$' + salt.toString('hex') + '$' + hash.toString('hex');
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 's1') return false;
  try {
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    const got = crypto.scryptSync(String(password), salt, expected.length);
    return got.length === expected.length && crypto.timingSafeEqual(got, expected);
  } catch { return false; }
}

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// 用户名不存在时也跑一次 scrypt，让响应时间和「密码错误」一样，防止靠时间猜账号是否存在
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

function createSession(userId, req) {
  const token = crypto.randomBytes(32).toString('hex');
  const key = sha256(token);
  const now = Date.now();
  // 顺手清理过期会话
  for (const [k, s] of Object.entries(db.sessions)) {
    if (!s || !s.expiresAt || s.expiresAt <= now) delete db.sessions[k];
  }
  // 每个账号最多保留 MAX_SESSIONS_PER_USER 个登录态，超出就踢掉最早的那个
  const mine = Object.entries(db.sessions)
    .filter(([, s]) => s && s.userId === userId)
    .sort((a, b) => (a[1].createdAt || 0) - (b[1].createdAt || 0));
  while (mine.length >= MAX_SESSIONS_PER_USER) {
    const [oldKey] = mine.shift();
    delete db.sessions[oldKey];
    closeSessionConns(oldKey);
  }
  db.sessions[key] = {
    userId,
    createdAt: now,
    expiresAt: now + SESSION_TTL,
    ip: clientIp(req),
    ua: clean(req.headers['user-agent'] || '', 160),
  };
  return { token, key };
}

function bearerToken(req) {
  const h = String(req.headers.authorization || '');
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

function revokeUserSessions(userId, exceptKey) {
  for (const [k, s] of Object.entries(db.sessions)) {
    if (s && s.userId === userId && k !== exceptKey) delete db.sessions[k];
  }
}

/* ---------------- 封禁 / 禁言 ---------------- */
function expireModeration(u, now = Date.now()) {
  let changed = false;
  if (u.ban && u.ban.until && u.ban.until <= now) { u.ban = null; changed = true; }
  if (u.mute && u.mute.until && u.mute.until <= now) { u.mute = null; changed = true; }
  return changed;
}

function banText(ban) {
  if (!ban) return '';
  return ban.until ? ('至 ' + fmtCST(ban.until) + '（北京时间）') : '永久';
}

function muteText(mute) {
  if (!mute) return '';
  return mute.until ? ('至 ' + fmtCST(mute.until) + '（北京时间）') : '永久';
}

function publicUser(u) {
  expireModeration(u);
  return {
    id: u.id,
    username: u.username,
    nickname: u.nickname,
    role: u.role || 'user',
    createdAt: u.createdAt || 0,
    lastLoginAt: u.lastLoginAt || 0,
    lastSeenAt: u.lastSeenAt || 0,
    lastIp: u.lastIp || '',
    ban: u.ban ? { until: u.ban.until || 0, reason: u.ban.reason || '', at: u.ban.at || 0 } : null,
    mute: u.mute ? { until: u.mute.until || 0, reason: u.mute.reason || '', at: u.mute.at || 0 } : null,
  };
}

function publicSettings() {
  return {
    announcement: db.settings.announcement || '',
    allowRegister: db.settings.allowRegister !== false,
    readOnly: !!db.settings.readOnly,
  };
}

/** 校验请求携带的登录态；失败返回 { error }，成功返回 { user, tokenKey, session } */
function authOf(req, url, opts = {}) {
  // 登录 token 只允许放 Authorization 请求头，不再接受 URL 查询参数（避免出现在访问日志里）
  const token = bearerToken(req);
  if (!token) return { error: [401, { ok: false, code: 'UNAUTH', msg: '请先登录' }] };

  const key = sha256(token);
  const sess = db.sessions[key];
  const now = Date.now();
  if (!sess || !sess.expiresAt || sess.expiresAt <= now) {
    if (sess) { delete db.sessions[key]; saveDb(); }
    return { error: [401, { ok: false, code: 'UNAUTH', msg: '登录已过期，请重新登录' }] };
  }
  const user = db.users.find((u) => u.id === sess.userId);
  if (!user) {
    delete db.sessions[key]; saveDb();
    return { error: [401, { ok: false, code: 'UNAUTH', msg: '账号不存在，请重新登录' }] };
  }
  if (expireModeration(user, now)) saveDb();

  if (user.ban) {
    return {
      error: [403, {
        ok: false, code: 'BANNED',
        msg: '账号已被封禁：' + banText(user.ban) + (user.ban.reason ? '，原因：' + user.ban.reason : ''),
        ban: user.ban,
      }],
    };
  }

  if (!user.lastSeenAt || now - user.lastSeenAt > 60000) {
    user.lastSeenAt = now;
    saveDb();
  }
  return { user, tokenKey: key, session: sess };
}

function requireAuth(req, res, url, opts = {}) {
  const a = authOf(req, url, opts);
  if (a.error) { sendJson(res, a.error[0], a.error[1]); return null; }
  return a;
}

function requireAdmin(req, res, url, opts = {}) {
  const a = requireAuth(req, res, url, opts);
  if (!a) return null;
  if ((a.user.role || 'user') !== 'admin') {
    sendJson(res, 403, { ok: false, code: 'FORBIDDEN', msg: '需要管理员权限' });
    return null;
  }
  return a;
}

/* ---------------- 在线状态 / SSE ---------------- */
/** userId -> { conns: Set<{res, tokenKey}>, typingRoom, typingTimer } */
const clients = new Map();

function clientOf(userId) {
  let c = clients.get(userId);
  if (!c) { c = { conns: new Set(), typingRoom: null, typingTimer: 0 }; clients.set(userId, c); }
  return c;
}

function onlineList() {
  const out = [];
  for (const [userId, c] of clients) {
    if (!c.conns.size) continue;
    const u = db.users.find((x) => x.id === userId);
    if (!u || u.ban) continue;
    out.push({ id: u.id, name: u.nickname || u.username, role: u.role || 'user' });
  }
  return out;
}

function sseFrame(event, data) {
  return 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
}

function broadcast(event, data) {
  const frame = sseFrame(event, data);
  for (const c of clients.values()) {
    for (const conn of c.conns) {
      try { conn.res.write(frame); } catch {}
    }
  }
}

function sendToUser(userId, event, data) {
  const c = clients.get(userId);
  if (!c) return;
  const frame = sseFrame(event, data);
  for (const conn of c.conns) {
    try { conn.res.write(frame); } catch {}
  }
}

function closeConns(predicate, event, data) {
  const frame = event ? sseFrame(event, data) : '';
  let touched = false;
  for (const [userId, c] of clients) {
    for (const conn of [...c.conns]) {
      if (!predicate(userId, conn)) continue;
      touched = true;
      try { if (frame) conn.res.write(frame); } catch {}
      try { conn.res.end(); } catch {}
      c.conns.delete(conn);
    }
    if (!c.conns.size) {
      if (c.typingTimer) { clearTimeout(c.typingTimer); c.typingTimer = 0; }
      clients.delete(userId);
    }
  }
  if (touched) broadcastPresence();
}

function closeUserConns(userId, event, data) {
  closeConns((uid) => uid === userId, event, data);
}

function closeSessionConns(tokenKey, event, data) {
  closeConns((uid, conn) => conn.tokenKey === tokenKey, event, data);
}

function kickOnlineUser(userId, event, data) {
  const c = clients.get(userId);
  if (c) {
    if (c.typingRoom) {
      const roomId = c.typingRoom;
      c.typingRoom = null;
      if (c.typingTimer) { clearTimeout(c.typingTimer); c.typingTimer = 0; }
      broadcast('typing', { roomId, userId, name: '', typing: false });
    }
  }
  broadcastPresence();
  closeUserConns(userId, event, data);
}

function broadcastPresence() {
  broadcast('presence', { online: onlineList() });
}

// 心跳：每 20 秒发一行注释，防代理把空闲连接掐掉
const keepAlive = setInterval(() => {
  for (const c of clients.values()) {
    for (const conn of c.conns) {
      try { conn.res.write(': ping\n\n'); } catch {}
    }
  }
}, 20000);
if (keepAlive.unref) keepAlive.unref();

/* ---------------- 限流 / 防暴力破解 ---------------- */
const buckets = new Map(); // userId -> [ts,...]  消息刷屏限流
function hitLimit(userId) {
  if (TEST_UNLIMITED) return false;
  const now = Date.now();
  const arr = (buckets.get(userId) || []).filter((t) => now - t < 5000);
  arr.push(now);
  buckets.set(userId, arr);
  return arr.length > 10;
}

function hitWindow(map, key, windowMs, max) {
  if (TEST_UNLIMITED) return false;
  const now = Date.now();
  const arr = (map.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  map.set(key, arr);
  if (map.size > 20000) { const first = map.keys().next().value; map.delete(first); }
  return arr.length > max;
}

const apiHits = new Map();       // ip -> [ts]        全站 API 兜底限流
const loginIpHits = new Map();   // ip -> [ts]        登录 IP 限流
const registerHits = new Map();  // ip -> [ts]        注册 IP 限流
const loginFails = new Map();    // 用户名小写 -> { count, firstAt, lockedUntil }  失败锁定

const hitApiLimit = (ip) => hitWindow(apiHits, ip, GENERAL_WINDOW, GENERAL_MAX);
const hitRegisterLimit = (ip) => hitWindow(registerHits, ip, REGISTER_WINDOW, REGISTER_MAX);

function loginLocked(key) {
  if (TEST_UNLIMITED) return false;
  const now = Date.now();
  const r = loginFails.get(key);
  if (!r) return false;
  if (r.lockedUntil) {
    if (r.lockedUntil > now) return true;
    loginFails.delete(key);
  } else if (now - r.firstAt > LOGIN_FAIL_WINDOW) {
    loginFails.delete(key);
  }
  return false;
}

function recordLoginFail(key) {
  if (TEST_UNLIMITED) return;
  const now = Date.now();
  let r = loginFails.get(key);
  if (!r || now - r.firstAt > LOGIN_FAIL_WINDOW) r = { count: 0, firstAt: now, lockedUntil: 0 };
  r.count++;
  if (r.count >= LOGIN_FAIL_MAX) r.lockedUntil = now + LOGIN_LOCK_MS;
  loginFails.set(key, r);
  if (loginFails.size > 10000) { const first = loginFails.keys().next().value; loginFails.delete(first); }
}

function clearLoginFail(key) {
  loginFails.delete(key);
}

setInterval(() => {
  const now = Date.now();
  for (const [k, arr] of buckets) {
    const keep = arr.filter((t) => now - t < 10000);
    if (keep.length) buckets.set(k, keep); else buckets.delete(k);
  }
  for (const [map, win] of [[apiHits, GENERAL_WINDOW], [loginIpHits, LOGIN_IP_WINDOW], [registerHits, REGISTER_WINDOW]]) {
    for (const [k, arr] of map) {
      const keep = arr.filter((t) => now - t < win);
      if (keep.length) map.set(k, keep); else map.delete(k);
    }
  }
  for (const [k, r] of loginFails) {
    if (r.lockedUntil ? r.lockedUntil <= now : now - r.firstAt > LOGIN_FAIL_WINDOW) loginFails.delete(k);
  }
}, 60000).unref?.();

/* ---------------- 审计日志 ---------------- */
function addAudit(actor, action, targetType, targetId, targetName, detail) {
  db.audit.push({
    id: rid('a'),
    ts: Date.now(),
    actorId: actor ? actor.id : '',
    actorName: actor ? (actor.nickname || actor.username) : '',
    actorUsername: actor ? actor.username : '',
    action,
    targetType: targetType || '',
    targetId: targetId || '',
    targetName: targetName || '',
    detail: clean(detail || '', 300),
  });
  if (db.audit.length > 2000) db.audit.splice(0, db.audit.length - 2000);
}

/* ---------------- 账号辅助 ---------------- */
function findUserByUsername(username) {
  const low = String(username || '').toLowerCase();
  return db.users.find((u) => String(u.username || '').toLowerCase() === low) || null;
}

function findUserById(id) {
  return db.users.find((u) => u.id === id) || null;
}

function validateUsername(raw) {
  const username = clean(raw, 24);
  if (!USERNAME_RE.test(username)) return { error: '用户名需为 2–20 位中文、字母、数字或下划线' };
  return { username };
}

const COMMON_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', 'password', 'password1', 'password123',
  'qwerty123', 'abc12345', 'abcd1234', 'a1234567', 'a12345678', 'aa123456',
  'admin123', 'admin1234', 'iloveyou', '11111111', '00000000', '88888888',
  'woaini1314', 'qwer1234', '1qaz2wsx', 'asd12345', 'zxcv1234', 'root1234',
]);
function validatePassword(raw) {
  const password = typeof raw === 'string' ? raw : '';
  if (password.length < 8) return { error: '密码至少 8 位' };
  if (password.length > 128) return { error: '密码太长了（最多 128 位）' };
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return { error: '密码要同时包含字母和数字' };
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return { error: '这个密码太常见了，换一个难猜一点的' };
  return { password };
}

function makeUser({ username, nickname, password, role }) {
  const now = Date.now();
  return {
    id: rid('u'),
    username,
    nickname: oneLine(nickname || username).slice(0, MAX_NAME) || username,
    passHash: hashPassword(password),
    role: role === 'admin' ? 'admin' : 'user',
    createdAt: now,
    lastLoginAt: 0,
    lastSeenAt: 0,
    lastIp: '',
    ban: null,
    mute: null,
  };
}

// 可选：用环境变量在空库启动时直接创建管理员
(function bootstrapAdminFromEnv() {
  if (db.users.length > 0) return;
  const username = clean(process.env.ADMIN_USERNAME || '', 24);
  const password = typeof process.env.ADMIN_PASSWORD === 'string' ? process.env.ADMIN_PASSWORD : '';
  if (!username || !password) return;
  if (!USERNAME_RE.test(username) || validatePassword(password).error) {
    console.warn('[init] ADMIN_USERNAME / ADMIN_PASSWORD 不符合要求，未创建管理员');
    return;
  }
  const u = makeUser({ username, nickname: '管理员', password, role: 'admin' });
  db.users.push(u);
  saveDbNow();
  console.log('[init] 已根据环境变量创建管理员：' + username);
})();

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
    if (!MIME[ext]) return sendJson(res, 404, { ok: false, msg: 'not found' });
    const isHtml = ext === '.html';
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': isHtml ? 'no-store' : 'public, max-age=0, must-revalidate',
      'Last-Modified': st.mtime.toUTCString(),
      ...COMMON_SEC_HEADERS,
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
    };
    if (isHtml) headers['Content-Security-Policy'] = HTML_CSP;
    else if (ext === '.svg') headers['Content-Security-Policy'] = SVG_CSP;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => { try { res.end(); } catch {} });
    stream.pipe(res);
  });
}

function serveStatic(req, res, pathname) {
  // / 和 /love 都打开聊天室页面（/love/ 重定向到 /love，保证相对资源路径正确）
  if (pathname === '/love/') {
    res.writeHead(302, { Location: '/love' });
    return res.end();
  }
  if (pathname === '/' || pathname === '/love') {
    return sendFile(req, res, path.join(PUBLIC_DIR, 'index.html'));
  }
  if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin.html') {
    return sendFile(req, res, path.join(PUBLIC_DIR, 'admin.html'));
  }
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return sendJson(res, 400, { ok: false, msg: 'bad path' }); }
  if (rel.includes('\0')) return sendJson(res, 400, { ok: false, msg: 'bad path' });
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) return sendJson(res, 403, { ok: false, msg: 'forbidden' });
  // 不暴露隐藏文件（.git、.env 之类）
  if (path.relative(PUBLIC_DIR, filePath).split(path.sep).some((seg) => seg.startsWith('.'))) {
    return sendJson(res, 404, { ok: false, msg: 'not found' });
  }
  sendFile(req, res, filePath);
}

/* ---------------- 管理端数据视图 ---------------- */
function adminUserView(u) {
  const pu = publicUser(u);
  pu.online = isUserOnline(u.id);
  pu.messageCount = db.messages.reduce((n, m) => n + (m.userId === u.id ? 1 : 0), 0);
  return pu;
}

function isUserOnline(userId) {
  const c = clients.get(userId);
  return !!(c && c.conns.size > 0);
}

function parseDurationMinutes(b) {
  if (b.permanent === true) return 0;
  const raw = b.minutes != null ? b.minutes : (b.days != null ? Number(b.days) * 1440 : NaN);
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return NaN;
  if (n === 0) return 0; // 永久
  if (n > 10 * 365 * 1440) return 10 * 365 * 1440;
  return Math.max(1, Math.round(n));
}

function reasonText(raw, fallback) {
  return oneLine(clean(raw, 120)) || fallback;
}

/* ---------------- API 路由 ---------------- */
async function handleApi(req, res, url) {
  const p = url.pathname;
  const m = req.method;

  if (m === 'OPTIONS') {
    const origin = String(req.headers.origin || '');
    if (origin && !originAllowed(origin)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', ...COMMON_SEC_HEADERS });
      return res.end('origin not allowed');
    }
    res.writeHead(204, { 'Content-Length': '0', ...(res._cors || { Vary: 'Origin' }) });
    return res.end();
  }

  // 不在白名单里的网页来源（Origin）一律拒绝，防止别的网站拿用户 token 调用接口
  const origin = String(req.headers.origin || '');
  if (origin && !originAllowed(origin)) {
    return sendJson(res, 403, { ok: false, code: 'BAD_ORIGIN', msg: '来源不被允许' });
  }

  const ip = clientIp(req);
  if (hitApiLimit(ip)) return sendJson(res, 429, { ok: false, msg: '请求太频繁了，稍后再试' });

  /* ================= 公共 ================= */
  if (m === 'GET' && p === '/api/health') {
    return sendJson(res, 200, { ok: true, version: VERSION, at: Date.now() });
  }

  /* ================= 账号 ================= */
  if (m === 'POST' && p === '/api/auth/register') {
    if (hitRegisterLimit(ip)) { req.resume(); return sendJson(res, 429, { ok: false, msg: '注册太频繁了，请过一会儿再试' }); }
    if (db.settings.allowRegister === false && db.users.length > 0) {
      req.resume();
      return sendJson(res, 403, { ok: false, code: 'REGISTER_CLOSED', msg: '管理员暂时关闭了新用户注册' });
    }
    const b = await readBody(req);
    const uv = validateUsername(b.username);
    if (uv.error) return sendJson(res, 400, { ok: false, msg: uv.error });
    if (findUserByUsername(uv.username)) return sendJson(res, 409, { ok: false, msg: '这个用户名已经被注册了' });
    const pv = validatePassword(b.password);
    if (pv.error) return sendJson(res, 400, { ok: false, msg: pv.error });
    const nickname = oneLine(clean(b.nickname || b.username, MAX_NAME)).slice(0, MAX_NAME);
    if (!nickname) return sendJson(res, 400, { ok: false, msg: '昵称不能为空' });

    const firstAdmin = db.users.length === 0;
    const user = makeUser({ username: uv.username, nickname, password: pv.password, role: firstAdmin ? 'admin' : 'user' });
    user.lastLoginAt = Date.now();
    user.lastSeenAt = user.lastLoginAt;
    user.lastIp = ip;
    db.users.push(user);
    const { token } = createSession(user.id, req);
    saveDbNow();
    return sendJson(res, 200, { ok: true, token, user: publicUser(user), firstAdmin, settings: publicSettings() });
  }

  if (m === 'POST' && p === '/api/auth/login') {
    if (hitWindow(loginIpHits, ip, LOGIN_IP_WINDOW, LOGIN_IP_MAX)) {
      req.resume();
      return sendJson(res, 429, { ok: false, msg: '登录尝试太频繁了，请 10 分钟后再试' });
    }
    const b = await readBody(req);
    const username = clean(b.username, 24);
    const password = typeof b.password === 'string' ? b.password : '';
    if (!username || !password) return sendJson(res, 400, { ok: false, msg: '请输入用户名和密码' });
    const userKey = username.toLowerCase();
    if (loginLocked(userKey)) {
      return sendJson(res, 429, { ok: false, msg: '密码错误次数太多，账号已临时锁定，请 15 分钟后再试' });
    }
    const user = findUserByUsername(username);
    // 账号不存在也做一次同成本的哈希校验，避免通过响应快慢判断用户名是否存在
    const passOk = user ? verifyPassword(password, user.passHash) : (verifyPassword(password, DUMMY_HASH), false);
    if (!user || !passOk) {
      recordLoginFail(userKey);
      return sendJson(res, 401, { ok: false, code: 'BAD_CREDENTIALS', msg: '用户名或密码不对' });
    }
    clearLoginFail(userKey);
    expireModeration(user);
    if (user.ban) {
      return sendJson(res, 403, {
        ok: false, code: 'BANNED',
        msg: '账号已被封禁：' + banText(user.ban) + (user.ban.reason ? '，原因：' + user.ban.reason : ''),
        ban: user.ban,
      });
    }
    const now = Date.now();
    user.lastLoginAt = now;
    user.lastSeenAt = now;
    user.lastIp = ip;
    const { token } = createSession(user.id, req);
    if (user.role === 'admin') {
      addAudit(user, 'admin.login', 'user', user.id, user.nickname, '管理员登录后台（IP ' + ip + '）');
    }
    saveDbNow();
    return sendJson(res, 200, { ok: true, token, user: publicUser(user), settings: publicSettings() });
  }

  if (m === 'POST' && p === '/api/auth/logout') {
    const a = authOf(req, url);
    if (a.error) return sendJson(res, 200, { ok: true }); // 已失效也算退出成功
    delete db.sessions[a.tokenKey];
    saveDb();
    closeSessionConns(a.tokenKey);
    return sendJson(res, 200, { ok: true });
  }

  if (m === 'GET' && p === '/api/auth/me') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    return sendJson(res, 200, { ok: true, user: publicUser(a.user), settings: publicSettings() });
  }

  if ((m === 'POST' || m === 'PATCH') && (p === '/api/auth/profile' || p === '/api/me')) {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const b = await readBody(req);
    const nickname = oneLine(clean(b.nickname != null ? b.nickname : b.name, MAX_NAME)).slice(0, MAX_NAME);
    if (!nickname) return sendJson(res, 400, { ok: false, msg: '昵称不能为空' });
    a.user.nickname = nickname;
    saveDb();
    broadcastPresence();
    sendToUser(a.user.id, 'me:update', { user: publicUser(a.user), settings: publicSettings() });
    return sendJson(res, 200, { ok: true, user: publicUser(a.user) });
  }

  if (m === 'POST' && p === '/api/auth/password') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const b = await readBody(req);
    if (!verifyPassword(String(b.oldPassword || ''), a.user.passHash)) {
      return sendJson(res, 403, { ok: false, msg: '原密码不对' });
    }
    const pv = validatePassword(b.newPassword);
    if (pv.error) return sendJson(res, 400, { ok: false, msg: pv.error });
    if (verifyPassword(pv.password, a.user.passHash)) return sendJson(res, 400, { ok: false, msg: '新密码不能和原密码一样' });
    a.user.passHash = hashPassword(pv.password);
    revokeUserSessions(a.user.id, a.tokenKey);
    saveDbNow();
    closeConns((uid, conn) => uid === a.user.id && conn.tokenKey !== a.tokenKey, 'kicked', { reason: '密码已修改，请重新登录' });
    return sendJson(res, 200, { ok: true });
  }

  /* ================= 聊天数据 ================= */
  if (m === 'GET' && p === '/api/bootstrap') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    return sendJson(res, 200, {
      ok: true,
      rooms: db.rooms.map(roomPublic),
      online: onlineList(),
      user: publicUser(a.user),
      settings: publicSettings(),
      serverTime: Date.now(),
    });
  }

  // SSE 实时事件流：token 只放在 Authorization 请求头里（fetch 流式读取），不再放 URL
  if (m === 'GET' && p === '/api/events') {
    const a = authOf(req, url);
    if (a.error) return sendJson(res, a.error[0], a.error[1]);
    const existing = clients.get(a.user.id);
    if (existing && existing.conns.size >= MAX_SSE_PER_USER) {
      return sendJson(res, 429, { ok: false, code: 'TOO_MANY_CONNS', msg: '同时在线的连接太多了，请关掉其他页面再试' });
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...COMMON_SEC_HEADERS,
      ...(res._cors || { Vary: 'Origin' }),
    });
    res.write('retry: 2000\n\n');

    const c = clientOf(a.user.id);
    const conn = { res, tokenKey: a.tokenKey };
    c.conns.add(conn);
    res.write(sseFrame('me:update', { user: publicUser(a.user), settings: publicSettings() }));
    broadcastPresence();

    const cleanup = () => {
      const cc = clients.get(a.user.id);
      if (!cc) return;
      cc.conns.delete(conn);
      if (cc.conns.size === 0) {
        if (cc.typingRoom) {
          const roomId = cc.typingRoom;
          cc.typingRoom = null;
          if (cc.typingTimer) { clearTimeout(cc.typingTimer); cc.typingTimer = 0; }
          broadcast('typing', { roomId, userId: a.user.id, name: a.user.nickname, typing: false });
        }
        clients.delete(a.user.id);
      }
      broadcastPresence();
    };
    req.on('close', cleanup);
    return;
  }

  if (m === 'GET' && p === '/api/rooms') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    return sendJson(res, 200, { ok: true, rooms: db.rooms.map(roomPublic) });
  }

  if (m === 'POST' && p === '/api/rooms') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    if (db.settings.readOnly && a.user.role !== 'admin') {
      return sendJson(res, 403, { ok: false, code: 'READONLY', msg: '全站维护中，暂时不能新建房间' });
    }
    if (a.user.mute) {
      return sendJson(res, 403, { ok: false, code: 'MUTED', msg: '你已被禁言，暂时不能新建房间', mute: a.user.mute });
    }
    const b = await readBody(req);
    const name = clean(b.roomName, MAX_ROOM_NAME);
    const topic = clean(b.topic, MAX_TOPIC);
    if (!name) return sendJson(res, 400, { ok: false, msg: '请输入房间名称' });
    if (db.rooms.some((r) => r.name === name)) return sendJson(res, 409, { ok: false, msg: '已经有同名房间了，换一个吧' });
    if (db.rooms.length >= 60) return sendJson(res, 400, { ok: false, msg: '房间太多了，先删几个吧' });
    const room = { id: rid('r'), name, topic, createdAt: Date.now(), createdBy: a.user.id };
    db.rooms.push(room);
    saveDb();
    const pub = roomPublic(room);
    broadcast('room', { room: pub });
    return sendJson(res, 200, { ok: true, room: pub });
  }

  let mm = p.match(/^\/api\/rooms\/([A-Za-z0-9_\-]+)\/messages$/);
  if (mm) {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const room = roomById(mm[1]);
    if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });

    if (m === 'GET') {
      const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get('limit') || '300', 10) || 300));
      const all = db.messages.filter((x) => x.roomId === room.id);
      const list = all.slice(-limit);
      return sendJson(res, 200, { ok: true, room: roomPublic(room), messages: list, total: all.length });
    }

    if (m === 'POST') {
      if (db.settings.readOnly && a.user.role !== 'admin') {
        return sendJson(res, 403, { ok: false, code: 'READONLY', msg: '全站维护中，暂时不能发言' });
      }
      if (a.user.mute) {
        return sendJson(res, 403, {
          ok: false, code: 'MUTED',
          msg: '你已被禁言：' + muteText(a.user.mute) + (a.user.mute.reason ? '，原因：' + a.user.mute.reason : ''),
          mute: a.user.mute,
        });
      }
      const b = await readBody(req);
      const text = clean(b.text, MAX_TEXT + 1);
      if (!text) return sendJson(res, 400, { ok: false, msg: '消息不能为空' });
      if (text.length > MAX_TEXT) return sendJson(res, 400, { ok: false, msg: `消息太长啦（最多 ${MAX_TEXT} 字）` });
      if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '发得太快啦，歇两秒再发' });

      let replyTo = null;
      if (b.replyToId) {
        const src = db.messages.find((x) => x.id === b.replyToId && x.roomId === room.id);
        if (src) replyTo = { id: src.id, name: src.name, text: src.text.slice(0, 80) };
      }

      const msg = {
        id: rid('m'),
        roomId: room.id,
        seq: db.nextSeq++,
        userId: a.user.id,
        username: a.user.username,
        name: a.user.nickname,
        text,
        ts: Date.now(),
        replyTo,
      };
      db.messages.push(msg);

      const roomMsgs = db.messages.filter((x) => x.roomId === room.id);
      if (roomMsgs.length > MAX_MSGS_PER_ROOM) {
        const drop = new Set(roomMsgs.slice(0, roomMsgs.length - MAX_MSGS_PER_ROOM).map((x) => x.id));
        db.messages = db.messages.filter((x) => !drop.has(x.id));
      }
      saveDb();

      const c = clients.get(a.user.id);
      if (c && c.typingRoom) {
        c.typingRoom = null;
        if (c.typingTimer) { clearTimeout(c.typingTimer); c.typingTimer = 0; }
        broadcast('typing', { roomId: room.id, userId: a.user.id, name: a.user.nickname, typing: false });
      }

      broadcast('message', { roomId: room.id, message: msg });
      return sendJson(res, 200, { ok: true, message: msg });
    }
  }

  // 删除消息（自己的，或管理员）
  let md = p.match(/^\/api\/messages\/([A-Za-z0-9_\-]+)$/);
  if (md && m === 'DELETE') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const idx = db.messages.findIndex((x) => x.id === md[1]);
    if (idx < 0) return sendJson(res, 404, { ok: false, msg: '消息不存在' });
    const msg = db.messages[idx];
    const isAdmin = a.user.role === 'admin';
    if (msg.userId !== a.user.id && !isAdmin) return sendJson(res, 403, { ok: false, msg: '只能删除自己的消息' });
    db.messages.splice(idx, 1);
    saveDb();
    if (isAdmin && msg.userId !== a.user.id) {
      addAudit(a.user, 'message.delete', 'message', msg.id, msg.name, '删除消息：' + msg.text.slice(0, 80));
      saveDb();
    }
    broadcast('message:delete', { roomId: msg.roomId, id: msg.id });
    return sendJson(res, 200, { ok: true });
  }

  if (m === 'POST' && p === '/api/typing') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    if (db.settings.readOnly && a.user.role !== 'admin') return sendJson(res, 200, { ok: true });
    if (a.user.mute) return sendJson(res, 200, { ok: true });
    const b = await readBody(req);
    const roomId = clean(b.roomId, 64);
    const c = clientOf(a.user.id);
    if (c.typingTimer) { clearTimeout(c.typingTimer); c.typingTimer = 0; }
    if (b.typing && roomId && roomById(roomId)) {
      c.typingRoom = roomId;
      broadcast('typing', { roomId, userId: a.user.id, name: a.user.nickname, typing: true });
      c.typingTimer = setTimeout(() => {
        c.typingTimer = 0;
        if (c.typingRoom === roomId) {
          c.typingRoom = null;
          broadcast('typing', { roomId, userId: a.user.id, name: a.user.nickname, typing: false });
        }
      }, 6000);
    } else {
      const prev = c.typingRoom;
      c.typingRoom = null;
      if (prev) broadcast('typing', { roomId: prev, userId: a.user.id, name: a.user.nickname, typing: false });
    }
    return sendJson(res, 200, { ok: true });
  }

  /* ================= 管理后台 API ================= */
  if (p.startsWith('/api/admin/')) {
    const a = requireAdmin(req, res, url);
    if (!a) return;
    const admin = a.user;

    if (m === 'GET' && p === '/api/admin/overview') {
      const now = Date.now();
      const dayStart = new Date().setHours(0, 0, 0, 0);
      const users = db.users.map((u) => { expireModeration(u, now); return u; });
      return sendJson(res, 200, {
        ok: true,
        stats: {
          users: users.length,
          admins: users.filter((u) => u.role === 'admin').length,
          online: onlineList().length,
          banned: users.filter((u) => !!u.ban).length,
          muted: users.filter((u) => !!u.mute).length,
          rooms: db.rooms.length,
          messages: db.messages.length,
          messagesToday: db.messages.filter((x) => x.ts >= dayStart).length,
          newUsersToday: users.filter((u) => (u.createdAt || 0) >= dayStart).length,
        },
        recentUsers: [...users].sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)).slice(0, 6).map(adminUserView),
        recentAudit: db.audit.slice(-8).reverse(),
        online: onlineList(),
        settings: publicSettings(),
        rooms: db.rooms.map(roomPublic),
      });
    }

    /* ---- 用户管理 ---- */
    if (m === 'GET' && p === '/api/admin/users') {
      const q = oneLine(url.searchParams.get('q') || '').toLowerCase();
      const filter = String(url.searchParams.get('filter') || 'all');
      const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get('limit') || '200', 10) || 200));
      let list = [...db.users].sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
      list.forEach((u) => expireModeration(u));
      if (q) list = list.filter((u) => [u.username, u.nickname, u.id].some((v) => String(v || '').toLowerCase().includes(q)));
      if (filter === 'banned') list = list.filter((u) => !!u.ban);
      else if (filter === 'muted') list = list.filter((u) => !!u.mute);
      else if (filter === 'admin') list = list.filter((u) => u.role === 'admin');
      else if (filter === 'online') list = list.filter((u) => isUserOnline(u.id));
      const total = list.length;
      list = list.slice(0, limit);
      return sendJson(res, 200, { ok: true, total, users: list.map(adminUserView) });
    }

    if (m === 'POST' && p === '/api/admin/users') {
      const b = await readBody(req);
      const uv = validateUsername(b.username);
      if (uv.error) return sendJson(res, 400, { ok: false, msg: uv.error });
      if (findUserByUsername(uv.username)) return sendJson(res, 409, { ok: false, msg: '这个用户名已经存在' });
      const pv = validatePassword(b.password);
      if (pv.error) return sendJson(res, 400, { ok: false, msg: pv.error });
      const nickname = oneLine(clean(b.nickname || uv.username, MAX_NAME)).slice(0, MAX_NAME) || uv.username;
      const user = makeUser({ username: uv.username, nickname, password: pv.password, role: b.role === 'admin' ? 'admin' : 'user' });
      db.users.push(user);
      addAudit(admin, 'user.create', 'user', user.id, user.nickname, '新建账号 @' + user.username + '（' + (user.role === 'admin' ? '管理员' : '普通用户') + '）');
      saveDbNow();
      return sendJson(res, 200, { ok: true, user: adminUserView(user) });
    }

    let um = p.match(/^\/api\/admin\/users\/([A-Za-z0-9_\-]+)(?:\/(ban|unban|mute|unmute|role|kick|reset-password))?$/);
    if (um) {
      const target = findUserById(um[1]);
      if (!target) return sendJson(res, 404, { ok: false, msg: '用户不存在' });
      const action = um[2] || '';

      if (m === 'DELETE' && !action) {
        if (target.id === admin.id) return sendJson(res, 400, { ok: false, msg: '不能删除当前登录的管理员自己' });
        if (target.role === 'admin') return sendJson(res, 400, { ok: false, msg: '请先取消该用户的管理员身份' });
        db.users = db.users.filter((u) => u.id !== target.id);
        revokeUserSessions(target.id);
        addAudit(admin, 'user.delete', 'user', target.id, target.nickname, '删除账号 @' + target.username + '（聊天记录保留）');
        saveDbNow();
        kickOnlineUser(target.id, 'kicked', { reason: '账号已被管理员删除' });
        return sendJson(res, 200, { ok: true });
      }

      if (m === 'POST' && action === 'ban') {
        if (target.id === admin.id) return sendJson(res, 400, { ok: false, msg: '不能封禁自己' });
        if (target.role === 'admin') return sendJson(res, 400, { ok: false, msg: '不能封禁管理员，请先取消其管理员身份' });
        const b = await readBody(req);
        const minutes = parseDurationMinutes(b);
        if (!Number.isFinite(minutes)) return sendJson(res, 400, { ok: false, msg: '封禁时长不正确' });
        const until = minutes === 0 ? 0 : Date.now() + minutes * 60000;
        const reason = reasonText(b.reason, '违反社区规范');
        target.ban = { until, reason, by: admin.id, at: Date.now() };
        revokeUserSessions(target.id);
        addAudit(admin, 'user.ban', 'user', target.id, target.nickname, '封禁 ' + banText(target.ban) + '，原因：' + reason);
        saveDbNow();
        kickOnlineUser(target.id, 'banned', { ban: target.ban, msg: '账号已被封禁：' + banText(target.ban) + '，原因：' + reason });
        return sendJson(res, 200, { ok: true, user: adminUserView(target) });
      }

      if (m === 'POST' && action === 'unban') {
        target.ban = null;
        addAudit(admin, 'user.unban', 'user', target.id, target.nickname, '解除封禁');
        saveDbNow();
        return sendJson(res, 200, { ok: true, user: adminUserView(target) });
      }

      if (m === 'POST' && action === 'mute') {
        if (target.id === admin.id) return sendJson(res, 400, { ok: false, msg: '不能禁言自己' });
        if (target.role === 'admin') return sendJson(res, 400, { ok: false, msg: '不能禁言管理员，请先取消其管理员身份' });
        const b = await readBody(req);
        const minutes = parseDurationMinutes(b);
        if (!Number.isFinite(minutes)) return sendJson(res, 400, { ok: false, msg: '禁言时长不正确' });
        const until = minutes === 0 ? 0 : Date.now() + minutes * 60000;
        const reason = reasonText(b.reason, '违反社区规范');
        target.mute = { until, reason, by: admin.id, at: Date.now() };
        addAudit(admin, 'user.mute', 'user', target.id, target.nickname, '禁言 ' + muteText(target.mute) + '，原因：' + reason);
        saveDbNow();
        sendToUser(target.id, 'me:update', { user: publicUser(target), settings: publicSettings() });
        sendToUser(target.id, 'toast', { text: '你已被禁言：' + muteText(target.mute) });
        return sendJson(res, 200, { ok: true, user: adminUserView(target) });
      }

      if (m === 'POST' && action === 'unmute') {
        target.mute = null;
        addAudit(admin, 'user.unmute', 'user', target.id, target.nickname, '解除禁言');
        saveDbNow();
        sendToUser(target.id, 'me:update', { user: publicUser(target), settings: publicSettings() });
        sendToUser(target.id, 'toast', { text: '管理员已解除你的禁言' });
        return sendJson(res, 200, { ok: true, user: adminUserView(target) });
      }

      if (m === 'POST' && action === 'role') {
        const b = await readBody(req);
        const role = b.role === 'admin' ? 'admin' : 'user';
        if (target.id === admin.id) return sendJson(res, 400, { ok: false, msg: '不能修改自己的管理员身份' });
        if (target.role === 'admin' && role === 'user' && db.users.filter((u) => u.role === 'admin').length <= 1) {
          return sendJson(res, 400, { ok: false, msg: '至少要保留一个管理员' });
        }
        if (target.role !== role) {
          target.role = role;
          addAudit(admin, 'user.role', 'user', target.id, target.nickname, role === 'admin' ? '设为管理员' : '取消管理员身份');
          saveDbNow();
          sendToUser(target.id, 'me:update', { user: publicUser(target), settings: publicSettings() });
        }
        return sendJson(res, 200, { ok: true, user: adminUserView(target) });
      }

      if (m === 'POST' && action === 'kick') {
        if (target.id === admin.id) return sendJson(res, 400, { ok: false, msg: '不能把自己踢下线' });
        revokeUserSessions(target.id);
        addAudit(admin, 'user.kick', 'user', target.id, target.nickname, '强制下线（清空登录状态）');
        saveDbNow();
        kickOnlineUser(target.id, 'kicked', { reason: '管理员已将你强制下线，请重新登录' });
        return sendJson(res, 200, { ok: true });
      }

      if (m === 'POST' && action === 'reset-password') {
        const b = await readBody(req);
        const pv = validatePassword(b.newPassword);
        if (pv.error) return sendJson(res, 400, { ok: false, msg: pv.error });
        target.passHash = hashPassword(pv.password);
        revokeUserSessions(target.id);
        addAudit(admin, 'user.reset_password', 'user', target.id, target.nickname, '重置密码并强制下线');
        saveDbNow();
        kickOnlineUser(target.id, 'kicked', { reason: '密码已被管理员重置，请用新密码重新登录' });
        return sendJson(res, 200, { ok: true });
      }
    }

    /* ---- 消息管理 ---- */
    if (m === 'GET' && p === '/api/admin/messages') {
      const q = oneLine(url.searchParams.get('q') || '').toLowerCase();
      const roomId = clean(url.searchParams.get('roomId') || '', 64);
      const userId = clean(url.searchParams.get('userId') || '', 64);
      const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get('limit') || '200', 10) || 200));
      let list = [...db.messages].sort((x, y) => (y.ts || 0) - (x.ts || 0));
      if (roomId) list = list.filter((x) => x.roomId === roomId);
      if (userId) list = list.filter((x) => x.userId === userId);
      if (q) list = list.filter((x) => [x.text, x.name, x.username, x.userId].some((v) => String(v || '').toLowerCase().includes(q)));
      const total = list.length;
      const roomMap = new Map(db.rooms.map((r) => [r.id, r.name]));
      list = list.slice(0, limit).map((x) => ({ ...x, roomName: roomMap.get(x.roomId) || '已删除房间' }));
      return sendJson(res, 200, { ok: true, total, messages: list });
    }

    let adm = p.match(/^\/api\/admin\/messages\/([A-Za-z0-9_\-]+)$/);
    if (adm && m === 'DELETE') {
      const idx = db.messages.findIndex((x) => x.id === adm[1]);
      if (idx < 0) return sendJson(res, 404, { ok: false, msg: '消息不存在' });
      const msg = db.messages[idx];
      db.messages.splice(idx, 1);
      addAudit(admin, 'message.delete', 'message', msg.id, msg.name, '在「' + ((roomById(msg.roomId) || {}).name || '未知房间') + '」删除消息：' + msg.text.slice(0, 80));
      saveDbNow();
      broadcast('message:delete', { roomId: msg.roomId, id: msg.id });
      return sendJson(res, 200, { ok: true });
    }

    /* ---- 房间管理 ---- */
    if (m === 'GET' && p === '/api/admin/rooms') {
      const rooms = db.rooms.map((r) => {
        const count = db.messages.reduce((n, x) => n + (x.roomId === r.id ? 1 : 0), 0);
        return { ...roomPublic(r), messageCount: count };
      });
      return sendJson(res, 200, { ok: true, rooms });
    }

    if (m === 'POST' && p === '/api/admin/rooms') {
      const b = await readBody(req);
      const name = clean(b.roomName != null ? b.roomName : b.name, MAX_ROOM_NAME);
      const topic = clean(b.topic, MAX_TOPIC);
      if (!name) return sendJson(res, 400, { ok: false, msg: '请输入房间名称' });
      if (db.rooms.some((r) => r.name === name)) return sendJson(res, 409, { ok: false, msg: '已经有同名房间了' });
      if (db.rooms.length >= 60) return sendJson(res, 400, { ok: false, msg: '房间数量已达上限（60）' });
      const room = { id: rid('r'), name, topic, createdAt: Date.now(), createdBy: admin.id };
      db.rooms.push(room);
      addAudit(admin, 'room.create', 'room', room.id, room.name, '新建房间「' + room.name + '」');
      saveDbNow();
      const pub = roomPublic(room);
      broadcast('room', { room: pub });
      return sendJson(res, 200, { ok: true, room: pub });
    }

    let rm = p.match(/^\/api\/admin\/rooms\/([A-Za-z0-9_\-]+)(?:\/(purge))?$/);
    if (rm) {
      const room = roomById(rm[1]);
      if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
      const sub = rm[2] || '';

      if (m === 'POST' && sub === 'purge') {
        const before = db.messages.length;
        db.messages = db.messages.filter((x) => x.roomId !== room.id);
        const removed = before - db.messages.length;
        addAudit(admin, 'room.purge', 'room', room.id, room.name, '清空房间「' + room.name + '」的 ' + removed + ' 条消息');
        saveDbNow();
        broadcast('room:purged', { roomId: room.id, room: roomPublic(room) });
        return sendJson(res, 200, { ok: true, removed });
      }

      if (m === 'PATCH' && !sub) {
        const b = await readBody(req);
        const name = clean(b.roomName != null ? b.roomName : b.name, MAX_ROOM_NAME);
        const topic = clean(b.topic, MAX_TOPIC);
        if (!name) return sendJson(res, 400, { ok: false, msg: '房间名称不能为空' });
        if (db.rooms.some((r) => r.id !== room.id && r.name === name)) return sendJson(res, 409, { ok: false, msg: '已经有同名房间了' });
        room.name = name;
        room.topic = topic;
        addAudit(admin, 'room.update', 'room', room.id, room.name, '修改房间为「' + room.name + '」' + (topic ? '，话题：' + topic : ''));
        saveDbNow();
        const pub = roomPublic(room);
        broadcast('room:update', { room: pub });
        return sendJson(res, 200, { ok: true, room: pub });
      }

      if (m === 'DELETE' && !sub) {
        if (db.rooms.length <= 1) return sendJson(res, 400, { ok: false, msg: '至少要保留一个房间' });
        db.rooms = db.rooms.filter((r) => r.id !== room.id);
        db.messages = db.messages.filter((x) => x.roomId !== room.id);
        addAudit(admin, 'room.delete', 'room', room.id, room.name, '删除房间「' + room.name + '」及其全部消息');
        saveDbNow();
        broadcast('room:delete', { roomId: room.id });
        return sendJson(res, 200, { ok: true });
      }
    }

    /* ---- 全站设置 ---- */
    if (m === 'GET' && p === '/api/admin/settings') {
      return sendJson(res, 200, { ok: true, settings: publicSettings() });
    }

    if ((m === 'PUT' || m === 'POST') && p === '/api/admin/settings') {
      const b = await readBody(req);
      const before = publicSettings();
      const next = {
        announcement: b.announcement != null ? clean(b.announcement, MAX_ANNOUNCEMENT) : before.announcement,
        allowRegister: b.allowRegister != null ? !!b.allowRegister : before.allowRegister,
        readOnly: b.readOnly != null ? !!b.readOnly : before.readOnly,
      };
      if (next.allowRegister === false && db.users.length === 0) next.allowRegister = true;
      db.settings = Object.assign({}, db.settings, next);
      const diffs = [];
      if (next.announcement !== before.announcement) diffs.push('公告：' + (next.announcement ? next.announcement.slice(0, 50) : '（清空）'));
      if (next.allowRegister !== before.allowRegister) diffs.push('注册：' + (next.allowRegister ? '开启' : '关闭'));
      if (next.readOnly !== before.readOnly) diffs.push('全站只读：' + (next.readOnly ? '开启' : '关闭'));
      if (diffs.length) addAudit(admin, 'settings.update', 'settings', 'global', '全站设置', diffs.join('；'));
      saveDbNow();
      const settings = publicSettings();
      broadcast('settings', { settings });
      return sendJson(res, 200, { ok: true, settings });
    }

    /* ---- 操作日志 ---- */
    if (m === 'GET' && p === '/api/admin/audit') {
      const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get('limit') || '200', 10) || 200));
      return sendJson(res, 200, { ok: true, total: db.audit.length, logs: db.audit.slice(-limit).reverse() });
    }

    return sendJson(res, 404, { ok: false, msg: 'not found' });
  }

  return sendJson(res, 404, { ok: false, msg: 'not found' });
}

/* ---------------- HTTP 服务器 ---------------- */
const server = http.createServer(async (req, res) => {
  const origin = String(req.headers.origin || '');
  if (origin) res._cors = corsHeadersFor(req);

  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return sendJson(res, 400, { ok: false, msg: 'bad url' }); }

  if (url.pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, url);
    } catch (e) {
      const code = e && [400, 413, 415].includes(e.code) ? e.code : 500;
      if (code === 500) console.error('[api] 出错：', e && e.stack ? e.stack : e);
      const msg = code === 500 ? '服务器开小差了' : (e.message || '请求有误');
      if (!res.headersSent) sendJson(res, code, { ok: false, msg });
      else try { res.end(); } catch {}
    }
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false, msg: 'method not allowed' });
  serveStatic(req, res, url.pathname);
});

// 防慢速请求 / 超大请求头拖垮服务器
server.headersTimeout = 20000;
server.requestTimeout = 30000;
server.keepAliveTimeout = 65000;
server.maxHeadersCount = 100;
server.on('clientError', (err, socket) => {
  if (socket && socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
});
process.on('unhandledRejection', (e) => { console.error('[unhandledRejection]', e); });

server.listen(PORT, HOST, () => {
  console.log(`聊会儿 v${VERSION} 已启动： http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}  （同时支持 /love ，管理后台 /admin）`);
  console.log(`数据文件：${DB_FILE}`);
});

function shutdown() {
  try { saveDbNow(); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);