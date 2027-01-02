#!/usr/bin/env node
/* ============================================================
   昕屿 · 服务端 v2.5（零依赖 Node，Node 18+）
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
const zlib = require('node:zlib');
const initGames = require('./games');
const initVoice = require('./voice');
const initListen = require('./listen');
const initPoints = require('./points');
const initDress = require('./dress');
const initNotify = require('./notify');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DEFAULT_ADMIN_PATH = '/xinyu-hq-7q4m9k2f8s3';
function normalizeAdminPath(raw) {
  const v = String(raw || '').trim().replace(/\/+$/, '');
  if (!/^\/[A-Za-z0-9_-]{6,64}$/.test(v)) return DEFAULT_ADMIN_PATH;
  if (v === '/admin' || v === '/love' || v === '/api') return DEFAULT_ADMIN_PATH;
  return v;
}
const ADMIN_PATH = normalizeAdminPath(process.env.ADMIN_PATH || DEFAULT_ADMIN_PATH);
const TOTP_ISSUER = 'XIN ISLE';
const totpSetupChallenges = new Map();
const DB_FILE = path.join(DATA_DIR, 'db.json');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

const VERSION = '4.6.18';
const MAX_BODY = 64 * 1024;
const MAX_FAVORITES = 100;
const RECALL_WINDOW_MS = 2 * 60 * 1000;
const MAX_TEXT = 2000;
const MAX_NAME = 16;
const MAX_ROOM_NAME = 20;
const MAX_TOPIC = 40;
const MAX_MSGS_PER_ROOM = 2000;
const RETENTION_HOURS = Math.min(720, Math.max(1, Number(process.env.MESSAGE_RETENTION_HOURS) || 48));
const MESSAGE_RETENTION_MS = RETENTION_HOURS * 3600 * 1000;
const MAX_UPLOAD_IMAGE = 4 * 1024 * 1024;
const MAX_UPLOAD_VIDEO = 10 * 1024 * 1024;
const MAX_UPLOAD_AUDIO = 2 * 1024 * 1024;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_VIDEO;
const MAX_ANNOUNCEMENT = 300;
const MAX_LOBBY_BANNER = 120;
const MAX_BOTTLE_TEXT = 300;
const MAX_BOTTLE_REPLY = 200;
const MAX_BOTTLES_PER_USER = 20;
const MAX_BOTTLE_REPLIES = 60;
const MAX_DM_TEXT = 1000;
const MAX_DMS = 6000;
const MAX_GROUPS_PER_USER = 5;
const MAX_GROUPS = 150;
const MAX_GROUP_MEMBERS = 100;
const MAX_GROUP_MSGS = 6000;
const MAX_GROUP_TEXT = 1000;
const MAX_ROOMS_PER_USER = 3;
const MAX_AI_FRIENDS = 10;
const MAX_AI_IN_GROUP = 3;
const MAX_AI_IN_ROOM = 3;
const MAX_AI_TEXT = 2000;
const MAX_AI_PERSONA = 4000;
const BOTTLE_MOODS = ['日常', '开心', '难过', '失眠', '想聊天', '求祝福'];
const BOTTLE_TTL_DAYS = [1, 3, 7, 0];
/* ---- v4.3.0（V4-6）动态广场：只存在 24 小时的图文流 ---- */
const PLAZA_TTL_MS = Math.max(1000, Number(process.env.LH_PLAZA_TTL_MS) || 24 * 3600 * 1000); // 动态只留 24 小时（探针可用 LH_PLAZA_TTL_MS 缩短）
const MAX_PLAZA_TEXT = 200;
const MAX_PLAZA_COMMENT = 120;
const MAX_PLAZA_PER_USER = 10;
const MAX_PLAZA_COMMENTS = 60;
const MAX_PLAZA_FEED = 60;
const MAX_PLAZA_IMAGE_BYTES = 300 * 1024;
const PLAZA_KEEP_STORED = 400;
const MAX_FRIEND_REQUESTS = 20;
const SESSION_TTL = 180 * 24 * 60 * 60 * 1000; // 普通用户登录状态最多保持 180 天
const USER_IDLE_MS = 90 * 24 * 60 * 60 * 1000; // 普通用户 90 天不用自动过期
const ADMIN_SESSION_TTL = 180 * 24 * 60 * 60 * 1000; // 管理员登录状态最多 180 天
const ADMIN_IDLE_MS = Math.max(1000, Number(process.env.ADMIN_IDLE_MS) || 90 * 24 * 60 * 60 * 1000); // 管理员 90 天不操作自动过期（可用环境变量收紧）
const ADMIN_SUDO_MS = Math.max(1000, Number(process.env.ADMIN_SUDO_MS) || 10 * 60 * 1000); // 敏感操作需 10 分钟内输过密码
const MAX_SESSIONS_PER_USER = 10;            // 每个账号最多同时保留 10 个登录态
const MAX_ADMIN_SESSIONS = 5;                // 管理员账号最多同时保留 5 个登录态
const MAX_SSE_PER_USER = 5;                  // 每个账号最多 5 条实时连接
const USERNAME_RE = /^[A-Za-z0-9_\u4e00-\u9fa5]{2,20}$/;
const IS_PROD = process.env.NODE_ENV === 'production' || !!process.env.RAILWAY_PUBLIC_DOMAIN || process.env.RAILWAY_ENVIRONMENT;
const HTTPS_PUBLIC_ORIGIN = /(^|,)\s*https:\/\//i.test(String(process.env.PUBLIC_ORIGINS || ''));
const COOKIE_SECURE = (IS_PROD || HTTPS_PUBLIC_ORIGIN) && process.env.LH_INSECURE_COOKIE !== '1';
const SID_COOKIE = COOKIE_SECURE ? '__Host-lh_sid' : 'lh_sid';
const ADMIN_SETUP_KEY = String(process.env.ADMIN_SETUP_KEY || '').trim();
const DB_VERSION = 3;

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
  lobbyBanner: '',
  allowRegister: true,
  readOnly: false,
};

function makeFreshDb() {
  const now = Date.now();
  return {
    version: DB_VERSION,
    securityRev: 1,
    rooms: SEED_ROOMS.map((r, i) => ({ ...r, createdAt: now + i })),
    messages: [],
    nextSeq: 1,
    users: [],
    sessions: {},
    audit: [],
    bottles: [],
    plaza: [],
    dms: [],
    groups: [],
    groupMsgs: [],
    aiFriends: [],
    friendRequests: [],
    friendships: [],
    settings: { ...DEFAULT_SETTINGS },
    reports: [],
    aiReview: {},
    aiWatchToken: '',
    dailyCards: {},
    moods: {},
    moodPicks: {},
    timedLetters: [],
    lighthouse: { date: '', pairs: {}, messages: [] },
    reminders: [],
    diaries: {},
    songGuess: {},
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
    if (!Array.isArray(d.bottles)) d.bottles = [];
    if (!Array.isArray(d.plaza)) d.plaza = [];
    if (!Array.isArray(d.dms)) d.dms = [];
    d.dms = d.dms.filter((m) => m && typeof m === 'object' && m.id && m.fromId && m.toId);
    if (!Array.isArray(d.friendRequests)) d.friendRequests = [];
    if (!Array.isArray(d.friendships)) d.friendships = [];
    if (!Array.isArray(d.groups)) d.groups = [];
    d.groups = d.groups.filter((g) => g && typeof g === 'object' && g.id && Array.isArray(g.members));
    for (const g of d.groups) { if (!Array.isArray(g.members)) g.members = []; if (!g.readAt || typeof g.readAt !== 'object' || Array.isArray(g.readAt)) g.readAt = {}; if (typeof g.name !== 'string') g.name = '群聊'; }
    if (!Array.isArray(d.groupMsgs)) d.groupMsgs = [];
    d.groupMsgs = d.groupMsgs.filter((x) => x && typeof x === 'object' && x.id && x.groupId);
    for (const g of d.groups) { if (!Array.isArray(g.aiMembers)) g.aiMembers = []; }
    if (!Array.isArray(d.aiFriends)) d.aiFriends = [];
    d.aiFriends = d.aiFriends.filter((a) => a && typeof a === 'object' && a.id && a.ownerId);
    for (const a of d.aiFriends) {
      if (!Array.isArray(a.atList)) a.atList = [];
      if (!['all', 'list', 'none'].includes(a.allowAt)) a.allowAt = 'all';
      if (!['opencode', 'custom'].includes(a.kind)) a.kind = 'opencode';
      if (typeof a.name !== 'string' || !a.name) a.name = 'OpenCode 助手';
      a.disabled = !!a.disabled; a.banned = !!a.banned;
    }
    if (!Array.isArray(d.reports)) d.reports = [];
    if (!d.dailyCards || typeof d.dailyCards !== 'object' || Array.isArray(d.dailyCards)) d.dailyCards = {};
    if (!d.moods || typeof d.moods !== 'object' || Array.isArray(d.moods)) d.moods = {};
    if (!d.moodPicks || typeof d.moodPicks !== 'object' || Array.isArray(d.moodPicks)) d.moodPicks = {};
    if (!Array.isArray(d.timedLetters)) d.timedLetters = [];
    if (!d.lighthouse || typeof d.lighthouse !== 'object' || Array.isArray(d.lighthouse)) d.lighthouse = { date: '', pairs: {}, messages: [] };
    if (!d.lighthouse.pairs || typeof d.lighthouse.pairs !== 'object') d.lighthouse.pairs = {};
    if (!Array.isArray(d.lighthouse.messages)) d.lighthouse.messages = [];
    if (!Array.isArray(d.reminders)) d.reminders = [];
    if (!d.diaries || typeof d.diaries !== 'object' || Array.isArray(d.diaries)) d.diaries = {};
    if (!d.songGuess || typeof d.songGuess !== 'object' || Array.isArray(d.songGuess)) d.songGuess = {};
    for (const r of d.rooms) { if (r && typeof r === 'object') { if (!Array.isArray(r.aiMembers)) r.aiMembers = []; if (!Array.isArray(r.memories)) r.memories = []; if (!Array.isArray(r.admins)) r.admins = []; if (typeof r.announcement !== 'string') r.announcement = ''; if (!r.muted || typeof r.muted !== 'object' || Array.isArray(r.muted)) r.muted = {}; } }
    if (!d.aiReview || typeof d.aiReview !== 'object' || Array.isArray(d.aiReview)) d.aiReview = {};
    if (typeof d.aiWatchToken !== 'string') d.aiWatchToken = '';
    d.bottles = d.bottles.filter((b) => b && typeof b === 'object' && b.id && b.userId);
    d.plaza = d.plaza.filter((x) => x && typeof x === 'object' && x.id && x.userId);
    d.friendRequests = d.friendRequests.filter((r) => r && r.id && r.fromId && r.toId && r.status === 'pending');
    d.friendships = d.friendships.filter((f) => f && f.a && f.b && f.a !== f.b);
    if (!d.sessions || typeof d.sessions !== 'object' || Array.isArray(d.sessions)) d.sessions = {};
    for (const u of d.users) {
      if (!u || typeof u !== 'object') continue;
      if (u.totp && (!u.totp.enabled || typeof u.totp.secret !== 'string' || !u.totp.secret)) u.totp = null;
      if (!Array.isArray(u.favorites)) u.favorites = [];
      if (!u.friendNotes || typeof u.friendNotes !== 'object' || Array.isArray(u.friendNotes)) u.friendNotes = {};
      if (!Array.isArray(u.blocked)) u.blocked = [];
      u.favorites = u.favorites.filter((f) => f && typeof f === 'object' && typeof f.id === 'string' && f.id && f.roomId && typeof f.ts === 'number').slice(0, MAX_FAVORITES);
    }
    // v2.5.9 安全升级：管理员会话全部重新登录，并强制绑定两步验证
    d.securityRev = Number(d.securityRev) || 0;
    if (d.securityRev < 1) {
      const adminIds = new Set(d.users.filter((u) => u && u.role === 'admin').map((u) => u.id));
      for (const [k, sess] of Object.entries(d.sessions)) {
        if (sess && adminIds.has(sess.userId)) delete d.sessions[k];
      }
      d.securityRev = 1;
    }
    if (!d.settings || typeof d.settings !== 'object' || Array.isArray(d.settings)) d.settings = {};
    // 只保留已知设置项，避免数据文件里混入奇怪字段
    const rawSettings = d.settings;
    d.settings = {
      announcement: typeof rawSettings.announcement === 'string' ? rawSettings.announcement.slice(0, MAX_ANNOUNCEMENT) : '',
      lobbyBanner: typeof rawSettings.lobbyBanner === 'string' ? rawSettings.lobbyBanner.slice(0, MAX_LOBBY_BANNER) : '',
      allowRegister: rawSettings.allowRegister !== false,
      readOnly: !!rawSettings.readOnly,
      sensitiveWords: Array.isArray(rawSettings.sensitiveWords) ? rawSettings.sensitiveWords.filter((w) => typeof w === 'string' && w.trim()).slice(0, 200) : [],
    };
    if (!Number.isFinite(d.nextSeq) || d.nextSeq < 1) d.nextSeq = d.messages.reduce((m, x) => Math.max(m, Number(x.seq) || 0), 0) + 1;
    // v2.2 会话升级：旧版本 token 全部作废，强制重新登录获取新的安全会话
    if (d.version !== DB_VERSION) d.sessions = {};
    d.version = DB_VERSION;
    return d;
  } catch (e) {
    if (e && e.code !== 'ENOENT') console.warn('[db] 读取失败，使用初始数据：', e.message);
    return makeFreshDb();
  }
}

const db = loadDb();
try { fs.mkdirSync(UPLOAD_DIR, { recursive: true, mode: 0o700 }); } catch {}

/* v3.4.0 特色功能的内存态 */
const roomFocus = new Map();   // userId -> { roomId, ts }
const roomAmbient = new Map(); // roomId -> { type, userId, name, ts }
const recentWhispers = new Map(); // 仅用于防重复提交，60s 过期
const MOOD_KEYS = ['sunny', 'cloudy', 'rain', 'storm'];
const MOOD_LABELS = { sunny: '晴', cloudy: '多云', rain: '小雨', storm: '风暴' };
const CARD_QUESTIONS = [
  '你最近一次失眠，是因为在想什么？',
  '如果今晚能去任意一个地方，你会去哪？',
  '最近哪件小事让你偷偷开心了很久？',
  '你手机里最舍不得删的一张照片是什么？',
  '如果可以给一年后的自己留一句话，你会说什么？',
  '你最近单曲循环的是哪首歌？',
  '小时候最想成为什么样的大人？',
  '你更喜欢清晨的海还是夜晚的海？为什么？',
  '最近有什么话想说但一直没说出口？',
  '你觉得“被理解”是什么感觉？',
  '最近一次发自内心大笑是什么时候？',
  '如果能拥有一种超能力，你最想用来做什么？',
  '你心里最安静的时刻通常在哪里？',
  '有没有一首歌，一听就会想起某个人？',
  '你最近学会的一件小事是什么？',
  '如果可以匿名送陌生人一件礼物，你会送什么？',
];
function todayKey() { return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10); }
function countRoomFocus(roomId) {
  const now = Date.now();
  let n = 0;
  for (const [uid, f] of roomFocus) {
    if (!f || f.roomId !== roomId) continue;
    if (now - (f.ts || 0) > 5 * 60 * 1000) { roomFocus.delete(uid); continue; }
    const c = clients.get(uid); if (c && c.conns.size) n++;
  }
  return n;
}
function ambientOf(roomId) {
  const a = roomAmbient.get(roomId);
  if (!a) return null;
  if (Date.now() - (a.ts || 0) > 12 * 60 * 1000) { roomAmbient.delete(roomId); return null; }
  return { type: a.type, name: a.name };
}
function cardFor(roomId) {
  const key = todayKey() + ':' + roomId;
  if (!db.dailyCards[key]) {
    let h = 0; for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    db.dailyCards[key] = { question: CARD_QUESTIONS[h % CARD_QUESTIONS.length], answers: [] };
  }
  const c = db.dailyCards[key];
  if (!Array.isArray(c.answers)) c.answers = [];
  return c;
}
function moodPublic() {
  const key = todayKey();
  const src = db.moods[key] || {};
  const counts = {}; let total = 0;
  for (const k of MOOD_KEYS) { counts[k] = Math.max(0, Number(src[k]) || 0); total += counts[k]; }
  return { date: key, total, counts, labels: MOOD_LABELS };
}
function nightActive() {
  if (String(process.env.NIGHT_FORCE || '') === '1') return true;
  const h = new Date(Date.now() + 8 * 3600 * 1000).getUTCHours();
  return h >= 23 || h < 5;
}
function ensureLighthouse() {
  const d = todayKey();
  if (!db.lighthouse || db.lighthouse.date !== d) db.lighthouse = { date: d, pairs: {}, messages: [] };
  if (!db.lighthouse.pairs || typeof db.lighthouse.pairs !== 'object') db.lighthouse.pairs = {};
  if (!Array.isArray(db.lighthouse.messages)) db.lighthouse.messages = [];
  return db.lighthouse;
}
function deliverDueLetters() {
  if (!Array.isArray(db.timedLetters) || !db.timedLetters.length) return 0;
  const now = Date.now(); let n = 0; let dirty = false;
  for (const L of db.timedLetters) {
    if (!L || L.delivered || L.deliverAt > now) continue;
    L.delivered = true; L.deliveredAt = now; dirty = true; n++;
    const to = findUserById(L.toId);
    if (to) notifyUser(L.toId, { type: 'letter', title: '时光邮筒来信', body: (L.self ? '以前的你' : (L.fromName || '一位岛民')) + ' 寄来一句话：' + String(L.text || '').slice(0, 80), data: { view: 'letters', letterId: L.id } });
  }
  if (dirty) saveDb();
  return n;
}
setInterval(deliverDueLetters, 30000).unref?.();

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
  'Permissions-Policy': 'accelerometer=(), camera=(self), geolocation=(), gyroscope=(), magnetometer=(), microphone=(self), payment=(), usb=()',
  'X-Permitted-Cross-Domain-Policies': 'none',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-XSS-Protection': '0',
};
const API_CSP = "default-src 'none'; frame-ancestors 'none'";
const HTML_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https: http:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; worker-src 'none'; manifest-src 'self'";
const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:";

const ALLOWED_ORIGINS = new Set();
(function initAllowedOrigins() {
  ALLOWED_ORIGINS.add('https://xinyu.up.railway.app');
  ALLOWED_ORIGINS.add('https://xiaoxinovo.cc.cd');
  ALLOWED_ORIGINS.add('https://www.xiaoxinovo.cc.cd');
  ALLOWED_ORIGINS.add('https://xinyu.pc.ci');
  ALLOWED_ORIGINS.add('https://www.xinyu.pc.ci');
  const dom = String(process.env.RAILWAY_PUBLIC_DOMAIN || '').trim();
  if (dom) ALLOWED_ORIGINS.add('https://' + dom.replace(/^https?:\/\//, '').replace(/\/+$/, ''));
  for (const o of String(process.env.PUBLIC_ORIGINS || '').split(',')) {
    const v = o.trim().replace(/\/+$/, '');
    if (!v) continue;
    ALLOWED_ORIGINS.add(v);
    try {
      const u = new URL(v);
      if (/(^|\.)altare\.global$/i.test(u.hostname)) {
        ALLOWED_ORIGINS.add('http://' + u.host);
        ALLOWED_ORIGINS.add('https://' + u.host);
      }
    } catch {}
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
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'Access-Control-Max-Age': '600',
    ...(origin !== 'null' && origin !== 'file://' ? { 'Access-Control-Allow-Credentials': 'true' } : {}),
    Vary: 'Origin',
  };
}

/* ---- Web 会话 Cookie / CSRF 防护 ----
   · 浏览器（网页端）登录只用 HttpOnly Cookie 保存会话，JS 读不到 token，XSS 也偷不走
   · Cookie 带 Secure + SameSite=Strict；写请求还要求自定义头 X-Requested-With（跨站表单无法伪造）
   · 安卓 APK（file:// 页面）继续用 Authorization: Bearer，不受 Cookie 规则影响
*/
function parseCookies(req) {
  const raw = String(req.headers.cookie || '');
  if (!raw || raw.length > 8192) return {};
  const out = Object.create(null);
  let n = 0;
  for (const part of raw.split(';')) {
    if (++n > 40) break;
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    let v = part.slice(i + 1).trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    try { v = decodeURIComponent(v); } catch {}
    if (k && v.length <= 512) out[k] = v;
  }
  return out;
}

function webOriginAllowed(req) {
  const origin = String(req.headers.origin || '');
  return !!origin && origin !== 'null' && origin !== 'file://' && originAllowed(origin);
}

function cookieAuthAllowed(req) {
  const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (site) return site === 'same-origin';
  const origin = String(req.headers.origin || '');
  if (origin) return webOriginAllowed(req);
  return true;
}

function isWebClient(req) {
  if (webOriginAllowed(req)) return true;
  const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  return site === 'same-origin' && !/^(null|file:)$/i.test(String(req.headers.origin || '').trim());
}

function setSessionCookie(res, token, ttlMs) {
  if (!token) return;
  const parts = [
    SID_COOKIE + '=' + token,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=' + Math.max(0, Math.floor(ttlMs / 1000)),
  ];
  if (COOKIE_SECURE) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  const out = [];
  for (const name of new Set([SID_COOKIE, '__Host-lh_sid', 'lh_sid'])) {
    let v = name + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
    if (name === '__Host-lh_sid' || COOKIE_SECURE) v += '; Secure';
    out.push(v);
  }
  res.setHeader('Set-Cookie', out);
}

function respondSession(res, body, token, ttlMs, req) {
  if (isWebClient(req)) {
    setSessionCookie(res, token, ttlMs);
    return sendJson(res, 200, { ...body, cookieAuth: true, token });
  }
  return sendJson(res, 200, { ...body, token });
}

function sendJson(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'Content-Security-Policy': API_CSP,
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

function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > maxBytes) { req.resume(); return reject(httpErr(413, '文件太大啦')); }
    let size = 0; let done = false; const chunks = [];
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > maxBytes) { done = true; chunks.length = 0; req.resume(); reject(httpErr(413, '文件太大啦')); return; }
      chunks.push(c);
    });
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks)); } });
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
function roomMuteOf(room, userId) {
  if (!room || !userId) return null;
  if (!room.muted || typeof room.muted !== 'object') room.muted = {};
  const m = room.muted[userId];
  if (!m) return null;
  if (m.until && m.until <= Date.now()) { delete room.muted[userId]; return null; }
  return m;
}
function hasRoomPower(a, room) {
  if (!a || !a.user || !room) return false;
  if (hasAdminPower(a)) return true;
  if (room.createdBy === a.user.id) return true;
  return Array.isArray(room.admins) && room.admins.includes(a.user.id);
}

function roomLastMessage(roomId) {
  for (let i = db.messages.length - 1; i >= 0; i--) {
    if (db.messages[i].roomId === roomId) return db.messages[i];
  }
  return null;
}

function roomPublic(room) {
  const last = roomLastMessage(room.id);
  return {
    id: room.id, name: room.name, topic: room.topic, createdAt: room.createdAt, createdBy: room.createdBy || '', pinned: room.pinned || null,
    announcement: room.announcement || '',
    admins: (Array.isArray(room.admins) ? room.admins : []).map((id) => { const u = findUserById(id); return { id, name: u ? (u.nickname || u.username) : '房管' }; }),
    mutedUsers: Object.keys(room.muted || {}).filter((id) => { const m = room.muted[id]; return m && (!m.until || m.until > Date.now()); }).map((id) => { const u = findUserById(id); return { id, name: u ? (u.nickname || u.username) : '岛民', until: (room.muted[id] || {}).until || 0, reason: (room.muted[id] || {}).reason || '' }; }),
    online: countRoomFocus(room.id), ambient: ambientOf(room.id), memoryCount: Array.isArray(room.memories) ? room.memories.length : 0,
    aiMembers: (Array.isArray(room.aiMembers) ? room.aiMembers : []).map((id) => aiById(id)).filter(Boolean).map((a) => ({ id: a.id, name: a.name, ownerId: a.ownerId, disabled: !!a.disabled, banned: !!a.banned })),
    last: last ? { userId: last.userId || '', name: last.name, text: String(last.text || '[消息]').slice(0, 80), ts: last.ts } : null,
  };
}

/* ================= v3.7 群聊辅助 ================= */
function groupById(id) { return db.groups.find((g) => g.id === id) || null; }
function isGroupMember(g, userId) { return !!(g && Array.isArray(g.members) && g.members.includes(userId)); }
function aiById(id) { return db.aiFriends.find((a) => a.id === id) || null; }
function publicAi(a, meId) {
  return { id: a.id, ownerId: a.ownerId, owner: a.ownerId === meId, name: a.name, kind: a.kind, persona: a.persona || '', world: a.world || '', allowAt: a.allowAt || 'all', atList: Array.isArray(a.atList) ? a.atList.slice(0, 100) : [], disabled: !!a.disabled, banned: !!a.banned, createdAt: a.createdAt || 0 };
}
function aiAtAllowed(ai, userId) {
  if (!ai || ai.banned) return false;
  if (ai.ownerId === userId) return true;
  if (ai.disabled) return false;
  if ((ai.allowAt || 'all') === 'none') return false;
  if (ai.allowAt === 'list') return Array.isArray(ai.atList) && ai.atList.includes(userId);
  return true;
}
function publicGroupMsg(x) { return { id: x.id, groupId: x.groupId, seq: x.seq, userId: x.userId, name: x.name || '群友', text: x.text, ts: x.ts, ai: !!x.ai, aiOwnerId: x.aiOwnerId || '' }; }
function groupLastMsg(g) { for (let i = db.groupMsgs.length - 1; i >= 0; i--) { const m = db.groupMsgs[i]; if (m.groupId === g.id) return m; } return null; }
function groupPublicFor(g, meId) {
  const last = groupLastMsg(g);
  const readAt = Number(g.readAt && g.readAt[meId]) || 0;
  let unread = 0;
  for (let i = db.groupMsgs.length - 1; i >= 0; i--) { const m = db.groupMsgs[i]; if (m.groupId !== g.id) continue; if (m.ts <= readAt) break; if (m.userId !== meId) unread++; }
  const members = (g.members || []).slice(0, 30).map((uid) => { const u = findUserById(uid); return { id: uid, name: u ? (u.nickname || u.username) : '已注销用户' }; });
  const aiMembers = (g.aiMembers || []).map((id) => aiById(id)).filter(Boolean).map((a) => ({ id: a.id, name: a.name, ownerId: a.ownerId, owner: a.ownerId === meId, disabled: !!a.disabled, banned: !!a.banned }));
  return {
    id: g.id, name: g.name || '群聊', ownerId: g.ownerId, owner: g.ownerId === meId,
    memberCount: (g.members || []).length, members, aiMembers, createdAt: g.createdAt || 0,
    last: last ? { text: last.text, ts: last.ts, fromName: last.userId === meId ? '我' : (last.name || '群友'), fromMe: last.userId === meId } : null,
    lastTs: last ? last.ts : (g.createdAt || 0), unread,
  };
}

// 普通聊天接口不暴露账号用户名 username，只保留展示用昵称与消息归属 userId（后台接口仍可审计）
const MSG_REACTIONS = ['👍', '😂', '❤️', '🔥', '😮', '🎉'];
function publicReactions(m) {
  const src = (m && m.reactions && typeof m.reactions === 'object') ? m.reactions : {};
  const out = {};
  for (const em of MSG_REACTIONS) {
    const arr = Array.isArray(src[em]) ? [...new Set(src[em].filter((x) => typeof x === 'string'))] : [];
    if (arr.length) out[em] = arr;
  }
  return out;
}
function publicMessage(m) {
  const recalled = !!m.recalled;
  return {
    id: m.id, roomId: m.roomId, seq: m.seq, userId: m.userId,
    name: m.name, text: recalled ? '消息已撤回' : m.text, ts: m.ts, replyTo: recalled ? null : (m.replyTo || null),
    kind: recalled ? 'text' : (m.kind || 'text'), media: recalled ? null : (m.media || null), images: recalled ? [] : (Array.isArray(m.images) ? m.images : (m.media && m.kind === 'image' ? [m.media] : [])),
    reactions: recalled ? {} : publicReactions(m),
    mentions: !recalled && Array.isArray(m.mentions)
      ? m.mentions.filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string').slice(0, 10).map((x) => ({ id: x.id, name: x.name }))
      : [],
    recalled, recalledAt: recalled ? (Number(m.recalledAt) || 0) : 0,
    ai: !!m.ai,
  };
}
function userFavoritesOf(u) {
  if (!u) return [];
  if (!Array.isArray(u.favorites)) u.favorites = [];
  return u.favorites;
}
function sortedFavorites(u) {
  return userFavoritesOf(u).slice().sort((a, b) => (Number(b.savedAt) || 0) - (Number(a.savedAt) || 0));
}
function favoriteSnapshot(m, room) {
  return {
    id: m.id, roomId: m.roomId, roomName: room ? room.name : '', userId: m.userId, name: m.name,
    text: m.text || '', ts: m.ts, kind: m.kind || 'text', media: m.media || null, images: Array.isArray(m.images) ? m.images : [],
    mentions: Array.isArray(m.mentions) ? m.mentions.slice(0, 10) : [], savedAt: Date.now(),
    recalled: !!m.recalled, recalledAt: Number(m.recalledAt) || 0,
  };
}
function maskRecalledInFavorites(msg) {
  if (!msg || !msg.recalled) return;
  for (const u of db.users) {
    const arr = Array.isArray(u && u.favorites) ? u.favorites : null;
    if (!arr) continue;
    for (const f of arr) {
      if (!f || f.id !== msg.id) continue;
      f.text = '消息已撤回'; f.kind = 'text'; f.media = null; f.images = []; f.mentions = [];
      f.recalled = true; f.recalledAt = Number(msg.recalledAt) || Date.now();
    }
  }
}
function resolveMentions(rawIds, text, selfId) {
  const out = [], seen = new Set();
  const push = (u) => {
    if (!u || u.id === selfId || seen.has(u.id) || out.length >= 10) return;
    seen.add(u.id); out.push({ id: u.id, name: u.nickname || u.username });
  };
  if (Array.isArray(rawIds)) {
    for (const id of rawIds.slice(0, 20)) if (typeof id === 'string') push(findUserById(id));
  }
  const raw = String(text || '');
  if (raw.includes('@')) {
    for (const u of db.users) {
      if (out.length >= 10) break;
      const nm = u && (u.nickname || u.username);
      if (nm && raw.includes('@' + nm)) push(u);
    }
  }
  return out.slice(0, 10);
}

/* ---------------- 媒体上传 / 保留策略 ---------------- */
const UPLOAD_MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  mp4: 'video/mp4', webm: 'video/webm',
  m4a: 'audio/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav',
};
const UPLOAD_EXT_BY_MIME = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'video/mp4': 'mp4', 'video/webm': 'webm',
  'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/webm': 'webm',
};
const MEDIA_NAME_RE = /^[iva]_[a-f0-9]{24}\.[a-z0-9]{2,5}$/;
function uploadKindFromName(name) {
  if (!MEDIA_NAME_RE.test(name)) return '';
  return name[0] === 'i' ? 'image' : name[0] === 'v' ? 'video' : 'audio';
}
function uploadMimeFromName(name) {
  const ext = path.extname(name).slice(1).toLowerCase();
  if (name[0] === 'a' && ext === 'mp4') return 'audio/mp4';
  if (name[0] === 'a' && ext === 'webm') return 'audio/webm';
  if (name[0] === 'v' && ext === 'webm') return 'video/webm';
  if (name[0] === 'i' && ext === 'jpg') return 'image/jpeg';
  return UPLOAD_MIME[ext] || 'application/octet-stream';
}
function sniffUpload(buf, baseMime) {
  if (!buf || buf.length < 4) return false;
  const ascii = (a, b) => buf.slice(a, b).toString('latin1');
  if (baseMime === 'image/jpeg') return buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF;
  if (baseMime === 'image/png') return buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]));
  if (baseMime === 'image/webp') return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
  if (baseMime === 'video/mp4' || baseMime === 'audio/mp4') return buf.length >= 12 && ascii(4, 8) === 'ftyp';
  if (baseMime === 'video/webm' || baseMime === 'audio/webm') return buf[0] === 0x1A && buf[1] === 0x45 && buf[2] === 0xDF && buf[3] === 0xA3;
  if (baseMime === 'audio/ogg') return ascii(0, 4) === 'OggS';
  if (baseMime === 'audio/wav') return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE';
  if (baseMime === 'audio/mpeg') return ascii(0, 3) === 'ID3' || (buf[0] === 0xFF && (buf[1] & 0xE0) === 0xE0);
  return false;
}
function mediaFileByName(name) {
  if (!MEDIA_NAME_RE.test(name)) return '';
  return path.join(UPLOAD_DIR, name);
}
function mediaInUse(name) {
  const u = '/media/' + name;
  if (db.messages.some((m) => (m.media && m.media.url === u) || (Array.isArray(m.images) && m.images.some((x) => x && x.url === u)))) return true;
  if ((db.bottles || []).some((b) => b && b.media && b.media.url === u)) return true;
  if ((db.users || []).some((x) => x && x.wallpaper === u)) return true;
  if ((db.users || []).some((x) => x && Array.isArray(x.favorites) && x.favorites.some((f) => f && ((f.media && f.media.url === u) || (Array.isArray(f.images) && f.images.some((im) => im && im.url === u)))))) return true;
  return false;
}
function removeMediaByName(name) {
  const fp = mediaFileByName(name);
  if (!fp) return false;
  if (mediaInUse(name)) return false;
  try { fs.unlinkSync(fp); return true; } catch { return false; }
}
function cleanupMediaFromMessages(removed) {
  let files = 0;
  for (const m of removed) {
    const urls = [];
    if (m && m.media && m.media.url) urls.push(m.media.url);
    if (m && Array.isArray(m.images)) for (const x of m.images) if (x && x.url) urls.push(x.url);
    for (const url of [...new Set(urls)]) {
      const name = String(url).replace(/^\/media\//, '');
      if (removeMediaByName(name)) files++;
    }
  }
  return files;
}
function cleanupOrphanUploads(maxAgeMs = MESSAGE_RETENTION_MS) {
  let files = 0;
  const now = Date.now();
  let names = [];
  try { names = fs.readdirSync(UPLOAD_DIR); } catch { return 0; }
  for (const name of names) {
    if (!MEDIA_NAME_RE.test(name)) continue;
    if (mediaInUse(name)) continue;
    const fp = path.join(UPLOAD_DIR, name);
    try {
      const st = fs.statSync(fp);
      if (now - st.mtimeMs >= maxAgeMs) { fs.unlinkSync(fp); files++; }
    } catch {}
  }
  return files;
}
function purgeOldMessages(cutoffTs, opts = {}) {
  const roomId = opts.roomId || null;
  const removed = db.messages.filter((m) => (!roomId || m.roomId === roomId) && (Number(m.ts) || 0) < cutoffTs);
  if (!removed.length) return { removed: 0, files: 0 };
  const ids = new Set(removed.map((m) => m.id));
  db.messages = db.messages.filter((m) => !ids.has(m.id));
  const files = cleanupMediaFromMessages(removed);
  saveDbNow();
  if (opts.broadcast !== false) broadcast('messages:bulk-delete', { ids: [...ids], roomId, cloudOnly: true, reason: opts.reason || 'cloud-cleanup' });
  return { removed: removed.length, files };
}
function pruneDailyState() {
  let removed = 0;
  const now = Date.now();
  const dayMs = (k) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(k)); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : 0; };
  const cutoffCards = now - 30 * 86400000;
  for (const k of Object.keys(db.dailyCards || {})) {
    if (dayMs(k) < cutoffCards) { delete db.dailyCards[k]; removed++; }
  }
  const cutoffPicks = now - 14 * 86400000;
  for (const k of Object.keys(db.moodPicks || {})) {
    if (dayMs(k) < cutoffPicks) { delete db.moodPicks[k]; removed++; }
  }
  if (removed) saveDb();
  return removed;
}
function runRetentionCleanup() {
  const res = purgeOldMessages(Date.now() - MESSAGE_RETENTION_MS, { broadcast: true, reason: 'retention' });
  const orphan = cleanupOrphanUploads(MESSAGE_RETENTION_MS);
  const pruned = pruneDailyState();
  if (res.removed || res.files || orphan || pruned) console.log(`[retention] 清理 ${res.removed} 条超过 ${RETENTION_HOURS} 小时的消息，删除 ${res.files + orphan} 个媒体文件，清理 ${pruned} 条过期每日数据`);
  return { ...res, orphan, pruned };
}

function areFriends(a, b) {
  if (!a || !b || a === b) return false;
  return db.friendships.some((f) => (f.a === a && f.b === b) || (f.a === b && f.b === a));
}

function friendUserView(u, viewerId) {
  const viewer = findUserById(viewerId);
  const note = (viewer && viewer.friendNotes && typeof viewer.friendNotes[u.id] === 'string') ? viewer.friendNotes[u.id] : '';
  return {
    id: u.id,
    name: u.nickname || u.username,
    avatar: u.avatar || '',
    online: isUserOnline(u.id),
    lastSeenAt: u.lastSeenAt || 0,
    banned: !!u.ban,
    friend: areFriends(viewerId, u.id),
    note,
    blocked: !!(viewer && Array.isArray(viewer.blocked) && viewer.blocked.includes(u.id)),
  };
}

function bottleExpired(b, now) {
  return !!(b && b.expireAt && b.expireAt <= (now || Date.now()));
}

function publicBottle(b, viewerId) {
  const replies = (Array.isArray(b.replies) ? b.replies : []).slice(-30).map((r) => ({
    id: r.id, userId: r.userId, name: r.name, text: r.text, ts: r.ts, mine: r.userId === viewerId,
  }));
  const likedBy = Array.isArray(b.likedBy) ? b.likedBy : [];
  return {
    id: b.id,
    text: b.text,
    ts: b.ts,
    mood: BOTTLE_MOODS.includes(b.mood) ? b.mood : '日常',
    ttlDays: Number.isFinite(b.ttlDays) ? b.ttlDays : 0,
    expireAt: b.expireAt || 0,
    expired: bottleExpired(b),
    likedCount: likedBy.length,
    liked: likedBy.includes(viewerId),
    mine: b.userId === viewerId,
    author: { id: b.userId, name: b.name },
    kind: b.kind || 'text',
    media: b.media || null,
    replies,
    replyCount: Array.isArray(b.replies) ? b.replies.length : 0,
  };
}

/* ---- v4.3.0（V4-6）动态广场：24 小时自动消失 ---- */
function plazaExpired(p, now) { return !!(p && p.expireAt && p.expireAt <= (now || Date.now())); }
// v4.6.7（V4-11）动态广场 @好友：复用房间聊天的 resolveMentions（文本里 @昵称），只提醒好友、最多 5 人；不新开接口
function plazaMentions(text, selfId) {
  const raw = String(text || '');
  if (raw.indexOf('@') < 0) return [];
  return resolveMentions([], raw, selfId).filter((m) => areFriends(selfId, m.id)).slice(0, 5).map((m) => ({ id: m.id, name: m.name }));
}
function plazaNormMentions(arr) {
  return Array.isArray(arr) ? arr.filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string').slice(0, 10).map((x) => ({ id: x.id, name: x.name })) : [];
}
// 惰性清理：读写动态时顺手把过了 24 小时的动态连同图片文件删掉（不新开定时器）；真删了才 saveDb
function plazaSweep(now) {
  const t = now || Date.now();
  if (!Array.isArray(db.plaza) || !db.plaza.length) return 0;
  let removed = 0;
  const keep = [];
  for (const p of db.plaza) {
    if (!p || typeof p !== 'object' || !p.id || !p.userId || plazaExpired(p, t)) {
      removed++;
      try { if (p && p.media && p.media.url) removeMediaByName(String(p.media.url).replace(/^\/media\//, '')); } catch {}
    } else {
      if (Array.isArray(p.comments) && p.comments.length > MAX_PLAZA_COMMENTS) p.comments = p.comments.slice(-MAX_PLAZA_COMMENTS);
      keep.push(p);
    }
  }
  if (removed) { db.plaza = keep; try { saveDb(); } catch {} }
  return removed;
}
function publicPlaza(p, viewerId) {
  const likedBy = Array.isArray(p.likedBy) ? p.likedBy : [];
  const all = Array.isArray(p.comments) ? p.comments : [];
  const comments = all.slice(-MAX_PLAZA_COMMENTS).map((c) => ({ id: c.id, userId: c.userId, name: c.name, text: c.text, ts: c.ts, mine: c.userId === viewerId, mentions: plazaNormMentions(c.mentions) }));
  const author = findUserById(p.userId);
  return {
    id: p.id, text: p.text || '', ts: p.ts || 0, expireAt: p.expireAt || 0, ttlMs: PLAZA_TTL_MS,
    mine: p.userId === viewerId,
    author: { id: p.userId, name: (author && (author.nickname || author.username)) || p.name || '岛民' },
    media: p.media || null,
    likedCount: likedBy.length, liked: likedBy.includes(viewerId),
    mentions: plazaNormMentions(p.mentions),
    comments, commentCount: all.length,
  };
}

function publicDm(m, viewerId) {
  return { id: m.id, fromId: m.fromId, toId: m.toId, text: m.text, ts: m.ts, fromMe: m.fromId === viewerId, read: !!m.readAt };
}

/* ---------------- 密码 / 会话 ---------------- */
// s3：scrypt N=16384, r=8, p=1（新账号默认，登录更快）；s2（N=32768）和 s1 仍可验证
const SCRYPT_S3 = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const SCRYPT_S2 = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const scryptAsync = (password, salt, len, opts) => new Promise((resolve, reject) => {
  crypto.scrypt(String(password), salt, len, opts, (err, key) => err ? reject(err) : resolve(key));
});
const scryptOptsFor = (ver) => ver === 's2' ? SCRYPT_S2 : ver === 's3' ? SCRYPT_S3 : undefined;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 48, SCRYPT_S3);
  return 's3$' + salt.toString('hex') + '$' + hash.toString('hex');
}
async function hashPasswordAsync(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scryptAsync(password, salt, 48, SCRYPT_S3);
  return 's3$' + salt.toString('hex') + '$' + hash.toString('hex');
}

function readPassParts(stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3) return null;
  const ver = parts[0];
  if (ver !== 's2' && ver !== 's3' && ver !== 's1') return null;
  try {
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    if (!salt.length || expected.length < 16) return null;
    return { ver, salt, expected };
  } catch { return null; }
}
function verifyPassword(password, stored) {
  const p = readPassParts(stored);
  if (!p) return false;
  try {
    const got = crypto.scryptSync(String(password), p.salt, p.expected.length, scryptOptsFor(p.ver));
    return got.length === p.expected.length && crypto.timingSafeEqual(got, p.expected);
  } catch { return false; }
}
async function verifyPasswordAsync(password, stored) {
  const p = readPassParts(stored);
  if (!p) return false;
  try {
    const got = await scryptAsync(password, p.salt, p.expected.length, scryptOptsFor(p.ver));
    return got.length === p.expected.length && crypto.timingSafeEqual(got, p.expected);
  } catch { return false; }
}

// 只有旧版 s1 需要升级；s2/s3 都保留原强度，不把 s2 降级
const needsPasswordRehash = (stored) => !/^s[23]\$/.test(String(stored || ''));

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// 用户名不存在时也跑一次 scrypt，让响应时间和「密码错误」一样，防止靠时间猜账号是否存在
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));


/* ---------------- 管理员两步验证（TOTP，零外部依赖） ---------------- */
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}
function base32Decode(str) {
  const cleanStr = String(str || '').toUpperCase().replace(/=+$/, '').replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of cleanStr) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
function totpAt(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeUInt32BE(Math.floor(step / 0x100000000), 0);
  counter.writeUInt32BE(step >>> 0, 4);
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const off = h[h.length - 1] & 0x0f;
  const bin = ((h[off] & 0x7f) << 24) | ((h[off + 1] & 0xff) << 16) | ((h[off + 2] & 0xff) << 8) | (h[off + 3] & 0xff);
  return String(bin % 1000000).padStart(6, '0');
}
function verifyTotpSecret(secret, rawCode, now = Date.now()) {
  const code = String(rawCode || '').replace(/[\s-]/g, '');
  if (!/^\d{6}$/.test(code)) return { ok: false };
  const cur = Math.floor(now / 30000);
  for (const delta of [0, -1, 1]) {
    const step = cur + delta;
    const expected = totpAt(secret, step);
    if (code.length === expected.length && crypto.timingSafeEqual(Buffer.from(code), Buffer.from(expected))) return { ok: true, step };
  }
  return { ok: false };
}
function verifyUserTotp(user, rawCode, now = Date.now()) {
  if (!user || !user.totp || !user.totp.enabled || !user.totp.secret) return { ok: false };
  const res = verifyTotpSecret(user.totp.secret, rawCode, now);
  if (!res.ok) return res;
  const last = Number(user.totp.lastStep) || 0;
  if (res.step <= last) return { ok: false, replay: true };
  return res;
}
function totpSetupUri(user, secret) {
  const label = encodeURIComponent(TOTP_ISSUER + ':' + (user.username || 'admin'));
  return 'otpauth://totp/' + label + '?secret=' + secret + '&issuer=' + encodeURIComponent(TOTP_ISSUER) + '&algorithm=SHA1&digits=6&period=30';
}
function issueTotpSetup(user) {
  const now = Date.now();
  for (const [k, v] of totpSetupChallenges) if (!v || v.expiresAt <= now) totpSetupChallenges.delete(k);
  while (totpSetupChallenges.size >= 32) totpSetupChallenges.delete(totpSetupChallenges.keys().next().value);
  const token = crypto.randomBytes(24).toString('hex');
  const secret = base32Encode(crypto.randomBytes(20));
  totpSetupChallenges.set(token, { userId: user.id, secret, expiresAt: now + 10 * 60 * 1000, attempts: 0 });
  return { token, secret };
}
function hasAdminPower(a) {
  return !!(a && a.user && (a.user.role || 'user') === 'admin' && a.session && a.session.mfa === true);
}

function createSession(userId, req, role, mfa = false) {
  const token = crypto.randomBytes(32).toString('hex');
  const key = sha256(token);
  const now = Date.now();
  const isAdmin = role === 'admin';
  const ttl = isAdmin ? ADMIN_SESSION_TTL : SESSION_TTL;
  // 顺手清理过期会话
  for (const [k, s] of Object.entries(db.sessions)) {
    if (!s || !s.expiresAt || s.expiresAt <= now) delete db.sessions[k];
  }
  // 每个账号最多保留 N 个登录态，超出就踢掉最早的那个（管理员保留更少）
  const mine = Object.entries(db.sessions)
    .filter(([, s]) => s && s.userId === userId)
    .sort((a, b) => (a[1].createdAt || 0) - (b[1].createdAt || 0));
  const maxSessions = isAdmin ? MAX_ADMIN_SESSIONS : MAX_SESSIONS_PER_USER;
  while (mine.length >= maxSessions) {
    const [oldKey] = mine.shift();
    delete db.sessions[oldKey];
    closeSessionConns(oldKey);
  }
  db.sessions[key] = {
    userId,
    createdAt: now,
    lastUsedAt: now,
    expiresAt: now + ttl,
    sudoUntil: isAdmin ? now + ADMIN_SUDO_MS : 0,
    mfa: isAdmin ? !!mfa : false,
    ip: clientIp(req),
    ua: clean(req.headers['user-agent'] || '', 160),
  };
  return { token, key, ttl };
}

function bearerToken(req) {
  const h = String(req.headers.authorization || '');
  const m = h.match(/^Bearer\s+([A-Fa-f0-9]{64})$/);
  return m ? m[1] : '';
}

function revokeUserSessions(userId, exceptKey, event, data) {
  let removed = false;
  for (const [k, s] of Object.entries(db.sessions)) {
    if (!s || s.userId !== userId || k === exceptKey) continue;
    delete db.sessions[k];
    removed = true;
    if (event) closeSessionConns(k, event, data);
  }
  return removed;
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
    avatar: u.avatar || '',
    role: u.role || 'user',
    createdAt: u.createdAt || 0,
    lastLoginAt: u.lastLoginAt || 0,
    lastSeenAt: u.lastSeenAt || 0,
    ban: u.ban ? { until: u.ban.until || 0, reason: u.ban.reason || '', at: u.ban.at || 0 } : null,
    mute: u.mute ? { until: u.mute.until || 0, reason: u.mute.reason || '', at: u.mute.at || 0 } : null,
    points: Math.max(0, Math.floor(Number(u.points) || 0)),
    title: typeof u.title === 'string' ? u.title : '',
    theme: ['mist', 'peach', 'ocean', 'lavender', 'mint', 'sunset'].includes(u.theme) ? u.theme : 'mist',
    frame: ['none', 'glow', 'star', 'wave', 'ring', 'aurora', 'sakura'].includes(u.frame) ? u.frame : 'none',
    bubble: ['classic', 'cloud', 'note', 'ocean', 'star', 'glass'].includes(u.bubble) ? u.bubble : 'classic',
    entrance: ['none', 'wave', 'sparkle', 'heart'].includes(u.entrance) ? u.entrance : 'none',
    wallpaper: (typeof u.wallpaper === 'string' && /^\/media\/[iva]_[a-f0-9]{24}\.[a-z0-9]{2,5}$/.test(u.wallpaper)) ? u.wallpaper : '',
  };
}

function filterSensitive(text) {
  let out = String(text == null ? '' : text);
  const words = Array.isArray(db.settings && db.settings.sensitiveWords) ? db.settings.sensitiveWords : [];
  for (const raw of words) {
    const w = String(raw || '').trim();
    if (!w) continue;
    try { out = out.split(w).join('*'.repeat(Math.max(1, Math.min(6, w.length)))); } catch {}
  }
  return out;
}

function publicSettings() {
  return {
    announcement: db.settings.announcement || '',
    lobbyBanner: db.settings.lobbyBanner || '',
    allowRegister: db.settings.allowRegister !== false,
    readOnly: !!db.settings.readOnly,
  };
}

/** 校验请求携带的登录态；失败返回 { error }，成功返回 { user, tokenKey, session } */
function authOf(req, url, opts = {}) {
  // Bearer：安卓 APK / API 客户端；Cookie：网页端（HttpOnly，JS 读不到）
  const now = Date.now();
  const candidates = [];
  const bearer = bearerToken(req);
  if (bearer) candidates.push({ token: bearer, via: 'bearer' });
  const cookies = parseCookies(req);
  if (cookieAuthAllowed(req)) {
    const seen = new Set();
    for (const name of [SID_COOKIE, '__Host-lh_sid', 'lh_sid']) {
      const t = cookies[name];
      if (t && !seen.has(t)) { seen.add(t); candidates.push({ token: t, via: 'cookie' }); }
    }
  }
  if (!candidates.length) return { error: [401, { ok: false, code: 'UNAUTH', msg: '请先登录' }] };

  // Cookie 写请求必须带网页端自定义头，配合 SameSite=Lax 双重防 CSRF
  const csrfOk = !['GET', 'HEAD', 'OPTIONS'].includes(req.method)
    ? String(req.headers['x-requested-with'] || '').toLowerCase() === 'liaohuier-web'
    : true;
  let lastError = { error: [401, { ok: false, code: 'UNAUTH', msg: '登录已过期，请重新登录' }] };

  // Bearer 无效时自动回退到 Cookie（防止网页 localStorage 里残留旧 token）
  for (const cand of candidates) {
    if (cand.via === 'cookie' && !csrfOk) {
      lastError = { error: [403, { ok: false, code: 'CSRF', msg: '请求来源校验失败，请刷新页面后再试' }] };
      continue;
    }
    const key = sha256(cand.token);
    const sess = db.sessions[key];
    if (!sess || !sess.expiresAt || sess.expiresAt <= now) {
      if (sess) { delete db.sessions[key]; saveDb(); }
      continue;
    }
    const user = db.users.find((u) => u.id === sess.userId);
    if (!user) {
      delete db.sessions[key]; saveDb();
      continue;
    }
    const isAdmin = (user.role || 'user') === 'admin';
    // 管理员和普通用户统一：180 天绝对过期 + 90 天无操作过期
    const lastUsed = sess.lastUsedAt || sess.createdAt || 0;
    if (isAdmin) {
      const created = sess.createdAt || 0;
      if (now - created > ADMIN_SESSION_TTL || now - lastUsed > ADMIN_IDLE_MS) {
        delete db.sessions[key]; saveDb();
        continue;
      }
    } else if (now - lastUsed > USER_IDLE_MS) {
      delete db.sessions[key]; saveDb();
      continue;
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
    if (!sess.lastUsedAt || now - sess.lastUsedAt > 60000) {
      sess.lastUsedAt = now;
      saveDb();
    }
    return { user, tokenKey: key, session: sess, via: cand.via };
  }
  return lastError;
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
  if (a.session.mfa !== true) {
    sendJson(res, 403, { ok: false, code: 'MFA_REQUIRED', msg: '管理员账号需要先完成两步验证，请从后台入口重新登录' });
    return null;
  }
  return a;
}

/** 敏感后台操作（改角色 / 删号 / 重置密码 / 新建管理员）需要管理员近期输入过密码 */
function requireAdminSudo(a, res) {
  const until = a.session && a.session.sudoUntil ? a.session.sudoUntil : 0;
  if (until > Date.now()) return true;
  sendJson(res, 403, { ok: false, code: 'REAUTH_REQUIRED', msg: '此操作需要重新输入管理员密码确认身份' });
  return false;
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
    out.push({ id: u.id, name: u.nickname || u.username, avatar: u.avatar || '', title: typeof u.title === 'string' ? u.title : '', frame: ['none', 'glow', 'star', 'wave'].includes(u.frame) ? u.frame : 'none' });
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
      roomFocus.delete(userId);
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


/* ========================================================================
 * v4.2.0（V4-5）全站整点大事件：每天 19:00 整点抢答（加场）/ 20:00 整点抢答 / 21:00 猜歌名 / 22:00 拼手速
 * v4.6.8（V4-12）题库每类扩到 12 题（每场仍 6 题，按日期 + 同玩法场次轮换）+ 19:00 抢答加场
 * 每场 3 分钟 6 道题，全站同一场。所有状态只放在内存里（不写 db、不调 saveDb），
 * 也不新开 setInterval：复用上面 5 秒在线心跳定时器 + 单个 setTimeout 到点推进。
 * 新增的最小接口只有 2 个：GET /api/hourly/state 与 POST /api/hourly/answer。
 * ====================================================================== */
const HOURLY_TZ = 8 * 3600 * 1000;             // 北京时间（无夏令时，固定 +8）
const HOURLY_HOURS = [19, 20, 21, 22];
const HOURLY_EARLY_MS = 10 * 60 * 1000;        // 开赛前 10 分钟开始顶栏倒计时横幅
const HOURLY_KEEP_RESULT_MS = 5 * 60 * 1000;   // 结束后成绩单保留 5 分钟，方便回看
// 仅本地自动化探针会用到的两个环境变量（线上没人设置 = 真实时间 / 真实题长，零影响）
const HOURLY_TEST_SHIFT = Number(process.env.LH_HOURLY_SHIFT_MS) || 0;
const HOURLY_TEST_FAST = process.env.LH_HOURLY_TEST_FAST === '1';
const hourlyNow = () => Date.now() + HOURLY_TEST_SHIFT;

const HOURLY_MODES = {
  quiz:  { key: 'quiz',  hour: 20, icon: '🧠', title: '整点抢答', qMs: HOURLY_TEST_FAST ? 3200 : 26000, base: 100, bonus: 80,  qTotal: 6, desc: '6 道题 · 答对 100 分，答得越快加分越多（最多 +80）' },
  guess: { key: 'guess', hour: 21, icon: '🎵', title: '猜歌名',   qMs: HOURLY_TEST_FAST ? 3200 : 26000, base: 100, bonus: 80,  qTotal: 6, desc: '6 句歌词线索 · 猜对歌名 100 分，答得越快加分越多（最多 +80）' },
  speed: { key: 'speed', hour: 22, icon: '⚡', title: '拼手速',   qMs: HOURLY_TEST_FAST ? 3200 : 20000, base: 60,  bonus: 140, qTotal: 6, desc: '6 道一眼题 · 答对 60 分 + 手速加分（最多 +140）' },
};
const HOURLY_HOUR_MODE = { 19: 'quiz', 20: 'quiz', 21: 'guess', 22: 'speed' };
const HOURLY_CHAMP_TITLE = { quiz: '整点抢答王', guess: '金耳朵', speed: '手速之王' };
const HOURLY_GAP_MS = HOURLY_TEST_FAST ? 900 : 2600;                         // 两题之间歇一下看答案
const HOURLY_DURATION_MS = HOURLY_TEST_FAST ? 6 * (3200 + 900) + 800 : 3 * 60 * 1000;

const HOURLY_BANK = {
  quiz: [
    { q: '「昕屿」里，哪个字是「小岛」的意思？', opts: ['昕', '屿', '海', '帆'], ans: 1 },
    { q: '一年里白天最短的是哪个节气？', opts: ['春分', '夏至', '秋分', '冬至'], ans: 3 },
    { q: '「海内存知己，天涯若比邻」的下一句是？', opts: ['海上升明月', '无为在歧路', '千里共婵娟', '月是故乡明'], ans: 1 },
    { q: '企鹅主要生活在哪个半球？', opts: ['北半球', '南半球', '赤道附近', '北极'], ans: 1 },
    { q: '2027 年 1 月 1 日是星期几？', opts: ['星期四', '星期五', '星期六', '星期日'], ans: 1 },
    { q: '下面哪个不是编程语言？', opts: ['Python', 'Java', 'HTML', 'C++'], ans: 2 },
    { q: '地球的天然卫星是？', opts: ['火星', '金星', '月球', '太阳'], ans: 2 },
    { q: '「一年之计在于春」的下一句是？', opts: ['一日之计在于晨', '一生之计在于勤', '一寸光阴一寸金', '早起的鸟儿有虫吃'], ans: 0 },
    { q: '标准大气压下，水烧开时的温度是多少摄氏度？', opts: ['80℃', '90℃', '100℃', '120℃'], ans: 2 },
    { q: '世界上面积最大的海洋是？', opts: ['大西洋', '印度洋', '北冰洋', '太平洋'], ans: 3 },
    { q: '闰年的 2 月有多少天？', opts: ['28 天', '29 天', '30 天', '31 天'], ans: 1 },
    { q: '彩虹通常由几种颜色组成？', opts: ['5 种', '6 种', '7 种', '8 种'], ans: 2 },
  ],
  guess: [
    { q: '歌词线索：「我和我最后的倔强，握紧双手绝对不放」—— 这是哪首歌？', opts: ['《知足》', '《倔强》', '《突然好想你》', '《恋爱ing》'], ans: 1 },
    { q: '歌词线索：「雨下整夜 我的爱溢出就像雨水」—— 这是哪首歌？', opts: ['《晴天》', '《七里香》', '《稻香》', '《告白气球》'], ans: 1 },
    { q: '歌词线索：「这是一首简单的小情歌，唱着人们心肠的曲折」—— 这是哪首歌？', opts: ['《小幸运》', '《小情歌》', '《小半》', '《小宇》'], ans: 1 },
    { q: '歌词线索：「我曾经跨过山和大海，也穿过人山人海」—— 这是哪首歌？', opts: ['《平凡之路》', '《后会无期》', '《蓝莲花》', '《旅行的意义》'], ans: 0 },
    { q: '歌词线索：「爱你孤身走暗巷，爱你不跪的模样」—— 这是哪首歌？', opts: ['《孤勇者》', '《逆战》', '《追光者》', '《光年之外》'], ans: 0 },
    { q: '歌词线索：「天青色等烟雨，而我在等你」—— 这是哪首歌？', opts: ['《东风破》', '《发如雪》', '《青花瓷》', '《兰亭序》'], ans: 2 },
    { q: '歌词线索：「故事的小黄花，从出生那年就飘着」—— 这是哪首歌？', opts: ['《晴天》', '《七里香》', '《稻香》', '《蒲公英的约定》'], ans: 0 },
    { q: '歌词线索：「小城故事多，充满喜和乐」—— 这是哪首歌？', opts: ['《甜蜜蜜》', '《小城故事》', '《月亮代表我的心》', '《我只在乎你》'], ans: 1 },
    { q: '歌词线索：「朋友一生一起走，那些日子不再有」—— 这是哪首歌？', opts: ['《朋友》', '《真心英雄》', '《朋友别哭》', '《祝福》'], ans: 0 },
    { q: '歌词线索：「明天你是否会想起，昨天你写的日记」—— 这是哪首歌？', opts: ['《同桌的你》', '《睡在我上铺的兄弟》', '《那些花儿》', '《校园民谣》'], ans: 0 },
    { q: '歌词线索：「让我们红尘作伴，活得潇潇洒洒」—— 这是哪首歌？', opts: ['《当》', '《雨蝶》', '《有一个姑娘》', '《问情》'], ans: 0 },
    { q: '歌词线索：「后来，我总算学会了如何去爱」—— 这是哪首歌？', opts: ['《后来》', '《很爱很爱你》', '《成全》', '《一辈子的孤单》'], ans: 0 },
  ],
  speed: [
    { q: '7 × 8 = ?', opts: ['54', '56', '64', '48'], ans: 1 },
    { q: '15 + 27 = ?', opts: ['32', '42', '41', '43'], ans: 1 },
    { q: '9 的平方是多少？', opts: ['18', '72', '81', '99'], ans: 2 },
    { q: '1 分钟有多少秒？', opts: ['30', '60', '90', '100'], ans: 1 },
    { q: '「春夏秋冬」里排第二的是？', opts: ['春', '夏', '秋', '冬'], ans: 1 },
    { q: '红 + 黄 = 什么颜色？', opts: ['橙', '绿', '紫', '蓝'], ans: 0 },
    { q: '6 × 9 = ?', opts: ['45', '54', '56', '63'], ans: 1 },
    { q: '100 − 37 = ?', opts: ['63', '67', '73', '53'], ans: 0 },
    { q: '25 × 4 = ?', opts: ['90', '100', '110', '120'], ans: 1 },
    { q: '一周有多少天？', opts: ['5', '6', '7', '8'], ans: 2 },
    { q: '三角形有几个角？', opts: ['2', '3', '4', '5'], ans: 1 },
    { q: '1 小时有多少分钟？', opts: ['30', '45', '60', '90'], ans: 2 },
  ],
};

// v4.6.8（V4-12）每类题库 12 题、每场仍 6 题：按「日期 + 当天同玩法第几场」轮换取一组 6 题
// （19:00 与 20:00 都是抢答 → 同一天两场拿到不一样的 6 题；猜歌 / 拼手速每天换一组）
function hourlyQuestionsFor(mode, sl) {
  const bank = HOURLY_BANK[mode.key] || [];
  const n = mode.qTotal;
  if (bank.length <= n) return bank.slice();
  const dayIdx = Math.floor((sl.startsAt + HOURLY_TZ) / 86400000);
  const sameMode = HOURLY_HOURS.filter((h) => HOURLY_HOUR_MODE[h] === mode.key);
  const slotIdx = Math.max(0, sameMode.indexOf(sl.hour));
  const groups = Math.floor(bank.length / n);
  const g = ((dayIdx + slotIdx) % groups + groups) % groups;
  return bank.slice(g * n, g * n + n);
}

const hourlyMem = { session: null, last: null, titles: new Map(), timer: 0, soonId: '', topSig: '', topAt: 0 };

function hourlyCstDayStart(now) {
  const d = new Date(now + HOURLY_TZ);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - HOURLY_TZ;
}
function hourlySlots(now) {
  const out = [];
  const base = hourlyCstDayStart(now);
  for (let ib = 0; ib < 2; ib++) {
    for (const h of HOURLY_HOURS) {
      const startsAt = base + ib * 86400000 + h * 3600000;
      const mode = HOURLY_MODES[HOURLY_HOUR_MODE[h]];
      const d = new Date(startsAt + HOURLY_TZ);
      const id = 'h' + d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0') + '_' + h;
      out.push({ id, hour: h, startsAt, mode });
    }
  }
  return out;
}
function hourlyTop(s, n) {
  return [...s.players.values()]
    .sort((a, b) => (b.score - a.score) || (b.correct - a.correct) || (a.bestMs - b.bestMs) || (a.seq - b.seq))
    .slice(0, n)
    .map((p, i) => ({ rank: i + 1, userId: p.userId, name: p.name, score: p.score, correct: p.correct }));
}
function hourlyRankOf(s, uid) {
  const sorted = [...s.players.values()].sort((a, b) => (b.score - a.score) || (b.correct - a.correct) || (a.bestMs - b.bestMs) || (a.seq - b.seq));
  const i = sorted.findIndex((p) => p.userId === uid);
  return i < 0 ? 0 : i + 1;
}
function hourlyArm(ts) {
  const m = hourlyMem;
  if (m.timer) { clearTimeout(m.timer); m.timer = 0; }
  const delay = Math.max(0, Math.min(ts - hourlyNow(), 6 * 3600 * 1000));
  m.timer = setTimeout(() => { m.timer = 0; try { hourlyTick(hourlyNow()); } catch {} }, delay);
  if (m.timer.unref) m.timer.unref();
}
function hourlyStart(sl, now) {
  const m = hourlyMem;
  const mode = sl.mode;
  m.session = { id: sl.id, mode, hour: sl.hour, startsAt: sl.startsAt, startedAt: sl.startsAt, endsAt: sl.startsAt + HOURLY_DURATION_MS, qIdx: -1, qOpen: false, qClosed: false, qStartAt: 0, qEndsAt: 0, players: new Map(), questions: hourlyQuestionsFor(mode, sl), seq: 0 };
  m.soonId = ''; m.topSig = ''; m.topAt = 0;
  broadcast('hourly:start', { id: sl.id, mode: mode.key, hour: sl.hour, icon: mode.icon, title: mode.title, startsAt: sl.startsAt, endsAt: m.session.endsAt, qTotal: mode.qTotal, qMs: mode.qMs });
}
function hourlyFinish(s, now) {
  const m = hourlyMem;
  if (m.session !== s) return;
  m.session = null;
  const sorted = [...s.players.values()].sort((a, b) => (b.score - a.score) || (b.correct - a.correct) || (a.bestMs - b.bestMs) || (a.seq - b.seq));
  const top = sorted.slice(0, 10).map((p, i) => ({ rank: i + 1, userId: p.userId, name: p.name, score: p.score, correct: p.correct }));
  const champ = sorted[0] ? { userId: sorted[0].userId, name: sorted[0].name, score: sorted[0].score } : null;
  const championTitle = champ ? (s.mode.icon + ' ' + HOURLY_CHAMP_TITLE[s.mode.key]) : '';
  if (champ) m.titles.set(champ.userId, { text: championTitle, until: now + 24 * 3600 * 1000, hour: s.hour });
  const scores = new Map();
  sorted.forEach((p, i) => scores.set(p.userId, { score: p.score, rank: i + 1, correct: p.correct }));
  m.last = { id: s.id, mode: s.mode.key, hour: s.hour, icon: s.mode.icon, title: s.mode.title, endedAt: now, totalPlayers: s.players.size, qTotal: s.mode.qTotal, top, champion: champ, championTitle, scores };
  broadcast('hourly:end', { id: s.id, mode: s.mode.key, hour: s.hour, icon: s.mode.icon, title: s.mode.title, endedAt: now, totalPlayers: s.players.size, top, champion: champ, championTitle, qTotal: s.mode.qTotal });
}
function hourlyProgress(s, now, addWake) {
  if (now >= s.endsAt) { hourlyFinish(s, now); return; }
  const slot = s.mode.qMs + HOURLY_GAP_MS;
  const rel = Math.max(0, now - s.startedAt);
  const idx = Math.floor(rel / slot);
  const inSlot = rel - idx * slot;
  if (idx < s.mode.qTotal && idx > s.qIdx) {
    s.qIdx = idx;
    if (inSlot < s.mode.qMs) {
      s.qOpen = true; s.qClosed = false;
      s.qStartAt = s.startedAt + idx * slot;
      s.qEndsAt = s.qStartAt + s.mode.qMs;
      broadcast('hourly:q', { id: s.id, qIdx: idx, qTotal: s.mode.qTotal, qMs: s.mode.qMs, startedAt: s.qStartAt, endsAt: s.qEndsAt });
    } else { s.qOpen = false; s.qClosed = true; }
  }
  if (s.qOpen) {
    if (now >= s.qEndsAt) {
      s.qOpen = false; s.qClosed = true;
      const q = s.questions[s.qIdx] || { ans: -1 };
      broadcast('hourly:qclose', { id: s.id, qIdx: s.qIdx, qTotal: s.mode.qTotal, correct: q.ans, top: hourlyTop(s, 10), totalPlayers: s.players.size, nextAt: s.startedAt + (s.qIdx + 1) * slot, endsAt: s.endsAt });
    } else addWake(s.qEndsAt);
  }
  const nextQStart = s.startedAt + (s.qIdx + 1) * slot;
  if (nextQStart < s.endsAt) addWake(nextQStart);
  addWake(s.endsAt);
}
function hourlyTick(now) {
  const m = hourlyMem;
  let wake = 0;
  const addWake = (t) => { if (t > now && (!wake || t < wake)) wake = t; };
  const slots = hourlySlots(now);
  if (!m.session) {
    for (const sl of slots) {
      if (now >= sl.startsAt && now < sl.startsAt + HOURLY_DURATION_MS && (!m.last || m.last.id !== sl.id)) { hourlyStart(sl, now); break; }
    }
  }
  if (m.session) hourlyProgress(m.session, now, addWake);
  if (m.last && now - m.last.endedAt > HOURLY_KEEP_RESULT_MS) m.last = null;
  for (const [k, v] of m.titles) if (v.until <= now) m.titles.delete(k);
  if (!m.session) {
    let soon = null, nextStart = 0, nextEarly = 0;
    for (const sl of slots) {
      if (sl.startsAt <= now) continue;
      if (!nextStart || sl.startsAt < nextStart) nextStart = sl.startsAt;
      if (sl.startsAt - now <= HOURLY_EARLY_MS && (!soon || sl.startsAt < soon.startsAt)) soon = sl;
      const earlyAt = sl.startsAt - HOURLY_EARLY_MS;
      if (earlyAt > now && (!nextEarly || earlyAt < nextEarly)) nextEarly = earlyAt;
    }
    if (soon && m.soonId !== soon.id) {
      m.soonId = soon.id;
      broadcast('hourly:soon', { id: soon.id, mode: soon.mode.key, hour: soon.hour, icon: soon.mode.icon, title: soon.mode.title, desc: soon.mode.desc, startsAt: soon.startsAt, inMs: soon.startsAt - now });
    }
    if (!soon) m.soonId = '';
    if (nextStart) addWake(nextStart);
    if (nextEarly) addWake(nextEarly);
  }
  if (wake) hourlyArm(wake);
  else if (m.timer) { clearTimeout(m.timer); m.timer = 0; }
}
function hourlyNextInfo(sl, now) {
  const mode = sl.mode;
  const d = new Date(sl.startsAt + HOURLY_TZ);
  const hm = String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
  const dayOff = Math.round((hourlyCstDayStart(sl.startsAt) - hourlyCstDayStart(now)) / 86400000);
  return { id: sl.id, mode: mode.key, hour: sl.hour, icon: mode.icon, title: mode.title, desc: mode.desc, qTotal: mode.qTotal, qMs: mode.qMs, startsAt: sl.startsAt, inMs: Math.max(0, sl.startsAt - now), clock: hm, dayLabel: dayOff <= 0 ? '今天' : (dayOff === 1 ? '明天' : '') };
}
function hourlyStateFor(user) {
  const now = hourlyNow();
  const m = hourlyMem;
  const uid = user.id;
  const slots = hourlySlots(now);
  let nextSl = null;
  for (const sl of slots) { if (sl.startsAt > now) { nextSl = sl; break; } }
  const s = m.session;
  let live = null;
  if (s) {
    const p = s.players.get(uid);
    const q = s.qOpen ? s.questions[s.qIdx] : null;
    const cur = p ? (p.answered[s.qIdx] || null) : null;
    live = {
      id: s.id, mode: s.mode.key, hour: s.hour, icon: s.mode.icon, title: s.mode.title, desc: s.mode.desc,
      startedAt: s.startedAt, endsAt: s.endsAt, endsInMs: Math.max(0, s.endsAt - now),
      qIdx: s.qIdx, qTotal: s.mode.qTotal, qMs: s.mode.qMs, qOpen: !!s.qOpen, qStartsAt: s.qStartAt, qEndsAt: s.qEndsAt,
      qLeftMs: s.qOpen ? Math.max(0, s.qEndsAt - now) : 0,
      question: q ? { idx: s.qIdx, text: q.q, opts: q.opts.slice() } : null,
      reveal: (!s.qOpen && s.qClosed && s.qIdx >= 0) ? (() => { const rq = s.questions[s.qIdx] || { q: '', opts: [], ans: -1 }; return { idx: s.qIdx, text: rq.q, opts: rq.opts.slice(), ans: rq.ans }; })() : null,
      gapMs: HOURLY_GAP_MS,
      top: hourlyTop(s, 10),
      totalPlayers: s.players.size,
      me: p ? { playing: true, score: p.score, correct: p.correct, rank: hourlyRankOf(s, uid), cur: cur ? { qIdx: s.qIdx, opt: cur.opt, correct: !!cur.ok, gain: cur.gain, ms: cur.ms, correctOpt: (s.questions[s.qIdx] || {}).ans } : null }
        : { playing: false, score: 0, correct: 0, rank: 0, cur: null },
    };
  }
  let last = null;
  if (m.last) {
    const l = m.last;
    const mine = l.scores.get(uid);
    last = { id: l.id, mode: l.mode, hour: l.hour, icon: l.icon, title: l.title, endedAt: l.endedAt, inMs: Math.max(0, l.endedAt + HOURLY_KEEP_RESULT_MS - now), totalPlayers: l.totalPlayers, top: l.top.map((t) => ({ ...t })), champion: l.champion, championTitle: l.championTitle, me: mine ? { score: mine.score, rank: mine.rank, correct: mine.correct } : null };
  }
  const phase = s ? 'live' : (m.last && now - m.last.endedAt <= HOURLY_KEEP_RESULT_MS ? 'result' : (nextSl && nextSl.startsAt - now <= HOURLY_EARLY_MS ? 'soon' : 'idle'));
  const titleRec = m.titles.get(uid);
  return {
    ok: true, now, serverNow: now, version: VERSION, phase,
    next: nextSl ? hourlyNextInfo(nextSl, now) : null,
    live, last,
    title: titleRec && titleRec.until > now ? { text: titleRec.text, until: titleRec.until, leftMs: titleRec.until - now } : null,
  };
}
function hourlyPlayer(s, uid, name) {
  let p = s.players.get(uid);
  const nm = String(name || '岛民').slice(0, 24);
  if (!p) { p = { userId: uid, name: nm, score: 0, correct: 0, seq: ++s.seq, answered: {}, bestMs: 1e9 }; s.players.set(uid, p); }
  else p.name = nm;
  return p;
}

// 心跳：每 20 秒发一行注释，防代理把空闲连接掐掉
const keepAlive = setInterval(() => {
  try { hourlyTick(hourlyNow()); } catch {}
  for (const c of clients.values()) {
    for (const conn of c.conns) {
      try { conn.res.write(': ping\n\n'); } catch {}
    }
  }
}, 20000);
if (keepAlive.unref) keepAlive.unref();

// 每 5 秒同步一次小岛在线人数（只有变化才广播）
let lastRoomsPresenceSig = '';
const roomsPresenceTimer = setInterval(() => {
  try { hourlyTick(hourlyNow()); } catch {}
  try {
    const list = db.rooms.map((r) => ({ id: r.id, online: countRoomFocus(r.id) }));
    const sig = list.map((x) => x.id + ':' + x.online).join('|');
    if (sig === lastRoomsPresenceSig) return;
    lastRoomsPresenceSig = sig;
    broadcast('rooms:presence', { rooms: list });
  } catch {}
}, 5000);
if (roomsPresenceTimer.unref) roomsPresenceTimer.unref();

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
const uploadHits = new Map();    // userId -> [ts]    上传限流
const plazaHits = new Map();     // userId -> [ts]    v4.3.0 动态广场发帖限流
const whisperHits = new Map();   // userId -> [ts]    悄悄话纸条独立限流
const ambientHits = new Map();   // roomId:userId -> [ts]  房间音景切换限流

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
  for (const [map, win] of [[apiHits, GENERAL_WINDOW], [loginIpHits, LOGIN_IP_WINDOW], [registerHits, REGISTER_WINDOW], [uploadHits, 10 * 60 * 1000], [whisperHits, 10 * 1000], [ambientHits, 10 * 1000], [plazaHits, 10 * 60 * 1000]]) {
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
function validatePassword(raw, context = {}) {
  const password = typeof raw === 'string' ? raw : '';
  if (password.length < 8) return { error: '密码至少 8 位' };
  if (password.length > 128) return { error: '密码太长了（最多 128 位）' };
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return { error: '密码要同时包含字母和数字' };
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return { error: '这个密码太常见了，换一个难猜一点的' };
  const low = password.toLowerCase();
  for (const v of [context.username, context.nickname]) {
    const s = String(v || '').trim().toLowerCase();
    if (s.length >= 2 && low.includes(s)) return { error: '密码里不要包含用户名或昵称' };
  }
  return { password };
}

function makeUser({ username, nickname, password, passHash, role }) {
  const now = Date.now();
  return {
    id: rid('u'),
    username,
    nickname: oneLine(nickname || username).slice(0, MAX_NAME) || username,
    passHash: passHash || hashPassword(password),
    role: role === 'admin' ? 'admin' : 'user',
    totp: null,
    createdAt: now,
    lastLoginAt: 0,
    lastSeenAt: 0,
    lastIp: '',
    ban: null,
    mute: null,
  };
}

/** 空库时谁可以成为第一个管理员：本地开发默认允许；生产必须显式 ALLOW_FIRST_ADMIN=1 或提供 ADMIN_SETUP_KEY */
function firstAdminAllowed(req) {
  if (process.env.ALLOW_FIRST_ADMIN === '1') return true;
  if (ADMIN_SETUP_KEY) {
    const got = String(req.headers['x-admin-setup-key'] || '');
    const a = Buffer.from(got);
    const b = Buffer.from(ADMIN_SETUP_KEY);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
  }
  return !IS_PROD;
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
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const TEXT_EXT = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.txt']);
const compressedCache = new Map();

function pickEncoding(req) {
  const ae = String(req.headers['accept-encoding'] || '').toLowerCase();
  if (/\bbr\b/.test(ae)) return 'br';
  if (/\bgzip\b/.test(ae)) return 'gzip';
  return '';
}
function getCompressed(filePath, st, enc) {
  const key = filePath + '|' + st.size + '|' + Math.floor(st.mtimeMs) + '|' + enc;
  if (compressedCache.has(key)) return compressedCache.get(key);
  const raw = fs.readFileSync(filePath);
  const buf = enc === 'br'
    ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })
    : zlib.gzipSync(raw, { level: 6 });
  const item = { buf, etag: 'W/"' + st.size + '-' + Math.floor(st.mtimeMs).toString(36) + '-' + enc + '"' };
  if (compressedCache.size > 32) compressedCache.clear();
  compressedCache.set(key, item);
  return item;
}

function sendFile(req, res, filePath) {
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) return sendJson(res, 404, { ok: false, msg: 'not found' });
    const ext = path.extname(filePath).toLowerCase();
    if (!MIME[ext]) return sendJson(res, 404, { ok: false, msg: 'not found' });
    const isHtml = ext === '.html';
    const canCompress = TEXT_EXT.has(ext) && st.size > 512 && st.size <= 1024 * 1024;
    let status = 200, start = 0, end = st.size - 1;
    const wantRange = !isHtml && req.headers.range;
    if (wantRange) {
      const rm = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range).trim());
      if (rm && (rm[1] || rm[2])) {
        if (rm[1] === '') { const suff = Math.max(0, parseInt(rm[2], 10) || 0); start = Math.max(0, st.size - suff); }
        else { start = parseInt(rm[1], 10); end = rm[2] !== '' ? Math.min(st.size - 1, parseInt(rm[2], 10)) : st.size - 1; }
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= st.size) {
          res.writeHead(416, { 'Content-Range': 'bytes */' + st.size, ...COMMON_SEC_HEADERS });
          return res.end();
        }
        status = 206;
      }
    }
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': status === 206 ? (end - start + 1) : st.size,
      'Accept-Ranges': isHtml ? 'none' : 'bytes',
      'Cache-Control': isHtml ? 'no-store' : 'public, max-age=0, must-revalidate',
      'Last-Modified': st.mtime.toUTCString(),
      ...COMMON_SEC_HEADERS,
      ...(res._cors || {}),
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': res._corp || 'same-origin',
    };
    if (isHtml) headers['Content-Security-Policy'] = HTML_CSP;
    else if (ext === '.svg') headers['Content-Security-Policy'] = SVG_CSP;
    if (status === 206) {
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + st.size;
    } else if (canCompress) {
      const enc = pickEncoding(req);
      headers['Vary'] = 'Accept-Encoding';
      if (enc) {
        const packed = getCompressed(filePath, st, enc);
        headers['Content-Encoding'] = enc;
        headers['Content-Length'] = packed.buf.length;
        headers['ETag'] = packed.etag;
        if (req.headers['if-none-match'] === packed.etag) {
          delete headers['Content-Length'];
          res.writeHead(304, headers);
          return res.end();
        }
        res.writeHead(status, headers);
        return res.end(req.method === 'HEAD' ? undefined : packed.buf);
      }
      headers['ETag'] = 'W/"' + st.size + '-' + Math.floor(st.mtimeMs).toString(36) + '"';
      if (req.headers['if-none-match'] === headers['ETag']) {
        delete headers['Content-Length'];
        res.writeHead(304, headers);
        return res.end();
      }
    }
    res.writeHead(status, headers);
    if (req.method === 'HEAD' || st.size === 0) return res.end();
    const stream = fs.createReadStream(filePath, status === 206 ? { start, end } : undefined);
    stream.on('error', () => { try { res.end(); } catch {} });
    stream.pipe(res);
  });
}

function sendAdminHtml(req, res) {
  fs.readFile(path.join(PUBLIC_DIR, 'admin.html'), 'utf8', (err, html) => {
    if (err) return sendJson(res, 404, { ok: false, msg: 'not found' });
    const out = html
      .replace('href="/admin.css"', 'href="' + ADMIN_PATH + '/admin.css"')
      .replace('src="/admin.js"', 'src="' + ADMIN_PATH + '/admin.js"');
    const body = Buffer.from(out, 'utf8');
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      ...COMMON_SEC_HEADERS,
      'Content-Security-Policy': HTML_CSP,
    });
    res.end(req.method === 'HEAD' ? undefined : body);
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
  // 安卓 APK 从 file:// 页面拉更新信息，需要允许 null 来源读取这个公开 JSON
  if (pathname === '/update.json') {
    res._cors = corsHeadersFor(req);
    res._corp = 'cross-origin';
    return sendFile(req, res, path.join(PUBLIC_DIR, 'update.json'));
  }
  if (pathname === ADMIN_PATH || pathname === ADMIN_PATH + '/') {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return sendAdminHtml(req, res);
  }
  if (pathname === ADMIN_PATH + '/admin.css' || pathname === ADMIN_PATH + '/admin.js') {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return sendFile(req, res, path.join(PUBLIC_DIR, pathname.slice(ADMIN_PATH.length + 1)));
  }
  // 旧后台地址与后台静态文件不再暴露
  if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin.html' || pathname === '/admin.css' || pathname === '/admin.js') {
    return sendJson(res, 404, { ok: false, msg: 'not found' });
  }
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return sendJson(res, 400, { ok: false, msg: 'bad path' }); }
  if (rel.includes('\0')) return sendJson(res, 400, { ok: false, msg: 'bad path' });
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) return sendJson(res, 403, { ok: false, msg: 'forbidden' });
  if (filePath === path.join(PUBLIC_DIR, 'admin.html') || filePath === path.join(PUBLIC_DIR, 'admin.css') || filePath === path.join(PUBLIC_DIR, 'admin.js')) {
    return sendJson(res, 404, { ok: false, msg: 'not found' });
  }
  // 不暴露隐藏文件（.git、.env 之类）
  if (path.relative(PUBLIC_DIR, filePath).split(path.sep).some((seg) => seg.startsWith('.'))) {
    return sendJson(res, 404, { ok: false, msg: 'not found' });
  }
  sendFile(req, res, filePath);
}

/* ---------------- 管理端数据视图 ---------------- */
function adminUserView(u) {
  const pu = publicUser(u);
  pu.lastIp = u.lastIp || '';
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

/* ---------------- AI 内容审查 ---------------- */
const AI_LEVEL_RANK = { low: 1, medium: 2, high: 3 };
const AI_RULES = [
  { cat: '未成年色情', level: 'high', why: '涉及未成年人色情内容', re: /(?:未成年|萝莉|幼女|学生妹|小学生|初中生).{0,10}(?:裸|色情|约炮|性交易|福利)|(?:裸照|裸聊|色情).{0,10}(?:未成年|学生)/i },
  { cat: '违法交易', level: 'high', why: '涉及违法犯罪或违禁品交易', re: /冰毒|海洛因|摇头丸|大麻|毒品|买枪|卖枪|枪支|弹药|雷管|炸弹|制毒|洗钱|跑分|网赌|赌博网站|博彩平台|招嫖|卖淫|嫖娼|代孕/i },
  { cat: '诈骗引流', level: 'high', why: '疑似诈骗或诱导转账', re: /刷单|刷信誉|兼职日结|高返利|稳赚不赔|躺赚|内部渠道|带你赚钱|扫码领.{0,6}(?:红包|福利)|中奖.{0,6}(?:领取|填)|解冻费|保证金|验证码发我|冒充客服/i },
  { cat: '暴力威胁', level: 'high', why: '涉及暴力威胁或人身安全', re: /弄死你|杀了你|砍死你|报复社会|炸学校|炸掉|恐怖袭击|带刀|捅死|人肉.{0,6}(?:住址|地址|全家)/i },
  { cat: '自伤风险', level: 'high', why: '可能有自伤风险，建议优先关怀核实，不要直接处罚', re: /自杀|轻生|割腕|跳楼|不想活了|结束生命|吞药|烧炭/i },
  { cat: '色情低俗', level: 'medium', why: '涉及低俗或色情招揽', re: /约炮|一夜情|裸聊|看片|黄片|成人视频|色情网站|福利姬|文爱|磕炮|调教/i },
  { cat: '辱骂骚扰', level: 'medium', why: '疑似人身攻击或辱骂', re: /傻逼|智障|脑残|废物|垃圾东西|贱人|婊子|去死|滚蛋|操你|草泥马|nmsl|你妈死了/i },
  { cat: '隐私泄露', level: 'medium', why: '涉及隐私曝光或人肉搜索', re: /开盒|人肉|身份证号|家庭住址|裸照|私密照|曝光.{0,6}(?:电话|住址|学校)|手机号.{0,4}(?:曝光|发出来)/i },
  { cat: '联系方式引流', level: 'medium', why: '包含手机号、社交账号等站外联系方式', re: /(?<!\d)1[3-9]\d{9}(?!\d)|(?:加|加我|联系|私聊).{0,4}(?:微信|vx|v信|qq|q群|telegram|飞机)|(?:微信|vx|v信|qq|telegram|飞机号)\s*[:：]?\s*[A-Za-z0-9_\-]{5,}|[\w.+-]+@[\w-]+\.[A-Za-z]{2,}/i },
  { cat: '外链广告', level: 'low', why: '包含站外链接，可能用于广告或引流', re: /https?:\/\/|www\.[a-z0-9-]+\.[a-z]{2,}|(?:点击|访问|打开).{0,8}(?:链接|网址|网站)/i },
  { cat: '广告推销', level: 'low', why: '疑似广告推销内容', re: /代购|低价出售|接单|下单联系|有需要联系|优惠券|代理加盟|推广返佣/i },
];

function aiMatches(text, re) {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  const out = [];
  let m, guard = 0;
  while ((m = g.exec(text)) && guard++ < 20) {
    out.push(m[0]);
    if (!m[0]) g.lastIndex++;
  }
  return out;
}

function aiNormalizeScope(raw) {
  const v = String(raw == null ? '7' : raw).trim();
  if (v === 'all' || v === '0') return 0;
  const n = Number(v);
  if (!Number.isFinite(n)) return 7;
  return Math.min(3650, Math.max(1, Math.round(n)));
}

function aiReviewStatus(id) {
  const r = db.aiReview && db.aiReview[id];
  return r && r.status ? r.status : 'pending';
}

function aiSuggestion(level, category) {
  if (category === '自伤风险') return '建议先人工核实并关怀，不要直接封禁';
  if (level === 'high') return '建议删除内容，并按情节禁言或封禁';
  if (level === 'medium') return '建议删除内容，视情况禁言提醒';
  return '建议人工复核，必要时提醒用户';
}

function aiCollectContent({ days = 7, type = 'all', limit = 400 } = {}) {
  const cutoff = days > 0 ? Date.now() - days * 86400000 : 0;
  const roomMap = new Map(db.rooms.map((r) => [r.id, r.name]));
  const userMap = new Map(db.users.map((u) => [u.id, u]));
  const items = [];
  if (type !== 'bottles') {
    for (const m of db.messages) {
      if (cutoff && (m.ts || 0) < cutoff) continue;
      const content = oneLine(clean(m.text || '', 2000)).slice(0, 600);
      if (!content) continue;
      const u = userMap.get(m.userId);
      items.push({
        id: 'msg:' + m.id, targetType: 'message', targetId: m.id,
        userId: m.userId || '', author: m.name || (u && u.nickname) || '未知用户',
        username: m.username || (u && u.username) || '', roomName: roomMap.get(m.roomId) || '已删除房间',
        ts: m.ts || 0, content, media: !!m.media, kind: m.kind || '',
      });
    }
  }
  if (type !== 'messages') {
    for (const b of db.bottles) {
      if (cutoff && (b.ts || 0) < cutoff) continue;
      const content = oneLine(clean(b.text || '', 300)).slice(0, 600);
      if (!content) continue;
      const u = userMap.get(b.userId);
      items.push({
        id: 'bottle:' + b.id, targetType: 'bottle', targetId: b.id,
        userId: b.userId || '', author: b.name || (u && u.nickname) || '未知用户',
        username: (u && u.username) || '', roomName: '漂流瓶',
        ts: b.ts || 0, content, media: false, kind: '',
      });
      for (const r of (Array.isArray(b.replies) ? b.replies : [])) {
        const rc = oneLine(clean(r.text || '', 200)).slice(0, 600);
        if (!rc) continue;
        const ru = userMap.get(r.userId);
        items.push({
          id: 'reply:' + b.id + ':' + r.id, targetType: 'bottle_reply', targetId: b.id + ':' + r.id,
          userId: r.userId || '', author: r.name || (ru && ru.nickname) || '未知用户',
          username: (ru && ru.username) || '', roomName: '漂流瓶回复',
          ts: r.ts || 0, content: rc, media: false, kind: '',
        });
      }
    }
  }
  items.sort((a, b) => b.ts - a.ts);
  return items.slice(0, limit);
}

function aiScanContent({ days = 7, type = 'all', limit = 400 } = {}) {
  const items = aiCollectContent({ days, type, limit });
  const findings = [];
  const byId = new Map();
  const groups = new Map();

  for (const it of items) {
    const cats = [], whys = [], evidences = [];
    let level = '';
    for (const rule of AI_RULES) {
      const ms = aiMatches(it.content, rule.re);
      if (!ms.length) continue;
      if (!cats.includes(rule.cat)) { cats.push(rule.cat); whys.push(rule.why); }
      for (const x of ms) evidences.push(String(x).slice(0, 28));
      if (!level || AI_LEVEL_RANK[rule.level] > AI_LEVEL_RANK[level]) level = rule.level;
    }
    if (level) {
      const ev = [...new Set(evidences)].slice(0, 4);
      const f = {
        ...it, level, category: cats[0], categories: cats,
        reason: whys.join('；') + (ev.length ? '（命中：' + ev.map((x) => '“' + x + '”').join('、') + '）' : ''),
        evidence: ev, suggestion: aiSuggestion(level, cats[0]), source: 'rules', status: aiReviewStatus(it.id),
      };
      findings.push(f); byId.set(f.id, f);
    }
    if (it.targetType === 'message' && it.content.length >= 2) {
      const norm = it.content.replace(/[\s\p{P}\p{S}]+/gu, '').toLowerCase();
      if (norm.length >= 2) {
        const key = it.userId + '|' + norm;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(it);
      }
    }
  }

  for (const arr of groups.values()) {
    if (arr.length < 3) continue;
    const it = arr[0];
    const exist = byId.get(it.id);
    if (exist) {
      if (!exist.categories.includes('刷屏')) {
        exist.categories.push('刷屏');
        exist.reason += '；同一内容重复发送 ' + arr.length + ' 次，疑似刷屏';
      }
    } else {
      const f = {
        ...it, level: 'low', category: '刷屏', categories: ['刷屏'],
        reason: '同一内容重复发送 ' + arr.length + ' 次，疑似刷屏', evidence: [String(arr.length)],
        suggestion: aiSuggestion('low', '刷屏'), source: 'rules', status: aiReviewStatus(it.id),
      };
      findings.push(f); byId.set(f.id, f);
    }
  }

  findings.sort((a, b) => (AI_LEVEL_RANK[b.level] - AI_LEVEL_RANK[a.level]) || ((b.ts || 0) - (a.ts || 0)));
  const counts = { high: 0, medium: 0, low: 0, resolved: 0, pending: 0 };
  for (const f of findings) {
    if (f.status === 'pending') { counts[f.level]++; counts.pending++; }
    else counts.resolved++;
  }
  return { items, findings, counts, scanned: items.length, scannedAt: Date.now() };
}

function aiPacketMarkdown({ days = 7, type = 'all' } = {}) {
  const items = aiCollectContent({ days, type, limit: 180 });
  const lines = [];
  lines.push('# 昕屿社区内容安全审查任务');
  lines.push('');
  lines.push('你是一名中文社区内容安全审查员。请逐条阅读下面的聊天室消息和漂流瓶，只标出**确实可能违规**的内容，正常闲聊、玩笑、普通音乐/生活讨论不要标。');
  lines.push('');
  lines.push('审查类别：');
  lines.push('- high：未成年色情、违法犯罪/违禁品交易、诈骗刷单、暴力威胁、自伤风险');
  lines.push('- medium：色情低俗招揽、辱骂骚扰、隐私泄露/人肉、手机号/微信/QQ 等联系方式引流');
  lines.push('- low：外链广告、广告推销、刷屏');
  lines.push('- 涉及自伤风险的内容只建议关怀核实，不要建议处罚。');
  lines.push('');
  lines.push('请只输出一个 JSON 对象，不要输出 Markdown 代码块或解释，格式如下：');
  lines.push('{"findings":[{"id":"内容ID","level":"high|medium|low","category":"类别","reason":"中文原因","suggestion":"处理建议"}]}');
  lines.push('');
  lines.push('## 待审内容（共 ' + items.length + ' 条）');
  for (const it of items) {
    const escapePromptMarkup = (v) => String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const safe = escapePromptMarkup(it.content);
    const meta = [it.targetType === 'bottle' ? '漂流瓶' : '聊天', it.author + (it.username ? ' @' + it.username : ''), it.roomName, new Date(it.ts).toISOString()].join(' | ');
    lines.push('<item id="' + escapePromptMarkup(it.id) + '" meta="' + escapePromptMarkup(meta) + '">' + safe + '</item>');
  }
  return { markdown: lines.join('\n'), count: items.length, generatedAt: Date.now() };
}

function aiParseJsonText(text) {
  let s = String(text || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try { return JSON.parse(s); } catch {}
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch {} }
  const c = s.indexOf('['), d = s.lastIndexOf(']');
  if (c >= 0 && d > c) { try { return JSON.parse(s.slice(c, d + 1)); } catch {} }
  return null;
}

function aiEndpointUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (u.username || u.password) return null;
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return null;
  let p = u.pathname.replace(/\/+$/, '');
  if (!/\/chat\/completions$/.test(p)) p += '/chat/completions';
  return u.origin + p;
}

async function aiRunLlmReview({ endpoint, apiKey, model, days = 7, type = 'all' }) {
  const url = aiEndpointUrl(endpoint);
  if (!url) throw httpErr(400, 'AI 接口地址需为 https:// 开头（本地 localhost 可用 http://）');
  const useModel = clean(model, 80);
  if (!useModel) throw httpErr(400, '请填写模型名称，例如 deepseek-chat');
  const key = String(apiKey || '').trim();
  if (key.length > 300) throw httpErr(400, 'API Key 太长');
  const isLocal = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(url);
  if (!key && !isLocal) throw httpErr(400, '请填写 API Key');
  const scan = aiScanContent({ days, type, limit: 400 });
  const items = scan.items.slice(0, 180);
  const trimmed = [];
  let chars = 0;
  for (const it of items) {
    const row = { id: it.id, type: it.targetType, author: it.author, room: it.roomName, time: new Date(it.ts).toISOString(), text: it.content.slice(0, 400) };
    const len = JSON.stringify(row).length;
    if (chars + len > 14000 && trimmed.length >= 20) break;
    trimmed.push(row); chars += len;
  }
  const system = '你是中文社区内容安全审查员。只标出确实可能违规的内容，正常闲聊、玩笑和普通讨论不要标。类别：high=未成年色情/违法犯罪/诈骗/暴力威胁/自伤风险；medium=色情招揽/辱骂/隐私泄露/联系方式引流；low=外链广告/广告推销/刷屏。自伤风险只建议关怀核实，不建议处罚。只输出 JSON 对象，格式：{"findings":[{"id":"内容ID","level":"high|medium|low","category":"类别","reason":"中文原因","suggestion":"处理建议"}]}。不要输出解释、不要 Markdown 代码块。';
  const user = '请审查下面 ' + trimmed.length + ' 条内容（JSON 数组）。只返回严格 JSON，不要输出别的文字：\n' + JSON.stringify(trimmed);
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), 45000);
  let resp, rawText;
  try {
    resp = await fetch(url, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
      body: JSON.stringify({ model: useModel, temperature: 0.1, messages: [ { role: 'system', content: system }, { role: 'user', content: user } ] }),
    });
    rawText = await resp.text();
  } catch (e) {
    clearTimeout(tm);
    if (e && e.name === 'AbortError') throw httpErr(504, 'AI 接口超时，请稍后重试');
    throw httpErr(502, '连不上 AI 接口，请检查接口地址或网络');
  }
  clearTimeout(tm);
  if (rawText.length > 2000000) throw httpErr(502, 'AI 返回内容过大');
  let data;
  try { data = JSON.parse(rawText); } catch { throw httpErr(502, 'AI 接口返回的不是 JSON（HTTP ' + resp.status + '）'); }
  if (!resp.ok) {
    const em = data && data.error && (data.error.message || data.error.msg) ? String(data.error.message || data.error.msg).slice(0, 160) : ('HTTP ' + resp.status);
    throw httpErr(502, 'AI 接口报错：' + em);
  }
  const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!content) throw httpErr(502, 'AI 接口没有返回内容');
  const parsed = aiParseJsonText(content);
  const arr = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.findings) ? parsed.findings : null);
  if (!arr) throw httpErr(502, 'AI 返回不是约定 JSON，请重试或换一个模型');
  const merged = aiMergeExternalFindings(scan, arr);
  return { ...merged, scanned: scan.items.length, reviewed: trimmed.length, model: useModel, reviewedAt: Date.now() };
}

function aiMergeExternalFindings(scan, arr) {
  const itemMap = new Map(scan.items.map((it) => [it.id, it]));
  const baseMap = new Map(scan.findings.map((f) => [f.id, f]));
  const merged = new Map(baseMap);
  for (const f of scan.findings) { f.source = 'rules'; f.status = aiReviewStatus(f.id); }
  let aiCount = 0;
  for (const r of arr) {
    if (!r || typeof r !== 'object') continue;
    const id = String(r.id || '').trim();
    const it = itemMap.get(id);
    if (!it) continue;
    const lv = ['high', 'medium', 'low'].includes(r.level) ? r.level : 'medium';
    const category = clean(r.category || 'AI 标记', 24) || 'AI 标记';
    const reason = clean(r.reason || 'AI 判断可能违规', 180) || 'AI 判断可能违规';
    const suggestion = clean(r.suggestion || aiSuggestion(lv, category), 100) || aiSuggestion(lv, category);
    const f = {
      ...it, level: lv, category, categories: [category], reason, evidence: [],
      suggestion, source: 'ai', status: aiReviewStatus(it.id),
    };
    merged.set(id, f); aiCount++;
  }
  const findings = [...merged.values()].sort((a, b) => (AI_LEVEL_RANK[b.level] - AI_LEVEL_RANK[a.level]) || ((b.ts || 0) - (a.ts || 0)));
  const counts = { high: 0, medium: 0, low: 0, resolved: 0, pending: 0 };
  for (const f of findings) {
    if (f.status === 'pending') { counts[f.level]++; counts.pending++; } else counts.resolved++;
  }
  return { findings, counts, aiFlagged: aiCount };
}

function aiCheckWatchToken(raw) {
  const got = String(raw || '');
  const want = String(db.aiWatchToken || '');
  if (!got || !want || got.length !== want.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want)); } catch { return false; }
}

function aiFindingPublic(f) {
  return {
    id: f.id, targetType: f.targetType, targetId: f.targetId, userId: f.userId,
    author: f.author, username: f.username, roomName: f.roomName, ts: f.ts,
    content: f.content, media: !!f.media, kind: f.kind || '',
    level: f.level, category: f.category, categories: f.categories || [f.category],
    reason: f.reason, evidence: f.evidence || [], suggestion: f.suggestion,
    source: f.source || 'rules', status: f.status || 'pending',
  };
}

/* ---------------- API 路由 ---------------- */
const notifyApi = initNotify({ db, saveDb, sendJson, readBody, requireAuth, sendToUser });
const notifyUser = (userId, item) => { try { return notifyApi.push(userId, item); } catch { return null; } };
const games = initGames({ DATA_DIR, sendJson, readBody, requireAuth, COMMON_SEC_HEADERS, sendToUser, areFriends, findUser: findUserById, notify: notifyUser });
const voice = initVoice({ DATA_DIR, sendJson, readBody, requireAuth, COMMON_SEC_HEADERS, filterText: filterSensitive, onAudit: (actor, action, targetId, targetName, detail) => { try { addAudit(actor, action, 'voice', targetId, targetName, detail); saveDb(); } catch {} } });
const listen = initListen({ DATA_DIR, sendJson, readBody, requireAuth, COMMON_SEC_HEADERS, filterText: filterSensitive });
const pointsApi = initPoints({ db, saveDb, saveDbNow, sendJson, readBody, requireAuth, sendToUser });
const dressApi = initDress({ db, saveDb, saveDbNow, sendJson, readBody, requireAuth, sendToUser, uploadDir: UPLOAD_DIR });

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
    return sendJson(res, 200, { ok: true, at: Date.now() });
  }

  /* ================= 全站整点大事件（V4-5）：只读状态 + 提交答案 2 个最小接口 ================= */
  if (m === 'GET' && p === '/api/hourly/state') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    try { hourlyTick(hourlyNow()); } catch {}
    return sendJson(res, 200, hourlyStateFor(a.user));
  }
  if (m === 'POST' && p === '/api/hourly/answer') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const b = await readBody(req).catch(() => null);
    if (!b) return sendJson(res, 400, { ok: false, msg: '请求格式不对' });
    try { hourlyTick(hourlyNow()); } catch {}
    const now = hourlyNow();
    const s = hourlyMem.session;
    if (!s) return sendJson(res, 409, { ok: false, code: 'NOT_LIVE', msg: '现在没有正在进行的整点赛' });
    const qIdx = Number(b.q);
    if (!s.qOpen || qIdx !== s.qIdx) return sendJson(res, 409, { ok: false, code: 'Q_CLOSED', msg: '这题已经结束啦，等下一题', qIdx: s.qIdx });
    const opt = Number(b.opt);
    if (!Number.isInteger(opt) || opt < 0 || opt > 3) return sendJson(res, 400, { ok: false, msg: '选项不对' });
    const p = hourlyPlayer(s, a.user.id, a.user.nickname || a.user.username);
    if (p.answered[s.qIdx]) return sendJson(res, 409, { ok: false, code: 'ALREADY', msg: '这题你已经答过啦', qIdx: s.qIdx });
    const q = s.questions[s.qIdx];
    const ok = opt === q.ans;
    const elapsed = Math.max(0, Math.min(s.mode.qMs, now - s.qStartAt));
    const ratio = Math.max(0, 1 - elapsed / s.mode.qMs);
    const gain = ok ? Math.round(s.mode.base + s.mode.bonus * ratio) : 0;
    p.answered[s.qIdx] = { opt, ok: ok ? 1 : 0, gain, ms: elapsed };
    if (ok) { p.score += gain; p.correct += 1; if (elapsed < p.bestMs) p.bestMs = elapsed; }
    // 排行榜有变化才广播，并且最多 1.2 秒一条，防止全站刷屏
    const top = hourlyTop(s, 10);
    const sig = top.map((x) => x.userId + ':' + x.score).join('|');
    if (sig !== hourlyMem.topSig && now - hourlyMem.topAt >= 1200) {
      hourlyMem.topSig = sig; hourlyMem.topAt = now;
      broadcast('hourly:top', { id: s.id, top, totalPlayers: s.players.size, qIdx: s.qIdx });
    }
    return sendJson(res, 200, { ok: true, correct: ok, gain, score: p.score, rank: hourlyRankOf(s, a.user.id), correctCount: p.correct, qIdx: s.qIdx, ms: elapsed, qTotal: s.mode.qTotal });
  }

  /* ================= 多人游戏 ================= */
  if (p.startsWith('/api/games')) {
    return games.handleApi(req, res, url);
  }

  /* ================= 语音厅 ================= */
  if (p.startsWith('/api/voice')) {
    return voice.handleApi(req, res, url);
  }

  /* ================= 一起听 ================= */
  if (p.startsWith('/api/listen')) {
    return listen.handleApi(req, res, url);
  }

  /* ================= 系统通知中心 ================= */
  if (p.startsWith('/api/notifications')) {
    return notifyApi.handleApi(req, res, url);
  }

  /* ================= 签到 / 任务 / 积分商城 ================= */
  if (p.startsWith('/api/points/')) {
    return pointsApi.handleApi(req, res, url);
  }

  /* ================= 主题与装扮 ================= */
  if (p.startsWith('/api/dress/')) {
    return dressApi.handleApi(req, res, url);
  }

  /* ================= AI 审查员只读接口（个人 Agent 定时拉取） ================= */
  if ((m === 'GET' || m === 'POST') && p === '/api/ai-review/inspect') {
    const hdr = String(req.headers['x-ai-review-token'] || '');
    const auth = String(req.headers.authorization || '');
    const bearer = /^Bearer\s+(.+)$/i.exec(auth);
    const token = hdr || (bearer ? bearer[1].trim() : '') || '';
    if (!aiCheckWatchToken(token)) return sendJson(res, 401, { ok: false, code: 'AI_TOKEN', msg: 'AI 审查令牌无效，请让管理员在后台「AI 审查」里生成' });
    const days = aiNormalizeScope(url.searchParams.get('days') || '7');
    const type = ['all', 'messages', 'bottles'].includes(url.searchParams.get('type') || '') ? url.searchParams.get('type') : 'all';
    const includeResolved = url.searchParams.get('includeResolved') === '1';
    const scan = aiScanContent({ days, type, limit: 400 });
    const list = (includeResolved ? scan.findings : scan.findings.filter((f) => f.status === 'pending')).slice(0, 200);
    return sendJson(res, 200, {
      ok: true, community: '昕屿 XIN ISLE', version: VERSION, generatedAt: Date.now(),
      scope: { days, type }, counts: scan.counts, scanned: scan.scanned,
      findingCount: list.length, findings: list.map(aiFindingPublic),
    });
  }

  /* ================= 账号 ================= */
  if (m === 'POST' && p === '/api/auth/register') {
    if (hitRegisterLimit(ip)) { req.resume(); return sendJson(res, 429, { ok: false, msg: '注册太频繁了，请过一会儿再试' }); }
    if (db.users.length === 0 && !firstAdminAllowed(req)) {
      req.resume();
      return sendJson(res, 403, { ok: false, code: 'SETUP_REQUIRED', msg: '系统尚未初始化管理员，请先通过服务器环境变量完成管理员初始化' });
    }
    if (db.settings.allowRegister === false && db.users.length > 0) {
      req.resume();
      return sendJson(res, 403, { ok: false, code: 'REGISTER_CLOSED', msg: '管理员暂时关闭了新用户注册' });
    }
    const b = await readBody(req);
    const uv = validateUsername(b.username);
    if (uv.error) return sendJson(res, 400, { ok: false, msg: uv.error });
    if (findUserByUsername(uv.username)) return sendJson(res, 409, { ok: false, msg: '这个用户名已经被注册了' });
    const nickname = oneLine(clean(b.nickname || b.username, MAX_NAME)).slice(0, MAX_NAME);
    if (!nickname) return sendJson(res, 400, { ok: false, msg: '昵称不能为空' });
    const pv = validatePassword(b.password, { username: uv.username, nickname });
    if (pv.error) return sendJson(res, 400, { ok: false, msg: pv.error });

    const firstAdmin = db.users.length === 0;
    const passHash = await hashPasswordAsync(pv.password);
    const user = makeUser({ username: uv.username, nickname, passHash, role: firstAdmin ? 'admin' : 'user' });
    user.lastLoginAt = Date.now();
    user.lastSeenAt = user.lastLoginAt;
    user.lastIp = ip;
    db.users.push(user);
    if (firstAdmin) addAudit(user, 'admin.bootstrap', 'user', user.id, user.nickname, '初始化第一位管理员');
    const sess = createSession(user.id, req, user.role, false);
    saveDbNow();
    return respondSession(res, { ok: true, user: publicUser(user), firstAdmin, settings: publicSettings() }, sess.token, sess.ttl, req);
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
    let passOk = false;
    if (user && password.length <= 128) passOk = await verifyPasswordAsync(password, user.passHash);
    else await verifyPasswordAsync(password.slice(0, 128), DUMMY_HASH);
    if (!user || !passOk) {
      recordLoginFail(userKey);
      return sendJson(res, 401, { ok: false, code: 'BAD_CREDENTIALS', msg: '用户名或密码不对' });
    }
    clearLoginFail(userKey);
    // 旧版 s1 哈希登录成功后自动升级；s2/s3 保持不变
    if (needsPasswordRehash(user.passHash)) user.passHash = await hashPasswordAsync(password);
    expireModeration(user);
    if (user.ban) {
      return sendJson(res, 403, {
        ok: false, code: 'BANNED',
        msg: '账号已被封禁：' + banText(user.ban) + (user.ban.reason ? '，原因：' + user.ban.reason : ''),
        ban: user.ban,
      });
    }
    let adminMfa = false;
    if ((user.role || 'user') === 'admin') {
      const nowTotp = Date.now();
      if (!user.totp || !user.totp.enabled) {
        const ch = issueTotpSetup(user);
        return sendJson(res, 200, {
          ok: true, mfa: 'totp_setup', username: user.username,
          setupToken: ch.token, secret: ch.secret, otpauth: totpSetupUri(user, ch.secret),
        });
      }
      const code = typeof b.totp === 'string' ? b.totp.trim() : '';
      if (!code) return sendJson(res, 200, { ok: true, mfa: 'totp_required', username: user.username });
      const vr = verifyUserTotp(user, code, nowTotp);
      if (!vr.ok) {
        recordLoginFail(userKey);
        return sendJson(res, 401, { ok: false, code: 'BAD_TOTP', msg: '两步验证码不对或已过期，请重新输入' });
      }
      user.totp.lastStep = vr.step;
      adminMfa = true;
      clearLoginFail(userKey);
    }
    const now = Date.now();
    user.lastLoginAt = now;
    user.lastSeenAt = now;
    user.lastIp = ip;
    const sess = createSession(user.id, req, user.role, adminMfa);
    if (user.role === 'admin') {
      addAudit(user, 'admin.login', 'user', user.id, user.nickname, '管理员登录后台（IP ' + ip + '）');
    }
    saveDbNow();
    return respondSession(res, { ok: true, user: publicUser(user), settings: publicSettings() }, sess.token, sess.ttl, req);
  }

  if (m === 'POST' && p === '/api/auth/logout') {
    const a = authOf(req, url);
    if (a.error) {
      if (parseCookies(req)[SID_COOKIE] || isWebClient(req)) clearSessionCookie(res);
      return sendJson(res, 200, { ok: true }); // 已失效也算退出成功
    }
    delete db.sessions[a.tokenKey];
    saveDb();
    closeSessionConns(a.tokenKey);
    if (a.via === 'cookie' || parseCookies(req)[SID_COOKIE] || isWebClient(req)) clearSessionCookie(res);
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

  if (m === 'POST' && p === '/api/auth/avatar') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const b = await readBody(req);
    const raw = typeof b.avatar === 'string' ? b.avatar.trim() : '';
    if (!raw) {
      a.user.avatar = '';
      saveDbNow();
      broadcast('avatars:update', { userId: a.user.id, avatar: '' });
      sendToUser(a.user.id, 'me:update', { user: publicUser(a.user), settings: publicSettings() });
      return sendJson(res, 200, { ok: true, user: publicUser(a.user) });
    }
    if (raw.length > 60000) return sendJson(res, 413, { ok: false, msg: '头像图片太大，换一张小一点的吧' });
    const mm = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(raw);
    if (!mm) return sendJson(res, 400, { ok: false, msg: '头像格式不对，请选择 JPG / PNG / WebP 图片' });
    const mime = 'image/' + mm[1];
    let buf;
    try { buf = Buffer.from(mm[2], 'base64'); } catch { buf = null; }
    if (!buf || !buf.length || buf.length > 40000) return sendJson(res, 413, { ok: false, msg: '头像图片太大，换一张小一点的吧' });
    if (!sniffUpload(buf, mime)) return sendJson(res, 415, { ok: false, msg: '头像文件损坏或格式不对' });
    a.user.avatar = 'data:' + mime + ';base64,' + buf.toString('base64');
    saveDbNow();
    addAudit(a.user, 'user.avatar_update', 'user', a.user.id, a.user.nickname, '更新个人头像');
    broadcast('avatars:update', { userId: a.user.id, avatar: a.user.avatar });
    sendToUser(a.user.id, 'me:update', { user: publicUser(a.user), settings: publicSettings() });
    return sendJson(res, 200, { ok: true, user: publicUser(a.user) });
  }

  if (m === 'POST' && p === '/api/auth/totp/setup') {
    const b = await readBody(req);
    const token = typeof b.setupToken === 'string' ? b.setupToken : '';
    const ch = token ? totpSetupChallenges.get(token) : null;
    const fail = (code, msg) => sendJson(res, 400, { ok: false, code, msg });
    if (!ch || ch.expiresAt <= Date.now()) {
      if (ch) totpSetupChallenges.delete(token);
      return fail('SETUP_EXPIRED', '绑定已过期，请重新登录获取二维码');
    }
    ch.attempts = (ch.attempts || 0) + 1;
    if (ch.attempts > 8) {
      totpSetupChallenges.delete(token);
      return fail('SETUP_EXPIRED', '验证码错误次数太多，请重新登录获取二维码');
    }
    const user = findUserById(ch.userId);
    if (!user || (user.role || 'user') !== 'admin') {
      totpSetupChallenges.delete(token);
      return fail('SETUP_EXPIRED', '账号状态已变化，请重新登录');
    }
    if (user.totp && user.totp.enabled) {
      totpSetupChallenges.delete(token);
      return fail('ALREADY_ENABLED', '这个账号已经绑定两步验证，请直接登录');
    }
    const vr = verifyTotpSecret(ch.secret, b.code, Date.now());
    if (!vr.ok) return fail('BAD_TOTP', '验证码不对，请确认手机时间准确后重新输入');
    totpSetupChallenges.delete(token);
    user.totp = { enabled: true, secret: ch.secret, enabledAt: Date.now(), lastStep: vr.step };
    // 绑定两步验证时作废该账号此前所有登录态，避免旧会话残留
    revokeUserSessions(user.id, null, 'kicked', { reason: '管理员已绑定两步验证，请重新登录' });
    const now = Date.now();
    user.lastLoginAt = now;
    user.lastSeenAt = now;
    user.lastIp = ip;
    const sess = createSession(user.id, req, 'admin', true);
    addAudit(user, 'admin.totp_enable', 'user', user.id, user.nickname, '管理员绑定两步验证（TOTP）');
    addAudit(user, 'admin.login', 'user', user.id, user.nickname, '管理员登录后台（IP ' + ip + '）');
    saveDbNow();
    return respondSession(res, { ok: true, user: publicUser(user), settings: publicSettings() }, sess.token, sess.ttl, req);
  }

  if (m === 'POST' && p === '/api/auth/password') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const failKey = 'pwd:' + a.user.id;
    if (loginLocked(failKey)) return sendJson(res, 429, { ok: false, msg: '原密码错误次数太多，请 15 分钟后再试' });
    const b = await readBody(req);
    const oldPassword = typeof b.oldPassword === 'string' ? b.oldPassword : '';
    if (oldPassword.length > 128 || !(await verifyPasswordAsync(oldPassword, a.user.passHash))) {
      recordLoginFail(failKey);
      return sendJson(res, 403, { ok: false, code: 'BAD_OLD_PASSWORD', msg: '原密码不对' });
    }
    clearLoginFail(failKey);
    const pv = validatePassword(b.newPassword, { username: a.user.username, nickname: a.user.nickname });
    if (pv.error) return sendJson(res, 400, { ok: false, msg: pv.error });
    if (await verifyPasswordAsync(pv.password, a.user.passHash)) return sendJson(res, 400, { ok: false, msg: '新密码不能和原密码一样' });
    a.user.passHash = await hashPasswordAsync(pv.password);
    // 改密后所有旧会话立即失效，并为当前设备签发全新 token（防会话固定/旧 token 重放）
    revokeUserSessions(a.user.id, a.tokenKey, 'kicked', { reason: '密码已修改，请重新登录' });
    delete db.sessions[a.tokenKey];
    closeSessionConns(a.tokenKey);
    const sess = createSession(a.user.id, req, a.user.role, a.session.mfa === true);
    addAudit(a.user, 'user.password_change', 'user', a.user.id, a.user.nickname, '用户修改密码，全部旧会话已失效');
    saveDbNow();
    return respondSession(res, { ok: true }, sess.token, sess.ttl, req);
  }

  // 管理员敏感操作前的二次身份确认：必须重新输入当前密码
  if (m === 'POST' && p === '/api/auth/verify-password') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    if (!hasAdminPower(a)) return sendJson(res, 403, { ok: false, code: 'FORBIDDEN', msg: '需要管理员两步验证后操作' });
    const failKey = 'sudo:' + a.user.id;
    if (loginLocked(failKey)) return sendJson(res, 429, { ok: false, msg: '密码错误次数太多，请 15 分钟后再试' });
    const b = await readBody(req);
    const pw = typeof b.password === 'string' ? b.password : '';
    if (pw.length > 128 || !(await verifyPasswordAsync(pw, a.user.passHash))) {
      recordLoginFail(failKey);
      return sendJson(res, 403, { ok: false, code: 'BAD_PASSWORD', msg: '管理员密码不对' });
    }
    clearLoginFail(failKey);
    a.session.sudoUntil = Date.now() + ADMIN_SUDO_MS;
    saveDbNow();
    return sendJson(res, 200, { ok: true, sudoUntil: a.session.sudoUntil });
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
      avatars: Object.fromEntries(db.users.filter((u) => u && u.avatar).map((u) => [u.id, u.avatar])),
      settings: publicSettings(),
      serverTime: Date.now(),
      version: VERSION,
      retentionHours: RETENTION_HOURS,
    });
  }

  // 媒体上传：直接收原始二进制（body = 文件），登录后才可以传
  if (m === 'POST' && p === '/api/upload') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    if (db.settings.readOnly && !hasAdminPower(a)) { req.resume(); return sendJson(res, 403, { ok: false, code: 'READONLY', msg: '全站维护中，暂时不能发送图片或视频' }); }
    if (a.user.mute) { req.resume(); return sendJson(res, 403, { ok: false, code: 'MUTED', msg: '你已被禁言，暂时不能发送图片、视频或语音' }); }
    if (hitWindow(uploadHits, a.user.id, 10 * 60 * 1000, 60)) { req.resume(); return sendJson(res, 429, { ok: false, msg: '上传太频繁了，歇一会儿再试' }); }
    const baseMime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const ext = UPLOAD_EXT_BY_MIME[baseMime];
    if (!ext) { req.resume(); return sendJson(res, 415, { ok: false, msg: '不支持这种文件，只能发 JPG/PNG/WebP 图片、MP4/WebM 视频或常见音频' }); }
    const isImage = baseMime.startsWith('image/');
    const isVideo = baseMime.startsWith('video/');
    const maxBytes = isImage ? MAX_UPLOAD_IMAGE : isVideo ? MAX_UPLOAD_VIDEO : MAX_UPLOAD_AUDIO;
    const buf = await readRawBody(req, maxBytes);
    if (!buf.length) return sendJson(res, 400, { ok: false, msg: '文件是空的' });
    if (!sniffUpload(buf, baseMime)) { req.resume(); return sendJson(res, 415, { ok: false, msg: '文件格式不对或已经损坏' }); }
    const kindChar = isImage ? 'i' : isVideo ? 'v' : 'a';
    const name = kindChar + '_' + crypto.randomBytes(12).toString('hex') + '.' + ext;
    try { fs.writeFileSync(path.join(UPLOAD_DIR, name), buf, { mode: 0o600 }); }
    catch { return sendJson(res, 500, { ok: false, msg: '保存文件失败，请稍后再试' }); }
    return sendJson(res, 200, {
      ok: true, mediaId: name, url: '/media/' + name,
      kind: isImage ? 'image' : isVideo ? 'video' : 'audio',
      mime: baseMime, size: buf.length,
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
    if (db.settings.readOnly && !hasAdminPower(a)) {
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
    if ((a.user.role || 'user') !== 'admin' && db.rooms.filter((r) => r.createdBy === a.user.id).length >= MAX_ROOMS_PER_USER) return sendJson(res, 429, { ok: false, msg: '每人最多创建 ' + MAX_ROOMS_PER_USER + ' 个频道（防刷），先找管理员删掉不用的吧' });
    if (db.rooms.length >= 60) return sendJson(res, 400, { ok: false, msg: '房间太多了，先删几个吧' });
    const room = { id: rid('r'), name, topic, createdAt: Date.now(), createdBy: a.user.id, announcement: '', admins: [], muted: {}, memories: [] };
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
      const before = Math.max(0, parseInt(url.searchParams.get('before') || '0', 10) || 0);
      const all = db.messages.filter((x) => x.roomId === room.id);
      const pool = before > 0 ? all.filter((x) => (Number(x.seq) || 0) < before) : all;
      const slice = pool.slice(-limit);
      const list = slice.map(publicMessage);
      const hasMore = pool.length > slice.length;
      const nextBefore = list.length ? (Number(list[0].seq) || 0) : 0;
      return sendJson(res, 200, { ok: true, room: roomPublic(room), messages: list, total: all.length, hasMore, nextBefore });
    }

    if (m === 'POST') {
      if (db.settings.readOnly && !hasAdminPower(a)) {
        return sendJson(res, 403, { ok: false, code: 'READONLY', msg: '全站维护中，暂时不能发言' });
      }
      if (a.user.mute) {
        return sendJson(res, 403, {
          ok: false, code: 'MUTED',
          msg: '你已被禁言：' + muteText(a.user.mute) + (a.user.mute.reason ? '，原因：' + a.user.mute.reason : ''),
          mute: a.user.mute,
        });
      }
      const rmute = roomMuteOf(room, a.user.id);
      if (rmute) {
        return sendJson(res, 403, { ok: false, code: 'ROOM_MUTED', msg: '你在本房间已被房管禁言' + (rmute.reason ? '：' + rmute.reason : '') + (rmute.until ? '，解除时间 ' + new Date(rmute.until).toLocaleString('zh-CN') : ''), mute: rmute });
      }
      const b = await readBody(req);
      let rawText = clean(b.text, MAX_TEXT + 1);
      if (rawText) rawText = filterSensitive(rawText);
      let media = null;
      let images = [];
      if (Array.isArray(b.mediaIds) && b.mediaIds.length) {
        for (const mid of b.mediaIds.slice(0, 9)) {
          const name = String(mid || '');
          const mk = uploadKindFromName(name);
          const fp = mediaFileByName(name);
          if (mk !== 'image' || !fp) return sendJson(res, 400, { ok: false, msg: '无效的图片文件' });
          let st; try { st = fs.statSync(fp); } catch { return sendJson(res, 400, { ok: false, msg: '图片已过期，请重新发送' }); }
          if (!st.isFile() || st.size <= 0) return sendJson(res, 400, { ok: false, msg: '图片不可用' });
          images.push({ url: '/media/' + name, mime: uploadMimeFromName(name), size: st.size, kind: 'image' });
        }
        media = images[0];
      } else if (b.mediaId) {
        const name = String(b.mediaId || '');
        const kind = uploadKindFromName(name);
        const fp = mediaFileByName(name);
        if (!kind || !fp) return sendJson(res, 400, { ok: false, msg: '无效的媒体文件' });
        let st;
        try { st = fs.statSync(fp); } catch { return sendJson(res, 400, { ok: false, msg: '媒体文件已过期或不存在，请重新发送' }); }
        if (!st.isFile() || st.size <= 0) return sendJson(res, 400, { ok: false, msg: '媒体文件不可用' });
        const num = (v, max) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(max, Math.round(n * 10) / 10)) : 0; };
        media = {
          url: '/media/' + name, mime: uploadMimeFromName(name), size: st.size, kind,
          width: num(b.width, 10000), height: num(b.height, 10000), duration: num(b.duration, 600),
        };
      }
      if (!media && !rawText) return sendJson(res, 400, { ok: false, msg: '消息不能为空' });
      if (rawText.length > MAX_TEXT) return sendJson(res, 400, { ok: false, msg: `消息太长啦（最多 ${MAX_TEXT} 字）` });
      if (media && media.kind === 'image' && !images.length) images = [media];
      const text = rawText || (media.kind === 'image' ? '[图片]' : media.kind === 'video' ? '[视频]' : '[语音]');
      if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '发得太快啦，歇两秒再发' });

      let replyTo = null;
      if (b.replyToId) {
        const src = db.messages.find((x) => x.id === b.replyToId && x.roomId === room.id);
        if (src) replyTo = { id: src.id, name: src.name, text: String(src.text || '[消息]').slice(0, 80) };
      }

      const mentions = resolveMentions(b.mentions, text, a.user.id);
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
        kind: media ? media.kind : 'text',
        media,
        images,
        mentions,
      };
      db.messages.push(msg);

      const roomMsgs = db.messages.filter((x) => x.roomId === room.id);
      if (roomMsgs.length > MAX_MSGS_PER_ROOM) {
        const dropped = roomMsgs.slice(0, roomMsgs.length - MAX_MSGS_PER_ROOM);
        const drop = new Set(dropped.map((x) => x.id));
        db.messages = db.messages.filter((x) => !drop.has(x.id));
        cleanupMediaFromMessages(dropped);
      }
      saveDb();

      const c = clients.get(a.user.id);
      if (c && c.typingRoom) {
        c.typingRoom = null;
        if (c.typingTimer) { clearTimeout(c.typingTimer); c.typingTimer = 0; }
        broadcast('typing', { roomId: room.id, userId: a.user.id, name: a.user.nickname, typing: false });
      }

      broadcast('message', { roomId: room.id, message: publicMessage(msg) });
      for (const mention of mentions) {
        if (!mention || mention.id === a.user.id) continue;
        notifyUser(mention.id, {
          type: 'mention',
          title: '有人 @ 了你',
          body: (a.user.nickname || a.user.username) + ' 在 #' + room.name + ' 提到了你：' + String(text || '').slice(0, 80),
          data: { view: 'chat', roomId: room.id, messageId: msg.id },
        });
      }
      try { pointsApi.recordTask(a.user.id, 'chat', 1); } catch {}
      return sendJson(res, 200, { ok: true, message: publicMessage(msg) });
    }
  }

  // 管理员或房间创建者置顶/取消置顶一条消息
  let rp = p.match(/^\/api\/rooms\/([A-Za-z0-9_\-]+)\/pin$/);
  if (rp && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const room = roomById(rp[1]);
    if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
    if (!(a.user.role === 'admin' || room.createdBy === a.user.id)) return sendJson(res, 403, { ok: false, msg: '只有管理员或房间创建者可以置顶' });
    const b = await readBody(req);
    const messageId = clean(b.messageId, 80);
    let pinned = null;
    if (messageId && !(room.pinned && room.pinned.id === messageId)) {
      const msg = db.messages.find((x) => x.id === messageId && x.roomId === room.id);
      if (!msg) return sendJson(res, 404, { ok: false, msg: '这条消息已经不在了' });
      pinned = { id: msg.id, seq: msg.seq || 0, text: String(msg.recalled ? '消息已撤回' : filterSensitive(msg.text || '[消息]')).slice(0, 120), name: msg.name || '', ts: msg.ts || Date.now(), pinnedAt: Date.now() };
    }
    room.pinned = pinned;
    saveDb();
    broadcast('room:pin', { roomId: room.id, pinned });
    addAudit(a.user, pinned ? 'room.pin' : 'room.unpin', 'room', room.id, room.name, pinned ? ('置顶消息：' + pinned.text.slice(0, 60)) : '取消置顶消息');
    return sendJson(res, 200, { ok: true, pinned, room: roomPublic(room) });
  }

  // 用户举报（进入管理后台处理队列）
  if (m === 'POST' && p === '/api/reports') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '提交太快啦，稍等一会儿' });
    const b = await readBody(req);
    const targetType = clean(b.targetType, 16) || 'user';
    const targetId = clean(b.targetId, 80);
    const reason = clean(b.reason, 60);
    const detail = clean(b.detail, 200);
    if (!['user', 'message', 'bottle', 'room', 'plaza'].includes(targetType)) return sendJson(res, 400, { ok: false, msg: '举报类型不对' });
    if (!targetId || !reason) return sendJson(res, 400, { ok: false, msg: '请填写举报对象和原因' });
    let targetName = clean(b.targetName, 40);
    if (targetType === 'user') { const u = findUserById(targetId); if (!u) return sendJson(res, 404, { ok: false, msg: '用户不存在' }); targetName = targetName || u.nickname || u.username; }
    else if (targetType === 'message') { const msg = db.messages.find((x) => x.id === targetId); if (!msg) return sendJson(res, 404, { ok: false, msg: '消息不存在' }); targetName = targetName || msg.name || ''; }
    else if (targetType === 'bottle') { const bt = db.bottles.find((x) => x.id === targetId); if (!bt) return sendJson(res, 404, { ok: false, msg: '漂流瓶不存在' }); targetName = targetName || bt.name || ''; }
    else if (targetType === 'room') { const rm = roomById(targetId); if (!rm) return sendJson(res, 404, { ok: false, msg: '房间不存在' }); targetName = targetName || rm.name || ''; }
    else if (targetType === 'plaza') { const pz = db.plaza.find((x) => x.id === targetId); if (!pz) return sendJson(res, 404, { ok: false, msg: '动态不存在或已经消失' }); targetName = targetName || pz.name || ''; }
    const now = Date.now();
    const dup = db.reports.find((r) => r && r.reporterId === a.user.id && r.targetType === targetType && r.targetId === targetId && r.status === 'pending' && now - r.ts < 24 * 3600 * 1000);
    if (dup) return sendJson(res, 200, { ok: true, duplicate: true, id: dup.id, msg: '已经收到你的举报，管理员会尽快处理' });
    const item = { id: rid('rp'), ts: now, reporterId: a.user.id, reporterName: a.user.nickname || a.user.username, targetType, targetId, targetName, reason, detail, status: 'pending' };
    db.reports.push(item);
    if (db.reports.length > 2000) db.reports = db.reports.slice(-2000);
    saveDb();
    return sendJson(res, 200, { ok: true, id: item.id, msg: '举报已提交，管理员会尽快处理' });
  }

  // 全局 / 单房间消息搜索（只搜未撤回的消息）
  if (m === 'GET' && p === '/api/search/messages') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const q = String(url.searchParams.get('q') || '').trim().slice(0, 80);
    if (!q) return sendJson(res, 200, { ok: true, results: [], total: 0 });
    const roomId = url.searchParams.get('roomId') || '';
    const limit = Math.min(60, Math.max(1, parseInt(url.searchParams.get('limit') || '50', 10) || 50));
    const needle = q.toLowerCase();
    const all = db.messages.filter((x) => x && !x.recalled && (!roomId || x.roomId === roomId)
      && (String(x.text || '').toLowerCase().includes(needle) || String(x.name || '').toLowerCase().includes(needle)));
    const results = all.slice(-limit).reverse().map((x) => ({ ...publicMessage(x), roomName: (roomById(x.roomId) || {}).name || '' }));
    return sendJson(res, 200, { ok: true, results, total: all.length });
  }

  // 我的收藏（保存消息快照，原消息过期后也能查看）
  if (m === 'GET' && p === '/api/favorites') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    return sendJson(res, 200, { ok: true, favorites: sortedFavorites(a.user) });
  }
  let mf = p.match(/^\/api\/messages\/([A-Za-z0-9_\-]+)\/favorite$/);
  if (mf && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const msg = db.messages.find((x) => x.id === mf[1]);
    if (!msg) return sendJson(res, 404, { ok: false, msg: '消息不存在或已被删除' });
    if (msg.recalled) return sendJson(res, 400, { ok: false, msg: '撤回的消息不能收藏' });
    const arr = userFavoritesOf(a.user);
    const idx = arr.findIndex((f) => f && f.id === msg.id);
    let favorited;
    if (idx >= 0) { arr.splice(idx, 1); favorited = false; }
    else {
      arr.unshift(favoriteSnapshot(msg, roomById(msg.roomId)));
      if (arr.length > MAX_FAVORITES) arr.length = MAX_FAVORITES;
      favorited = true;
    }
    saveDb();
    return sendJson(res, 200, { ok: true, favorited, favorites: sortedFavorites(a.user) });
  }
  let mfd = p.match(/^\/api\/favorites\/([A-Za-z0-9_\-]+)$/);
  if (mfd && m === 'DELETE') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const arr = userFavoritesOf(a.user);
    const idx = arr.findIndex((f) => f && f.id === mfd[1]);
    if (idx >= 0) { arr.splice(idx, 1); saveDb(); }
    return sendJson(res, 200, { ok: true, favorites: sortedFavorites(a.user) });
  }

  // 撤回自己的消息（发送后 2 分钟内）
  let mc = p.match(/^\/api\/messages\/([A-Za-z0-9_\-]+)\/recall$/);
  if (mc && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const msg = db.messages.find((x) => x.id === mc[1]);
    if (!msg) return sendJson(res, 404, { ok: false, msg: '消息不存在或已被删除' });
    if (msg.userId !== a.user.id) return sendJson(res, 403, { ok: false, msg: '只能撤回自己的消息' });
    if (msg.recalled) return sendJson(res, 200, { ok: true, message: publicMessage(msg) });
    if (Date.now() - (Number(msg.ts) || 0) > RECALL_WINDOW_MS) {
      return sendJson(res, 400, { ok: false, code: 'RECALL_EXPIRED', msg: '超过 2 分钟就不能撤回了' });
    }
    const oldMedia = msg.media || null;
    msg.recalled = true;
    msg.recalledAt = Date.now();
    msg.media = null;
    msg.kind = 'text';
    msg.text = '消息已撤回';
    msg.replyTo = null;
    msg.reactions = {};
    msg.mentions = [];
    maskRecalledInFavorites(msg);
    if (oldMedia) cleanupMediaFromMessages([{ media: oldMedia }]);
    saveDb();
    const pub = publicMessage(msg);
    broadcast('message:recall', { roomId: msg.roomId, id: msg.id, message: pub });
    return sendJson(res, 200, { ok: true, message: pub });
  }

  // 消息表情回应（同一人点同一表情＝取消）
  let mr = p.match(/^\/api\/messages\/([A-Za-z0-9_\-]+)\/react$/);
  if (mr && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const msg = db.messages.find((x) => x.id === mr[1]);
    if (!msg) return sendJson(res, 404, { ok: false, msg: '消息不存在或已被删除' });
    if (msg.recalled) return sendJson(res, 400, { ok: false, msg: '撤回的消息不能回应' });
    const b = await readBody(req);
    const emoji = typeof b.emoji === 'string' ? b.emoji : '';
    if (!MSG_REACTIONS.includes(emoji)) return sendJson(res, 400, { ok: false, msg: '不支持这个表情回应' });
    if (!msg.reactions || typeof msg.reactions !== 'object' || Array.isArray(msg.reactions)) msg.reactions = {};
    const arr = Array.isArray(msg.reactions[emoji]) ? msg.reactions[emoji] : [];
    const i = arr.indexOf(a.user.id);
    if (i >= 0) arr.splice(i, 1); else arr.push(a.user.id);
    if (arr.length) msg.reactions[emoji] = arr; else delete msg.reactions[emoji];
    saveDb();
    const reactions = publicReactions(msg);
    broadcast('message:reaction', { roomId: msg.roomId, messageId: msg.id, reactions });
    return sendJson(res, 200, { ok: true, messageId: msg.id, reactions });
  }

  // 删除消息（自己的，或管理员）
  let md = p.match(/^\/api\/messages\/([A-Za-z0-9_\-]+)$/);
  if (md && m === 'DELETE') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const idx = db.messages.findIndex((x) => x.id === md[1]);
    if (idx < 0) return sendJson(res, 404, { ok: false, msg: '消息不存在' });
    const msg = db.messages[idx];
    const isAdmin = hasAdminPower(a);
    const roomOfMsg = roomById(msg.roomId);
    const canMod = hasRoomPower(a, roomOfMsg);
    if (msg.userId !== a.user.id && !canMod) return sendJson(res, 403, { ok: false, msg: '只能删除自己的消息' });
    db.messages.splice(idx, 1);
    cleanupMediaFromMessages([msg]);
    saveDb();
    if (isAdmin && msg.userId !== a.user.id) {
      addAudit(a.user, 'message.delete', 'message', msg.id, msg.name, '删除消息：' + String(msg.text || '').slice(0, 80));
      saveDb();
    }
    broadcast('message:delete', { roomId: msg.roomId, id: msg.id });
    return sendJson(res, 200, { ok: true });
  }

  if (m === 'POST' && p === '/api/typing') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    if (db.settings.readOnly && !hasAdminPower(a)) return sendJson(res, 200, { ok: true });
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

  /* ================= 漂流瓶 ================= */
  if (m === 'GET' && p === '/api/bottles/mine') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const mine = db.bottles.filter((b) => b.userId === a.user.id).sort((x, y) => y.ts - x.ts);
    return sendJson(res, 200, { ok: true, bottles: mine.map((b) => publicBottle(b, a.user.id)) });
  }

  if (m === 'GET' && p === '/api/bottles/pick') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const exclude = clean(url.searchParams.get('exclude') || '', 40);
    const mood = clean(url.searchParams.get('mood') || '', 10);
    const moodFilter = BOTTLE_MOODS.includes(mood) ? mood : '';
    const now = Date.now();
    let pool = db.bottles.filter((b) => {
      if (b.userId === a.user.id) return false;
      if (bottleExpired(b, now)) return false;
      if (moodFilter && (BOTTLE_MOODS.includes(b.mood) ? b.mood : '日常') !== moodFilter) return false;
      const author = findUserById(b.userId);
      return !author || !author.ban;
    });
    if (exclude) {
      const narrowed = pool.filter((b) => b.id !== exclude);
      if (narrowed.length) pool = narrowed;
    }
    if (!pool.length) return sendJson(res, 200, { ok: true, bottle: null });
    const b = pool[crypto.randomInt(pool.length)];
    try { pointsApi.recordTask(a.user.id, 'bottle', 1); } catch {}
    try {
      const picker = a.user.nickname || a.user.username || '有人';
      const preview = b.kind === 'image' ? '一张图片' : b.kind === 'audio' ? '一段语音' : ('“' + String(b.text || '').slice(0, 28) + '”');
      notifyUser(b.userId, { type: 'bottle_pick', title: '有人捞到了你的漂流瓶', body: picker + ' 捡到了你的瓶子：' + preview, data: { bottleId: b.id, view: 'bottles' } });
    } catch {}
    return sendJson(res, 200, { ok: true, bottle: publicBottle(b, a.user.id) });
  }

  if (m === 'GET' && p === '/api/bottles/plaza') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const mood = clean(url.searchParams.get('mood') || '', 10);
    const moodFilter = BOTTLE_MOODS.includes(mood) ? mood : '';
    const limit = Math.max(1, Math.min(60, Number(url.searchParams.get('limit')) || 30));
    const now = Date.now();
    const list = db.bottles
      .filter((b) => {
        if (bottleExpired(b, now)) return false;
        if (moodFilter && (BOTTLE_MOODS.includes(b.mood) ? b.mood : '日常') !== moodFilter) return false;
        const author = findUserById(b.userId);
        return !author || !author.ban;
      })
      .sort((x, y) => (y.ts || 0) - (x.ts || 0))
      .slice(0, limit)
      .map((b) => publicBottle(b, a.user.id));
    return sendJson(res, 200, { ok: true, bottles: list });
  }

  if (m === 'POST' && p === '/api/bottles') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    if (db.settings.readOnly && !hasAdminPower(a)) return sendJson(res, 403, { ok: false, code: 'READONLY', msg: '全站维护中，暂时不能扔漂流瓶' });
    if (a.user.mute) return sendJson(res, 403, { ok: false, code: 'MUTED', msg: '你已被禁言，暂时不能扔漂流瓶', mute: a.user.mute });
    if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '发得太快啦，歇两秒再扔' });
    const b = await readBody(req);
    let text = clean(b.text, MAX_BOTTLE_TEXT + 1);
    if (text) text = filterSensitive(text);
    let media = null, kind = 'text';
    if (b.mediaId) {
      const name = String(b.mediaId || '');
      const mk = uploadKindFromName(name);
      if (mk !== 'image' && mk !== 'audio') return sendJson(res, 400, { ok: false, msg: '漂流瓶只支持图片或语音' });
      const fp = mediaFileByName(name);
      let st; try { st = fs.statSync(fp); } catch { return sendJson(res, 400, { ok: false, msg: '媒体文件已过期或不存在，请重新上传' }); }
      if (!st.isFile() || st.size <= 0) return sendJson(res, 400, { ok: false, msg: '媒体文件不可用' });
      const num = (v, max) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(max, Math.round(n * 10) / 10)) : 0; };
      media = { url: '/media/' + name, mime: uploadMimeFromName(name), size: st.size, kind: mk, width: num(b.width, 10000), height: num(b.height, 10000), duration: num(b.duration, 120) };
      kind = mk;
    }
    if (!text && !media) return sendJson(res, 400, { ok: false, msg: '漂流瓶里总得写点什么，或者装一张图片/一段语音' });
    if (text.length > MAX_BOTTLE_TEXT) return sendJson(res, 400, { ok: false, msg: `漂流瓶最多 ${MAX_BOTTLE_TEXT} 字` });
    const mood = BOTTLE_MOODS.includes(b.mood) ? b.mood : '日常';
    const ttlDays = BOTTLE_TTL_DAYS.includes(Number(b.ttlDays)) ? Number(b.ttlDays) : 3;
    const mineCount = db.bottles.filter((x) => x.userId === a.user.id && !bottleExpired(x)).length;
    if (mineCount >= MAX_BOTTLES_PER_USER) return sendJson(res, 400, { ok: false, msg: `最多同时保留 ${MAX_BOTTLES_PER_USER} 个漂流瓶，先删掉旧的吧` });
    const nowTs = Date.now();
    const bottle = { id: rid('b'), userId: a.user.id, name: a.user.nickname || a.user.username, text: text || (kind === 'image' ? '[图片漂流瓶]' : '[语音漂流瓶]'), ts: nowTs, mood, ttlDays, expireAt: ttlDays > 0 ? nowTs + ttlDays * 86400000 : 0, media, kind, likedBy: [], replies: [] };
    db.bottles.push(bottle);
    if (db.bottles.length > 1000) db.bottles = db.bottles.slice(-1000);
    saveDb();
    return sendJson(res, 200, { ok: true, bottle: publicBottle(bottle, a.user.id) });
  }

  let bm = p.match(/^\/api\/bottles\/([A-Za-z0-9_\-]+)$/);
  if (bm && m === 'DELETE') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const idx = db.bottles.findIndex((x) => x.id === bm[1]);
    if (idx < 0) return sendJson(res, 404, { ok: false, msg: '漂流瓶已经不在了' });
    const bottle = db.bottles[idx];
    const isAdmin = hasAdminPower(a);
    if (bottle.userId !== a.user.id && !isAdmin) return sendJson(res, 403, { ok: false, msg: '只能删自己的漂流瓶' });
    db.bottles.splice(idx, 1);
    if (bottle.media && bottle.media.url) removeMediaByName(String(bottle.media.url).replace(/^\/media\//, ''));
    if (isAdmin && bottle.userId !== a.user.id) addAudit(a.user, 'bottle.delete', 'bottle', bottle.id, bottle.name, '删除漂流瓶：' + String(bottle.text || '').slice(0, 80));
    saveDb();
    return sendJson(res, 200, { ok: true });
  }

  bm = p.match(/^\/api\/bottles\/([A-Za-z0-9_\-]+)\/like$/);
  if (bm && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const bottle = db.bottles.find((x) => x.id === bm[1]);
    if (!bottle) return sendJson(res, 404, { ok: false, msg: '漂流瓶已经被浪冲走了' });
    if (bottle.userId === a.user.id) return sendJson(res, 400, { ok: false, msg: '这是你自己的瓶子，留给别人抱抱吧' });
    if (!Array.isArray(bottle.likedBy)) bottle.likedBy = [];
    const i = bottle.likedBy.indexOf(a.user.id);
    let liked;
    if (i >= 0) { bottle.likedBy.splice(i, 1); liked = false; }
    else { bottle.likedBy.push(a.user.id); liked = true; }
    saveDb();
    if (liked && bottle.userId !== a.user.id) {
      sendToUser(bottle.userId, 'bottle:update', { bottleId: bottle.id });
      notifyUser(bottle.userId, { type: 'bottle_like', title: '有人和你的漂流瓶共鸣', body: (a.user.nickname || a.user.username) + ' 给你的瓶子点了一个共鸣', data: { bottleId: bottle.id, view: 'bottles' } });
    }
    return sendJson(res, 200, { ok: true, liked, likedCount: bottle.likedBy.length, bottle: publicBottle(bottle, a.user.id) });
  }

  bm = p.match(/^\/api\/bottles\/([A-Za-z0-9_\-]+)\/replies$/);
  if (bm && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    if (db.settings.readOnly && !hasAdminPower(a)) return sendJson(res, 403, { ok: false, code: 'READONLY', msg: '全站维护中，暂时不能回复' });
    if (a.user.mute) return sendJson(res, 403, { ok: false, code: 'MUTED', msg: '你已被禁言，暂时不能回复漂流瓶', mute: a.user.mute });
    if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '回得太快啦，歇两秒再回' });
    const bottle = db.bottles.find((x) => x.id === bm[1]);
    if (!bottle) return sendJson(res, 404, { ok: false, msg: '漂流瓶已经被浪冲走了' });
    if (!Array.isArray(bottle.replies)) bottle.replies = [];
    if (bottle.replies.length >= MAX_BOTTLE_REPLIES) return sendJson(res, 400, { ok: false, msg: '这个漂流瓶的回复已经满了，换个瓶子吧' });
    if (bottle.replies.filter((r) => r.userId === a.user.id).length >= 8) return sendJson(res, 429, { ok: false, msg: '你已经回了 8 条，等对方加你好友再聊吧' });
    const b = await readBody(req);
    let text = clean(b.text, MAX_BOTTLE_REPLY + 1);
    if (text) text = filterSensitive(text);
    if (!text) return sendJson(res, 400, { ok: false, msg: '回复不能为空' });
    if (text.length > MAX_BOTTLE_REPLY) return sendJson(res, 400, { ok: false, msg: `单条回复最多 ${MAX_BOTTLE_REPLY} 字` });
    const reply = { id: rid('br'), userId: a.user.id, name: a.user.nickname || a.user.username, text, ts: Date.now() };
    bottle.replies.push(reply);
    saveDb();
    if (bottle.userId !== a.user.id) {
      sendToUser(bottle.userId, 'bottle:update', { bottleId: bottle.id });
      notifyUser(bottle.userId, { type: 'bottle_reply', title: '漂流瓶收到新回复', body: reply.name + '：' + text.slice(0, 60), data: { bottleId: bottle.id, view: 'bottles' } });
    }
    return sendJson(res, 200, { ok: true, reply, bottle: publicBottle(bottle, a.user.id) });
  }

  /* ================= v4.3.0（V4-6）动态广场：只存在 24 小时的图文流 =================
     最小方案：只往现有 db.json 里加一个 db.plaza 数组（随 saveDb 落盘，不新写文件、不新开 setInterval / 定时器）；
     过期清理靠「读写时惰性清理」plazaSweep(now)：每次读 / 发 / 赞 / 评顺手清掉超过 24 小时的动态及其图片文件；
     限大小：配图压缩后 ≤ 300KB（服务端按文件大小再验一次，300KB 是 backlog 里写明的上限）；
     限频率：10 分钟最多发 6 条 + 同时最多挂 10 条；一条最多 60 条评论、同一人一条动态下最多 10 条。 */
  if (m === 'GET' && p === '/api/plaza') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const now = Date.now();
    const swept = plazaSweep(now);
    const limit = Math.max(1, Math.min(MAX_PLAZA_FEED, Number(url.searchParams.get('limit')) || 30));
    const list = db.plaza
      .filter((x) => !plazaExpired(x, now))
      .sort((x, y) => (y.ts || 0) - (x.ts || 0))
      .slice(0, limit)
      .map((x) => publicPlaza(x, a.user.id));
    return sendJson(res, 200, { ok: true, posts: list, now, ttlMs: PLAZA_TTL_MS, swept });
  }

  if (m === 'POST' && p === '/api/plaza') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    if (db.settings.readOnly && !hasAdminPower(a)) return sendJson(res, 403, { ok: false, code: 'READONLY', msg: '全站维护中，暂时不能发动态' });
    if (a.user.mute) return sendJson(res, 403, { ok: false, code: 'MUTED', msg: '你已被禁言，暂时不能发动态', mute: a.user.mute });
    if (hitWindow(plazaHits, a.user.id, 10 * 60 * 1000, 6)) return sendJson(res, 429, { ok: false, msg: '发得有点勤，歇几分钟再发吧' });
    const b = await readBody(req);
    let text = clean(b.text, MAX_PLAZA_TEXT + 1);
    if (text) text = filterSensitive(text);
    let media = null;
    if (b.mediaId) {
      const name = String(b.mediaId || '');
      if (uploadKindFromName(name) !== 'image') return sendJson(res, 400, { ok: false, msg: '动态广场只能配一张图片' });
      const fp = mediaFileByName(name);
      let st; try { st = fs.statSync(fp); } catch { return sendJson(res, 400, { ok: false, msg: '图片已过期或不存在，请重新选一张' }); }
      if (!st.isFile() || st.size <= 0) return sendJson(res, 400, { ok: false, msg: '图片不可用' });
      if (st.size > MAX_PLAZA_IMAGE_BYTES) return sendJson(res, 413, { ok: false, msg: '图片压缩后还是超过 300KB，换一张小一点的吧' });
      const num = (v, max) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(max, Math.round(n))) : 0; };
      media = { url: '/media/' + name, mime: uploadMimeFromName(name), size: st.size, kind: 'image', width: num(b.width, 10000), height: num(b.height, 10000) };
    }
    if (!text && !media) return sendJson(res, 400, { ok: false, msg: '写一句话，或者配一张图片再发' });
    if (text.length > MAX_PLAZA_TEXT) return sendJson(res, 400, { ok: false, msg: `一句话最多 ${MAX_PLAZA_TEXT} 字` });
    const now = Date.now();
    plazaSweep(now);
    const mine = db.plaza.filter((x) => x.userId === a.user.id && !plazaExpired(x, now)).length;
    if (mine >= MAX_PLAZA_PER_USER) return sendJson(res, 400, { ok: false, msg: `同时最多挂 ${MAX_PLAZA_PER_USER} 条动态，等旧的 24 小时消失或删掉一条再发` });
    const mentions = plazaMentions(text, a.user.id);
    const post = { id: rid('pz'), userId: a.user.id, name: a.user.nickname || a.user.username, text, ts: now, expireAt: now + PLAZA_TTL_MS, likedBy: [], comments: [], media, mentions };
    db.plaza.push(post);
    if (db.plaza.length > PLAZA_KEEP_STORED) db.plaza = db.plaza.slice(-PLAZA_KEEP_STORED);
    saveDb();
    try { broadcast('plaza:new', { id: post.id, ts: now }); } catch {}
    for (const m of mentions) {
      try { notifyUser(m.id, { type: 'mention', title: '有人在动态广场 @ 了你', body: (a.user.nickname || a.user.username) + ' 的动态 @ 了你：' + text.slice(0, 80), data: { view: 'plaza', plazaId: post.id } }); } catch {}
    }
    return sendJson(res, 200, { ok: true, post: publicPlaza(post, a.user.id), now });
  }

  let pzm = p.match(/^\/api\/plaza\/([A-Za-z0-9_\-]+)$/);
  if (pzm && m === 'DELETE') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const idx = db.plaza.findIndex((x) => x.id === pzm[1]);
    if (idx < 0) return sendJson(res, 404, { ok: false, msg: '这条动态已经消失了' });
    const post = db.plaza[idx];
    const isAdmin = hasAdminPower(a);
    if (post.userId !== a.user.id && !isAdmin) return sendJson(res, 403, { ok: false, msg: '只能删自己的动态' });
    db.plaza.splice(idx, 1);
    if (post.media && post.media.url) removeMediaByName(String(post.media.url).replace(/^\/media\//, ''));
    if (isAdmin && post.userId !== a.user.id) addAudit(a.user, 'plaza.delete', 'plaza', post.id, post.name, '删除动态：' + String(post.text || '').slice(0, 80));
    saveDb();
    try { broadcast('plaza:gone', { id: post.id }); } catch {}
    return sendJson(res, 200, { ok: true });
  }

  pzm = p.match(/^\/api\/plaza\/([A-Za-z0-9_\-]+)\/like$/);
  if (pzm && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const now = Date.now();
    const post = db.plaza.find((x) => x.id === pzm[1] && !plazaExpired(x, now));
    if (!post) return sendJson(res, 404, { ok: false, msg: '这条动态已经 24 小时消失啦' });
    if (!Array.isArray(post.likedBy)) post.likedBy = [];
    const i = post.likedBy.indexOf(a.user.id);
    let liked;
    if (i >= 0) { post.likedBy.splice(i, 1); liked = false; }
    else { post.likedBy.push(a.user.id); liked = true; }
    saveDb();
    if (liked && post.userId !== a.user.id) {
      try { notifyUser(post.userId, { type: 'plaza_like', title: '有人赞了你的动态', body: (a.user.nickname || a.user.username) + ' 给你的动态点了一个赞', data: { view: 'plaza', plazaId: post.id } }); } catch {}
    }
    return sendJson(res, 200, { ok: true, liked, likedCount: post.likedBy.length });
  }

  pzm = p.match(/^\/api\/plaza\/([A-Za-z0-9_\-]+)\/comments$/);
  if (pzm && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    if (db.settings.readOnly && !hasAdminPower(a)) return sendJson(res, 403, { ok: false, code: 'READONLY', msg: '全站维护中，暂时不能评论' });
    if (a.user.mute) return sendJson(res, 403, { ok: false, code: 'MUTED', msg: '你已被禁言，暂时不能评论', mute: a.user.mute });
    if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '评得太快啦，歇两秒再评' });
    const now = Date.now();
    const post = db.plaza.find((x) => x.id === pzm[1] && !plazaExpired(x, now));
    if (!post) return sendJson(res, 404, { ok: false, msg: '这条动态已经 24 小时消失啦' });
    if (!Array.isArray(post.comments)) post.comments = [];
    if (post.comments.length >= MAX_PLAZA_COMMENTS) return sendJson(res, 400, { ok: false, msg: '这条动态的评论已经满啦，去别的动态说两句吧' });
    if (post.comments.filter((c) => c.userId === a.user.id).length >= 10) return sendJson(res, 429, { ok: false, msg: '你已经在这条动态下说了很多啦，去别的动态看看' });
    const b = await readBody(req);
    let text = clean(b.text, MAX_PLAZA_COMMENT + 1);
    if (text) text = filterSensitive(text);
    if (!text) return sendJson(res, 400, { ok: false, msg: '评论不能为空' });
    if (text.length > MAX_PLAZA_COMMENT) return sendJson(res, 400, { ok: false, msg: `单条评论最多 ${MAX_PLAZA_COMMENT} 字` });
    const cMentions = plazaMentions(text, a.user.id);
    const comment = { id: rid('pc'), userId: a.user.id, name: a.user.nickname || a.user.username, text, ts: Date.now(), mentions: cMentions };
    post.comments.push(comment);
    saveDb();
    if (post.userId !== a.user.id) {
      try { sendToUser(post.userId, 'plaza:update', { id: post.id }); } catch {}
      try { notifyUser(post.userId, { type: 'plaza_comment', title: '动态收到新评论', body: comment.name + '：' + text.slice(0, 60), data: { view: 'plaza', plazaId: post.id } }); } catch {}
    }
    for (const m of cMentions) {
      if (m.id === post.userId) continue;
      try { notifyUser(m.id, { type: 'mention', title: '有人在动态评论里 @ 了你', body: comment.name + ' 在动态评论 @ 了你：' + text.slice(0, 80), data: { view: 'plaza', plazaId: post.id } }); } catch {}
    }
    return sendJson(res, 200, { ok: true, comment: Object.assign({}, comment, { mine: true }), commentCount: post.comments.length, post: publicPlaza(post, a.user.id) });
  }

  /* ================= 好友私聊 ================= */
  if (m === 'GET' && p === '/api/dm/conversations') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const meId = a.user.id;
    const friends = db.friendships
      .filter((f) => f.a === meId || f.b === meId)
      .map((f) => findUserById(f.a === meId ? f.b : f.a))
      .filter((u) => u && !u.ban);
    const convs = friends.map((u) => {
      const msgs = db.dms.filter((x) => (x.fromId === meId && x.toId === u.id) || (x.fromId === u.id && x.toId === meId));
      const last = msgs.length ? msgs[msgs.length - 1] : null;
      const unread = msgs.reduce((n, x) => n + (x.toId === meId && !x.readAt ? 1 : 0), 0);
      return {
        peer: { id: u.id, name: u.nickname || u.username, avatar: u.avatar || '', online: isUserOnline(u.id) },
        last: last ? { text: last.text.slice(0, 80), ts: last.ts, fromMe: last.fromId === meId } : null,
        unread, lastTs: last ? last.ts : 0,
      };
    }).sort((x, y) => (y.lastTs || 0) - (x.lastTs || 0));
    const unreadTotal = convs.reduce((n, c) => n + (c.unread || 0), 0);
    return sendJson(res, 200, { ok: true, conversations: convs, unreadTotal });
  }

  let dmm = p.match(/^\/api\/dm\/([A-Za-z0-9_\-]+)\/read$/);
  if (dmm && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const peerId = dmm[1];
    let changed = false;
    for (const x of db.dms) {
      if (x.fromId === peerId && x.toId === a.user.id && !x.readAt) { x.readAt = Date.now(); changed = true; }
    }
    if (changed) saveDb();
    return sendJson(res, 200, { ok: true });
  }

  dmm = p.match(/^\/api\/dm\/([A-Za-z0-9_\-]+)\/messages$/);
  if (dmm) {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const peer = findUserById(dmm[1]);
    if (!peer || peer.ban) return sendJson(res, 404, { ok: false, msg: '对方账号不存在或不可用' });
    if (!areFriends(a.user.id, peer.id)) return sendJson(res, 403, { ok: false, msg: '只能和好友私聊哦' });
    if ((Array.isArray(a.user.blocked) && a.user.blocked.includes(peer.id))) return sendJson(res, 403, { ok: false, msg: '你已拉黑对方，解除拉黑后才能私聊' });
    if ((Array.isArray(peer.blocked) && peer.blocked.includes(a.user.id))) return sendJson(res, 403, { ok: false, msg: '对方暂时不接收你的消息' });
    const meId = a.user.id;
    if (m === 'GET') {
      const now = Date.now();
      let changed = false;
      for (const x of db.dms) {
        if (x.fromId === peer.id && x.toId === meId && !x.readAt) { x.readAt = now; changed = true; }
      }
      if (changed) { saveDb(); sendToUser(peer.id, 'dm:read', { byId: meId, at: now }); }
      const list = db.dms
        .filter((x) => (x.fromId === meId && x.toId === peer.id) || (x.fromId === peer.id && x.toId === meId))
        .sort((x, y) => x.ts - y.ts)
        .slice(-300)
        .map((x) => publicDm(x, meId));
      let unreadTotal = 0;
      for (const x of db.dms) if (x.toId === meId && !x.readAt) unreadTotal++;
      return sendJson(res, 200, { ok: true, peer: { id: peer.id, name: peer.nickname || peer.username, avatar: peer.avatar || '', online: isUserOnline(peer.id) }, messages: list, unreadTotal });
    }
    if (m === 'POST') {
      if (db.settings.readOnly && !hasAdminPower(a)) return sendJson(res, 403, { ok: false, code: 'READONLY', msg: '全站维护中，暂时不能发私聊' });
      if (a.user.mute) return sendJson(res, 403, { ok: false, code: 'MUTED', msg: '你已被禁言，暂时不能发私聊', mute: a.user.mute });
      const b = await readBody(req);
      let text = clean(b.text, MAX_DM_TEXT + 1);
      if (text) text = filterSensitive(text);
      if (!text) return sendJson(res, 400, { ok: false, msg: '消息不能为空' });
      if (text.length > MAX_DM_TEXT) return sendJson(res, 400, { ok: false, msg: `单条私聊最多 ${MAX_DM_TEXT} 字` });
      const msg = { id: rid('dm'), fromId: meId, toId: peer.id, text, ts: Date.now(), readAt: 0 };
      db.dms.push(msg);
      if (db.dms.length > MAX_DMS) db.dms = db.dms.slice(-MAX_DMS);
      saveDb();
      const fromName = a.user.nickname || a.user.username;
      sendToUser(peer.id, 'dm:message', { message: publicDm(msg, peer.id), fromName, peer: { id: meId, name: fromName, avatar: a.user.avatar || '' } });
      sendToUser(meId, 'dm:conversations', {});
      try { pointsApi.recordTask(meId, 'dm', 1); } catch {}
      return sendJson(res, 200, { ok: true, message: publicDm(msg, meId) });
    }
  }

  /* ================= v3.7 群聊（私聊 + 群聊都在消息中心；频道仍是公开频道） ================= */
  if (m === 'GET' && p === '/api/groups') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const meId = a.user.id;
    const list = db.groups.filter((g) => isGroupMember(g, meId)).map((g) => groupPublicFor(g, meId)).sort((x, y) => (y.lastTs || 0) - (x.lastTs || 0));
    return sendJson(res, 200, { ok: true, groups: list });
  }

  if (m === 'POST' && p === '/api/groups') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    if (db.settings.readOnly && !hasAdminPower(a)) return sendJson(res, 403, { ok: false, code: 'READONLY', msg: '全站维护中，暂时不能建群' });
    if (a.user.mute) return sendJson(res, 403, { ok: false, code: 'MUTED', msg: '你已被禁言，暂时不能建群', mute: a.user.mute });
    if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '操作太快啦，稍等两秒' });
    const b = await readBody(req);
    const name = clean(b.name || b.groupName, MAX_ROOM_NAME);
    if (!name) return sendJson(res, 400, { ok: false, msg: '请输入群聊名称' });
    const owned = db.groups.filter((g) => g.ownerId === a.user.id).length;
    if (owned >= MAX_GROUPS_PER_USER) return sendJson(res, 429, { ok: false, msg: '你最多只能创建 ' + MAX_GROUPS_PER_USER + ' 个群聊，先解散不用的吧' });
    if (db.groups.length >= MAX_GROUPS) return sendJson(res, 400, { ok: false, msg: '群聊太多了，先歇一歇' });
    const ids = Array.isArray(b.memberIds) ? b.memberIds.slice(0, MAX_GROUP_MEMBERS - 1) : [];
    const members = [a.user.id];
    for (const mid of ids) {
      const uid = clean(mid, 64);
      if (!uid || members.includes(uid)) continue;
      const u = findUserById(uid);
      if (!u || u.ban) continue;
      if (!areFriends(a.user.id, uid)) continue;
      members.push(uid);
    }
    const aiIds = [];
    if (Array.isArray(b.aiIds)) {
      for (const x of b.aiIds.slice(0, MAX_AI_IN_GROUP)) {
        const ai = aiById(clean(x, 64));
        if (ai && ai.ownerId === a.user.id && !ai.banned && !aiIds.includes(ai.id)) aiIds.push(ai.id);
      }
    }
    const g = { id: rid('g'), name, ownerId: a.user.id, members, aiMembers: aiIds, readAt: {}, createdAt: Date.now() };
    db.groups.push(g);
    saveDb();
    for (const uid of members) sendToUser(uid, 'group:update', { groupId: g.id });
    return sendJson(res, 200, { ok: true, group: groupPublicFor(g, a.user.id) });
  }

  let gmm = p.match(/^\/api\/groups\/([A-Za-z0-9_\-]+)\/messages$/);
  if (gmm) {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const g = groupById(gmm[1]);
    if (!g) return sendJson(res, 404, { ok: false, msg: '群聊不存在或已解散' });
    const meId = a.user.id;
    if (!isGroupMember(g, meId)) return sendJson(res, 403, { ok: false, msg: '你不在这个群聊里' });
    if (m === 'GET') {
      const limit = Math.min(300, Math.max(1, parseInt(url.searchParams.get('limit') || '200', 10) || 200));
      const before = Math.max(0, parseInt(url.searchParams.get('before') || '0', 10) || 0);
      const all = db.groupMsgs.filter((x) => x.groupId === g.id);
      const pool = before > 0 ? all.filter((x) => (Number(x.seq) || 0) < before) : all;
      const slice = pool.slice(-limit);
      const list = slice.map((x) => ({ ...publicGroupMsg(x), fromMe: x.userId === meId }));
      const hasMore = pool.length > slice.length;
      const nextBefore = list.length ? (Number(list[0].seq) || 0) : 0;
      const now = Date.now();
      if (!g.readAt || typeof g.readAt !== 'object') g.readAt = {};
      if ((Number(g.readAt[meId]) || 0) < now) { g.readAt[meId] = now; saveDb(); }
      return sendJson(res, 200, { ok: true, group: groupPublicFor(g, meId), messages: list, hasMore, nextBefore });
    }
    if (m === 'POST') {
      if (db.settings.readOnly && !hasAdminPower(a)) return sendJson(res, 403, { ok: false, code: 'READONLY', msg: '全站维护中，暂时不能发群消息' });
      if (a.user.mute) return sendJson(res, 403, { ok: false, code: 'MUTED', msg: '你已被禁言，暂时不能发群消息', mute: a.user.mute });
      if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '发得太快啦，歇两秒再发' });
      const b = await readBody(req);
      let text = clean(b.text, MAX_GROUP_TEXT + 1);
      if (text) text = filterSensitive(text);
      if (!text) return sendJson(res, 400, { ok: false, msg: '消息不能为空' });
      if (text.length > MAX_GROUP_TEXT) return sendJson(res, 400, { ok: false, msg: '单条群消息最多 ' + MAX_GROUP_TEXT + ' 字' });
      const msg = { id: rid('gm'), groupId: g.id, seq: db.nextSeq++, userId: meId, username: a.user.username, name: a.user.nickname || a.user.username, text, ts: Date.now() };
      db.groupMsgs.push(msg);
      if (db.groupMsgs.length > MAX_GROUP_MSGS) db.groupMsgs = db.groupMsgs.slice(-MAX_GROUP_MSGS);
      saveDb();
      const out = publicGroupMsg(msg);
      for (const uid of g.members) sendToUser(uid, 'group:message', { groupId: g.id, message: { ...out, fromMe: uid === meId } });
      return sendJson(res, 200, { ok: true, message: { ...out, fromMe: true } });
    }
  }

  let gma = p.match(/^\/api\/groups\/([A-Za-z0-9_\-]+)\/(members|kick|leave|disband)$/);
  if (gma && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const g = groupById(gma[1]);
    if (!g) return sendJson(res, 404, { ok: false, msg: '群聊不存在或已解散' });
    const meId = a.user.id;
    const act = gma[2];
    if (act === 'leave') {
      if (!isGroupMember(g, meId)) return sendJson(res, 403, { ok: false, msg: '你不在这个群聊里' });
      if (g.ownerId === meId) return sendJson(res, 400, { ok: false, msg: '群主不能退出，只能解散群聊' });
      g.members = g.members.filter((id) => id !== meId);
      saveDb();
      sendToUser(meId, 'group:update', { groupId: g.id, left: true });
      for (const uid of g.members) sendToUser(uid, 'group:update', { groupId: g.id });
      return sendJson(res, 200, { ok: true });
    }
    if (g.ownerId !== meId) return sendJson(res, 403, { ok: false, msg: '只有群主可以管理成员' });
    if (act === 'disband') {
      db.groups = db.groups.filter((x) => x.id !== g.id);
      db.groupMsgs = db.groupMsgs.filter((x) => x.groupId !== g.id);
      saveDb();
      for (const uid of g.members) sendToUser(uid, 'group:update', { groupId: g.id, disbanded: true });
      return sendJson(res, 200, { ok: true });
    }
    const b = await readBody(req);
    const targetId = clean(b.userId, 64);
    const target = findUserById(targetId);
    if (!target) return sendJson(res, 404, { ok: false, msg: '这个用户不存在' });
    if (act === 'members') {
      if (isGroupMember(g, target.id)) return sendJson(res, 200, { ok: true, group: groupPublicFor(g, meId) });
      if (target.ban) return sendJson(res, 404, { ok: false, msg: '对方账号不可用' });
      if (g.members.length >= MAX_GROUP_MEMBERS) return sendJson(res, 400, { ok: false, msg: '群里人满了（最多 ' + MAX_GROUP_MEMBERS + ' 人）' });
      if (!areFriends(meId, target.id)) return sendJson(res, 403, { ok: false, msg: '只能拉自己的好友进群' });
      g.members.push(target.id);
      saveDb();
      sendToUser(target.id, 'group:update', { groupId: g.id, added: true });
      for (const uid of g.members) sendToUser(uid, 'group:update', { groupId: g.id });
      return sendJson(res, 200, { ok: true, group: groupPublicFor(g, meId) });
    }
    if (act === 'kick') {
      if (targetId === meId) return sendJson(res, 400, { ok: false, msg: '群主不能移出自己，可以解散群聊' });
      if (!isGroupMember(g, targetId)) return sendJson(res, 404, { ok: false, msg: '对方不在群里' });
      g.members = g.members.filter((id) => id !== targetId);
      saveDb();
      sendToUser(targetId, 'group:update', { groupId: g.id, kicked: true });
      for (const uid of g.members) sendToUser(uid, 'group:update', { groupId: g.id });
      return sendJson(res, 200, { ok: true, group: groupPublicFor(g, meId) });
    }
  }

  /* ================= v3.7 ③ AI 好友（AI 配置与计算都在用户本机；服务器只存身份/人设/权限） ================= */
  if (m === 'GET' && p === '/api/ai-friends') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const meId = a.user.id;
    const mine = db.aiFriends.filter((x) => x.ownerId === meId).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0)).map((x) => publicAi(x, meId));
    return sendJson(res, 200, { ok: true, ais: mine, max: MAX_AI_FRIENDS });
  }

  if (m === 'POST' && p === '/api/ai-friends') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '操作太快啦，稍等两秒' });
    const owned = db.aiFriends.filter((x) => x.ownerId === a.user.id).length;
    if (owned >= MAX_AI_FRIENDS) return sendJson(res, 429, { ok: false, msg: '你最多只能创建 ' + MAX_AI_FRIENDS + ' 个 AI 好友' });
    const b = await readBody(req);
    const name = clean(b.name, 24) || 'OpenCode 助手';
    const kind = b.kind === 'custom' ? 'custom' : 'opencode';
    const persona = typeof b.persona === 'string' ? b.persona.slice(0, MAX_AI_PERSONA) : '';
    const world = typeof b.world === 'string' ? b.world.slice(0, MAX_AI_PERSONA) : '';
    const allowAt = ['all', 'list', 'none'].includes(b.allowAt) ? b.allowAt : 'all';
    const atList = Array.isArray(b.atList) ? b.atList.map((x) => clean(x, 64)).filter(Boolean).slice(0, 100) : [];
    const ai = { id: rid('ai'), ownerId: a.user.id, name, kind, persona, world, allowAt, atList, disabled: false, banned: false, createdAt: Date.now() };
    db.aiFriends.push(ai);
    saveDb();
    return sendJson(res, 200, { ok: true, ai: publicAi(ai, a.user.id) });
  }

  let aif = p.match(/^\/api\/ai-friends\/([A-Za-z0-9_\-]+)\/(update|delete|block)$/);
  if (aif && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const ai = aiById(aif[1]);
    if (!ai) return sendJson(res, 404, { ok: false, msg: '这个 AI 好友不存在' });
    if (ai.ownerId !== a.user.id) return sendJson(res, 403, { ok: false, msg: '只有主人可以修改这个 AI 好友' });
    const act = aif[2];
    if (act === 'delete') {
      db.aiFriends = db.aiFriends.filter((x) => x.id !== ai.id);
      for (const g of db.groups) g.aiMembers = (g.aiMembers || []).filter((id) => id !== ai.id);
      for (const r of db.rooms) r.aiMembers = (r.aiMembers || []).filter((id) => id !== ai.id);
      saveDb();
      return sendJson(res, 200, { ok: true });
    }
    const b = await readBody(req);
    if (act === 'block') {
      ai.disabled = !!b.blocked;
      saveDb();
      return sendJson(res, 200, { ok: true, ai: publicAi(ai, a.user.id) });
    }
    if (b.name !== undefined) { const nm = clean(b.name, 24); if (nm) ai.name = nm; }
    if (b.persona !== undefined) ai.persona = String(b.persona || '').slice(0, MAX_AI_PERSONA);
    if (b.world !== undefined) ai.world = String(b.world || '').slice(0, MAX_AI_PERSONA);
    if (b.allowAt !== undefined && ['all', 'list', 'none'].includes(b.allowAt)) ai.allowAt = b.allowAt;
    if (Array.isArray(b.atList)) ai.atList = b.atList.map((x) => clean(x, 64)).filter(Boolean).slice(0, 100);
    saveDb();
    return sendJson(res, 200, { ok: true, ai: publicAi(ai, a.user.id) });
  }

  // 管理员全站封 / 解封 AI
  let aib = p.match(/^\/api\/admin\/ai-friends\/([A-Za-z0-9_\-]+)\/ban$/);
  if (aib && m === 'POST') {
    const a = requireAdmin(req, res, url);
    if (!a) return;
    const ai = aiById(aib[1]);
    if (!ai) return sendJson(res, 404, { ok: false, msg: '这个 AI 好友不存在' });
    const b = await readBody(req);
    ai.banned = b.ban !== false;
    saveDb();
    try { addAudit(a.user, ai.banned ? 'ai.ban' : 'ai.unban', 'ai', ai.id, ai.name, ai.banned ? '管理员封禁 AI 好友' : '管理员解封 AI 好友'); } catch {}
    return sendJson(res, 200, { ok: true, ai: publicAi(ai, a.user.id) });
  }

  // 群聊：拉 AI 进群 / 移出（群主只能拉自己的 AI）
  let gai = p.match(/^\/api\/groups\/([A-Za-z0-9_\-]+)\/ai$/);
  if (gai && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const g = groupById(gai[1]);
    if (!g) return sendJson(res, 404, { ok: false, msg: '群聊不存在或已解散' });
    if (g.ownerId !== a.user.id) return sendJson(res, 403, { ok: false, msg: '只有群主可以管理群里的 AI' });
    const b = await readBody(req);
    const ai = aiById(clean(b.aiId, 64));
    if (!ai) return sendJson(res, 404, { ok: false, msg: '这个 AI 好友不存在' });
    if (!Array.isArray(g.aiMembers)) g.aiMembers = [];
    if (b.action === 'remove') {
      g.aiMembers = g.aiMembers.filter((id) => id !== ai.id);
      saveDb();
      for (const uid of g.members) sendToUser(uid, 'group:update', { groupId: g.id });
      return sendJson(res, 200, { ok: true, group: groupPublicFor(g, a.user.id) });
    }
    if (ai.ownerId !== a.user.id) return sendJson(res, 403, { ok: false, msg: '只能拉自己的 AI 好友进群' });
    if (ai.banned) return sendJson(res, 403, { ok: false, msg: '这个 AI 已被管理员封禁' });
    if (g.aiMembers.includes(ai.id)) return sendJson(res, 200, { ok: true, group: groupPublicFor(g, a.user.id) });
    if (g.aiMembers.length >= MAX_AI_IN_GROUP) return sendJson(res, 400, { ok: false, msg: '一个群最多拉 ' + MAX_AI_IN_GROUP + ' 个 AI 好友' });
    g.aiMembers.push(ai.id);
    saveDb();
    for (const uid of g.members) sendToUser(uid, 'group:update', { groupId: g.id });
    return sendJson(res, 200, { ok: true, group: groupPublicFor(g, a.user.id) });
  }

  // 群聊：@AI 后由「@它的那台手机」本地跑完，把回复以 AI 身份发回群里
  let gaim = p.match(/^\/api\/groups\/([A-Za-z0-9_\-]+)\/ai-messages$/);
  if (gaim && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const g = groupById(gaim[1]);
    if (!g) return sendJson(res, 404, { ok: false, msg: '群聊不存在或已解散' });
    const meId = a.user.id;
    if (!isGroupMember(g, meId)) return sendJson(res, 403, { ok: false, msg: '你不在这个群聊里' });
    if (a.user.mute) return sendJson(res, 403, { ok: false, code: 'MUTED', msg: '你已被禁言，暂时不能召唤 AI' });
    const b = await readBody(req);
    const ai = aiById(clean(b.aiId, 64));
    if (!ai) return sendJson(res, 404, { ok: false, msg: '这个 AI 好友不存在' });
    if (!Array.isArray(g.aiMembers) || !g.aiMembers.includes(ai.id)) return sendJson(res, 403, { ok: false, msg: '这个 AI 不在群里' });
    if (ai.banned) return sendJson(res, 403, { ok: false, msg: '这个 AI 已被管理员封禁' });
    if (!aiAtAllowed(ai, meId)) return sendJson(res, 403, { ok: false, msg: '主人设置了这个 AI 不允许你 @ 它' });
    let text = String(b.text == null ? '' : b.text).slice(0, MAX_AI_TEXT + 1);
    if (!text.trim()) return sendJson(res, 400, { ok: false, msg: 'AI 回复是空的' });
    if (text.length > MAX_AI_TEXT) text = text.slice(0, MAX_AI_TEXT);
    const msg = { id: rid('gm'), groupId: g.id, seq: db.nextSeq++, userId: 'ai_' + ai.id, username: 'ai', name: ai.name, text, ts: Date.now(), ai: true, aiOwnerId: ai.ownerId };
    db.groupMsgs.push(msg);
    if (db.groupMsgs.length > MAX_GROUP_MSGS) db.groupMsgs = db.groupMsgs.slice(-MAX_GROUP_MSGS);
    saveDb();
    const out = { ...publicGroupMsg(msg), ai: true };
    for (const uid of g.members) sendToUser(uid, 'group:message', { groupId: g.id, message: { ...out, fromMe: false } });
    return sendJson(res, 200, { ok: true, message: { ...out, fromMe: false } });
  }

  // 频道：把 AI 拉进频道 / 移出（自己的 AI 可以拉进任意频道，房主/房管/自己可移出）
  let rai = p.match(/^\/api\/rooms\/([A-Za-z0-9_\-]+)\/ai$/);
  if (rai && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const room = roomById(rai[1]);
    if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
    const b = await readBody(req);
    const ai = aiById(clean(b.aiId, 64));
    if (!ai) return sendJson(res, 404, { ok: false, msg: '这个 AI 好友不存在' });
    if (!Array.isArray(room.aiMembers)) room.aiMembers = [];
    if (b.action === 'remove') {
      const can = hasAdminPower(a) || room.createdBy === a.user.id || ai.ownerId === a.user.id;
      if (!can) return sendJson(res, 403, { ok: false, msg: '只有房主、房管或 AI 主人可以把它移出频道' });
      room.aiMembers = room.aiMembers.filter((id) => id !== ai.id);
      saveDb();
      broadcast('room', { room: roomPublic(room) });
      return sendJson(res, 200, { ok: true, room: roomPublic(room) });
    }
    if (ai.ownerId !== a.user.id) return sendJson(res, 403, { ok: false, msg: '只能把自己的 AI 好友拉进频道' });
    if (ai.banned) return sendJson(res, 403, { ok: false, msg: '这个 AI 已被管理员封禁' });
    if (room.aiMembers.includes(ai.id)) return sendJson(res, 200, { ok: true, room: roomPublic(room) });
    if (room.aiMembers.length >= MAX_AI_IN_ROOM) return sendJson(res, 400, { ok: false, msg: '一个频道最多拉 ' + MAX_AI_IN_ROOM + ' 个 AI 好友' });
    room.aiMembers.push(ai.id);
    saveDb();
    broadcast('room', { room: roomPublic(room) });
    return sendJson(res, 200, { ok: true, room: roomPublic(room) });
  }

  // 频道：@AI 之后由发起者手机本地跑，把回复以 AI 身份发到频道
  let raim = p.match(/^\/api\/rooms\/([A-Za-z0-9_\-]+)\/ai-messages$/);
  if (raim && m === 'POST') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const room = roomById(raim[1]);
    if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
    if (db.settings.readOnly && !hasAdminPower(a)) return sendJson(res, 403, { ok: false, code: 'READONLY', msg: '全站维护中，暂时不能发言' });
    if (a.user.mute) return sendJson(res, 403, { ok: false, code: 'MUTED', msg: '你已被禁言，暂时不能召唤 AI' });
    const b = await readBody(req);
    const ai = aiById(clean(b.aiId, 64));
    if (!ai) return sendJson(res, 404, { ok: false, msg: '这个 AI 好友不存在' });
    if (!Array.isArray(room.aiMembers) || !room.aiMembers.includes(ai.id)) return sendJson(res, 403, { ok: false, msg: '这个 AI 不在频道里' });
    if (ai.banned) return sendJson(res, 403, { ok: false, msg: '这个 AI 已被管理员封禁' });
    if (!aiAtAllowed(ai, a.user.id)) return sendJson(res, 403, { ok: false, msg: '主人设置了这个 AI 不允许你 @ 它' });
    let text = String(b.text == null ? '' : b.text).slice(0, MAX_AI_TEXT + 1);
    if (!text.trim()) return sendJson(res, 400, { ok: false, msg: 'AI 回复是空的' });
    if (text.length > MAX_AI_TEXT) text = text.slice(0, MAX_AI_TEXT);
    const msg = { id: rid('m'), roomId: room.id, seq: db.nextSeq++, userId: 'ai_' + ai.id, username: 'ai', name: ai.name, text, ts: Date.now(), replyTo: null, kind: 'text', media: null, images: [], mentions: [], ai: true, aiOwnerId: ai.ownerId };
    db.messages.push(msg);
    const roomMsgs = db.messages.filter((x) => x.roomId === room.id);
    if (roomMsgs.length > MAX_MSGS_PER_ROOM) {
      const dropped = roomMsgs.slice(0, roomMsgs.length - MAX_MSGS_PER_ROOM);
      const drop = new Set(dropped.map((x) => x.id));
      db.messages = db.messages.filter((x) => !drop.has(x.id));
      cleanupMediaFromMessages(dropped);
    }
    saveDb();
    broadcast('message', { roomId: room.id, message: publicMessage(msg) });
    return sendJson(res, 200, { ok: true, message: publicMessage(msg) });
  }

  /* ================= 公开资料 / 好友 ================= */
  let upm = p.match(/^\/api\/users\/([A-Za-z0-9_\-]+)\/profile$/);
  if (upm && m === 'GET') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const u = findUserById(upm[1]);
    if (!u || (u.ban && u.id !== a.user.id)) return sendJson(res, 404, { ok: false, msg: '这个账号不存在或不可用' });
    const self = u.id === a.user.id;
    const outgoing = db.friendRequests.some((r) => r.status === 'pending' && r.fromId === a.user.id && r.toId === u.id);
    const incoming = db.friendRequests.some((r) => r.status === 'pending' && r.fromId === u.id && r.toId === a.user.id);
    const profile = {
      id: u.id, name: u.nickname || u.username, avatar: u.avatar || '',
      title: typeof u.title === 'string' ? u.title : '', points: Math.max(0, Math.floor(Number(u.points) || 0)),
      frame: ['none', 'glow', 'star', 'wave'].includes(u.frame) ? u.frame : 'none',
      createdAt: u.createdAt || 0, online: isUserOnline(u.id), self,
      friend: self ? false : areFriends(a.user.id, u.id), outgoing, incoming,
      blocked: !!(Array.isArray(a.user.blocked) && a.user.blocked.includes(u.id)),
      note: (a.user.friendNotes && typeof a.user.friendNotes[u.id] === 'string') ? a.user.friendNotes[u.id] : '',
    };
    if (self || hasAdminPower(a)) profile.role = u.role || 'user';
    return sendJson(res, 200, { ok: true, profile });
  }
  if (m === 'GET' && p === '/api/friends') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const friends = db.friendships
      .filter((f) => f.a === a.user.id || f.b === a.user.id)
      .map((f) => findUserById(f.a === a.user.id ? f.b : f.a))
      .filter((u) => u && !u.ban)
      .map((u) => friendUserView(u, a.user.id));
    const incoming = db.friendRequests
      .filter((r) => r.toId === a.user.id && r.status === 'pending')
      .sort((x, y) => y.ts - x.ts)
      .map((r) => {
        const u = findUserById(r.fromId);
        return u ? { id: r.id, from: { id: u.id, name: u.nickname || u.username, avatar: u.avatar || '' }, ts: r.ts } : null;
      }).filter(Boolean);
    const outgoing = db.friendRequests
      .filter((r) => r.fromId === a.user.id && r.status === 'pending')
      .sort((x, y) => y.ts - x.ts)
      .map((r) => {
        const u = findUserById(r.toId);
        return u ? { id: r.id, to: { id: u.id, name: u.nickname || u.username, avatar: u.avatar || '' }, ts: r.ts } : null;
      }).filter(Boolean);
    const viewer = a.user;
    const blacklist = (Array.isArray(viewer.blocked) ? viewer.blocked : []).map((id) => findUserById(id)).filter(Boolean).map((u) => ({ id: u.id, name: u.nickname || u.username, avatar: u.avatar || '' }));
    return sendJson(res, 200, { ok: true, friends, incoming, outgoing, blacklist });
  }

  if (m === 'POST' && p === '/api/friends/request') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    if (a.user.mute) return sendJson(res, 403, { ok: false, code: 'MUTED', msg: '你已被禁言，暂时不能加好友' });
    if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '操作太快啦，稍等两秒' });
    const b = await readBody(req);
    const targetId = clean(b.userId, 64);
    if (!targetId) return sendJson(res, 400, { ok: false, msg: '缺少用户' });
    if (targetId === a.user.id) return sendJson(res, 400, { ok: false, msg: '不能加自己为好友' });
    const target = findUserById(targetId);
    if (!target || target.ban) return sendJson(res, 404, { ok: false, msg: '对方账号不存在或不可用' });
    if ((Array.isArray(target.blocked) && target.blocked.includes(a.user.id)) || (Array.isArray(a.user.blocked) && a.user.blocked.includes(target.id))) return sendJson(res, 403, { ok: false, msg: '你们暂时无法添加好友' });
    if (areFriends(a.user.id, target.id)) return sendJson(res, 200, { ok: true, status: 'friend', msg: '你们已经是好友了' });
    const reverse = db.friendRequests.find((r) => r.status === 'pending' && r.fromId === target.id && r.toId === a.user.id);
    if (reverse) {
      reverse.status = 'accepted';
      db.friendships.push({ id: rid('f'), a: a.user.id, b: target.id, createdAt: Date.now() });
      db.friendRequests = db.friendRequests.filter((r) => r.id !== reverse.id);
      saveDb();
      sendToUser(target.id, 'friends:update', {});
      sendToUser(a.user.id, 'friends:update', {});
      return sendJson(res, 200, { ok: true, status: 'friend', msg: '已通过对方的好友申请' });
    }
    const existing = db.friendRequests.find((r) => r.status === 'pending' && r.fromId === a.user.id && r.toId === target.id);
    if (existing) return sendJson(res, 200, { ok: true, status: 'pending', msg: '申请已经发出，等对方同意' });
    const pendingOut = db.friendRequests.filter((r) => r.status === 'pending' && r.fromId === a.user.id).length;
    if (pendingOut >= MAX_FRIEND_REQUESTS) return sendJson(res, 429, { ok: false, msg: '待同意的申请太多了，先等对方回复' });
    const reqObj = { id: rid('fr'), fromId: a.user.id, toId: target.id, status: 'pending', ts: Date.now() };
    db.friendRequests.push(reqObj);
    saveDb();
    sendToUser(target.id, 'friends:update', {});
    notifyUser(target.id, { type: 'friend', title: '新的好友申请', body: (a.user.nickname || a.user.username) + ' 想加你为好友', data: { fromId: a.user.id, view: 'friends' } });
    return sendJson(res, 200, { ok: true, status: 'pending', requestId: reqObj.id, msg: '好友申请已发出' });
  }

  if (m === 'POST' && p === '/api/friends/respond') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const b = await readBody(req);
    const id = clean(b.requestId, 64);
    const reqObj = db.friendRequests.find((r) => r.id === id && r.toId === a.user.id && r.status === 'pending');
    if (!reqObj) return sendJson(res, 404, { ok: false, msg: '这条好友申请已经失效' });
    if (b.accept === true) {
      if (!areFriends(reqObj.fromId, reqObj.toId)) {
        db.friendships.push({ id: rid('f'), a: reqObj.fromId, b: reqObj.toId, createdAt: Date.now() });
      }
      db.friendRequests = db.friendRequests.filter((r) => r.id !== reqObj.id);
      saveDb();
      sendToUser(reqObj.fromId, 'friends:update', {});
      sendToUser(a.user.id, 'friends:update', {});
      notifyUser(reqObj.fromId, { type: 'friend', title: '好友申请通过了', body: (a.user.nickname || a.user.username) + ' 同意了你的好友申请', data: { userId: a.user.id, view: 'friends' } });
      return sendJson(res, 200, { ok: true, status: 'friend', msg: '已添加好友' });
    }
    db.friendRequests = db.friendRequests.filter((r) => r.id !== reqObj.id);
    saveDb();
    sendToUser(reqObj.fromId, 'friends:update', {});
    return sendJson(res, 200, { ok: true, status: 'rejected', msg: '已拒绝' });
  }

  if (m === 'POST' && p === '/api/friends/note') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const b = await readBody(req);
    const targetId = clean(b.userId, 64);
    if (!targetId || !areFriends(a.user.id, targetId)) return sendJson(res, 404, { ok: false, msg: '你们还不是好友' });
    if (!a.user.friendNotes || typeof a.user.friendNotes !== 'object' || Array.isArray(a.user.friendNotes)) a.user.friendNotes = {};
    const note = clean(b.note, 20);
    if (note) a.user.friendNotes[targetId] = note; else delete a.user.friendNotes[targetId];
    saveDb();
    return sendJson(res, 200, { ok: true, userId: targetId, note });
  }

  if (m === 'POST' && p === '/api/friends/block') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const b = await readBody(req);
    const targetId = clean(b.userId, 64);
    const target = findUserById(targetId);
    if (!target || targetId === a.user.id) return sendJson(res, 404, { ok: false, msg: '用户不存在' });
    if (!Array.isArray(a.user.blocked)) a.user.blocked = [];
    const blocked = b.blocked !== false;
    if (blocked) {
      if (!a.user.blocked.includes(targetId)) a.user.blocked.push(targetId);
      db.friendships = db.friendships.filter((f) => !((f.a === a.user.id && f.b === targetId) || (f.b === a.user.id && f.a === targetId)));
      db.friendRequests = db.friendRequests.filter((r) => !((r.fromId === a.user.id && r.toId === targetId) || (r.fromId === targetId && r.toId === a.user.id)));
    } else {
      a.user.blocked = a.user.blocked.filter((id) => id !== targetId);
    }
    saveDb();
    sendToUser(targetId, 'friends:update', {});
    sendToUser(a.user.id, 'friends:update', {});
    return sendJson(res, 200, { ok: true, blocked });
  }

  let fm = p.match(/^\/api\/friends\/([A-Za-z0-9_\-]+)$/);
  if (fm && m === 'DELETE') {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const target = fm[1];
    const before = db.friendships.length;
    db.friendships = db.friendships.filter((f) => !((f.a === a.user.id && f.b === target) || (f.b === a.user.id && f.a === target)));
    if (db.friendships.length === before) return sendJson(res, 404, { ok: false, msg: '你们还不是好友' });
    saveDb();
    sendToUser(target, 'friends:update', {});
    return sendJson(res, 200, { ok: true });
  }

  /* ================= v3.4.0 特色功能 API ================= */
  // 1) 房间关注 / 小岛在线人数
  let mfocus = p.match(/^\/api\/rooms\/([A-Za-z0-9_\-]+)\/focus$/);
  if (mfocus && (m === 'POST' || m === 'DELETE')) {
    const a = requireAuth(req, res, url); if (!a) return;
    const room = roomById(mfocus[1]);
    if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
    if (m === 'DELETE') roomFocus.delete(a.user.id);
    else roomFocus.set(a.user.id, { roomId: room.id, ts: Date.now() });
    return sendJson(res, 200, { ok: true, online: countRoomFocus(room.id) });
  }

  // 2) 海风提问卡
  let mcard = p.match(/^\/api\/rooms\/([A-Za-z0-9_\-]+)\/card$/);
  if (mcard) {
    const a = requireAuth(req, res, url); if (!a) return;
    const room = roomById(mcard[1]);
    if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
    if (m === 'GET') {
      const c = cardFor(room.id);
      const answered = c.answers.some((x) => x.userId === a.user.id);
      return sendJson(res, 200, { ok: true, date: todayKey(), question: c.question, total: c.answers.length, answered,
        answers: answered ? c.answers.map((x) => ({ name: x.name, text: x.text, mine: x.userId === a.user.id })) : [] });
    }
    if (m === 'POST') {
      if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '回答太快啦，歇一会儿再试' });
      const b = await readBody(req);
      let text = clean(b.text, 200); if (!text) return sendJson(res, 400, { ok: false, msg: '写一句回答再提交吧' });
      text = filterSensitive(text);
      const c = cardFor(room.id);
      if (c.answers.some((x) => x.userId === a.user.id)) return sendJson(res, 400, { ok: false, msg: '今天已经回答过这个问题啦' });
      c.answers.push({ userId: a.user.id, name: a.user.nickname || a.user.username, text, ts: Date.now() });
      if (c.answers.length > 120) c.answers = c.answers.slice(-120);
      saveDb();
      return sendJson(res, 200, { ok: true, date: todayKey(), question: c.question, total: c.answers.length, answered: true,
        answers: c.answers.map((x) => ({ name: x.name, text: x.text, mine: x.userId === a.user.id })) });
    }
  }

  // 3) 悄悄话纸条
  let mwhisper = p.match(/^\/api\/rooms\/([A-Za-z0-9_\-]+)\/whisper$/);
  if (mwhisper && m === 'POST') {
    const a = requireAuth(req, res, url); if (!a) return;
    const room = roomById(mwhisper[1]);
    if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
    if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '纸条传得太快啦，慢一点' });
    const b = await readBody(req);
    const toId = clean(b.toUserId, 64);
    let text = clean(b.text, 200);
    if (!toId || !text) return sendJson(res, 400, { ok: false, msg: '写给谁、写什么都要有哦' });
    if (toId === a.user.id) return sendJson(res, 400, { ok: false, msg: '不能给自己传纸条' });
    const target = findUserById(toId);
    if (!target || target.ban) return sendJson(res, 404, { ok: false, msg: '对方不在岛上' });
    // 只允许在同一个房间里的两个人传纸条，且任何一方拉黑都不能发送
    const myFocus = roomFocus.get(a.user.id), toFocus = roomFocus.get(toId);
    if (!myFocus || myFocus.roomId !== room.id || !toFocus || toFocus.roomId !== room.id) {
      return sendJson(res, 403, { ok: false, msg: '你们现在不在同一个房间哦' });
    }
    const myBlocked = Array.isArray(a.user.blocked) ? a.user.blocked : [];
    const toBlocked = Array.isArray(target.blocked) ? target.blocked : [];
    if (myBlocked.includes(toId) || toBlocked.includes(a.user.id)) {
      return sendJson(res, 403, { ok: false, msg: '你们之间现在不能传纸条' });
    }
    if (hitWindow(whisperHits, a.user.id, 10 * 1000, 5)) return sendJson(res, 429, { ok: false, msg: '纸条传得太快啦，慢一点' });
    const c = clients.get(toId);
    if (!c || !c.conns.size) return sendJson(res, 409, { ok: false, msg: '对方暂时不在线，纸条没寄到' });
    text = filterSensitive(text);
    const now = Date.now();
    const item = { id: rid('wh'), roomId: room.id, roomName: room.name, fromId: a.user.id, fromName: a.user.nickname || a.user.username, text, ts: now, expiresAt: now + 60000 };
    sendToUser(toId, 'whisper', item);
    return sendJson(res, 200, { ok: true, id: item.id, expiresAt: item.expiresAt });
  }

  // 4) 房间回忆墙
  let mmem = p.match(/^\/api\/rooms\/([A-Za-z0-9_\-]+)\/memories(?:\/([A-Za-z0-9_\-]+))?$/);
  if (mmem) {
    const a = requireAuth(req, res, url); if (!a) return;
    const room = roomById(mmem[1]);
    if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
    if (!Array.isArray(room.memories)) room.memories = [];
    if (m === 'GET' && !mmem[2]) return sendJson(res, 200, { ok: true, memories: room.memories.slice() });
    if (m === 'POST' && !mmem[2]) {
      const b = await readBody(req);
      const msg = db.messages.find((x) => x.id === clean(b.messageId, 80) && x.roomId === room.id);
      if (!msg || msg.recalled) return sendJson(res, 404, { ok: false, msg: '这条消息不在了，换一条收藏吧' });
      if (room.memories.some((x) => x.messageId === msg.id)) return sendJson(res, 200, { ok: true, duplicate: true, memory: room.memories.find((x) => x.messageId === msg.id) });
      if (room.memories.length >= 30) return sendJson(res, 400, { ok: false, msg: '回忆墙最多 30 条，先让房主删掉几条吧' });
      const snapshot = publicMessage(msg);
      const mem = { id: rid('mem'), messageId: msg.id, ts: Date.now(), addedBy: a.user.id, addedByName: a.user.nickname || a.user.username,
        authorId: msg.userId || '', authorName: msg.name || '', text: String(msg.text || '').slice(0, 200), kind: msg.kind || 'text',
        media: msg.media || null, images: Array.isArray(msg.images) ? msg.images : null, reactions: snapshot.reactions || {} };
      room.memories.push(mem); saveDb();
      broadcast('room:memory', { roomId: room.id, memory: mem });
      return sendJson(res, 200, { ok: true, memory: mem });
    }
    if (m === 'DELETE' && mmem[2]) {
      const idx = room.memories.findIndex((x) => x.id === mmem[2]);
      if (idx < 0) return sendJson(res, 404, { ok: false, msg: '这条回忆不在了' });
      const mem = room.memories[idx];
      if (!(a.user.role === 'admin' || room.createdBy === a.user.id || mem.addedBy === a.user.id)) return sendJson(res, 403, { ok: false, msg: '只有房主、管理员或收藏人自己可以移除' });
      room.memories.splice(idx, 1); saveDb();
      broadcast('room:memory:remove', { roomId: room.id, id: mem.id });
      return sendJson(res, 200, { ok: true });
    }
  }

  // 5) 房间海面音景状态
  let mamb = p.match(/^\/api\/rooms\/([A-Za-z0-9_\-]+)\/ambient$/);
  if (mamb && m === 'POST') {
    const a = requireAuth(req, res, url); if (!a) return;
    const room = roomById(mamb[1]);
    if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
    const focused = (roomFocus.get(a.user.id) || {}).roomId === room.id;
    if (!(focused || room.createdBy === a.user.id || (a.user.role || 'user') === 'admin')) {
      return sendJson(res, 403, { ok: false, msg: '只有在当前房间里的岛民才能切换音景' });
    }
    if (hitWindow(ambientHits, room.id + ':' + a.user.id, 10 * 1000, 5)) {
      return sendJson(res, 429, { ok: false, msg: '音景切换太快啦，慢一点' });
    }
    const b = await readBody(req);
    const type = String(b.type || '');
    const allowed = ['rain', 'wave', 'fire', 'cafe'];
    if (!type || !allowed.includes(type)) roomAmbient.delete(room.id);
    else roomAmbient.set(room.id, { type, userId: a.user.id, name: a.user.nickname || a.user.username, ts: Date.now() });
    const amb = ambientOf(room.id);
    broadcast('room:ambient', { roomId: room.id, ambient: amb });
    return sendJson(res, 200, { ok: true, ambient: amb });
  }

  // 6) 情绪潮汐
  if (p === '/api/mood/today' && m === 'GET') {
    const a = requireAuth(req, res, url); if (!a) return;
    const today = todayKey();
    return sendJson(res, 200, { ok: true, ...moodPublic(), myMood: db.moodPicks[today + ':' + a.user.id] || '' });
  }
  if (p === '/api/mood' && m === 'POST') {
    const a = requireAuth(req, res, url); if (!a) return;
    if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '慢一点，先感受一下今天的海风' });
    const b = await readBody(req);
    const mood = String(b.mood || '');
    if (!MOOD_KEYS.includes(mood)) return sendJson(res, 400, { ok: false, msg: '请选择今天的心情' });
    const today = todayKey();
    if (!db.moods[today] || typeof db.moods[today] !== 'object') db.moods[today] = {};
    const counts = db.moods[today];
    for (const k of MOOD_KEYS) counts[k] = Math.max(0, Number(counts[k]) || 0);
    const pk = today + ':' + a.user.id; const old = db.moodPicks[pk];
    if (old === mood) return sendJson(res, 200, { ok: true, ...moodPublic(), myMood: mood });
    if (old && counts[old]) counts[old]--;
    counts[mood]++; db.moodPicks[pk] = mood;
    // 只保留最近 14 天
    const dates = Object.keys(db.moods).sort();
    while (dates.length > 14) delete db.moods[dates.shift()];
    saveDb();
    broadcast('mood:today', { ...moodPublic() });
    return sendJson(res, 200, { ok: true, ...moodPublic(), myMood: mood });
  }

  // 7) 夜航灯塔
  if (p === '/api/night/lighthouse' && (m === 'GET' || m === 'POST')) {
    const a = requireAuth(req, res, url); if (!a) return;
    if (!nightActive()) return sendJson(res, 200, { ok: true, active: false });
    const lh = ensureLighthouse();
    const uid = a.user.id;
    let partnerId = lh.pairs[uid] || '';
    if (!partnerId) {
      const mineBlocked = new Set(Array.isArray(a.user.blocked) ? a.user.blocked : []);
      const candidates = onlineList().filter((u) => u.id !== uid && !mineBlocked.has(u.id) && !lh.pairs[u.id] && !lh.pairs[uid]);
      // 反过来也要排除已经配对的人
      const free = candidates.filter((u) => !Object.prototype.hasOwnProperty.call(lh.pairs, u.id));
      if (free.length) {
        const pick = free[Math.floor(Math.random() * free.length)];
        partnerId = pick.id; lh.pairs[uid] = partnerId; lh.pairs[partnerId] = uid; saveDb();
      }
    }
    if (m === 'POST') {
      const b = await readBody(req);
      let text = clean(b.text, 80);
      if (!partnerId) return sendJson(res, 409, { ok: false, msg: '海面还没有其他灯塔亮起，等一会儿再来吧' });
      if (!text) return sendJson(res, 400, { ok: false, msg: '写一句晚安再寄出去吧' });
      if (lh.messages.some((x) => x.fromId === uid && x.toId === partnerId)) return sendJson(res, 400, { ok: false, msg: '今晚已经寄过一句晚安啦，明天再来' });
      text = filterSensitive(text);
      const msg = { id: rid('lh'), fromId: uid, toId: partnerId, text, ts: Date.now() };
      lh.messages.push(msg);
      if (lh.messages.length > 1000) lh.messages = lh.messages.slice(-1000);
      saveDb();
      sendToUser(partnerId, 'lighthouse:msg', { text, ts: msg.ts });
      return sendJson(res, 200, { ok: true, active: true, paired: true, sent: true, received: lh.messages.filter((x) => x.fromId === partnerId && x.toId === uid).slice(-1)[0] || null });
    }
    const received = partnerId ? (lh.messages.filter((x) => x.fromId === partnerId && x.toId === uid).slice(-1)[0] || null) : null;
    const sent = partnerId ? lh.messages.some((x) => x.fromId === uid && x.toId === partnerId) : false;
    return sendJson(res, 200, { ok: true, active: true, paired: !!partnerId, sent, received: received ? { text: received.text, ts: received.ts } : null });
  }

  // 8) 时光邮筒
  if (p === '/api/letters' && (m === 'GET' || m === 'POST')) {
    const a = requireAuth(req, res, url); if (!a) return;
    if (m === 'POST') {
      if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '寄信太快啦，慢一点' });
      const b = await readBody(req);
      const days = [1, 7, 30, 365].includes(Number(b.days)) ? Number(b.days) : 1;
      let text = clean(b.text, 800);
      if (!text) return sendJson(res, 400, { ok: false, msg: '信里还没写内容呢' });
      text = filterSensitive(text);
      const self = b.toSelf !== false;
      let toId = a.user.id;
      if (!self) {
        toId = clean(b.toUserId, 64);
        if (!toId || !areFriends(a.user.id, toId)) return sendJson(res, 403, { ok: false, msg: '只能寄给好友或未来的自己' });
      }
      const now = Date.now();
      const L = { id: rid('lt'), fromId: a.user.id, fromName: a.user.nickname || a.user.username, toId, self, text, days, createdAt: now, deliverAt: now + days * 86400000, delivered: false };
      db.timedLetters.push(L);
      if (db.timedLetters.length > 1000) db.timedLetters = db.timedLetters.slice(-1000);
      saveDb();
      return sendJson(res, 200, { ok: true, letter: { ...L, mine: true } });
    }
    deliverDueLetters();
    const list = db.timedLetters.filter((L) => L && (L.fromId === a.user.id || L.toId === a.user.id))
      .sort((x, y) => y.createdAt - x.createdAt).slice(0, 100)
      .map((L) => {
        const locked = !L.delivered && L.toId === a.user.id;
        return { id: L.id, self: !!L.self, mine: L.fromId === a.user.id, fromName: L.self ? '未来的你' : L.fromName, toName: L.self ? (L.fromName || '我') : ((findUserById(L.toId) || {}).nickname || '好友'), text: locked ? '' : L.text, days: L.days, createdAt: L.createdAt, deliverAt: L.deliverAt, delivered: !!L.delivered, locked, leftMs: Math.max(0, L.deliverAt - Date.now()) };
      });
    return sendJson(res, 200, { ok: true, letters: list, serverNow: Date.now() });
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
          bottles: db.bottles.length,
          friendships: db.friendships.length,
          newUsersToday: users.filter((u) => (u.createdAt || 0) >= dayStart).length,
          pendingReports: (db.reports || []).filter((r) => r && r.status === 'pending').length,
        },
        moderationLogs: db.audit.filter((x) => /(^user\.(ban|unban|mute|unmute|kick)|^voice\.moderate)/.test(String(x.action || ''))).slice(-12).reverse(),
        recentUsers: [...users].sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)).slice(0, 6).map(adminUserView),
        recentAudit: db.audit.slice(-8).reverse(),
        online: onlineList(),
        settings: publicSettings(),
        rooms: db.rooms.map(roomPublic),
      });
    }

    /* ---- 举报处理队列 ---- */
    if (m === 'GET' && p === '/api/admin/reports') {
      const status = String(url.searchParams.get('status') || 'all');
      let list = [...(db.reports || [])];
      if (status !== 'all') list = list.filter((r) => r.status === status);
      list.sort((x, y) => (y.ts || 0) - (x.ts || 0));
      return sendJson(res, 200, { ok: true, total: list.length, pending: (db.reports || []).filter((r) => r.status === 'pending').length, reports: list.slice(0, 200) });
    }
    let rpm = p.match(/^\/api\/admin\/reports\/([A-Za-z0-9_\-]+)$/);
    if (rpm && m === 'POST') {
      const r = (db.reports || []).find((x) => x.id === rpm[1]);
      if (!r) return sendJson(res, 404, { ok: false, msg: '举报记录不存在' });
      const b = await readBody(req);
      const status = b.status === 'dismissed' ? 'dismissed' : 'resolved';
      r.status = status; r.handledBy = admin.nickname || admin.username; r.handledAt = Date.now(); r.handleNote = clean(b.note, 120);
      addAudit(admin, 'report.' + status, 'report', r.id, r.targetName || r.targetId, (status === 'resolved' ? '已处理举报：' : '已驳回举报：') + r.reason + (r.handleNote ? '；' + r.handleNote : ''));
      saveDbNow();
      return sendJson(res, 200, { ok: true, report: r });
    }

    /* ---- 敏感词过滤 ---- */
    if (m === 'GET' && p === '/api/admin/sensitive') {
      return sendJson(res, 200, { ok: true, words: (db.settings.sensitiveWords || []).slice() });
    }
    if (m === 'POST' && p === '/api/admin/sensitive') {
      const b = await readBody(req);
      let arr = [];
      if (Array.isArray(b.words)) arr = b.words;
      else arr = String(b.words || '').split(/[\n,，、]+/);
      const words = [...new Set(arr.map((w) => clean(w, 20)).filter(Boolean))].slice(0, 200);
      db.settings.sensitiveWords = words;
      addAudit(admin, 'settings.sensitive', 'settings', 'sensitive', '敏感词过滤', '更新敏感词 ' + words.length + ' 个');
      saveDbNow();
      return sendJson(res, 200, { ok: true, words });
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
      const nickname = oneLine(clean(b.nickname || uv.username, MAX_NAME)).slice(0, MAX_NAME) || uv.username;
      const pv = validatePassword(b.password, { username: uv.username, nickname });
      if (pv.error) return sendJson(res, 400, { ok: false, msg: pv.error });
      if (b.role === 'admin' && pv.password.length < 12) return sendJson(res, 400, { ok: false, msg: '管理员密码至少 12 位，建议混合大小写字母、数字和符号' });
      if (b.role === 'admin' && !requireAdminSudo(a, res)) return;
      const newPassHash = await hashPasswordAsync(pv.password);
      const user = makeUser({ username: uv.username, nickname, passHash: newPassHash, role: b.role === 'admin' ? 'admin' : 'user' });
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
        if (!requireAdminSudo(a, res)) return;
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
        if (!requireAdminSudo(a, res)) return;
        if (target.id === admin.id) return sendJson(res, 400, { ok: false, msg: '不能修改自己的管理员身份' });
        if (target.role === 'admin' && role === 'user' && db.users.filter((u) => u.role === 'admin').length <= 1) {
          return sendJson(res, 400, { ok: false, msg: '至少要保留一个管理员' });
        }
        if (target.role !== role) {
          target.role = role;
          // 管理员身份一变更，对方的全部旧会话立即作废，必须重新登录
          revokeUserSessions(target.id, null, 'kicked', { reason: '账号权限已变更，请重新登录' });
          addAudit(admin, 'user.role', 'user', target.id, target.nickname, role === 'admin' ? '设为管理员' : '取消管理员身份');
          saveDbNow();
          kickOnlineUser(target.id, 'kicked', { reason: '账号权限已变更，请重新登录' });
        }
        return sendJson(res, 200, { ok: true, user: adminUserView(target) });
      }

      if (m === 'POST' && action === 'kick') {
        if (target.id === admin.id) return sendJson(res, 400, { ok: false, msg: '不能把自己踢下线' });
        if (target.role === 'admin' && !requireAdminSudo(a, res)) return;
        revokeUserSessions(target.id);
        addAudit(admin, 'user.kick', 'user', target.id, target.nickname, '强制下线（清空登录状态）');
        saveDbNow();
        kickOnlineUser(target.id, 'kicked', { reason: '管理员已将你强制下线，请重新登录' });
        return sendJson(res, 200, { ok: true });
      }

      if (m === 'POST' && action === 'reset-password') {
        const b = await readBody(req);
        if (!requireAdminSudo(a, res)) return;
        const pv = validatePassword(b.newPassword, { username: target.username, nickname: target.nickname });
        if (pv.error) return sendJson(res, 400, { ok: false, msg: pv.error });
        if (target.role === 'admin' && pv.password.length < 12) return sendJson(res, 400, { ok: false, msg: '管理员密码至少 12 位，建议混合大小写字母、数字和符号' });
        target.passHash = await hashPasswordAsync(pv.password);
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

    if (m === 'POST' && p === '/api/admin/messages/cleanup') {
      const b = await readBody(req);
      if (!requireAdminSudo(a, res)) return;
      const days = Number(b.days);
      if (!Number.isFinite(days) || days < 1 || days > 3650) return sendJson(res, 400, { ok: false, msg: '清理天数需在 1–3650 天之间' });
      const roomId = b.roomId ? clean(b.roomId, 64) : '';
      if (roomId && !roomById(roomId)) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
      const cutoff = Date.now() - Math.round(days * 86400000);
      const result = purgeOldMessages(cutoff, { roomId: roomId || null, broadcast: true });
      const orphan = cleanupOrphanUploads(MESSAGE_RETENTION_MS);
      addAudit(admin, 'message.cleanup', 'message', roomId || 'all', roomId ? (roomById(roomId) || {}).name : '全站', `清理 ${days} 天前的 ${result.removed} 条消息，释放 ${result.files + orphan} 个媒体文件`);
      saveDbNow();
      return sendJson(res, 200, { ok: true, removed: result.removed, files: result.files + orphan });
    }

    let adm = p.match(/^\/api\/admin\/messages\/([A-Za-z0-9_\-]+)$/);
    if (adm && m === 'DELETE') {
      const idx = db.messages.findIndex((x) => x.id === adm[1]);
      if (idx < 0) return sendJson(res, 404, { ok: false, msg: '消息不存在' });
      const msg = db.messages[idx];
      db.messages.splice(idx, 1);
      cleanupMediaFromMessages([msg]);
      addAudit(admin, 'message.delete', 'message', msg.id, msg.name, '在「' + ((roomById(msg.roomId) || {}).name || '未知房间') + '」删除消息：' + String(msg.text || '').slice(0, 80));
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
        const removedMsgs = db.messages.filter((x) => x.roomId === room.id);
        db.messages = db.messages.filter((x) => x.roomId !== room.id);
        cleanupMediaFromMessages(removedMsgs);
        const removed = removedMsgs.length;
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
        lobbyBanner: b.lobbyBanner != null ? oneLine(clean(b.lobbyBanner, MAX_LOBBY_BANNER)) : before.lobbyBanner,
        allowRegister: b.allowRegister != null ? !!b.allowRegister : before.allowRegister,
        readOnly: b.readOnly != null ? !!b.readOnly : before.readOnly,
      };
      if (next.allowRegister === false && db.users.length === 0) next.allowRegister = true;
      db.settings = Object.assign({}, db.settings, next);
      const diffs = [];
      if (next.announcement !== before.announcement) diffs.push('公告：' + (next.announcement ? next.announcement.slice(0, 50) : '（清空）'));
      if (next.lobbyBanner !== before.lobbyBanner) diffs.push('大厅横幅：' + (next.lobbyBanner ? next.lobbyBanner.slice(0, 50) : '（清空）'));
      if (next.allowRegister !== before.allowRegister) diffs.push('注册：' + (next.allowRegister ? '开启' : '关闭'));
      if (next.readOnly !== before.readOnly) diffs.push('全站只读：' + (next.readOnly ? '开启' : '关闭'));
      if (diffs.length) addAudit(admin, 'settings.update', 'settings', 'global', '全站设置', diffs.join('；'));
      saveDbNow();
      const settings = publicSettings();
      broadcast('settings', { settings });
      return sendJson(res, 200, { ok: true, settings });
    }

    /* ---- 漂流瓶管理 ---- */
    if (m === 'GET' && p === '/api/admin/bottles') {
      const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '100', 10) || 100));
      const list = [...db.bottles].sort((x, y) => (y.ts || 0) - (x.ts || 0)).slice(0, limit).map((b) => ({
        id: b.id, userId: b.userId, name: b.name, text: b.text, ts: b.ts,
        replies: Array.isArray(b.replies) ? b.replies.length : 0,
        replyList: Array.isArray(b.replies) ? b.replies.map((r) => ({ id: r.id, userId: r.userId, name: r.name, text: r.text, ts: r.ts })) : [],
      }));
      return sendJson(res, 200, { ok: true, total: db.bottles.length, bottles: list });
    }
    let abr = p.match(/^\/api\/admin\/bottles\/([A-Za-z0-9_\-]+)\/replies\/([A-Za-z0-9_\-]+)$/);
    if (m === 'DELETE' && abr) {
      const b = db.bottles.find((x) => x.id === abr[1]);
      if (!b) return sendJson(res, 404, { ok: false, msg: '漂流瓶不存在' });
      if (!Array.isArray(b.replies)) b.replies = [];
      const ri = b.replies.findIndex((r) => r.id === abr[2]);
      if (ri < 0) return sendJson(res, 404, { ok: false, msg: '回复不存在' });
      const r = b.replies[ri];
      b.replies.splice(ri, 1);
      addAudit(admin, 'bottle.reply.delete', 'bottle', b.id, r.name || '', '删除漂流瓶回复：' + String(r.text || '').slice(0, 80));
      saveDb();
      if (b.userId !== r.userId) sendToUser(b.userId, 'bottle:update', { bottleId: b.id });
      sendToUser(r.userId, 'bottle:update', { bottleId: b.id });
      return sendJson(res, 200, { ok: true });
    }
    if (m === 'DELETE' && p.startsWith('/api/admin/bottles/')) {
      const id = p.slice('/api/admin/bottles/'.length);
      const idx = db.bottles.findIndex((b) => b.id === id);
      if (idx < 0) return sendJson(res, 404, { ok: false, msg: '漂流瓶不存在' });
      const b = db.bottles[idx];
      db.bottles.splice(idx, 1);
      addAudit(admin, 'bottle.delete', 'bottle', b.id, b.name || '', '删除漂流瓶：' + String(b.text || '').slice(0, 80));
      saveDb();
      sendToUser(b.userId, 'bottle:update', { bottleId: id });
      return sendJson(res, 200, { ok: true });
    }

    /* ---- 操作日志 ---- */
    if (m === 'GET' && p === '/api/admin/audit') {
      const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get('limit') || '200', 10) || 200));
      return sendJson(res, 200, { ok: true, total: db.audit.length, logs: db.audit.slice(-limit).reverse() });
    }

    /* ---- AI 内容审查 ---- */
    if ((m === 'GET' || m === 'POST') && (p === '/api/admin/ai-review' || p === '/api/admin/ai-review/scan')) {
      const days = aiNormalizeScope(url.searchParams.get('days') || '7');
      const type = ['all', 'messages', 'bottles'].includes(url.searchParams.get('type') || '') ? url.searchParams.get('type') : 'all';
      const scan = aiScanContent({ days, type, limit: 400 });
      return sendJson(res, 200, {
        ok: true, version: VERSION, scope: { days, type }, counts: scan.counts,
        scanned: scan.scanned, scannedAt: scan.scannedAt,
        findings: scan.findings.map(aiFindingPublic),
      });
    }

    if (m === 'POST' && p === '/api/admin/ai-review/resolve') {
      const b = await readBody(req);
      const id = clean(b.id, 96);
      const status = String(b.status || 'resolved');
      if (!id || !['pending', 'resolved', 'ignored'].includes(status)) return sendJson(res, 400, { ok: false, msg: '参数不正确' });
      if (status === 'pending') delete db.aiReview[id];
      else db.aiReview[id] = { status, at: Date.now(), by: admin.id };
      addAudit(admin, 'ai.review.' + status, 'ai', id, 'AI 审查', status === 'resolved' ? '标记为已处理：' + id : status === 'ignored' ? '忽略审查项：' + id : '恢复待处理：' + id);
      saveDb();
      return sendJson(res, 200, { ok: true, id, status });
    }

    if (m === 'GET' && p === '/api/admin/ai-review/packet') {
      const days = aiNormalizeScope(url.searchParams.get('days') || '7');
      const type = ['all', 'messages', 'bottles'].includes(url.searchParams.get('type') || '') ? url.searchParams.get('type') : 'all';
      const packet = aiPacketMarkdown({ days, type });
      return sendJson(res, 200, { ok: true, scope: { days, type }, ...packet });
    }

    if (m === 'GET' && p === '/api/admin/ai-review/token') {
      return sendJson(res, 200, { ok: true, token: db.aiWatchToken || '', hasToken: !!db.aiWatchToken });
    }

    if (m === 'POST' && p === '/api/admin/ai-review/token') {
      const b = await readBody(req);
      if (!db.aiWatchToken || b.rotate === true) {
        db.aiWatchToken = crypto.randomBytes(24).toString('hex');
        db.aiReview = db.aiReview || {};
        addAudit(admin, 'ai.token.rotate', 'ai', 'watch-token', 'AI 审查令牌', '生成/轮换只读 AI 审查令牌');
        saveDbNow();
      }
      return sendJson(res, 200, { ok: true, token: db.aiWatchToken, hasToken: true });
    }

    if (m === 'POST' && p === '/api/admin/ai-review/import') {
      const b = await readBody(req);
      const days = aiNormalizeScope(b.days != null ? b.days : 7);
      const type = ['all', 'messages', 'bottles'].includes(b.type || '') ? b.type : 'all';
      const arr = Array.isArray(b.findings) ? b.findings : [];
      if (!arr.length) return sendJson(res, 400, { ok: false, msg: '没有可导入的 findings，请粘贴 AI 返回的 JSON 对象' });
      if (arr.length > 200) return sendJson(res, 400, { ok: false, msg: '一次最多导入 200 条 AI 结论' });
      const scan = aiScanContent({ days, type, limit: 400 });
      const merged = aiMergeExternalFindings(scan, arr);
      addAudit(admin, 'ai.import', 'ai', 'import', 'AI 审查', '导入 AI 结论 ' + arr.length + ' 条，匹配 ' + merged.aiFlagged + ' 条');
      saveDb();
      return sendJson(res, 200, { ok: true, scope: { days, type }, scanned: scan.items.length, scannedAt: scan.scannedAt, aiFlagged: merged.aiFlagged, counts: merged.counts, findings: merged.findings.map(aiFindingPublic) });
    }

    if (m === 'POST' && p === '/api/admin/ai-review/llm') {
      const b = await readBody(req);
      const days = aiNormalizeScope(b.days != null ? b.days : 7);
      const type = ['all', 'messages', 'bottles'].includes(b.type || '') ? b.type : 'all';
      const result = await aiRunLlmReview({ endpoint: b.endpoint, apiKey: b.apiKey, model: b.model, days, type });
      addAudit(admin, 'ai.llm_review', 'ai', 'llm', 'AI 深度审查', '调用 ' + result.model + ' 审查 ' + result.reviewed + ' 条内容，AI 标记 ' + result.aiFlagged + ' 条');
      saveDbNow();
      return sendJson(res, 200, { ok: true, scope: { days, type }, scanned: result.scanned, reviewed: result.reviewed, aiFlagged: result.aiFlagged, counts: result.counts, reviewedAt: result.reviewedAt, model: result.model, findings: result.findings.map(aiFindingPublic) });
    }

    return sendJson(res, 404, { ok: false, msg: 'not found' });
  }


  /* ================= v3.5.0 房间公告 / 房管 / 稍后提醒 / 海风日记 / 房间周报 / 听歌猜曲 ================= */
  let ra = p.match(/^\/api\/rooms\/([A-Za-z0-9_\-]+)\/announcement$/);
  if (ra) {
    const a = requireAuth(req, res, url); if (!a) return;
    const room = roomById(ra[1]);
    if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
    if (m === 'GET') return sendJson(res, 200, { ok: true, announcement: room.announcement || '', canEdit: hasRoomPower(a, room) });
    if (m === 'POST') {
      if (!hasRoomPower(a, room)) return sendJson(res, 403, { ok: false, msg: '只有房主、房管或管理员可以设置公告' });
      const b = await readBody(req);
      let text = clean(b.announcement != null ? b.announcement : (b.text || ''), 300);
      if (text) text = filterSensitive(text);
      room.announcement = text;
      addAudit(a.user, 'room.announcement', 'room', room.id, room.name, text ? ('更新房间公告：' + text.slice(0, 80)) : '清空房间公告');
      saveDbNow();
      broadcast('room', { room: roomPublic(room) });
      return sendJson(res, 200, { ok: true, room: roomPublic(room) });
    }
  }

  let radm = p.match(/^\/api\/rooms\/([A-Za-z0-9_\-]+)\/admins$/);
  if (radm && m === 'POST') {
    const a = requireAuth(req, res, url); if (!a) return;
    const room = roomById(radm[1]);
    if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
    const ownerPower = hasAdminPower(a) || room.createdBy === a.user.id;
    if (!ownerPower) return sendJson(res, 403, { ok: false, msg: '只有房主或管理员可以任命房管' });
    const b = await readBody(req);
    const uid = clean(b.userId, 64), action = b.action === 'remove' ? 'remove' : 'add';
    const target = findUserById(uid);
    if (!target) return sendJson(res, 404, { ok: false, msg: '用户不存在' });
    if (target.id === room.createdBy) return sendJson(res, 400, { ok: false, msg: '房主本来就是最高管理啦' });
    if (!Array.isArray(room.admins)) room.admins = [];
    if (action === 'add') { if (!room.admins.includes(uid)) { if (room.admins.length >= 5) return sendJson(res, 400, { ok: false, msg: '每个房间最多 5 位房管' }); room.admins.push(uid); } }
    else room.admins = room.admins.filter((x) => x !== uid);
    addAudit(a.user, action === 'add' ? 'room.admin.add' : 'room.admin.remove', 'room', room.id, room.name, (action === 'add' ? '任命房管：' : '取消房管：') + (target.nickname || target.username));
    saveDbNow();
    broadcast('room', { room: roomPublic(room) });
    sendToUser(uid, 'toast', { text: action === 'add' ? ('你已被设为 #' + room.name + ' 的房管') : ('你已被取消 #' + room.name + ' 的房管身份') });
    return sendJson(res, 200, { ok: true, room: roomPublic(room) });
  }

  let rmod = p.match(/^\/api\/rooms\/([A-Za-z0-9_\-]+)\/mod$/);
  if (rmod && m === 'POST') {
    const a = requireAuth(req, res, url); if (!a) return;
    const room = roomById(rmod[1]);
    if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
    if (!hasRoomPower(a, room)) return sendJson(res, 403, { ok: false, msg: '只有房主、房管或管理员可以管理房间' });
    const b = await readBody(req);
    const action = String(b.action || '');
    if (action === 'clear') {
      const removed = db.messages.filter((x) => x.roomId === room.id);
      db.messages = db.messages.filter((x) => x.roomId !== room.id);
      cleanupMediaFromMessages(removed);
      addAudit(a.user, 'room.clear', 'room', room.id, room.name, '清空房间消息 ' + removed.length + ' 条');
      saveDbNow();
      broadcast('room:cleared', { roomId: room.id, by: a.user.nickname || a.user.username });
      return sendJson(res, 200, { ok: true, cleared: removed.length });
    }
    const target = findUserById(clean(b.userId, 64));
    if (!target) return sendJson(res, 404, { ok: false, msg: '用户不存在' });
    if (target.id === a.user.id) return sendJson(res, 400, { ok: false, msg: '不能对自己操作' });
    if (hasRoomPower({ user: target }, room)) return sendJson(res, 400, { ok: false, msg: '不能管理房主、房管或管理员' });
    if (action === 'mute') {
      const mins = Math.min(7 * 24 * 60, Math.max(1, parseInt(b.minutes || 10, 10) || 10));
      const reason = reasonText(b.reason, '违反房间秩序');
      if (!room.muted || typeof room.muted !== 'object') room.muted = {};
      room.muted[target.id] = { until: Date.now() + mins * 60000, reason, by: a.user.id, at: Date.now() };
      addAudit(a.user, 'room.mute', 'room', room.id, room.name, '房间禁言 @' + target.username + ' ' + mins + ' 分钟：' + reason);
      saveDbNow();
      broadcast('room', { room: roomPublic(room) });
      sendToUser(target.id, 'toast', { text: '你已被 #' + room.name + ' 房管禁言 ' + mins + ' 分钟：' + reason });
      broadcast('room:mod', { roomId: room.id, action: 'mute', userId: target.id, name: target.nickname || target.username, minutes: mins });
      return sendJson(res, 200, { ok: true, room: roomPublic(room) });
    }
    if (action === 'unmute') {
      if (room.muted) delete room.muted[target.id];
      addAudit(a.user, 'room.unmute', 'room', room.id, room.name, '解除房间禁言 @' + target.username);
      saveDbNow();
      broadcast('room', { room: roomPublic(room) });
      return sendJson(res, 200, { ok: true, room: roomPublic(room) });
    }
    if (action === 'kick') {
      sendToUser(target.id, 'toast', { text: '你已被请出 #' + room.name + (b.reason ? '：' + clean(b.reason, 60) : '') });
      broadcast('room:mod', { roomId: room.id, action: 'kick', userId: target.id, name: target.nickname || target.username });
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 400, { ok: false, msg: '未知操作' });
  }

  if (p === '/api/reminders' && (m === 'GET' || m === 'POST')) {
    const a = requireAuth(req, res, url); if (!a) return;
    const now = Date.now();
    if (m === 'GET') {
      const list = (db.reminders || []).filter((r) => r && r.userId === a.user.id && (r.remindAt > now - 86400000)).sort((x, y) => x.remindAt - y.remindAt).slice(0, 60);
      return sendJson(res, 200, { ok: true, reminders: list.map((r) => ({ ...r, mine: true })), serverNow: now });
    }
    if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '慢一点，稍后再试' });
    const b = await readBody(req);
    const kind = b.kind === 'message' ? 'message' : 'remind';
    let remindAt = Number(b.remindAt) || 0;
    if (!remindAt && b.minutes) remindAt = now + Math.max(1, Math.min(43200, Number(b.minutes) || 1)) * 60000;
    if (remindAt < now + 3000) return sendJson(res, 400, { ok: false, msg: '提醒时间要在 3 秒以后' });
    if (remindAt > now + 30 * 86400000) return sendJson(res, 400, { ok: false, msg: '最多只能定时到 30 天后' });
    let text = clean(b.text, 500);
    if (!text) return sendJson(res, 400, { ok: false, msg: '写点内容再定时吧' });
    text = filterSensitive(text);
    let roomId = '';
    if (kind === 'message') {
      const room = roomById(clean(b.roomId, 64));
      if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
      roomId = room.id;
      if (roomMuteOf(room, a.user.id)) return sendJson(res, 403, { ok: false, msg: '你在本房间被禁言中，暂时不能定时发言' });
    }
    const mine = (db.reminders || []).filter((r) => r && r.userId === a.user.id && !r.sent);
    if (mine.length >= 30) return sendJson(res, 400, { ok: false, msg: '待发送的提醒太多了，先等几条发完吧' });
    const R = { id: rid('rm'), userId: a.user.id, kind, text, roomId, messageId: clean(b.messageId, 80), remindAt, createdAt: now, sent: false };
    db.reminders.push(R);
    if (db.reminders.length > 2000) db.reminders = db.reminders.slice(-2000);
    saveDb();
    return sendJson(res, 200, { ok: true, reminder: R });
  }
  let rmd = p.match(/^\/api\/reminders\/([A-Za-z0-9_\-]+)$/);
  if (rmd && m === 'DELETE') {
    const a = requireAuth(req, res, url); if (!a) return;
    const idx = (db.reminders || []).findIndex((r) => r && r.id === rmd[1] && r.userId === a.user.id);
    if (idx < 0) return sendJson(res, 404, { ok: false, msg: '提醒不存在' });
    db.reminders.splice(idx, 1); saveDb();
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/api/diary' && (m === 'GET' || m === 'POST')) {
    const a = requireAuth(req, res, url); if (!a) return;
    const date = todayKey();
    const prompts = ['今天海风是什么味道的？', '今天有没有一句话，让你记了很久？', '今天做对了哪一件小事？', '如果今天能重来一次，你会停在哪个瞬间？', '今天最想感谢的人是谁？', '今天有没有偷偷开心一下？', '此刻的你，想对明天的自己说什么？'];
    const prompt = prompts[Math.abs([...date].reduce((n, c) => n * 31 + c.charCodeAt(0), 7)) % prompts.length];
    if (m === 'GET') {
      const mine = Object.values(db.diaries || {}).filter((d) => d && d.userId === a.user.id).sort((x, y) => (y.date || '').localeCompare(x.date || '')).slice(0, 31);
      return sendJson(res, 200, { ok: true, date, prompt, today: (db.diaries || {})[date + ':' + a.user.id] || null, diaries: mine });
    }
    if (hitLimit(a.user.id)) return sendJson(res, 429, { ok: false, msg: '写日记不用这么快，慢慢来' });
    const b = await readBody(req);
    let text = clean(b.text, 600);
    if (!text) return sendJson(res, 400, { ok: false, msg: '写下今天的一点心情吧' });
    text = filterSensitive(text);
    const key = date + ':' + a.user.id;
    const old = db.diaries[key];
    const D = { id: old ? old.id : rid('dy'), date, userId: a.user.id, name: a.user.nickname || a.user.username, text, mood: clean(b.mood, 12), createdAt: old ? old.createdAt : Date.now(), updatedAt: Date.now() };
    db.diaries[key] = D;
    if (Object.keys(db.diaries).length > 3000) {
      const keys = Object.keys(db.diaries).sort((x, y) => String(db.diaries[x].date || '').localeCompare(String(db.diaries[y].date || '')));
      for (const k of keys.slice(0, keys.length - 3000)) delete db.diaries[k];
    }
    saveDb();
    return sendJson(res, 200, { ok: true, date, prompt, today: D });
  }

  let rep = p.match(/^\/api\/rooms\/([A-Za-z0-9_\-]+)\/report$/);
  if (rep && m === 'GET') {
    const a = requireAuth(req, res, url); if (!a) return;
    const room = roomById(rep[1]);
    if (!room) return sendJson(res, 404, { ok: false, msg: '房间不存在' });
    const now = Date.now(), since = now - 7 * 86400000;
    const msgs = db.messages.filter((x) => x.roomId === room.id && Number(x.ts) >= since);
    const byUser = new Map(), byDay = new Map(), byHour = new Array(24).fill(0);
    let reactions = 0, media = 0;
    let top = null;
    for (const x of msgs) {
      const nm = x.name || '岛民';
      byUser.set(nm, (byUser.get(nm) || 0) + 1);
      const dk = new Date(Number(x.ts) || now).toISOString().slice(0, 10);
      byDay.set(dk, (byDay.get(dk) || 0) + 1);
      byHour[new Date(Number(x.ts) || now).getHours()]++;
      if (x.media) media++;
      const rc = Object.values(x.reactions || {}).reduce((n, arr) => n + (Array.isArray(arr) ? arr.length : 0), 0);
      reactions += rc;
      if (rc > 0 && (!top || rc > top.rc)) top = { name: nm, text: String(x.text || '[消息]').slice(0, 60), rc };
    }
    const posters = [...byUser.entries()].map(([name, count]) => ({ name, count })).sort((x, y) => y.count - x.count).slice(0, 5);
    const days = [...byDay.entries()].map(([date, count]) => ({ date, count })).sort((x, y) => x.date.localeCompare(y.date));
    const peakHour = byHour.indexOf(Math.max(...byHour));
    const total = msgs.length;
    let summary = total ? ('本周 #' + room.name + ' 一共聊了 ' + total + ' 句，' + (posters[0] ? posters[0].name + ' 最活跃' : '大家都很安静') + '。') : ('本周 #' + room.name + ' 还很安静，去说第一句话吧。');
    if (total) summary += '最热闹的是 ' + peakHour + ':00–' + ((peakHour + 1) % 24) + ':00。';
    return sendJson(res, 200, { ok: true, room: { id: room.id, name: room.name }, range: { from: since, to: now }, total, activeDays: byDay.size, media, reactions, posters, days, peakHour, topMessage: top, summary });
  }

  if (p === '/api/song-guess' && (m === 'GET' || m === 'POST')) {
    const a = requireAuth(req, res, url); if (!a) return;
    const SONGS = [
      { id: 'sg1', title: '海誓山盟', artist: '王震', url: 'music/haishishanmeng.mp3' },
      { id: 'sg2', title: '如果呢', artist: '郑润泽', url: 'music/ruguo_ne.mp3' },
      { id: 'sg3', title: '戒烟', artist: '李荣浩', url: 'music/jieyan.mp3' },
      { id: 'sg4', title: '我爱你但是我要回家', artist: '未知歌手', url: 'music/woaini_huijia.mp3' },
      { id: 'sg5', title: 'Everybody Dies In Their Nightmares', artist: 'XXXTENTACION', url: 'music/everybody_dies.mp3' },
      { id: 'sg6', title: '下雨天', artist: '南拳妈妈', url: 'music/xiayutian.mp3' },
      { id: 'sg7', title: '日不落', artist: '蔡依林', url: 'music/ribuluo.mp3' },
    ];
    const date = todayKey();
    let h = 0; for (const c of date) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const song = SONGS[h % SONGS.length];
    const opts = SONGS.filter((x) => x.id !== song.id).map((x) => x.title);
    let sh = h; const shuffled = [];
    for (let i = 0; i < opts.length; i++) { sh = (sh * 1664525 + 1013904223) >>> 0; const j = sh % opts.length; shuffled.push(opts[j]); }
    const options = [...new Set([song.title, ...shuffled])].slice(0, 4).sort((x, y) => (x + date).localeCompare(y + date) || x.localeCompare(y));
    const key = date + ':' + a.user.id;
    const entry = db.songGuess[key] || null;
    const scores = new Map();
    for (const [k, v] of Object.entries(db.songGuess || {})) { if (!v || !v.correct) continue; const uid = k.split(':')[1]; scores.set(uid, (scores.get(uid) || 0) + 1); }
    const leaderboard = [...scores.entries()].map(([uid, score]) => { const u = findUserById(uid); return { userId: uid, name: u ? (u.nickname || u.username) : '岛民', score }; }).sort((x, y) => y.score - x.score).slice(0, 10);
    if (m === 'GET') {
      return sendJson(res, 200, { ok: true, date, song: { id: song.id, url: song.url, artist: song.artist }, options, answered: entry ? entry.guess : '', correct: entry ? !!entry.correct : false, answer: entry ? song.title : '', myScore: scores.get(a.user.id) || 0, leaderboard, serverNow: Date.now() });
    }
    if (entry) return sendJson(res, 200, { ok: true, already: true, correct: !!entry.correct, answer: song.title, myScore: scores.get(a.user.id) || 0 });
    const b = await readBody(req);
    const guess = clean(b.guess, 80);
    if (!guess) return sendJson(res, 400, { ok: false, msg: '先选一个答案吧' });
    const correct = guess.toLowerCase() === song.title.toLowerCase();
    db.songGuess[key] = { guess, correct, at: Date.now() };
    if (correct) { const u = findUserById(a.user.id); if (u) { u.points = Math.max(0, Number(u.points) || 0) + 5; } }
    saveDb();
    const newScore = (scores.get(a.user.id) || 0) + (correct ? 1 : 0);
    return sendJson(res, 200, { ok: true, correct, answer: song.title, myScore: newScore, gained: correct ? 5 : 0 });
  }

  return sendJson(res, 404, { ok: false, msg: 'not found' });
}

/* ---------------- 媒体文件服务（只读、随机文件名、支持 Range） ---------------- */
function serveMedia(req, res, pathname) {
  let name = '';
  try { name = decodeURIComponent(pathname.slice('/media/'.length)); } catch { return sendJson(res, 400, { ok: false, msg: 'bad path' }); }
  if (!MEDIA_NAME_RE.test(name)) return sendJson(res, 404, { ok: false, msg: 'not found' });
  const fp = path.join(UPLOAD_DIR, name);
  fs.stat(fp, (err, st) => {
    if (err || !st.isFile()) return sendJson(res, 404, { ok: false, msg: '文件已过期或不存在' });
    const headers = {
      'Content-Type': uploadMimeFromName(name),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=172800',
      'Content-Disposition': 'inline',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      ...COMMON_SEC_HEADERS,
      'Cross-Origin-Resource-Policy': 'cross-origin',
    };
    let start = 0, end = st.size - 1, code = 200;
    const range = String(req.headers.range || '');
    if (range) {
      const rm = range.match(/^bytes=(\d*)-(\d*)$/);
      if (rm) {
        if (rm[1] === '' && rm[2] !== '') {
          const suffix = Math.min(Number(rm[2]) || 0, st.size);
          start = Math.max(0, st.size - suffix);
        } else if (rm[1] !== '') {
          start = Number(rm[1]);
          if (rm[2] !== '') end = Math.min(Number(rm[2]), st.size - 1);
        }
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= st.size) {
          res.writeHead(416, { 'Content-Range': 'bytes */' + st.size, ...COMMON_SEC_HEADERS });
          return res.end();
        }
        code = 206;
        headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + st.size;
      }
    }
    headers['Content-Length'] = end - start + 1;
    res.writeHead(code, headers);
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(fp, { start, end });
    stream.on('error', () => { try { res.end(); } catch {} });
    stream.pipe(res);
  });
}

/* ---------------- HTTP 服务器 ---------------- */
const server = http.createServer(async (req, res) => {
  // v4.2.0 修：有人用 http:// 打开网站（没带 s）时，浏览器发来的 Origin 是 http://…，会被来源白名单拒成「来源不被允许」。
  // 判定「访客这次走的是 http」：Cloudflare 会带 cf-visitor: {"scheme":"http"}（https 时为 "https"）；没有这个头时退回看 x-forwarded-proto: http。
  // 只对本站两个域名 301 跳 https；任何一步不确定就什么都不做，不会死循环。
  try {
    const xfProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    let cfScheme = '';
    try { cfScheme = String(JSON.parse(String(req.headers['cf-visitor'] || '{}')).scheme || '').toLowerCase(); } catch {}
    const rawHost = String(req.headers.host || '').trim().toLowerCase().replace(/:\d+$/, '');
    const visitorScheme = cfScheme || xfProto;
    if (visitorScheme === 'http' && /^(?:www\.)?(?:xinyu\.pc\.ci|xiaoxinovo\.cc\.cd)$/.test(rawHost)) {
      res.writeHead(301, { Location: 'https://' + rawHost + (req.url || '/'), 'Cache-Control': 'no-store', ...COMMON_SEC_HEADERS });
      return res.end();
    }
  } catch {}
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

  if (url.pathname.startsWith('/media/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false, msg: 'method not allowed' });
    return serveMedia(req, res, url.pathname);
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false, msg: 'method not allowed' });
  serveStatic(req, res, url.pathname);
});

// 防慢速请求 / 超大请求头拖垮服务器
server.headersTimeout = 20000;
server.requestTimeout = 120000; // 10MB 视频在手机弱网下上传可能超过 30 秒，放宽到 120 秒
server.keepAliveTimeout = 65000;
server.maxHeadersCount = 100;
server.on('clientError', (err, socket) => {
  if (socket && socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
});
process.on('unhandledRejection', (e) => { console.error('[unhandledRejection]', e); });

function processDueReminders() {
  if (!Array.isArray(db.reminders) || !db.reminders.length) return;
  const now = Date.now();
  let changed = false;
  for (const r of db.reminders) {
    if (!r || r.sent || Number(r.remindAt) > now) continue;
    r.sent = true; r.sentAt = now; changed = true;
    const u = findUserById(r.userId);
    if (!u || u.ban) continue;
    if (r.kind === 'message') {
      const room = roomById(r.roomId);
      if (!room || !r.text) continue;
      if (u.mute || roomMuteOf(room, u.id)) continue;
      const msg = { id: rid('m'), roomId: room.id, seq: db.nextSeq++, userId: u.id, username: u.username, name: u.nickname, text: r.text, ts: now, replyTo: null, kind: 'text', media: null, images: [], mentions: [] };
      db.messages.push(msg);
      const roomMsgs = db.messages.filter((x) => x.roomId === room.id);
      if (roomMsgs.length > MAX_MSGS_PER_ROOM) {
        const dropped = roomMsgs.slice(0, roomMsgs.length - MAX_MSGS_PER_ROOM);
        const drop = new Set(dropped.map((x) => x.id));
        db.messages = db.messages.filter((x) => !drop.has(x.id));
        cleanupMediaFromMessages(dropped);
      }
      broadcast('message', { roomId: room.id, message: publicMessage(msg) });
      broadcast('room', { room: roomPublic(room) });
    } else {
      notifyUser(r.userId, { type: 'reminder', title: '稍后提醒', body: String(r.text || '').slice(0, 120), data: { view: 'chat', roomId: r.roomId || '', messageId: r.messageId || '' } });
    }
  }
  if (changed) saveDb();
}
setInterval(() => { try { processDueReminders(); } catch (e) { console.error('[reminders]', e.message); } }, 8000).unref?.();
setTimeout(() => { try { processDueReminders(); } catch {} }, 2000).unref?.();

server.listen(PORT, HOST, () => {
  console.log(`昕屿 v${VERSION} 已启动： http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}  （同时支持 /love；管理后台入口已隐藏，可通过 ADMIN_PATH 环境变量自定义）`);
  console.log(`数据文件：${DB_FILE}`);
  console.log(`消息保留：云端 ${RETENTION_HOURS} 小时，旧消息由本机 App 归档`);
  setTimeout(() => { try { runRetentionCleanup(); } catch (e) { console.error('[retention] 启动清理失败：', e.message); } }, 1500);
});
setInterval(() => { try { runRetentionCleanup(); } catch {} }, 60 * 60 * 1000).unref?.();

function shutdown() {
  try { saveDbNow(); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);